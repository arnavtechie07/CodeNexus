import argparse
import json
import sys
from pathlib import Path


try:
    from Backend import codenexus_engine as ce
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import codenexus_engine as ce # type: ignore


class CodeGraphService:
    def __init__(self, dump_path: str | Path) -> None:
        raw = json.loads(Path(dump_path).read_text(encoding="utf-8"))
        self.stats: dict = raw["stats"]
        self.nodes: list[dict] = raw["nodes"]
        self.edges: list[dict] = raw["edges"]

        self.engine = ce.GraphEngine()
        edge_pairs = [(e["caller_id"], e["callee_id"]) for e in self.edges]
        self.engine.build(len(self.nodes), edge_pairs)

    def format_node(self, node_id: int) -> str:
        n = self.nodes[node_id]
        return f"{n['qualified_name']} [{n['file_path']}:L{n['start_line']}]"

    def find_symbol_id(self, query: str) -> int | None:
        q = query.lower()
        for n in self.nodes:
            if n["qualified_name"].lower() == q or n["name"].lower() == q:
                return n["id"]
        for n in self.nodes:
            if q in n["qualified_name"].lower():
                return n["id"]
        return None

    def print_report(self, symbol_query: str | None = None, top_k: int = 10) -> None:
        print("=== CodeNexus C++20 Graph Report ===")
        print(f"Repo:     {self.stats['repo_path']}")
        print(f"Vertices: {self.engine.node_count()} | Edges: {self.engine.edge_count()}\n")

        hotspots = self.engine.get_hotspots(top_k)
        print(f"Top {len(hotspots)} Hotspots (ranked by fan-in, then fan-out):")
        for rank, m in enumerate(hotspots, start=1):
            print(f"  {rank:2}. in={m.in_degree:2} out={m.out_degree:2} | {self.format_node(m.node_id)}")

        cycles = self.engine.find_dependency_cycles()
        print(f"\nCircular Dependencies (|SCC| > 1): {len(cycles.circular_dependencies)}")
        for idx, comp in enumerate(cycles.circular_dependencies, start=1):
            names = " -> ".join(self.nodes[u]["name"] for u in comp)
            print(f"  Cycle {idx} ({len(comp)} symbols): {names}")

        print(f"Direct Self-Recursion: {len(cycles.self_recursive_nodes)}")
        for u in cycles.self_recursive_nodes:
            print(f"  - {self.format_node(u)}")

        target_id = None
        if symbol_query:
            target_id = self.find_symbol_id(symbol_query)
            if target_id is None:
                print(f"\nSymbol '{symbol_query}' not found in graph.")
        elif hotspots:
            target_id = hotspots[0].node_id

        if target_id is not None:
            impact = self.engine.compute_blast_radius(target_id)
            print(f"\nBlast Radius for {self.format_node(target_id)}:")
            print(f"  Total impacted callers: {len(impact.affected_nodes)}")
            for nid, depth in zip(impact.affected_nodes[:15], impact.depths[:15]):
                print(f"    [depth {depth}] {self.format_node(nid)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Query a CodeNexus graph_dump.json via C++20 engine.")
    parser.add_argument("--dump", default="graph_dump.json", help="Path to graph_dump.json")
    parser.add_argument("--symbol", default=None, help="Symbol name for blast-radius query")
    parser.add_argument("--path", nargs=2, metavar=("SRC", "DST"), help="Find shortest call path between two symbols")
    parser.add_argument("--top", type=int, default=10, help="Number of hotspots to print")
    args = parser.parse_args()

    service = CodeGraphService(args.dump)
    service.print_report(symbol_query=args.symbol, top_k=args.top)

    if args.path:
        src_id = service.find_symbol_id(args.path[0])
        dst_id = service.find_symbol_id(args.path[1])
        if src_id is None or dst_id is None:
            print(f"\nCould not resolve path endpoints: {args.path}")
            return
        chain = service.engine.shortest_call_path(src_id, dst_id)
        if not chain:
            print(f"\nNo call path from '{args.path[0]}' to '{args.path[1]}'.")
        else:
            print(f"\nShortest Call Path ({len(chain) - 1} hops):")
            for step, nid in enumerate(chain):
                print(f"  {step}. {service.format_node(nid)}")


if __name__ == "__main__":
    main()