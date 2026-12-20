import {
  ArrowLeftRight,
  CheckCircle2,
  Play,
  Radio,
  Repeat,
  Route,
  Square,
  X,
} from 'lucide-react';
import type {
  BlastRadiusResponse,
  CycleReportResponse,
  GraphNodeOut,
  ShortestPathResponse,
} from '../types/api';
import type { AnalysisMode } from '../utils/overlays';

interface AnalysisHudProps {
  mode: AnalysisMode;
  blast: BlastRadiusResponse | null;
  blastMaxDepth: number;
  waveStep: number | null;
  isPlayingWave: boolean;
  onBlastMaxDepthChange: (depth: number) => void;
  onTogglePlayWave: () => void;
  onClearBlast: () => void;

  cycles: CycleReportResponse | null;

  pathSource: GraphNodeOut | null;
  pathTarget: GraphNodeOut | null;
  pathResult: ShortestPathResponse | null;
  onSwapPath: () => void;
  onClearPath: () => void;
}

const DEPTH_OPTIONS: { label: string; value: number }[] = [
  { label: 'All', value: -1 },
  { label: '1', value: 1 },
  { label: '2', value: 2 },
  { label: '3', value: 3 },
  { label: '4', value: 4 },
  { label: '5', value: 5 },
];

export function AnalysisHud({
  mode,
  blast,
  blastMaxDepth,
  waveStep,
  isPlayingWave,
  onBlastMaxDepthChange,
  onTogglePlayWave,
  onClearBlast,
  cycles,
  pathSource,
  pathTarget,
  pathResult,
  onSwapPath,
  onClearPath,
}: AnalysisHudProps) {
  // 1. BLAST RADIUS / RIPPLE SIMULATOR HUD
  if (mode === 'blast') {
    if (!blast) {
      return (
        <div className="absolute right-4 top-3 z-10 w-80 rounded-xl border border-slate-700/70 bg-slate-950/80 p-3.5 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
            <Radio className="h-4 w-4" />
            Ripple Impact Simulator
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Click any function node on the canvas to simulate how modifying it
            ripples upstream through direct and transitive callers.
          </p>
        </div>
      );
    }

    const maxObservedDepth = blast.affected.reduce(
      (max, item) => Math.max(max, item.depth),
      0
    );
    const affectedFiles = new Set(blast.affected.map((a) => a.node.file_path))
      .size;
    const hop1 = blast.affected.filter((a) => a.depth === 1).length;
    const hop2 = blast.affected.filter((a) => a.depth === 2).length;
    const hop3Plus = blast.affected.filter((a) => a.depth >= 3).length;

    return (
      <div className="absolute right-4 top-3 z-10 w-80 rounded-xl border border-cyan-500/35 bg-slate-950/85 p-3.5 shadow-[0_12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              <Radio className="h-3.5 w-3.5" />
              Ripple Impact
            </div>
            <div
              className="mt-0.5 truncate font-mono text-sm font-bold text-slate-100"
              title={blast.target.qualified_name}
            >
              {blast.target.name}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearBlast}
            title="Clear selection (Esc)"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Impacted Symbols
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-rose-300">
              {blast.total_affected}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Files Hit
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-amber-300">
              {affectedFiles}
            </div>
          </div>
        </div>

        {/* Hop Breakdown Pills */}
        <div className="mt-2.5 flex items-center gap-1.5 font-mono text-[10px]">
          <span className="rounded border border-rose-400/35 bg-rose-500/15 px-1.5 py-0.5 text-rose-200">
            Hop 1: {hop1}
          </span>
          <span className="rounded border border-orange-400/35 bg-orange-500/15 px-1.5 py-0.5 text-orange-200">
            Hop 2: {hop2}
          </span>
          <span className="rounded border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
            Hop 3+: {hop3Plus}
          </span>
        </div>

        {/* Max Depth Filter */}
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Max Hop Depth</span>
            {waveStep !== null && (
              <span className="font-mono text-cyan-300">
                Wave {waveStep} / {maxObservedDepth}
              </span>
            )}
          </div>
          <div className="mt-1.5 grid grid-cols-6 gap-1">
            {DEPTH_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onBlastMaxDepthChange(opt.value)}
                className={[
                  'rounded-md border py-1 font-mono text-[11px] transition',
                  blastMaxDepth === opt.value
                    ? 'border-cyan-400 bg-cyan-500/25 font-semibold text-cyan-100'
                    : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Play Ripple Wave Button */}
        <button
          type="button"
          onClick={onTogglePlayWave}
          disabled={maxObservedDepth === 0}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-rose-500/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isPlayingWave ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop Ripple Wave
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" />
              {maxObservedDepth === 0
                ? 'No Upstream Callers'
                : 'Animate Ripple Wave'}
            </>
          )}
        </button>
      </div>
    );
  }

  // 2. CYCLES (TARJAN SCC) HUD
  if (mode === 'cycles') {
    const hasCircular = (cycles?.circular_dependency_count ?? 0) > 0;
    const hasSelf = (cycles?.self_recursive_count ?? 0) > 0;

    return (
      <div className="absolute right-4 top-3 z-10 w-80 rounded-xl border border-rose-500/35 bg-slate-950/85 p-3.5 shadow-2xl backdrop-blur-xl">
        <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
          <Repeat className="h-4 w-4" />
          Dependency Cycles (Tarjan SCC)
        </div>

        {!cycles ? (
          <p className="mt-2 text-xs text-slate-400">Scanning call graph...</p>
        ) : !hasCircular && !hasSelf ? (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>Acyclic graph — zero circular dependencies detected.</span>
          </div>
        ) : (
          <div className="mt-2.5 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Mutual Cycles
                </div>
                <div className="mt-0.5 font-mono text-base font-bold text-rose-300">
                  {cycles.circular_dependency_count}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Self-Recursive
                </div>
                <div className="mt-0.5 font-mono text-base font-bold text-violet-300">
                  {cycles.self_recursive_count}
                </div>
              </div>
            </div>

            {hasCircular && (
              <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                {cycles.circular_dependencies.map((group, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-rose-500/25 bg-rose-950/35 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="font-mono font-semibold text-rose-300">
                      Cycle #{idx + 1} ({group.size} symbols)
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-slate-300">
                      {group.nodes.map((n) => n.name).join(' ⇄ ')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {hasSelf && (
              <div className="rounded-lg border border-violet-500/25 bg-violet-950/35 px-2.5 py-1.5 text-[11px]">
                <div className="font-mono font-semibold text-violet-300">
                  Self-Recursive
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-slate-300">
                  {cycles.self_recursive_nodes.map((n) => n.name).join(', ')}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // 3. SHORTEST PATH TRACER HUD
  return (
    <div className="absolute right-4 top-3 z-10 w-80 rounded-xl border border-emerald-500/35 bg-slate-950/85 p-3.5 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
          <Route className="h-4 w-4" />
          Shortest Call-Path Tracer
        </div>
        {(pathSource || pathTarget) && (
          <button
            type="button"
            onClick={onClearPath}
            title="Reset path (Esc)"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-2.5 space-y-1.5 font-mono text-xs">
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5">
          <span className="text-[10px] uppercase text-cyan-300">Source</span>
          <span className="max-w-[180px] truncate text-slate-100">
            {pathSource ? pathSource.name : 'Click a node...'}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5">
          <span className="text-[10px] uppercase text-violet-300">Target</span>
          <span className="max-w-[180px] truncate text-slate-100">
            {pathTarget
              ? pathTarget.name
              : pathSource
                ? 'Click destination...'
                : '—'}
          </span>
        </div>
      </div>

      {pathSource && pathTarget && (
        <button
          type="button"
          onClick={onSwapPath}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 py-1 text-[11px] text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-200"
        >
          <ArrowLeftRight className="h-3 w-3" />
          Swap Source & Target
        </button>
      )}

      {pathResult && (
        <div className="mt-2.5">
          {pathResult.reachable ? (
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/40 p-2.5">
              <div className="font-mono text-[11px] font-semibold text-emerald-300">
                Reachable in {pathResult.hops}{' '}
                {pathResult.hops === 1 ? 'hop' : 'hops'}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-slate-200">
                {pathResult.path.map((n, idx) => (
                  <span key={n.id} className="flex items-center gap-1">
                    <span className="rounded bg-slate-900/90 px-1.5 py-0.5">
                      {n.name}
                    </span>
                    {idx < pathResult.path.length - 1 && (
                      <span className="text-emerald-400">→</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-500/35 bg-amber-950/40 px-2.5 py-2 text-xs text-amber-200">
              No directed call path exists from{' '}
              <span className="font-mono font-semibold">
                {pathResult.source.name}
              </span>{' '}
              to{' '}
              <span className="font-mono font-semibold">
                {pathResult.target.name}
              </span>
              .
            </div>
          )}
        </div>
      )}
    </div>
  );
}