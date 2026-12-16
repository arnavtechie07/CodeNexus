import sys
import time
from dataclasses import asdict
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parent
_ROOT_DIR = _BACKEND_DIR.parent

for _candidate in (_BACKEND_DIR / "Parser", _BACKEND_DIR / "parser"):
    if _candidate.is_dir():
        if str(_candidate) not in sys.path:
            sys.path.insert(0, str(_candidate))
        break

if str(_ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(_ROOT_DIR))

from ast_extractor import parse_file
from repo_scanner import scan_repository
from symbol_table import build_call_graph

from Backend.db.database import Database
from Backend.git_analyzer import analyze_git_churn


def index_repository(repo_path: str | Path, db: Database) -> dict:
    """
    Full pipeline:
      Phase 1 scan + AST extract + symbol resolution
    """
    target = Path(repo_path).resolve()
    if not target.is_dir():
        raise FileNotFoundError(f"Repository directory does not exist: {target}")

    t0 = time.perf_counter()
    source_files = scan_repository(target)
    parsed_files = [
        parse_file(sf.abs_path, sf.rel_path, sf.language)
        for sf in source_files
    ]
    graph = build_call_graph(parsed_files)
    churn = analyze_git_churn(target)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)

    nodes_dicts = [asdict(n) for n in graph.nodes]
    edges_dicts = [asdict(e) for e in graph.edges]

    repo_id = db.save_repository_graph(
        repo_path=target,
        files_parsed=graph.files_parsed,
        nodes=nodes_dicts,
        edges=edges_dicts,
        external_calls_skipped=graph.external_calls_skipped,
        parse_time_ms=elapsed_ms,
        file_churn=churn,
    )

    return db.get_repository(repo_id)


if __name__ == "__main__":
    import argparse
    from Backend import codenexus_engine as ce

    parser = argparse.ArgumentParser(description="Index a repo into SQLite and verify C++20 hydration.")
    parser.add_argument("repo_path", help="Path to repository to index")
    parser.add_argument("--db", default="codenexus.db", help="SQLite DB path (default: codenexus.db)")
    args = parser.parse_args()

    db = Database(args.db)
    summary = index_repository(args.repo_path, db)
    repo_id = summary["id"]
    print(f"Indexed repo_id={repo_id}: {summary['name']}")
    print(
        f"  files={summary['files_parsed']}  symbols={summary['symbols_count']}  "
        f"edges={summary['edges_count']}  time={summary['parse_time_ms']} ms"
    )

    # Reload strictly from SQLite and C++20 GraphEngine
    t0 = time.perf_counter()
    loaded = db.load_repository_graph(repo_id)
    engine = ce.GraphEngine()
    engine.build(
        len(loaded["nodes"]),
        [(e["caller_id"], e["callee_id"]) for e in loaded["edges"]],
    )
    hydrate_ms = (time.perf_counter() - t0) * 1000
    print(f"Hydrated C++20 CSR engine from SQLite in {hydrate_ms:.2f} ms\n")

    print("Top 10 Hotspots (Fan-In + Git Churn):")
    churn_map = loaded["file_churn"]
    for rank, m in enumerate(engine.get_hotspots(10), start=1):
        node = loaded["nodes"][m.node_id]
        f_churn = churn_map.get(node["file_path"], {})
        commits = f_churn.get("commit_count", 0)
        print(
            f"  {rank:2}. in={m.in_degree:2} out={m.out_degree:2} commits={commits:3} | "
            f"{node['qualified_name']} [{node['file_path']}:L{node['start_line']}]"
        )