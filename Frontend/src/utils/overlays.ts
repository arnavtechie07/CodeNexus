import { MarkerType } from '@xyflow/react';
import type { Edge } from '@xyflow/react';
import type {
  NodeHighlightKind,
  NodeOverlay,
  SymbolFlowNode,
} from '../components/SymbolNode';
import type {
  BlastRadiusResponse,
  CycleReportResponse,
  DiffBlastResponse,
  ShortestPathResponse,
} from '../types/api';

export type AnalysisMode = 'blast' | 'diff' | 'cycles' | 'path';

export interface OverlayInputs {
  mode: AnalysisMode;
  blast: BlastRadiusResponse | null;
  diffBlast: DiffBlastResponse | null;
  waveStep: number | null;
  cycles: CycleReportResponse | null;
  pathSourceId: number | null;
  pathTargetId: number | null;
  pathResult: ShortestPathResponse | null;
  fileFilter?: string;
}

const DEFAULT_EDGE_COLOR = '#475569';
const DEFAULT_MARKER_COLOR = '#64748b';

function resetEdge(edge: Edge): Edge {
  return {
    ...edge,
    animated: false,
    zIndex: 0,
    style: { stroke: DEFAULT_EDGE_COLOR, strokeWidth: 1.5, opacity: 1 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: DEFAULT_MARKER_COLOR,
    },
  };
}

function dimEdge(edge: Edge): Edge {
  return {
    ...edge,
    animated: false,
    zIndex: 0,
    style: { stroke: '#334155', strokeWidth: 1.2, opacity: 0.14 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 14,
      height: 14,
      color: '#334155',
    },
  };
}

function highlightEdge(edge: Edge, color: string, width = 2.5): Edge {
  return {
    ...edge,
    animated: true,
    zIndex: 10,
    style: { stroke: color, strokeWidth: width, opacity: 1 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 18,
      height: 18,
      color,
    },
  };
}

function blastHopColor(depth: number): string {
  if (depth === 1) return '#fb7185';
  if (depth === 2) return '#fb923c';
  return '#fbbf24';
}

function blastHopKind(depth: number): NodeHighlightKind {
  if (depth === 1) return 'blast-1';
  if (depth === 2) return 'blast-2';
  return 'blast-3';
}

function applyRippleStyling(
  nodes: SymbolFlowNode[],
  edges: Edge[],
  seedIds: Set<number>,
  seedBadge: string,
  affected: { node: { id: number }; depth: number }[],
  waveStep: number | null
): { nodes: SymbolFlowNode[]; edges: Edge[] } {
  const visibleDepth = waveStep !== null ? waveStep : Number.POSITIVE_INFINITY;
  const depthMap = new Map<number, number>();

  for (const sid of seedIds) depthMap.set(sid, 0);
  for (const item of affected) depthMap.set(item.node.id, item.depth);

  const styledNodes = nodes.map((n) => {
    const id = n.data.symbol.id;
    const d = depthMap.get(id);
    let overlay: NodeOverlay;

    if (seedIds.has(id)) {
      overlay = { kind: 'blast-target', badge: seedBadge };
    } else if (d !== undefined && d <= visibleDepth) {
      overlay = { kind: blastHopKind(d), badge: `HOP ${d}` };
    } else {
      overlay = { kind: 'dimmed' };
    }

    return { ...n, data: { ...n.data, overlay } };
  });

  const styledEdges = edges.map((e) => {
    const callerId = Number(e.source);
    const calleeId = Number(e.target);
    const dCaller = depthMap.get(callerId);
    const dCallee = depthMap.get(calleeId);

    if (
      dCaller !== undefined &&
      dCallee !== undefined &&
      dCaller >= 1 &&
      dCaller <= visibleDepth &&
      dCallee < dCaller
    ) {
      return highlightEdge(e, blastHopColor(dCaller), 2.6);
    }
    return dimEdge(e);
  });

  return { nodes: styledNodes, edges: styledEdges };
}

export function applyAnalysisOverlay(
  nodes: SymbolFlowNode[],
  edges: Edge[],
  input: OverlayInputs
): { nodes: SymbolFlowNode[]; edges: Edge[] } {
  const {
    mode,
    blast,
    diffBlast,
    waveStep,
    cycles,
    pathSourceId,
    pathTargetId,
    pathResult,
    fileFilter,
  } = input;

  // 1. SINGLE-NODE BLAST RADIUS
  if (mode === 'blast' && blast) {
    return applyRippleStyling(
      nodes,
      edges,
      new Set([blast.target.id]),
      'MODIFIED',
      blast.affected,
      waveStep
    );
  }

  // 2. GIT DIFF MULTI-SOURCE BLAST RADIUS
  if (mode === 'diff' && diffBlast && diffBlast.modified_symbols.length > 0) {
    return applyRippleStyling(
      nodes,
      edges,
      new Set(diffBlast.modified_symbols.map((s) => s.id)),
      'DIFF',
      diffBlast.affected,
      waveStep
    );
  }

  // 3. CIRCULAR DEPENDENCIES (TARJAN SCC)
  if (mode === 'cycles' && cycles) {
    const hasAny =
      cycles.circular_dependency_count > 0 || cycles.self_recursive_count > 0;

    if (hasAny) {
      const nodeToScc = new Map<number, number>();
      cycles.circular_dependencies.forEach((group, idx) => {
        for (const node of group.nodes) {
          nodeToScc.set(node.id, idx + 1);
        }
      });
      const selfRecSet = new Set(cycles.self_recursive_nodes.map((n) => n.id));

      const styledNodes = nodes.map((n) => {
        const id = n.data.symbol.id;
        const sccNum = nodeToScc.get(id);
        let overlay: NodeOverlay;

        if (sccNum !== undefined) {
          overlay = { kind: 'cycle', badge: `CYCLE #${sccNum}` };
        } else if (selfRecSet.has(id)) {
          overlay = { kind: 'self-recursive', badge: 'SELF-REC' };
        } else {
          overlay = { kind: 'dimmed' };
        }

        return { ...n, data: { ...n.data, overlay } };
      });

      const styledEdges = edges.map((e) => {
        const callerId = Number(e.source);
        const calleeId = Number(e.target);

        if (callerId === calleeId && selfRecSet.has(callerId)) {
          return highlightEdge(e, '#a78bfa', 2.5);
        }

        const sccCaller = nodeToScc.get(callerId);
        const sccCallee = nodeToScc.get(calleeId);
        if (sccCaller !== undefined && sccCaller === sccCallee) {
          return highlightEdge(e, '#f43f5e', 2.6);
        }

        return dimEdge(e);
      });

      return { nodes: styledNodes, edges: styledEdges };
    }
  }

  // 4. SHORTEST CALL-PATH TRACER
  if (mode === 'path' && (pathSourceId !== null || pathResult !== null)) {
    const stepByNode = new Map<number, number>();
    const pathEdgeKeys = new Set<string>();

    if (pathResult?.reachable) {
      pathResult.path.forEach((node, idx) => {
        stepByNode.set(node.id, idx);
        if (idx < pathResult.path.length - 1) {
          pathEdgeKeys.add(`${node.id}->${pathResult.path[idx + 1].id}`);
        }
      });
    }

    const waitingForTarget = pathSourceId !== null && pathTargetId === null;

    const styledNodes = nodes.map((n) => {
      const id = n.data.symbol.id;
      let overlay: NodeOverlay;

      if (id === pathSourceId) {
        overlay = { kind: 'path-source', badge: 'SOURCE' };
      } else if (id === pathTargetId) {
        overlay = { kind: 'path-target', badge: 'TARGET' };
      } else if (stepByNode.has(id)) {
        overlay = { kind: 'path-step', badge: `STEP ${stepByNode.get(id)}` };
      } else {
        overlay = { kind: waitingForTarget ? 'normal' : 'dimmed' };
      }

      return { ...n, data: { ...n.data, overlay } };
    });

    const styledEdges = edges.map((e) => {
      if (waitingForTarget) return resetEdge(e);
      const key = `${e.source}->${e.target}`;
      if (pathEdgeKeys.has(key)) {
        return highlightEdge(e, '#34d399', 3);
      }
      return dimEdge(e);
    });

    return { nodes: styledNodes, edges: styledEdges };
  }

  // 5. FILE SCOPE FILTER
  if (fileFilter) {
    const matchingIds = new Set(
      nodes
        .filter((n) => n.data.symbol.file_path === fileFilter)
        .map((n) => n.data.symbol.id)
    );

    return {
      nodes: nodes.map((n) => ({
        ...n,
        data: {
          ...n.data,
          overlay: matchingIds.has(n.data.symbol.id)
            ? { kind: 'normal' }
            : { kind: 'dimmed' },
        },
      })),
      edges: edges.map((e) => {
        const srcHit = matchingIds.has(Number(e.source));
        const dstHit = matchingIds.has(Number(e.target));
        return srcHit || dstHit ? resetEdge(e) : dimEdge(e);
      }),
    };
  }

  return {
    nodes: nodes.map((n) => ({
      ...n,
      data: { ...n.data, overlay: { kind: 'normal' } },
    })),
    edges: edges.map(resetEdge),
  };
}

export function getMiniMapNodeColor(kind?: NodeHighlightKind): string {
  switch (kind) {
    case 'blast-target':
    case 'path-source':
      return '#22d3ee';
    case 'blast-1':
    case 'cycle':
      return '#f43f5e';
    case 'blast-2':
      return '#fb923c';
    case 'blast-3':
      return '#fbbf24';
    case 'path-step':
      return '#34d399';
    case 'path-target':
    case 'self-recursive':
      return '#a78bfa';
    case 'dimmed':
      return '#1e293b';
    default:
      return '#38bdf8';
  }
}