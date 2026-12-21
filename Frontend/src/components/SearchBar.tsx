import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { CornerDownLeft, FileCode2, Filter, Search, X } from "lucide-react";
import type { GraphNodeOut } from "../types/api";
import { searchSymbols } from "../utils/fuzzy";

interface SearchBarProps {
  nodes: GraphNodeOut[];
  fileFilter: string;
  onFileFilterChange: (filePath: string) => void;
  onSelectSymbol: (node: GraphNodeOut) => void;
}

export function SearchBar({
  nodes,
  fileFilter,
  onFileFilterChange,
  onSelectSymbol,
}: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const uniqueFiles = useMemo(() => {
    const set = new Set(nodes.map((n) => n.file_path));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [nodes]);

  const scopedNodes = useMemo(
    () => (fileFilter ? nodes.filter((n) => n.file_path === fileFilter) : nodes),
    [nodes, fileFilter],
  );

  const results = useMemo(
    () => searchSymbols(scopedNodes, query, 12),
    [scopedNodes, query],
  );

  useEffect(() => {
    setActiveIdx(0);
  }, [query, fileFilter]);

  // Global Ctrl+K / Cmd+K shortcut to focus symbol search
  useEffect(() => {
    function onGlobalKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  function commitSelection(node: GraphNodeOut) {
    onSelectSymbol(node);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  function handleKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((prev) =>
        results.length === 0 ? 0 : (prev + 1) % results.length,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((prev) =>
        results.length === 0
          ? 0
          : (prev - 1 + results.length) % results.length,
      );
    } else if (e.key === "Enter" && results[activeIdx]) {
      e.preventDefault();
      commitSelection(results[activeIdx].node);
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  }

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto relative flex flex-wrap items-center gap-2"
    >
      {/* Fuzzy Symbol Search Input */}
      <div className="relative w-72">
        <div className="flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-950/85 px-2.5 py-1.5 shadow-lg backdrop-blur-xl focus-within:border-cyan-400/70">
          <Search className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to symbol or file..."
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-slate-100 placeholder-slate-500 outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-slate-400 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              Ctrl K
            </kbd>
          )}
        </div>

        {/* Fuzzy Results Dropdown */}
        {open && query.trim().length > 0 && (
          <div className="absolute left-0 top-full z-30 mt-1.5 w-96 max-w-[90vw] overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/95 shadow-2xl backdrop-blur-xl">
            {results.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-400">
                No symbols matching{" "}
                <span className="font-mono text-slate-200">"{query}"</span>
                {fileFilter ? " in selected file." : "."}
              </div>
            ) : (
              <ul className="max-h-72 overflow-y-auto py-1">
                {results.map(({ node }, idx) => {
                  const active = idx === activeIdx;
                  return (
                    <li key={node.id}>
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => commitSelection(node)}
                        className={[
                          "flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition",
                          active
                            ? "bg-cyan-500/20 text-cyan-100"
                            : "text-slate-200 hover:bg-slate-900/80",
                        ].join(" ")}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono text-xs font-semibold">
                            {node.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 truncate font-mono text-[10px] text-slate-400">
                            <FileCode2 className="h-3 w-3 shrink-0 text-slate-500" />
                            <span className="truncate">
                              {node.file_path}:{node.start_line}
                            </span>
                          </div>
                        </div>
                        {active && (
                          <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* File Scope Filter */}
      <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950/85 px-2.5 py-1.5 shadow-lg backdrop-blur-xl">
        <Filter
          className={[
            "h-3.5 w-3.5 shrink-0",
            fileFilter ? "text-violet-300" : "text-slate-400",
          ].join(" ")}
        />
        <select
          value={fileFilter}
          onChange={(e) => onFileFilterChange(e.target.value)}
          className="max-w-[200px] bg-transparent font-mono text-xs text-slate-200 outline-none"
        >
          <option value="" className="bg-slate-950 text-slate-300">
            All files ({uniqueFiles.length})
          </option>
          {uniqueFiles.map((fp) => (
            <option key={fp} value={fp} className="bg-slate-950 text-slate-100">
              {fp}
            </option>
          ))}
        </select>
        {fileFilter && (
          <button
            type="button"
            onClick={() => onFileFilterChange("")}
            title="Clear file filter"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}