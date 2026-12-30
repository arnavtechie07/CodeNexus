import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import type { GraphNodeOut } from '../types/api';

export type LayoutDirection = 'TB' | 'LR';

export type NodeHighlightKind =
  | 'normal'
  | 'dimmed'
  | 'blast-target'
  | 'blast-1'
  | 'blast-2'
  | 'blast-3'
  | 'cycle'
  | 'self-recursive'
  | 'path-source'
  | 'path-target'
  | 'path-step';

export type NodeOverlay = {
  kind: NodeHighlightKind;
  badge?: string;
};

export type SymbolNodeData = {
  symbol: GraphNodeOut;
  direction: LayoutDirection;
  overlay?: NodeOverlay;
};

export type SymbolFlowNode = Node<SymbolNodeData, 'symbol'>;

const KIND_STYLES: Record<string, string> = {
  function: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
  method: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  class: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
};

const OVERLAY_CARD_STYLES: Record<NodeHighlightKind, string> = {
  normal: 'border-slate-700/70 bg-slate-900/80 hover:border-cyan-400/50',
  dimmed: 'border-slate-800/60 bg-slate-950/60 opacity-20 saturate-50',
  'blast-target':
    'border-cyan-400 bg-cyan-950/70 ring-2 ring-cyan-400/40 shadow-[0_0_28px_rgba(34,211,238,0.38)]',
  'blast-1':
    'border-rose-400 bg-rose-950/65 ring-2 ring-rose-500/35 shadow-[0_0_24px_rgba(244,63,94,0.35)]',
  'blast-2':
    'border-yellow-400 bg-yellow-950/60 ring-2 ring-yellow-400/35 shadow-[0_0_22px_rgba(250,204,21,0.3)]',
  'blast-3':
    'border-violet-400 bg-violet-950/60 ring-2 ring-violet-400/35 shadow-[0_0_20px_rgba(167,139,250,0.3)]',
  cycle:
    'border-rose-500 bg-rose-950/70 ring-2 ring-rose-500/35 shadow-[0_0_24px_rgba(244,63,94,0.35)]',
  'self-recursive':
    'border-violet-400 bg-violet-950/65 ring-2 ring-violet-400/30 shadow-[0_0_20px_rgba(167,139,250,0.3)]',
  'path-source':
    'border-cyan-400 bg-cyan-950/70 ring-2 ring-cyan-400/40 shadow-[0_0_24px_rgba(34,211,238,0.35)]',
  'path-step':
    'border-emerald-400 bg-emerald-950/65 ring-2 ring-emerald-400/30 shadow-[0_0_22px_rgba(52,211,153,0.3)]',
  'path-target':
    'border-violet-400 bg-violet-950/70 ring-2 ring-violet-400/40 shadow-[0_0_26px_rgba(167,139,250,0.38)]',
};

const OVERLAY_BADGE_STYLES: Record<NodeHighlightKind, string> = {
  normal: '',
  dimmed: '',
  'blast-target': 'bg-cyan-400/20 text-cyan-200 border-cyan-400/50',
  'blast-1': 'bg-rose-500/25 text-rose-200 border-rose-400/50',
  'blast-2': 'bg-yellow-400/25 text-yellow-200 border-yellow-400/50',
  'blast-3': 'bg-violet-500/25 text-violet-200 border-violet-400/50',
  cycle: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
  'self-recursive': 'bg-violet-500/25 text-violet-200 border-violet-400/50',
  'path-source': 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50',
  'path-step': 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50',
  'path-target': 'bg-violet-500/25 text-violet-200 border-violet-400/50',
};

export function SymbolNode({ data, selected }: NodeProps<SymbolFlowNode>) {
  const { symbol, direction, overlay } = data;
  const highlightKind: NodeHighlightKind = overlay?.kind ?? 'normal';
  const kindClass =
    KIND_STYLES[symbol.kind.toLowerCase()] ??
    'bg-slate-500/20 text-slate-300 border-slate-400/30';

  const targetPos = direction === 'LR' ? Position.Left : Position.Top;
  const sourcePos = direction === 'LR' ? Position.Right : Position.Bottom;
  const shortFile = symbol.file_path.split('/').slice(-2).join('/');

  const cardClass =
    highlightKind === 'normal' && selected
      ? 'border-cyan-400 bg-slate-900/85 ring-2 ring-cyan-400/30 shadow-[0_0_24px_rgba(34,211,238,0.28)]'
      : OVERLAY_CARD_STYLES[highlightKind];

  return (
    <div
      className={[
        'w-[240px] cursor-pointer rounded-xl border px-3.5 py-2.5 backdrop-blur-md transition-all duration-200',
        'shadow-[0_8px_24px_rgba(0,0,0,0.45)]',
        cardClass,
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

        {overlay?.badge ? (
          <span
            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide ${OVERLAY_BADGE_STYLES[highlightKind]}`}
          >
            {overlay.badge}
          </span>
        ) : (
          <span className="font-mono text-[10px] text-slate-400">
            L{symbol.start_line}–{symbol.end_line}
          </span>
        )}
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

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-800/90 pt-2 font-mono text-[10px]">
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