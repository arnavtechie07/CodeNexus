import argparse
import json
import time
from dataclasses import asdict
from pathlib import Path

from ast_extractor import parse_file
from repo_scanner import scan_repository
from symbol_table import build_call_graph


def export_repository_graph(repo_path: str | Path, output_path: str | Path) -> dict:
    start = time.perf_counter()

    source_files = scan_repository(repo_path)
    parsed_files = [
        parse_file(sf.abs_path, sf.rel_path, sf.language)
        for sf in source_files
    ]
    graph = build_call_graph(parsed_files)

    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)

    payload = {
        "stats": {
            "repo_path": str(Path(repo_path).resolve()),
            "files_parsed": graph.files_parsed,
            "symbols_extracted": len(graph.nodes),
            "internal_edges": len(graph.edges),
            "external_calls_skipped": graph.external_calls_skipped,
            "parse_time_ms": elapsed_ms,
        },
        "nodes": [asdict(n) for n in graph.nodes],
        "edges": [asdict(e) for e in graph.edges],
    }

    out = Path(output_path)
    out.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Parse a Python/C++ repository and export its call graph to JSON."
    )
    parser.add_argument("repo_path", help="Path to the target repository")
    parser.add_argument(
        "--out",
        default="graph_dump.json",
        help="Output JSON file path (default: graph_dump.json)",
    )
    args = parser.parse_args()

    payload = export_repository_graph(args.repo_path, args.out)
    stats = payload["stats"]
    print(f"Exported call graph to {args.out}")
    print(f"  Files parsed:           {stats['files_parsed']}")
    print(f"  Symbols (V):            {stats['symbols_extracted']}")
    print(f"  Internal edges (E):     {stats['internal_edges']}")
    print(f"  External calls skipped: {stats['external_calls_skipped']}")
    print(f"  Elapsed time:           {stats['parse_time_ms']} ms")


if __name__ == "__main__":
    main()