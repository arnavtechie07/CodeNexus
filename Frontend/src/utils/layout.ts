import dagre from '@dagrejs/dagre';
import { MarkerType } from '@xyflow/react';
import type { Edge } from '@xyflow/react';
import type { GraphPayload } from '../types/api';
import type { LayoutDirection, SymbolFlowNode } from '../components/SymbolNode';

const NODE_WIDTH = 240;
const NODE_HEIGHT = 114;

export function buildLayoutedGraph(
  payload: GraphPayload,
  direction: LayoutDirection = 'TB'
): { nodes: SymbolFlowNode[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: direction,
    nodesep: 48,
    ranksep: 82,
    marginx: 32,
    marginy: 32,
  });

  for (const sym of payload.nodes) {
    g.setNode(String(sym.id), { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  // Collapse multiple call sites between the same (caller, callee) into one visual edge
  const edgeCounts = new Map<string, { caller: number; callee: number; count: number }>();
  for (const e of payload.edges) {
    const key = `${e.caller_id}->${e.callee_id}`;
    const existing = edgeCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      edgeCounts.set(key, { caller: e.caller_id, callee: e.callee_id, count: 1 });
    }
  }

  const edges: Edge[] = [];
  for (const [key, info] of edgeCounts.entries()) {
    const src = String(info.caller);
    const dst = String(info.callee);

    
    if (info.caller !== info.callee) {
      g.setEdge(src, dst);
    }

    edges.push({
      id: `e-${key}`,
      source: src,
      target: dst,
      type: info.caller === info.callee ? 'default' : 'smoothstep',
      label: info.count > 1 ? `×${info.count}` : undefined,
      labelStyle: { fill: '#94a3b8', fontSize: 10, fontFamily: 'monospace' },
      labelBgStyle: { fill: '#0f172a', fillOpacity: 0.85 },
      style: { stroke: '#475569', strokeWidth: 1.5 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: '#64748b',
      },
    });
  }

  dagre.layout(g);

  const nodes: SymbolFlowNode[] = payload.nodes.map((sym) => {
    const pos = g.node(String(sym.id));
    return {
      id: String(sym.id),
      type: 'symbol',
      position: {
        x: (pos?.x ?? 0) - NODE_WIDTH / 2,
        y: (pos?.y ?? 0) - NODE_HEIGHT / 2,
      },
      data: {
        symbol: sym,
        direction,
      },
    };
  });

  return { nodes, edges };
}