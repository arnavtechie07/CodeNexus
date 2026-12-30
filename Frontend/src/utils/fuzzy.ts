import type { GraphNodeOut } from "../types/api";

export interface SearchMatch {
  node: GraphNodeOut;
  score: number;
}

export function fuzzyScore(rawQuery: string, rawTarget: string): number {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return 0;

  const target = rawTarget.toLowerCase();
  if (target === query) return 1000;
  if (target.startsWith(query)) return 750 - (target.length - query.length);

  const subIdx = target.indexOf(query);
  if (subIdx !== -1) {
    
    const boundary =
      subIdx === 0 || /[./_:-]/.test(target[subIdx - 1]) ? 120 : 0;
    return 450 + boundary - subIdx * 2 - (target.length - query.length) * 0.25;
  }

  // Ordered subsequence match
  let qIdx = 0;
  let score = 0;
  let streak = 0;

  for (let tIdx = 0; tIdx < target.length && qIdx < query.length; tIdx++) {
    if (target[tIdx] === query[qIdx]) {
      streak += 1;
      const boundary =
        tIdx === 0 || /[./_:-]/.test(target[tIdx - 1]) ? 12 : 0;
      score += 10 + streak * 4 + boundary;
      qIdx += 1;
    } else {
      streak = 0;
    }
  }

  return qIdx === query.length ? score - target.length * 0.1 : -1;
}

export function searchSymbols(
  nodes: GraphNodeOut[],
  query: string,
  limit = 12,
): SearchMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const matches: SearchMatch[] = [];

  for (const node of nodes) {
    const nameScore = fuzzyScore(trimmed, node.name) * 1.5;
    const qualScore = fuzzyScore(trimmed, node.qualified_name) * 1.15;
    const fileScore = fuzzyScore(trimmed, node.file_path) * 0.85;
    const best = Math.max(nameScore, qualScore, fileScore);

    if (best > 0) {
      matches.push({ node, score: best });
    }
  }

  matches.sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name));
  return matches.slice(0, limit);
}