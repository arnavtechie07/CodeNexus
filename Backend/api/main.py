import math
import os
import time
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from Backend.api.engine_manager import EngineManager, LoadedRepo
from Backend.git_diff_analyzer import get_git_diff_ranges, map_diff_to_symbol_ids
from Backend.api.schemas import (
    AffectedNodeItem,
    BlastRadiusResponse,
    CodeSnippetResponse,
    CycleGroup,
    CycleReportResponse,
    DiffBlastResponse,
    GraphEdgeOut,
    GraphNodeOut,
    GraphPayload,
    HotspotItem,
    HotspotsResponse,
    IndexRepoRequest,
    NodeSummary,
    RepoSummary,
    ShortestPathResponse,
)
from Backend.db.database import Database
from Backend.indexer import index_repository


def _compute_risk_score(in_degree: int, out_degree: int, commit_count: int) -> float:
    structural = (in_degree * 2.0) + (out_degree * 0.5)
    volatility = 1.0 + math.log1p(max(commit_count, 0))
    return round(structural * volatility, 2)


def _require_loaded(manager: EngineManager, repo_id: int) -> LoadedRepo:
    loaded = manager.get(repo_id)
    if loaded is None:
        raise HTTPException(status_code=404, detail=f"Repository {repo_id} not found")
    return loaded


def _require_node(loaded: LoadedRepo, node_id: int) -> dict:
    if node_id < 0 or node_id >= len(loaded.nodes):
        raise HTTPException(
            status_code=404,
            detail=f"Node {node_id} out of range for repo {loaded.repo['id']} (V={len(loaded.nodes)})",
        )
    return loaded.nodes[node_id]


def create_app(db_path: str | Path | None = None) -> FastAPI:
    resolved_db = Path(db_path) if db_path is not None else Path(
        os.environ.get("CODENEXUS_DB_PATH", "codenexus.db")
    )
    db = Database(resolved_db)
    manager = EngineManager(db)

    app = FastAPI(
        title="CodeNexus API",
        description="Static AST analysis + C++20 CSR call-graph query service",
        version="0.3.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse(url="/docs")
    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/repos/index", response_model=RepoSummary)
    def index_repo(payload: IndexRepoRequest) -> RepoSummary:
        target = Path(payload.repo_path)
        if not target.exists() or not target.is_dir():
            raise HTTPException(
                status_code=400,
                detail=f"Repository path does not exist or is not a directory: {payload.repo_path}",
            )

        summary = index_repository(target, db)
        manager.reload(summary["id"])
        return RepoSummary(**summary)

    @app.get("/api/repos", response_model=list[RepoSummary])
    def list_repos() -> list[RepoSummary]:
        return [RepoSummary(**r) for r in db.list_repositories()]

    @app.delete("/api/repos/{repo_id}")
    def delete_repo(repo_id: int) -> dict[str, bool | int]:
        deleted = db.delete_repository(repo_id)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Repository {repo_id} not found")
        manager.evict(repo_id)
        return {"deleted": True, "repo_id": repo_id}

    @app.get("/api/repos/{repo_id}/graph", response_model=GraphPayload)
    def get_graph(repo_id: int) -> GraphPayload:
        loaded = _require_loaded(manager, repo_id)
        engine = loaded.engine
        churn_map = loaded.file_churn

        nodes_out: list[GraphNodeOut] = []
        for n in loaded.nodes:
            nid = n["id"]
            fc = churn_map.get(n["file_path"])
            nodes_out.append(
                GraphNodeOut(
                    **n,
                    in_degree=engine.in_degree(nid),
                    out_degree=engine.out_degree(nid),
                    commit_count=fc["commit_count"] if fc else 0,
                    lines_added=fc["lines_added"] if fc else 0,
                    lines_deleted=fc["lines_deleted"] if fc else 0,
                    last_modified=fc["last_modified"] if fc else "",
                )
            )

        return GraphPayload(
            repo=RepoSummary(**loaded.repo),
            nodes=nodes_out,
            edges=[GraphEdgeOut(**e) for e in loaded.edges],
        )

    @app.get("/api/repos/{repo_id}/blast-radius/{node_id}", response_model=BlastRadiusResponse)
    def get_blast_radius(
        repo_id: int,
        node_id: int,
        max_depth: int = Query(-1, ge=-1, description="-1 for unlimited depth, 0 for none"),
    ) -> BlastRadiusResponse:
        loaded = _require_loaded(manager, repo_id)
        target_node = _require_node(loaded, node_id)

        t0 = time.perf_counter()
        impact = loaded.engine.compute_blast_radius(node_id, max_depth)
        query_us = round((time.perf_counter() - t0) * 1_000_000, 2)

        affected = [
            AffectedNodeItem(node=NodeSummary(**loaded.nodes[nid]), depth=d)
            for nid, d in zip(impact.affected_nodes, impact.depths)
        ]

        return BlastRadiusResponse(
            repo_id=repo_id,
            target=NodeSummary(**target_node),
            max_depth=max_depth,
            total_affected=len(affected),
            affected=affected,
            query_time_us=query_us,
        )
    @app.get("/api/repos/{repo_id}/diff-blast", response_model=DiffBlastResponse)
    def get_diff_blast_radius(
        repo_id: int,
        base_ref: str = Query("HEAD", min_length=1, max_length=128),
        max_depth: int = Query(-1, ge=-1, description="-1 for unlimited depth, 0 for none"),
    ) -> DiffBlastResponse:
        loaded = _require_loaded(manager, repo_id)

        repo_meta = getattr(loaded, "repo", None)
        if isinstance(repo_meta, dict) and "repo_path" in repo_meta:
            repo_path = repo_meta["repo_path"]
        else:
            repo_path = getattr(loaded, "repo_path", None) or getattr(repo_meta, "repo_path", "")

        try:
            diff = get_git_diff_ranges(repo_path, base_ref=base_ref)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        nodes_iter = (
            loaded.nodes.values()
            if isinstance(loaded.nodes, dict)
            else loaded.nodes
        )
        modified_ids = map_diff_to_symbol_ids(nodes_iter, diff.changed_ranges)

        if not modified_ids:
            return DiffBlastResponse(
                repo_id=repo_id,
                base_ref=diff.base_ref,
                changed_files=diff.changed_files,
                modified_symbols=[],
                max_depth=max_depth,
                total_affected=0,
                affected=[],
                query_time_us=0.0,
            )

        t0 = time.perf_counter()
        impact = loaded.engine.compute_multi_blast_radius(modified_ids, max_depth)
        query_us = round((time.perf_counter() - t0) * 1_000_000, 2)

        modified_symbols = [NodeSummary(**loaded.nodes[nid]) for nid in modified_ids]
        affected = [
            AffectedNodeItem(node=NodeSummary(**loaded.nodes[nid]), depth=d)
            for nid, d in zip(impact.affected_nodes, impact.depths)
        ]

        return DiffBlastResponse(
            repo_id=repo_id,
            base_ref=diff.base_ref,
            changed_files=diff.changed_files,
            modified_symbols=modified_symbols,
            max_depth=max_depth,
            total_affected=len(affected),
            affected=affected,
            query_time_us=query_us,
        )
    
    @app.get("/api/repos/{repo_id}/cycles", response_model=CycleReportResponse)
    def get_cycles(repo_id: int) -> CycleReportResponse:
        loaded = _require_loaded(manager, repo_id)

        t0 = time.perf_counter()
        report = loaded.engine.find_dependency_cycles()
        query_us = round((time.perf_counter() - t0) * 1_000_000, 2)

        circular = [
            CycleGroup(
                size=len(comp),
                nodes=[NodeSummary(**loaded.nodes[nid]) for nid in comp],
            )
            for comp in report.circular_dependencies
        ]
        self_rec = [NodeSummary(**loaded.nodes[nid]) for nid in report.self_recursive_nodes]

        return CycleReportResponse(
            repo_id=repo_id,
            circular_dependency_count=len(circular),
            circular_dependencies=circular,
            self_recursive_count=len(self_rec),
            self_recursive_nodes=self_rec,
            query_time_us=query_us,
        )

    @app.get("/api/repos/{repo_id}/path", response_model=ShortestPathResponse)
    def get_shortest_path(
        repo_id: int,
        src: int = Query(..., ge=0, description="Source symbol node_id"),
        dst: int = Query(..., ge=0, description="Target symbol node_id"),
    ) -> ShortestPathResponse:
        loaded = _require_loaded(manager, repo_id)
        src_node = _require_node(loaded, src)
        dst_node = _require_node(loaded, dst)

        t0 = time.perf_counter()
        chain = loaded.engine.shortest_call_path(src, dst)
        query_us = round((time.perf_counter() - t0) * 1_000_000, 2)

        path_nodes = [NodeSummary(**loaded.nodes[nid]) for nid in chain]
        reachable = len(path_nodes) > 0

        return ShortestPathResponse(
            repo_id=repo_id,
            source=NodeSummary(**src_node),
            target=NodeSummary(**dst_node),
            reachable=reachable,
            hops=max(len(path_nodes) - 1, 0),
            path=path_nodes,
            query_time_us=query_us,
        )

    @app.get("/api/repos/{repo_id}/hotspots", response_model=HotspotsResponse)
    def get_hotspots(
        repo_id: int,
        top_k: int = Query(10, ge=1, le=200),
        sort_by: Literal["risk", "fan_in"] = Query("risk"),
    ) -> HotspotsResponse:
        loaded = _require_loaded(manager, repo_id)
        engine = loaded.engine
        churn_map = loaded.file_churn

        t0 = time.perf_counter()
        count = engine.node_count() if sort_by == "risk" else top_k
        metrics = engine.get_hotspots(count)
        query_us = round((time.perf_counter() - t0) * 1_000_000, 2)

        items: list[HotspotItem] = []
        for m in metrics:
            node = loaded.nodes[m.node_id]
            fc = churn_map.get(node["file_path"])
            commits = fc["commit_count"] if fc else 0
            added = fc["lines_added"] if fc else 0
            deleted = fc["lines_deleted"] if fc else 0
            items.append(
                HotspotItem(
                    node=NodeSummary(**node),
                    in_degree=m.in_degree,
                    out_degree=m.out_degree,
                    commit_count=commits,
                    lines_added=added,
                    lines_deleted=deleted,
                    risk_score=_compute_risk_score(m.in_degree, m.out_degree, commits),
                )
            )

        if sort_by == "risk":
            items.sort(key=lambda x: (-x.risk_score, -x.in_degree, x.node.id))
            items = items[:top_k]

        return HotspotsResponse(
            repo_id=repo_id,
            sort_by=sort_by,
            hotspots=items,
            query_time_us=query_us,
        )

    @app.get("/api/repos/{repo_id}/snippet/{node_id}", response_model=CodeSnippetResponse)
    def get_snippet(
        repo_id: int,
        node_id: int,
        context_lines: int = Query(3, ge=0, le=50),
    ) -> CodeSnippetResponse:
        loaded = _require_loaded(manager, repo_id)
        node = _require_node(loaded, node_id)

        repo_root = Path(loaded.repo["repo_path"]).resolve()
        target_file = (repo_root / node["file_path"]).resolve()

        if not target_file.is_relative_to(repo_root):
            raise HTTPException(status_code=403, detail="Access outside repository root is forbidden")
        if not target_file.is_file():
            raise HTTPException(status_code=404, detail=f"Source file not found on disk: {node['file_path']}")

        lines = target_file.read_text(encoding="utf-8", errors="replace").splitlines()
        total = len(lines)
        if total == 0:
            return CodeSnippetResponse(
                repo_id=repo_id,
                node=NodeSummary(**node),
                snippet_start_line=1,
                snippet_end_line=1,
                code="",
            )

        start = max(1, int(node["start_line"]) - context_lines)
        end = min(total, int(node["end_line"]) + context_lines)
        snippet = "\n".join(lines[start - 1 : end])

        return CodeSnippetResponse(
            repo_id=repo_id,
            node=NodeSummary(**node),
            snippet_start_line=start,
            snippet_end_line=end,
            code=snippet,
        )

    return app


app = create_app()