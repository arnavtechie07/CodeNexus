import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import type { Edge, NodeMouseHandler } from "@xyflow/react";
import {
  ArrowDownUp,
  ArrowLeftRight,
  Cpu,
  Flame,
  FolderGit2,
  GitPullRequest,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Route,
  Zap,
} from "lucide-react";

import { api } from "./api/client";
import { AnalysisHud } from "./components/AnalysisHud";
import { CodeDrawer } from "./components/CodeDrawer";
import { HotspotsPanel } from "./components/HotspotsPanel";
import { SearchBar } from "./components/SearchBar";
import { SymbolNode } from "./components/SymbolNode";
import type {
  LayoutDirection,
  SymbolFlowNode,
  SymbolNodeData,
} from "./components/SymbolNode";
import type {
  BlastRadiusResponse,
  CycleReportResponse,
  DiffBlastResponse,
  GraphNodeOut,
  GraphPayload,
  HotspotItem,
  HotspotsResponse,
  RepoSummary,
  ShortestPathResponse,
} from "./types/api";
import { buildLayoutedGraph } from "./utils/layout";
import { applyAnalysisOverlay, getMiniMapNodeColor } from "./utils/overlays";
import type { AnalysisMode } from "./utils/overlays";

const nodeTypes = { symbol: SymbolNode };

interface LatencyTelemetry {
  label: string;
  us: number;
}

function CodeNexusWorkspace() {
  const { fitView } = useReactFlow();

  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null);
  const [graphVersion, setGraphVersion] = useState(0);
  const [graphPayload, setGraphPayload] = useState<GraphPayload | null>(null);
  const [direction, setDirection] = useState<LayoutDirection>("TB");

  const [nodes, setNodes, onNodesChange] = useNodesState<SymbolFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [repoPathInput, setRepoPathInput] = useState("");
  const [indexing, setIndexing] = useState(false);
  const [loadingGraph, setLoadingGraph] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Analysis Overlays
  const [mode, setMode] = useState<AnalysisMode>("blast");
  const [blast, setBlast] = useState<BlastRadiusResponse | null>(null);
  const [blastMaxDepth, setBlastMaxDepth] = useState<number>(-1);

  const [diffBlast, setDiffBlast] = useState<DiffBlastResponse | null>(null);
  const [diffBaseRef, setDiffBaseRef] = useState<string>("HEAD");
  const [diffMaxDepth, setDiffMaxDepth] = useState<number>(-1);
  const [loadingDiff, setLoadingDiff] = useState(false);

  const [waveStep, setWaveStep] = useState<number | null>(null);
  const [isPlayingWave, setIsPlayingWave] = useState(false);

  const [cycles, setCycles] = useState<CycleReportResponse | null>(null);

  const [pathSourceId, setPathSourceId] = useState<number | null>(null);
  const [pathTargetId, setPathTargetId] = useState<number | null>(null);
  const [pathResult, setPathResult] = useState<ShortestPathResponse | null>(
    null,
  );

  // Day 3: Search, Hotspots Leaderboard & Source Code Drawer
  const [fileFilter, setFileFilter] = useState("");
  const [hotspotsOpen, setHotspotsOpen] = useState(false);
  const [hotspotsSortBy, setHotspotsSortBy] = useState<"risk" | "fan_in">(
    "risk",
  );
  const [hotspots, setHotspots] = useState<HotspotsResponse | null>(null);
  const [loadingHotspots, setLoadingHotspots] = useState(false);
  const [inspectedNodeId, setInspectedNodeId] = useState<number | null>(null);

  const [telemetry, setTelemetry] = useState<LatencyTelemetry | null>(null);

  const resetOverlays = useCallback(() => {
    setBlast(null);
    setDiffBlast(null);
    setWaveStep(null);
    setIsPlayingWave(false);
    setCycles(null);
    setPathSourceId(null);
    setPathTargetId(null);
    setPathResult(null);
    setFileFilter("");
    setHotspots(null);
    setInspectedNodeId(null);
    setTelemetry(null);
  }, []);

  const focusNode = useCallback(
    (nodeId: number) => {
      void fitView({
        nodes: [{ id: String(nodeId) }],
        duration: 450,
        padding: 1.4,
        maxZoom: 1.25,
      });
    },
    [fitView],
  );

  const focusFile = useCallback(
    (filePath: string) => {
      if (!graphPayload) return;
      if (!filePath) {
        void fitView({ duration: 400, padding: 0.2 });
        return;
      }
      const matching = graphPayload.nodes
        .filter((n) => n.file_path === filePath)
        .map((n) => ({ id: String(n.id) }));
      if (matching.length > 0) {
        void fitView({
          nodes: matching,
          duration: 450,
          padding: 0.35,
          maxZoom: 1.15,
        });
      }
    },
    [graphPayload, fitView],
  );

  const loadRepos = useCallback(async (preferredId?: number) => {
    try {
      setError(null);
      const list = await api.listRepos();
      setRepos(list);
      if (preferredId !== undefined) {
        setSelectedRepoId(preferredId);
      } else if (list.length > 0) {
        setSelectedRepoId((curr) =>
          curr !== null && list.some((r) => r.id === curr) ? curr : list[0].id,
        );
      } else {
        setSelectedRepoId(null);
        setGraphPayload(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Backend unreachable (${err.message}). Start Uvicorn on port 8000.`
          : "Failed to connect to CodeNexus API.",
      );
    }
  }, []);

  useEffect(() => {
    void loadRepos();
  }, [loadRepos]);

  useEffect(() => {
    resetOverlays();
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
        setError(err instanceof Error ? err.message : "Failed to load graph");
      })
      .finally(() => {
        if (!cancelled) setLoadingGraph(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRepoId, graphVersion, resetOverlays, setNodes, setEdges]);

  useEffect(() => {
    if (!graphPayload) return;
    const layouted = buildLayoutedGraph(graphPayload, direction);
    setNodes(layouted.nodes);
    setEdges(layouted.edges);
  }, [graphPayload, direction, setNodes, setEdges]);

  const runCyclesQuery = useCallback(async (repoId: number) => {
    try {
      setError(null);
      const report = await api.getCycles(repoId);
      setCycles(report);
      setTelemetry({ label: "Tarjan SCC", us: report.query_time_us });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to compute cycles");
    }
  }, []);

  const runDiffBlastQuery = useCallback(
    async (repoId: number, baseRef: string, maxDepth: number) => {
      try {
        setError(null);
        setLoadingDiff(true);
        setIsPlayingWave(false);
        setWaveStep(null);
        setDiffBaseRef(baseRef);
        setDiffMaxDepth(maxDepth);

        const res = await api.getDiffBlast(repoId, baseRef, maxDepth);
        setDiffBlast(res);
        setTelemetry({ label: "Multi-Source BFS", us: res.query_time_us });
      } catch (err) {
        setDiffBlast(null);
        setError(
          err instanceof Error ? err.message : "Failed to analyze git diff",
        );
      } finally {
        setLoadingDiff(false);
      }
    },
    [],
  );

  const runHotspotsQuery = useCallback(
    async (repoId: number, sortBy: "risk" | "fan_in") => {
      try {
        setError(null);
        setLoadingHotspots(true);
        const res = await api.getHotspots(repoId, 15, sortBy);
        setHotspots(res);
        setTelemetry({ label: "Hotspots", us: res.query_time_us });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load hotspots",
        );
      } finally {
        setLoadingHotspots(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (mode === "cycles" && selectedRepoId !== null && !cycles && !error) {
      void runCyclesQuery(selectedRepoId);
    }
  }, [mode, selectedRepoId, cycles, error, runCyclesQuery]);

  useEffect(() => {
    if (
      mode === "diff" &&
      selectedRepoId !== null &&
      !loadingGraph &&
      !diffBlast &&
      !loadingDiff &&
      !error
    ) {
      void runDiffBlastQuery(selectedRepoId, diffBaseRef, diffMaxDepth);
    }
  }, [
    mode,
    selectedRepoId,
    loadingGraph,
    diffBlast,
    loadingDiff,
    error,
    diffBaseRef,
    diffMaxDepth,
    runDiffBlastQuery,
  ]);

  useEffect(() => {
    if (
      hotspotsOpen &&
      selectedRepoId !== null &&
      !loadingGraph &&
      !hotspots &&
      !loadingHotspots
    ) {
      void runHotspotsQuery(selectedRepoId, hotspotsSortBy);
    }
  }, [
    hotspotsOpen,
    selectedRepoId,
    loadingGraph,
    hotspots,
    loadingHotspots,
    hotspotsSortBy,
    runHotspotsQuery,
  ]);

  const activeRippleAffected = useMemo(() => {
    if (mode === "blast" && blast) return blast.affected;
    if (mode === "diff" && diffBlast) return diffBlast.affected;
    return [];
  }, [mode, blast, diffBlast]);

  const maxObservedDepth = useMemo(
    () => activeRippleAffected.reduce((m, item) => Math.max(m, item.depth), 0),
    [activeRippleAffected],
  );

  useEffect(() => {
    if (!isPlayingWave || maxObservedDepth === 0) return;

    const timerId = window.setInterval(() => {
      setWaveStep((prev) => {
        const next = prev === null ? 1 : prev + 1;
        if (next > maxObservedDepth) {
          setIsPlayingWave(false);
          return null;
        }
        return next;
      });
    }, 550);

    return () => window.clearInterval(timerId);
  }, [isPlayingWave, maxObservedDepth]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (inspectedNodeId !== null) {
        setInspectedNodeId(null);
        return;
      }
      if (mode === "blast") {
        setBlast(null);
        setWaveStep(null);
        setIsPlayingWave(false);
      } else if (mode === "diff") {
        setWaveStep(null);
        setIsPlayingWave(false);
      } else if (mode === "path") {
        setPathSourceId(null);
        setPathTargetId(null);
        setPathResult(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, inspectedNodeId]);

  const runBlastQuery = useCallback(
    async (repoId: number, nodeId: number, depth: number) => {
      try {
        setError(null);
        setIsPlayingWave(false);
        setWaveStep(null);
        const res = await api.getBlastRadius(repoId, nodeId, depth);
        setBlast(res);
        setTelemetry({ label: "Reverse BFS", us: res.query_time_us });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to compute blast radius",
        );
      }
    },
    [],
  );

  const runPathQuery = useCallback(
    async (repoId: number, src: number, dst: number) => {
      try {
        setError(null);
        const res = await api.getShortestPath(repoId, src, dst);
        setPathResult(res);
        setTelemetry({ label: "Shortest Path", us: res.query_time_us });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to trace shortest path",
        );
      }
    },
    [],
  );

  const handleNodeClick: NodeMouseHandler<SymbolFlowNode> = useCallback(
    (_event, node) => {
      if (selectedRepoId === null) return;
      const nodeId = node.data.symbol.id;

      if (mode === "blast") {
        void runBlastQuery(selectedRepoId, nodeId, blastMaxDepth);
        return;
      }

      if (mode === "path") {
        if (pathSourceId === null || pathTargetId !== null) {
          setPathSourceId(nodeId);
          setPathTargetId(null);
          setPathResult(null);
        } else {
          setPathTargetId(nodeId);
          void runPathQuery(selectedRepoId, pathSourceId, nodeId);
        }
      }
    },
    [
      selectedRepoId,
      mode,
      blastMaxDepth,
      pathSourceId,
      pathTargetId,
      runBlastQuery,
      runPathQuery,
    ],
  );

  const handleNodeDoubleClick: NodeMouseHandler<SymbolFlowNode> = useCallback(
    (_event, node) => {
      const nodeId = node.data.symbol.id;
      setInspectedNodeId(nodeId);
      focusNode(nodeId);
    },
    [focusNode],
  );

  const handleBlastDepthChange = useCallback(
    (nextDepth: number) => {
      setBlastMaxDepth(nextDepth);
      if (selectedRepoId !== null && blast !== null) {
        void runBlastQuery(selectedRepoId, blast.target.id, nextDepth);
      }
    },
    [selectedRepoId, blast, runBlastQuery],
  );

  const handleTogglePlayWave = useCallback(() => {
    if (maxObservedDepth === 0) return;
    if (isPlayingWave) {
      setIsPlayingWave(false);
      setWaveStep(null);
    } else {
      setWaveStep(0);
      setIsPlayingWave(true);
    }
  }, [maxObservedDepth, isPlayingWave]);

  const handleSwapPath = useCallback(() => {
    if (
      selectedRepoId === null ||
      pathSourceId === null ||
      pathTargetId === null
    ) {
      return;
    }
    const nextSrc = pathTargetId;
    const nextDst = pathSourceId;
    setPathSourceId(nextSrc);
    setPathTargetId(nextDst);
    void runPathQuery(selectedRepoId, nextSrc, nextDst);
  }, [selectedRepoId, pathSourceId, pathTargetId, runPathQuery]);

  const handleSearchSelect = useCallback(
    (node: GraphNodeOut) => {
      setInspectedNodeId(node.id);
      focusNode(node.id);
    },
    [focusNode],
  );

  const handleFileFilterChange = useCallback(
    (nextFile: string) => {
      setFileFilter(nextFile);
      focusFile(nextFile);
    },
    [focusFile],
  );

  const handleHotspotSortChange = useCallback(
    (nextSort: "risk" | "fan_in") => {
      setHotspotsSortBy(nextSort);
      if (selectedRepoId !== null) {
        void runHotspotsQuery(selectedRepoId, nextSort);
      }
    },
    [selectedRepoId, runHotspotsQuery],
  );

  const handleSimulateNodeRipple = useCallback(
    (nodeId: number) => {
      if (selectedRepoId === null) return;
      setMode("blast");
      setInspectedNodeId(null);
      focusNode(nodeId);
      void runBlastQuery(selectedRepoId, nodeId, blastMaxDepth);
    },
    [selectedRepoId, blastMaxDepth, focusNode, runBlastQuery],
  );

  const handleHotspotSimulate = useCallback(
    (item: HotspotItem) => {
      handleSimulateNodeRipple(item.node.id);
    },
    [handleSimulateNodeRipple],
  );

  const handleHotspotInspect = useCallback(
    (item: HotspotItem) => {
      setInspectedNodeId(item.node.id);
      focusNode(item.node.id);
    },
    [focusNode],
  );

  const handleStartPathFromNode = useCallback(
    (nodeId: number) => {
      setMode("path");
      setPathSourceId(nodeId);
      setPathTargetId(null);
      setPathResult(null);
      setInspectedNodeId(null);
      focusNode(nodeId);
    },
    [focusNode],
  );

  async function handleIndexSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = repoPathInput.trim();
    if (!trimmed) return;

    setIndexing(true);
    setError(null);
    try {
      const summary = await api.indexRepo(trimmed);
      setRepoPathInput("");
      await loadRepos(summary.id);
      setGraphVersion((v) => v + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to index repository",
      );
    } finally {
      setIndexing(false);
    }
  }

  const { nodes: displayNodes, edges: displayEdges } = useMemo(
    () =>
      applyAnalysisOverlay(nodes, edges, {
        mode,
        blast,
        diffBlast,
        waveStep,
        cycles,
        pathSourceId,
        pathTargetId,
        pathResult,
        fileFilter,
      }),
    [
      nodes,
      edges,
      mode,
      blast,
      diffBlast,
      waveStep,
      cycles,
      pathSourceId,
      pathTargetId,
      pathResult,
      fileFilter,
    ],
  );

  const nodeLookup = useMemo(() => {
    const map = new Map<number, GraphNodeOut>();
    if (graphPayload) {
      for (const n of graphPayload.nodes) map.set(n.id, n);
    }
    return map;
  }, [graphPayload]);

  const inspectedNode =
    inspectedNodeId !== null ? (nodeLookup.get(inspectedNodeId) ?? null) : null;

  const switchMode = (nextMode: AnalysisMode) => {
    setMode(nextMode);
    setError(null);
    setIsPlayingWave(false);
    setWaveStep(null);
  };

  return (
    <div className="flex h-screen w-screen flex-col bg-[#060913] text-slate-100">
      <header className="z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-950/75 px-4 py-2.5 backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-3">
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

          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-slate-400" />
            <select
              value={selectedRepoId ?? ""}
              onChange={(e) =>
                setSelectedRepoId(
                  e.target.value ? Number(e.target.value) : null,
                )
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
              onClick={() => {
                void loadRepos();
                setGraphVersion((v) => v + 1);
              }}
              title="Refresh repositories & reload graph"
              className="rounded-lg border border-slate-700/80 bg-slate-900/80 p-1.5 text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="h-6 w-px bg-slate-800" />

          {/* C++20 Analysis Mode Switcher */}
          <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900/80 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => switchMode("blast")}
              className={[
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition",
                mode === "blast"
                  ? "bg-cyan-500/20 text-cyan-200 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.4)]"
                  : "text-slate-400 hover:text-slate-200",
              ].join(" ")}
            >
              <Radio className="h-3.5 w-3.5" />
              Ripple
            </button>
            <button
              type="button"
              onClick={() => switchMode("diff")}
              className={[
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition",
                mode === "diff"
                  ? "bg-amber-500/20 text-amber-200 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.45)]"
                  : "text-slate-400 hover:text-slate-200",
              ].join(" ")}
            >
              <GitPullRequest className="h-3.5 w-3.5" />
              Diff Impact
            </button>
            <button
              type="button"
              onClick={() => switchMode("cycles")}
              className={[
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition",
                mode === "cycles"
                  ? "bg-rose-500/20 text-rose-200 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.45)]"
                  : "text-slate-400 hover:text-slate-200",
              ].join(" ")}
            >
              <Repeat className="h-3.5 w-3.5" />
              Cycles
            </button>
            <button
              type="button"
              onClick={() => switchMode("path")}
              className={[
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition",
                mode === "path"
                  ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.45)]"
                  : "text-slate-400 hover:text-slate-200",
              ].join(" ")}
            >
              <Route className="h-3.5 w-3.5" />
              Trace Path
            </button>
          </div>

          <button
            type="button"
            disabled={selectedRepoId === null}
            onClick={() => setHotspotsOpen((prev) => !prev)}
            className={[
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40",
              hotspotsOpen
                ? "border-orange-400/55 bg-orange-500/20 text-orange-200 shadow-[0_0_14px_rgba(249,115,22,0.2)]"
                : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-orange-400/45 hover:text-orange-200",
            ].join(" ")}
          >
            <Flame className="h-3.5 w-3.5" />
            Hotspots
          </button>
        </div>

        <div className="flex items-center gap-2">
          <form
            onSubmit={handleIndexSubmit}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={repoPathInput}
              onChange={(e) => setRepoPathInput(e.target.value)}
              placeholder="C:\path\to\repository"
              className="w-52 rounded-lg border border-slate-700/80 bg-slate-900/85 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-cyan-400"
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
              {indexing ? "Indexing..." : "Index"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => setDirection((d) => (d === "TB" ? "LR" : "TB"))}
            title="Toggle graph orientation"
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-violet-400/50 hover:text-violet-300"
          >
            {direction === "TB" ? (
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

      {error && (
        <div className="border-b border-rose-500/30 bg-rose-950/50 px-4 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      <main className="relative flex-1 overflow-hidden">
        {loadingGraph && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-950/40 backdrop-blur-[2px]">
            <div className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-2.5 text-xs text-cyan-200">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading call graph...
            </div>
          </div>
        )}

        {/* Top-Left Telemetry + Fuzzy Search & File Filter */}
        {graphPayload && (
          <div className="pointer-events-none absolute left-4 top-3 z-20 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-3 rounded-lg border border-slate-800/90 bg-slate-900/80 px-3 py-1.5 font-mono text-[11px] text-slate-300 backdrop-blur-md">
                <span>{graphPayload.repo.files_parsed} files</span>
                <span className="text-slate-600">•</span>
                <span className="text-cyan-300">{nodes.length} symbols</span>
                <span className="text-slate-600">•</span>
                <span className="text-violet-300">
                  {edges.length} call edges
                </span>
              </div>

              {telemetry && (
                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-950/75 px-2.5 py-1.5 font-mono text-[11px] text-emerald-200 shadow-[0_0_16px_rgba(52,211,153,0.18)] backdrop-blur-md">
                  <Zap className="h-3.5 w-3.5 text-emerald-400" />
                  <span>C++20 CSR · {telemetry.label}:</span>
                  <span className="font-bold text-emerald-100">
                    {telemetry.us.toFixed(1)} µs
                  </span>
                </div>
              )}
            </div>

            <SearchBar
              nodes={graphPayload.nodes}
              fileFilter={fileFilter}
              onFileFilterChange={handleFileFilterChange}
              onSelectSymbol={handleSearchSelect}
            />
          </div>
        )}

        {/* Left Hotspots Leaderboard */}
        <HotspotsPanel
          open={hotspotsOpen}
          loading={loadingHotspots}
          data={hotspots}
          sortBy={hotspotsSortBy}
          onSortByChange={handleHotspotSortChange}
          onClose={() => setHotspotsOpen(false)}
          onSimulateRipple={handleHotspotSimulate}
          onInspectCode={handleHotspotInspect}
        />

        {/* Right Analysis HUD */}
        {graphPayload && (
          <AnalysisHud
            repoName={graphPayload.repo.name}
            mode={mode}
            blast={blast}
            blastMaxDepth={blastMaxDepth}
            waveStep={waveStep}
            isPlayingWave={isPlayingWave}
            onBlastMaxDepthChange={handleBlastDepthChange}
            onTogglePlayWave={handleTogglePlayWave}
            onClearBlast={() => {
              setBlast(null);
              setWaveStep(null);
              setIsPlayingWave(false);
            }}
            diffBlast={diffBlast}
            diffBaseRef={diffBaseRef}
            diffMaxDepth={diffMaxDepth}
            loadingDiff={loadingDiff}
            onDiffScan={(ref, depth) => {
              if (selectedRepoId !== null) {
                void runDiffBlastQuery(selectedRepoId, ref, depth);
              }
            }}
            cycles={cycles}
            pathSource={
              pathSourceId !== null
                ? (nodeLookup.get(pathSourceId) ?? null)
                : null
            }
            pathTarget={
              pathTargetId !== null
                ? (nodeLookup.get(pathTargetId) ?? null)
                : null
            }
            pathResult={pathResult}
            onSwapPath={handleSwapPath}
            onClearPath={() => {
              setPathSourceId(null);
              setPathTargetId(null);
              setPathResult(null);
            }}
          />
        )}

        {/* Right Slide-Over Source Code & Churn Inspector Drawer */}
        <CodeDrawer
          repoId={selectedRepoId}
          node={inspectedNode}
          edges={graphPayload?.edges ?? []}
          nodeLookup={nodeLookup}
          onClose={() => setInspectedNodeId(null)}
          onSelectNode={(id) => {
            setInspectedNodeId(id);
            focusNode(id);
          }}
          onFocusNode={focusNode}
          onSimulateRipple={handleSimulateNodeRipple}
          onStartPathTrace={handleStartPathFromNode}
        />

        {/* Subtle Interaction Hint */}
        {graphPayload && nodes.length > 0 && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-800/80 bg-slate-950/75 px-3 py-1 font-mono text-[10px] text-slate-400 backdrop-blur-md">
            Click node: analyze · Double-click: inspect code · Ctrl+K: search
          </div>
        )}

        {nodes.length === 0 && !loadingGraph ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium text-slate-300">
              No call graph loaded yet
            </p>
            <p className="max-w-md text-xs text-slate-500">
              Paste a local Python/C++ repository path in the top bar and click{" "}
              <span className="text-cyan-300">Index</span>, or select an already
              indexed repository.
            </p>
          </div>
        ) : (
          <ReactFlow
            nodes={displayNodes}
            edges={displayEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={handleNodeDoubleClick}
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
              nodeColor={(n) =>
                getMiniMapNodeColor(
                  (n.data as SymbolNodeData | undefined)?.overlay?.kind,
                )
              }
              maskColor="rgba(6, 9, 19, 0.72)"
            />
          </ReactFlow>
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <CodeNexusWorkspace />
    </ReactFlowProvider>
  );
}