import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import type { GraphNodeOut } from '../types/api';

export type LayoutDirection = 'TB' | 'LR';

export type SymbolNodeData = {
  symbol: GraphNodeOut;
  direction: LayoutDirection;
};

export type SymbolFlowNode = Node<SymbolNodeData, 'symbol'>;

const KIND_STYLES: Record<string, string> = {
  function: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
  method: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  class: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
};

export function SymbolNode({ data, selected }: NodeProps<SymbolFlowNode>) {
  const { symbol, direction } = data;
  const kindClass =
    KIND_STYLES[symbol.kind.toLowerCase()] ??
    'bg-slate-500/20 text-slate-300 border-slate-400/30';

  const targetPos = direction === 'LR' ? Position.Left : Position.Top;
  const sourcePos = direction === 'LR' ? Position.Right : Position.Bottom;

  const shortFile = symbol.file_path.split('/').slice(-2).join('/');

  return (
    <div
      className={[
        'w-[240px] rounded-xl border px-3.5 py-2.5 backdrop-blur-md transition-all duration-150',
        'bg-slate-900/80 shadow-[0_8px_24px_rgba(0,0,0,0.45)]',
        selected
          ? 'border-cyan-400 ring-2 ring-cyan-400/35 shadow-[0_0_24px_rgba(34,211,238,0.3)]'
          : 'border-slate-700/70 hover:border-cyan-400/50',
      ].join(' ')}
    >
      <Handle
        type="target"
        position={targetPos}
        className="!h-2 !w-2 !border-slate-900 !bg-cyan-400"
      />

      <div className="flex items-center justify-between gap-2">
        <span
          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${kindClass}`}
        >
          {symbol.kind}
        </span>
        <span className="text-[10px] font-mono text-slate-400">
          L{symbol.start_line}–{symbol.end_line}
        </span>
      </div>

      <div
        className="mt-1.5 truncate font-mono text-sm font-semibold text-slate-100"
        title={symbol.qualified_name}
      >
        {symbol.name}
      </div>

      <div
        className="mt-0.5 truncate text-[11px] text-slate-400"
        title={symbol.file_path}
      >
        {shortFile}
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-800/90 pt-2 text-[10px] font-mono">
        <span
          className="rounded bg-slate-800/90 px-1.5 py-0.5 text-cyan-300"
          title="Fan-in (callers)"
        >
          in {symbol.in_degree}
        </span>
        <span
          className="rounded bg-slate-800/90 px-1.5 py-0.5 text-violet-300"
          title="Fan-out (callees)"
        >
          out {symbol.out_degree}
        </span>
        {symbol.commit_count > 0 && (
          <span
            className="ml-auto rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300"
            title="Git commits touching this file"
          >
            {symbol.commit_count}c
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={sourcePos}
        className="!h-2 !w-2 !border-slate-900 !bg-violet-400"
      />
    </div>
  );
}