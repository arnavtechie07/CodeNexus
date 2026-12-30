import {
  Code2,
  Flame,
  GitCommitHorizontal,
  Loader2,
  Radio,
  X,
} from "lucide-react";
import type { HotspotItem, HotspotsResponse } from "../types/api";

interface HotspotsPanelProps {
  open: boolean;
  loading: boolean;
  data: HotspotsResponse | null;
  sortBy: "risk" | "fan_in";
  onSortByChange: (sortBy: "risk" | "fan_in") => void;
  onClose: () => void;
  onSimulateRipple: (item: HotspotItem) => void;
  onInspectCode: (item: HotspotItem) => void;
}

function riskBadgeClass(score: number): string {
  if (score >= 15) {
    return "border-rose-400/50 bg-rose-500/20 text-rose-200";
  }
  if (score >= 5) {
    return "border-amber-400/50 bg-amber-500/20 text-amber-200";
  }
  return "border-cyan-400/40 bg-cyan-500/15 text-cyan-200";
}

export function HotspotsPanel({
  open,
  loading,
  data,
  sortBy,
  onSortByChange,
  onClose,
  onSimulateRipple,
  onInspectCode,
}: HotspotsPanelProps) {
  if (!open) return null;

  const items = data?.hotspots ?? [];

  return (
    <aside className="absolute bottom-4 left-4 top-28 z-20 flex w-80 flex-col overflow-hidden rounded-xl border border-orange-500/35 bg-slate-950/90 shadow-[0_16px_48px_rgba(0,0,0,0.65)] backdrop-blur-xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800/90 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Flame className="h-4 w-4 text-orange-400" />
          <span className="text-xs font-semibold tracking-wide text-orange-200">
            Hotspots Leaderboard
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close Hotspots"
          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sort Switcher */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 bg-slate-900/50 px-3.5 py-2">
        <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
          Rank By
        </span>
        <div className="flex items-center rounded-md border border-slate-800 bg-slate-950/80 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => onSortByChange("risk")}
            className={[
              "rounded px-2 py-0.5 font-medium transition",
              sortBy === "risk"
                ? "bg-orange-500/25 text-orange-200"
                : "text-slate-400 hover:text-slate-200",
            ].join(" ")}
          >
            Risk Score
          </button>
          <button
            type="button"
            onClick={() => onSortByChange("fan_in")}
            className={[
              "rounded px-2 py-0.5 font-medium transition",
              sortBy === "fan_in"
                ? "bg-cyan-500/25 text-cyan-200"
                : "text-slate-400 hover:text-slate-200",
            ].join(" ")}
          >
            Fan-In
          </button>
        </div>
      </div>

      {/* Leaderboard List */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-orange-400" />
            Computing C++20 hotspots...
          </div>
        ) : items.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No hotspot metrics available for this repository.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item, idx) => (
              <div
                key={item.node.id}
                onClick={() => onSimulateRipple(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSimulateRipple(item);
                  }
                }}
                className="group cursor-pointer rounded-lg border border-slate-800/90 bg-slate-900/70 p-2.5 transition hover:border-orange-400/50 hover:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-bold text-slate-500">
                        #{idx + 1}
                      </span>
                      <span
                        className="truncate font-mono text-xs font-semibold text-slate-100 group-hover:text-orange-200"
                        title={item.node.qualified_name}
                      >
                        {item.node.name}
                      </span>
                    </div>
                    <div
                      className="mt-0.5 truncate font-mono text-[10px] text-slate-400"
                      title={item.node.file_path}
                    >
                      {item.node.file_path}:{item.node.start_line}
                    </div>
                  </div>

                  <span
                    title="Combined Coupling × Git Churn Risk Score"
                    className={[
                      "shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold",
                      riskBadgeClass(item.risk_score),
                    ].join(" ")}
                  >
                    {item.risk_score.toFixed(1)}
                  </span>
                </div>

                {/* Degree & Churn Telemetry */}
                <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[10px]">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-200">
                      in {item.in_degree}
                    </span>
                    <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-200">
                      out {item.out_degree}
                    </span>
                    <span
                      className="flex items-center gap-0.5 text-amber-300"
                      title={`${item.commit_count} commits (+${item.lines_added} / -${item.lines_deleted})`}
                    >
                      <GitCommitHorizontal className="h-3 w-3" />
                      {item.commit_count}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSimulateRipple(item);
                      }}
                      title="Fly to node & simulate Ripple"
                      className="rounded border border-slate-700/80 bg-slate-950/70 p-1 text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-300"
                    >
                      <Radio className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectCode(item);
                      }}
                      title="Inspect source code & churn"
                      className="rounded border border-slate-700/80 bg-slate-950/70 p-1 text-slate-300 transition hover:border-violet-400/60 hover:text-violet-300"
                    >
                      <Code2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Hint */}
      <div className="border-t border-slate-800/80 bg-slate-950/80 px-3.5 py-2 text-[10px] text-slate-500">
        Click any hotspot to pan & fire Ripple; click{" "}
        <span className="text-violet-300">&lt;/&gt;</span> to inspect code.
      </div>
    </aside>
  );
}