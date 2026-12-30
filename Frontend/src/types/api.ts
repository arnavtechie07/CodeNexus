export interface RepoSummary {
  id: number;
  name: string;
  repo_path: string;
  files_parsed: number;
  symbols_count: number;
  edges_count: number;
  external_calls_skipped: number;
  parse_time_ms: number;
  indexed_at: string;
}

export interface NodeSummary {
  id: number;
  name: string;
  qualified_name: string;
  kind: string;
  file_path: string;
  start_line: number;
  end_line: number;
}

export interface GraphNodeOut extends NodeSummary {
  in_degree: number;
  out_degree: number;
  commit_count: number;
  lines_added: number;
  lines_deleted: number;
  last_modified: string;
}

export interface GraphEdgeOut {
  caller_id: number;
  callee_id: number;
  call_line: number;
}

export interface GraphPayload {
  repo: RepoSummary;
  nodes: GraphNodeOut[];
  edges: GraphEdgeOut[];
}

export interface AffectedNodeItem {
  node: NodeSummary;
  depth: number;
}

export interface BlastRadiusResponse {
  repo_id: number;
  target: NodeSummary;
  max_depth: number;
  total_affected: number;
  affected: AffectedNodeItem[];
  query_time_us: number;
}

export interface CycleGroup {
  size: number;
  nodes: NodeSummary[];
}

export interface CycleReportResponse {
  repo_id: number;
  circular_dependency_count: number;
  circular_dependencies: CycleGroup[];
  self_recursive_count: number;
  self_recursive_nodes: NodeSummary[];
  query_time_us: number;
}

export interface ShortestPathResponse {
  repo_id: number;
  source: NodeSummary;
  target: NodeSummary;
  reachable: boolean;
  hops: number;
  path: NodeSummary[];
  query_time_us: number;
}

export interface HotspotItem {
  node: NodeSummary;
  in_degree: number;
  out_degree: number;
  commit_count: number;
  lines_added: number;
  lines_deleted: number;
  risk_score: number;
}

export interface HotspotsResponse {
  repo_id: number;
  sort_by: string;
  hotspots: HotspotItem[];
  query_time_us: number;
}

export interface CodeSnippetResponse {
  repo_id: number;
  node: NodeSummary;
  snippet_start_line: number;
  snippet_end_line: number;
  code: string;
}

export interface DiffBlastResponse {
  repo_id: number;
  base_ref: string;
  changed_files: string[];
  modified_symbols: NodeSummary[];
  max_depth: number;
  total_affected: number;
  affected: AffectedNodeItem[];
  query_time_us: number;
}
