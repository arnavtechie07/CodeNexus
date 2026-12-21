import type {
  BlastRadiusResponse,
  DiffBlastResponse,
  CodeSnippetResponse,
  CycleReportResponse,
  GraphPayload,
  HotspotsResponse,
  RepoSummary,
  ShortestPathResponse,
} from '../types/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // Keep default status text if response is not JSON
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

export const api = {
  health: () => request<{ status: string }>('/api/health'),

  listRepos: () => request<RepoSummary[]>('/api/repos'),

  indexRepo: (repoPath: string) =>
    request<RepoSummary>('/api/repos/index', {
      method: 'POST',
      body: JSON.stringify({ repo_path: repoPath }),
    }),

  deleteRepo: (repoId: number) =>
    request<{ deleted: boolean; repo_id: number }>(`/api/repos/${repoId}`, {
      method: 'DELETE',
    }),

  getGraph: (repoId: number) =>
    request<GraphPayload>(`/api/repos/${repoId}/graph`),

  getBlastRadius: (repoId: number, nodeId: number, maxDepth = -1) =>
    request<BlastRadiusResponse>(
      `/api/repos/${repoId}/blast-radius/${nodeId}?max_depth=${maxDepth}`
    ),

  getDiffBlast: (repoId: number, baseRef = 'HEAD', maxDepth = -1) =>
    request<DiffBlastResponse>(
      `/api/repos/${repoId}/diff-blast?base_ref=${encodeURIComponent(baseRef)}&max_depth=${maxDepth}`
    ),
  
  getCycles: (repoId: number) =>
    request<CycleReportResponse>(`/api/repos/${repoId}/cycles`),

  getShortestPath: (repoId: number, src: number, dst: number) =>
    request<ShortestPathResponse>(
      `/api/repos/${repoId}/path?src=${src}&dst=${dst}`
    ),

  getHotspots: (repoId: number, topK = 15, sortBy: 'risk' | 'fan_in' = 'risk') =>
    request<HotspotsResponse>(
      `/api/repos/${repoId}/hotspots?top_k=${topK}&sort_by=${sortBy}`
    ),

  getSnippet: (repoId: number, nodeId: number, contextLines = 3) =>
    request<CodeSnippetResponse>(
      `/api/repos/${repoId}/snippet/${nodeId}?context_lines=${contextLines}`
    ),
};