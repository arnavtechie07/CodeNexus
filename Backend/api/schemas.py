from pydantic import BaseModel, Field


class IndexRepoRequest(BaseModel):
    repo_path: str = Field(..., min_length=1, description="Absolute or relative path to the target repository")


class RepoSummary(BaseModel):
    id: int
    name: str
    repo_path: str
    files_parsed: int
    symbols_count: int
    edges_count: int
    external_calls_skipped: int
    parse_time_ms: float
    indexed_at: str


class NodeSummary(BaseModel):
    id: int
    name: str
    qualified_name: str
    kind: str
    file_path: str
    start_line: int
    end_line: int


class GraphNodeOut(NodeSummary):
    in_degree: int
    out_degree: int
    commit_count: int
    lines_added: int
    lines_deleted: int
    last_modified: str


class GraphEdgeOut(BaseModel):
    caller_id: int
    callee_id: int
    call_line: int


class GraphPayload(BaseModel):
    repo: RepoSummary
    nodes: list[GraphNodeOut]
    edges: list[GraphEdgeOut]


class AffectedNodeItem(BaseModel):
    node: NodeSummary
    depth: int


class BlastRadiusResponse(BaseModel):
    repo_id: int
    target: NodeSummary
    max_depth: int
    total_affected: int
    affected: list[AffectedNodeItem]
    query_time_us: float


class CycleGroup(BaseModel):
    size: int
    nodes: list[NodeSummary]


class CycleReportResponse(BaseModel):
    repo_id: int
    circular_dependency_count: int
    circular_dependencies: list[CycleGroup]
    self_recursive_count: int
    self_recursive_nodes: list[NodeSummary]
    query_time_us: float


class ShortestPathResponse(BaseModel):
    repo_id: int
    source: NodeSummary
    target: NodeSummary
    reachable: bool
    hops: int
    path: list[NodeSummary]
    query_time_us: float


class HotspotItem(BaseModel):
    node: NodeSummary
    in_degree: int
    out_degree: int
    commit_count: int
    lines_added: int
    lines_deleted: int
    risk_score: float


class HotspotsResponse(BaseModel):
    repo_id: int
    sort_by: str
    hotspots: list[HotspotItem]
    query_time_us: float


class CodeSnippetResponse(BaseModel):
    repo_id: int
    node: NodeSummary
    snippet_start_line: int
    snippet_end_line: int
    code: str

class DiffBlastResponse(BaseModel):
    repo_id: int
    base_ref: str
    changed_files: list[str]
    modified_symbols: list[NodeSummary]
    max_depth: int
    total_affected: int
    affected: list[AffectedNodeItem]
    query_time_us: float