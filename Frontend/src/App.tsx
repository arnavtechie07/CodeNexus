import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import type { Edge } from '@xyflow/react';
import {
  ArrowDownUp,
  ArrowLeftRight,
  Cpu,
  FolderGit2,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';

import { api } from './api/client';
import { SymbolNode } from './components/SymbolNode';
import type { LayoutDirection, SymbolFlowNode } from './components/SymbolNode';
import type { GraphPayload, RepoSummary } from './types/api';
import { buildLayoutedGraph } from './utils/layout';

// Defined outside component so React Flow preserves node instances across renders
const nodeTypes = { symbol: SymbolNode };

export default function App() {
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null);
  const [graphPayload, setGraphPayload] = useState<GraphPayload | null>(null);
  const [direction, setDirection] = useState<LayoutDirection>('TB');

  const [nodes, setNodes, onNodesChange] = useNodesState<SymbolFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [repoPathInput, setRepoPathInput] = useState('');
  const [indexing, setIndexing] = useState(false);
  const [loadingGraph, setLoadingGraph] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRepos = useCallback(async (preferredId?: number) => {
    try {
      setError(null);
      const list = await api.listRepos();
      setRepos(list);
      if (preferredId !== undefined) {
        setSelectedRepoId(preferredId);
      } else if (list.length > 0) {
        setSelectedRepoId((curr) =>
          curr !== null && list.some((r) => r.id === curr) ? curr : list[0].id
        );
      } else {
        setSelectedRepoId(null);
        setGraphPayload(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Backend unreachable (${err.message}). Start Uvicorn on port 8000.`
          : 'Failed to connect to CodeNexus API.'
      );
    }
  }, []);

  useEffect(() => {
    void loadRepos();
  }, [loadRepos]);

  useEffect(() => {
    if (selectedRepoId === null) {
      setNodes([]);
      setEdges([]);
      return;
    }

    let cancelled = false;
    setLoadingGraph(true);
    setError(null);

    api
      .getGraph(selectedRepoId)
      .then((payload) => {
        if (cancelled) return;
        setGraphPayload(payload);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load graph');
      })
      .finally(() => {
        if (!cancelled) setLoadingGraph(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRepoId, setNodes, setEdges]);

  useEffect(() => {
    if (!graphPayload) return;
    const layouted = buildLayoutedGraph(graphPayload, direction);
    setNodes(layouted.nodes);
    setEdges(layouted.edges);
  }, [graphPayload, direction, setNodes, setEdges]);

  async function handleIndexSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = repoPathInput.trim();
    if (!trimmed) return;

    setIndexing(true);
    setError(null);
    try {
      const summary = await api.indexRepo(trimmed);
      setRepoPathInput('');
      await loadRepos(summary.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to index repository');
    } finally {
      setIndexing(false);
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-[#060913] text-slate-100">
      {/* Top Glass Header */}
      <header className="z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-950/75 px-4 py-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/15 text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.2)]">
              <Cpu className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-wide text-slate-100">
                CodeNexus
              </h1>
              <p className="text-[10px] text-slate-400">
                C++20 CSR Codebase Explorer
              </p>
            </div>
          </div>

          <div className="h-6 w-px bg-slate-800" />

          {/* Repository Selector */}
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-slate-400" />
            <select
              value={selectedRepoId ?? ''}
              onChange={(e) =>
                setSelectedRepoId(e.target.value ? Number(e.target.value) : null)
              }
              disabled={repos.length === 0}
              className="rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-400 disabled:opacity-50"
            >
              {repos.length === 0 ? (
                <option value="">No repositories indexed</option>
              ) : (
                repos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.symbols_count} symbols · {r.edges_count} calls)
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => void loadRepos()}
              title="Refresh repositories"
              className="rounded-lg border border-slate-700/80 bg-slate-900/80 p-1.5 text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Index Repo Form + Layout Toggle */}
        <div className="flex items-center gap-2">
          <form onSubmit={handleIndexSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={repoPathInput}
              onChange={(e) => setRepoPathInput(e.target.value)}
              placeholder="C:\path\to\repository"
              className="w-64 rounded-lg border border-slate-700/80 bg-slate-900/85 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={indexing || !repoPathInput.trim()}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/30 disabled:opacity-50"
            >
              {indexing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {indexing ? 'Indexing...' : 'Index'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => setDirection((d) => (d === 'TB' ? 'LR' : 'TB'))}
            title="Toggle graph orientation"
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-violet-400/50 hover:text-violet-300"
          >
            {direction === 'TB' ? (
              <>
                <ArrowDownUp className="h-3.5 w-3.5" /> TB
              </>
            ) : (
              <>
                <ArrowLeftRight className="h-3.5 w-3.5" /> LR
              </>
            )}
          </button>
        </div>
      </header>

      {/* Error Banner */}
      {error && (
        <div className="border-b border-rose-500/30 bg-rose-950/50 px-4 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Main Graph Canvas */}
      <main className="relative flex-1">
        {loadingGraph && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-950/40 backdrop-blur-[2px]">
            <div className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-2.5 text-xs text-cyan-200">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading call graph...
            </div>
          </div>
        )}

        {graphPayload && (
          <div className="pointer-events-none absolute left-4 top-3 z-10 flex items-center gap-3 rounded-lg border border-slate-800/90 bg-slate-900/75 px-3 py-1.5 text-[11px] font-mono text-slate-300 backdrop-blur-md">
            <span>{graphPayload.repo.files_parsed} files</span>
            <span className="text-slate-600">•</span>
            <span className="text-cyan-300">{nodes.length} symbols</span>
            <span className="text-slate-600">•</span>
            <span className="text-violet-300">{edges.length} call edges</span>
          </div>
        )}

        {nodes.length === 0 && !loadingGraph ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium text-slate-300">
              No call graph loaded yet
            </p>
            <p className="max-w-md text-xs text-slate-500">
              Paste a local Python/C++ repository path in the top bar and click{' '}
              <span className="text-cyan-300">Index</span>, or select an already
              indexed repository.
            </p>
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.1}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1}
              color="#1e293b"
            />
            <Controls />
            <MiniMap
              nodeColor="#38bdf8"
              maskColor="rgba(6, 9, 19, 0.72)"
            />
          </ReactFlow>
        )}
      </main>
    </div>
  );
}