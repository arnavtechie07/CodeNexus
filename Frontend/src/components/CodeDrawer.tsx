import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock,
  Code2,
  Copy,
  Crosshair,
  FileCode2,
  GitCommitHorizontal,
  Loader2,
  Radio,
  Route,
  X,
} from "lucide-react";
import { api } from "../api/client";
import type {
  CodeSnippetResponse,
  GraphEdgeOut,
  GraphNodeOut,
} from "../types/api";

interface CodeDrawerProps {
  repoId: number | null;
  node: GraphNodeOut | null;
  edges: GraphEdgeOut[];
  nodeLookup: Map<number, GraphNodeOut>;
  onClose: () => void;
  onSelectNode: (nodeId: number) => void;
  onFocusNode: (nodeId: number) => void;
  onSimulateRipple: (nodeId: number) => void;
  onStartPathTrace: (nodeId: number) => void;
}

interface AdjacentSymbol {
  node: GraphNodeOut;
  callLines: number[];
}

function formatLastModified(raw: string): string {
  if (!raw) return "Unknown";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function CodeDrawer({
  repoId,
  node,
  edges,
  nodeLookup,
  onClose,
  onSelectNode,
  onFocusNode,
  onSimulateRipple,
  onStartPathTrace,
}: CodeDrawerProps) {
  const [snippet, setSnippet] = useState<CodeSnippetResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [snippetError, setSnippetError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (repoId === null || !node) {
      setSnippet(null);
      setSnippetError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setSnippetError(null);

    api
      .getSnippet(repoId, node.id, 4)
      .then((res) => {
        if (!cancelled) setSnippet(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSnippet(null);
          setSnippetError(
            err instanceof Error ? err.message : "Failed to load source code",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [repoId, node]);

  const { callers, callees } = useMemo(() => {
    if (!node) return { callers: [] as AdjacentSymbol[], callees: [] as AdjacentSymbol[] };

    const callerMap = new Map<number, AdjacentSymbol>();
    const calleeMap = new Map<number, AdjacentSymbol>();

    for (const edge of edges) {
      if (edge.callee_id === node.id) {
        const caller = nodeLookup.get(edge.caller_id);
        if (caller) {
          const entry = callerMap.get(caller.id);
          if (entry) {
            entry.callLines.push(edge.call_line);
          } else {
            callerMap.set(caller.id, { node: caller, callLines: [edge.call_line] });
          }
        }
      }
      if (edge.caller_id === node.id) {
        const callee = nodeLookup.get(edge.callee_id);
        if (callee) {
          const entry = calleeMap.get(callee.id);
          if (entry) {
            entry.callLines.push(edge.call_line);
          } else {
            calleeMap.set(callee.id, { node: callee, callLines: [edge.call_line] });
          }
        }
      }
    }

    const sortByName = (a: AdjacentSymbol, b: AdjacentSymbol) =>
      a.node.name.localeCompare(b.node.name);

    return {
      callers: Array.from(callerMap.values()).sort(sortByName),
      callees: Array.from(calleeMap.values()).sort(sortByName),
    };
  }, [node, edges, nodeLookup]);

  const codeLines = useMemo(() => {
    if (!snippet) return [];
    return snippet.code.replace(/\r\n/g, "\n").split("\n");
  }, [snippet]);

  if (!node) return null;

  async function handleCopyCode() {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <aside className="absolute inset-y-0 right-0 z-30 flex w-[460px] max-w-[95vw] flex-col border-l border-slate-700/80 bg-slate-950/95 shadow-[-16px_0_48px_rgba(0,0,0,0.7)] backdrop-blur-2xl">
      {/* Drawer Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-800/90 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-cyan-200">
              {node.kind}
            </span>
            <h2
              className="truncate font-mono text-sm font-bold text-slate-100"
              title={node.qualified_name}
            >
              {node.name}
            </h2>
          </div>
          <div
            className="mt-1 flex items-center gap-1.5 truncate font-mono text-[11px] text-slate-400"
            title={`${node.file_path}:${node.start_line}-${node.end_line}`}
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="truncate">{node.file_path}</span>
            <span className="shrink-0 text-cyan-300/80">
              L{node.start_line}–{node.end_line}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close Inspector (Esc)"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-3 gap-2 border-b border-slate-800/80 bg-slate-900/50 px-4 py-2.5">
        <button
          type="button"
          onClick={() => onSimulateRipple(node.id)}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25"
        >
          <Radio className="h-3.5 w-3.5" />
          Ripple
        </button>
        <button
          type="button"
          onClick={() => onStartPathTrace(node.id)}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25"
        >
          <Route className="h-3.5 w-3.5" />
          Trace From
        </button>
        <button
          type="button"
          onClick={() => onFocusNode(node.id)}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-violet-400/50 hover:text-violet-200"
        >
          <Crosshair className="h-3.5 w-3.5" />
          Focus
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Coupling & Git Churn Metrics */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-slate-800 bg-slate-900/75 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Coupling (In / Out)
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-sm font-bold">
              <span className="text-cyan-300">{node.in_degree} in</span>
              <span className="text-slate-600">/</span>
              <span className="text-violet-300">{node.out_degree} out</span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/75 px-3 py-2">
            <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
              <GitCommitHorizontal className="h-3 w-3 text-amber-400" />
              Git Churn
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-xs font-semibold">
              <span className="text-amber-300">{node.commit_count} commits</span>
              <span className="text-emerald-400">+{node.lines_added}</span>
              <span className="text-rose-400">-{node.lines_deleted}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-1.5 font-mono text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            Last file commit
          </span>
          <span className="text-slate-200">
            {formatLastModified(node.last_modified)}
          </span>
        </div>

        {/* Source Code Snippet */}
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#070b16]">
          <div className="flex items-center justify-between border-b border-slate-800/90 bg-slate-900/80 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <Code2 className="h-3.5 w-3.5 text-cyan-400" />
              Source Code
            </div>
            {snippet && (
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-200"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
              Loading source lines...
            </div>
          ) : snippetError ? (
            <div className="p-3 text-xs text-rose-300">{snippetError}</div>
          ) : snippet ? (
            <div className="max-h-80 overflow-auto py-2 font-mono text-[11px] leading-5">
              {codeLines.map((lineText, idx) => {
                const lineNum = snippet.snippet_start_line + idx;
                const isInSymbol =
                  lineNum >= node.start_line && lineNum <= node.end_line;
                return (
                  <div
                    key={lineNum}
                    className={[
                      "flex px-3",
                      isInSymbol
                        ? "border-l-2 border-cyan-400/70 bg-cyan-500/[0.06] text-slate-100"
                        : "border-l-2 border-transparent text-slate-500",
                    ].join(" ")}
                  >
                    <span className="mr-3 w-9 shrink-0 select-none text-right text-slate-600">
                      {lineNum}
                    </span>
                    <pre className="whitespace-pre">{lineText || " "}</pre>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Direct Callers & Callees */}
        <div className="grid grid-cols-1 gap-3">
          {/* Upstream Callers */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-3">
            <div className="flex items-center justify-between text-[11px] font-semibold text-rose-300">
              <span className="flex items-center gap-1.5">
                <ArrowDownLeft className="h-3.5 w-3.5" />
                Direct Callers ({callers.length})
              </span>
              <span className="font-mono text-[10px] font-normal text-slate-500">
                Upstream
              </span>
            </div>

            {callers.length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-500">
                No indexed callers (entry point or unused).
              </p>
            ) : (
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                {callers.map(({ node: caller, callLines }) => (
                  <li key={caller.id}>
                    <button
                      type="button"
                      onClick={() => onSelectNode(caller.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-md border border-transparent bg-slate-950/60 px-2.5 py-1.5 text-left font-mono text-[11px] text-slate-200 transition hover:border-rose-400/40 hover:bg-rose-950/25"
                    >
                      <span className="truncate">{caller.name}</span>
                      <span className="shrink-0 text-[10px] text-slate-500">
                        {caller.file_path.split("/").slice(-1)[0]}:L{callLines[0]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Downstream Callees */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-3">
            <div className="flex items-center justify-between text-[11px] font-semibold text-violet-300">
              <span className="flex items-center gap-1.5">
                <ArrowUpRight className="h-3.5 w-3.5" />
                Direct Callees ({callees.length})
              </span>
              <span className="font-mono text-[10px] font-normal text-slate-500">
                Downstream
              </span>
            </div>

            {callees.length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-500">
                No indexed internal calls (leaf symbol).
              </p>
            ) : (
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                {callees.map(({ node: callee, callLines }) => (
                  <li key={callee.id}>
                    <button
                      type="button"
                      onClick={() => onSelectNode(callee.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-md border border-transparent bg-slate-950/60 px-2.5 py-1.5 text-left font-mono text-[11px] text-slate-200 transition hover:border-violet-400/40 hover:bg-violet-950/25"
                    >
                      <span className="truncate">{callee.name}</span>
                      <span className="shrink-0 text-[10px] text-slate-500">
                        L{callLines[0]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}