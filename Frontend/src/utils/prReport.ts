import type { BlastRadiusResponse, DiffBlastResponse } from '../types/api';

export function formatBlastMarkdown(repoName: string, blast: BlastRadiusResponse): string {
  const affectedFiles = Array.from(
    new Set(blast.affected.map((a) => a.node.file_path))
  ).sort();
  const hop1 = blast.affected.filter((a) => a.depth === 1);
  const hop2 = blast.affected.filter((a) => a.depth === 2);
  const hop3Plus = blast.affected.filter((a) => a.depth >= 3);

  const lines = [
    `### CodeNexus Change Impact — \`${blast.target.name}\` (${repoName})`,
    '',
    `- **Modified Symbol:** \`${blast.target.qualified_name}\` (\`${blast.target.file_path}:${blast.target.start_line}\`)`,
    `- **Total Impacted Callers:** ${blast.total_affected} across ${affectedFiles.length} file(s)`,
    `- **Hop Breakdown:** Hop 1: ${hop1.length} | Hop 2: ${hop2.length} | Hop 3+: ${hop3Plus.length}`,
    `- **Engine Latency:** ${blast.query_time_us.toFixed(1)} µs (C++20 Reverse CSR BFS)`,
  ];

  if (hop1.length > 0) {
    lines.push('', '#### Direct Callers (Hop 1)');
    for (const item of hop1.slice(0, 15)) {
      lines.push(`- \`${item.node.qualified_name}\` — \`${item.node.file_path}:${item.node.start_line}\``);
    }
    if (hop1.length > 15) {
      lines.push(`- _...and ${hop1.length - 15} more direct callers_`);
    }
  }

  return lines.join('\n');
}

export function formatDiffBlastMarkdown(repoName: string, diff: DiffBlastResponse): string {
  const affectedFiles = Array.from(
    new Set(diff.affected.map((a) => a.node.file_path))
  ).sort();
  const hop1 = diff.affected.filter((a) => a.depth === 1);
  const hop2 = diff.affected.filter((a) => a.depth === 2);
  const hop3Plus = diff.affected.filter((a) => a.depth >= 3);

  const lines = [
    `### CodeNexus Git Diff Blast Radius (${repoName} vs \`${diff.base_ref}\`)`,
    '',
    `- **Changed Files:** ${diff.changed_files.length}`,
    `- **Modified Symbols:** ${diff.modified_symbols.length}`,
    `- **Total Impacted Callers:** ${diff.total_affected} across ${affectedFiles.length} file(s)`,
    `- **Hop Breakdown:** Hop 1: ${hop1.length} | Hop 2: ${hop2.length} | Hop 3+: ${hop3Plus.length}`,
    `- **Engine Latency:** ${diff.query_time_us.toFixed(1)} µs (C++20 Multi-Source Reverse BFS)`,
  ];

  if (diff.modified_symbols.length > 0) {
    lines.push('', '#### Modified Symbols');
    for (const sym of diff.modified_symbols.slice(0, 20)) {
      lines.push(`- \`${sym.qualified_name}\` — \`${sym.file_path}:${sym.start_line}\``);
    }
  }

  if (hop1.length > 0) {
    lines.push('', '#### Direct Callers at Risk (Hop 1)');
    for (const item of hop1.slice(0, 15)) {
      lines.push(`- \`${item.node.qualified_name}\` — \`${item.node.file_path}:${item.node.start_line}\``);
    }
    if (hop1.length > 15) {
      lines.push(`- _...and ${hop1.length - 15} more direct callers_`);
    }
  }

  return lines.join('\n');
}