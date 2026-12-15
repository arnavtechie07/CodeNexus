import random
import sys
import time
from pathlib import Path

try:
    from Backend import codenexus_engine as ce
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import codenexus_engine as ce #type:ignore 


def run_benchmark(num_nodes: int = 100_000, num_edges: int = 500_000, queries: int = 200) -> None:
    rng = random.Random(42)

    print(f"Generating synthetic graph (V={num_nodes:,}, E={num_edges:,})...")
    
    edges: list[tuple[int, int]] = []
    for i in range(num_edges):
        u = rng.randrange(num_nodes)
        if i % 5 == 0:
            v = rng.randrange(num_nodes)
        else:
            offset = rng.randint(1, 25)
            v = (u + offset) % num_nodes
        edges.append((u, v))

    engine = ce.GraphEngine()

    # 1. CSR Build 
    t0 = time.perf_counter()
    engine.build(num_nodes, edges)
    build_ms = (time.perf_counter() - t0) * 1000

    # 2. Iterative Tarjan's SCC
    t0 = time.perf_counter()
    cycles = engine.find_dependency_cycles()
    tarjan_ms = (time.perf_counter() - t0) * 1000

    # 3. Top-10 Hotspots
    t0 = time.perf_counter()
    hotspots = engine.get_hotspots(10)
    hotspots_ms = (time.perf_counter() - t0) * 1000

    # 4. Depth-3 Blast Radius 
    sample_nodes = [rng.randrange(num_nodes) for _ in range(queries)]
    t0 = time.perf_counter()
    total_affected_d3 = 0
    for target in sample_nodes:
        res = engine.compute_blast_radius(target, max_depth=3)
        total_affected_d3 += len(res.affected_nodes)
    blast_d3_us = ((time.perf_counter() - t0) * 1_000_000) / queries

    # 5. Full Transitive Blast Radius (worst-case traversal)
    t0 = time.perf_counter()
    full_res = engine.compute_blast_radius(hotspots[0].node_id, max_depth=-1)
    blast_full_ms = (time.perf_counter() - t0) * 1000

    # 6. Shortest Call Path
    pairs = [(rng.randrange(num_nodes), rng.randrange(num_nodes)) for _ in range(queries)]
    t0 = time.perf_counter()
    found_paths = 0
    for s, d in pairs:
        if engine.shortest_call_path(s, d):
            found_paths += 1
    path_ms = ((time.perf_counter() - t0) * 1000) / queries

    print("\n=== CodeNexus C++20 Engine Benchmark ===")
    print(f"Graph size:                V={num_nodes:,}, E={num_edges:,}")
    print(f"CSR build (incl. bridge):  {build_ms:.2f} ms")
    print(f"Tarjan's SCC (full):       {tarjan_ms:.2f} ms  (cycles={len(cycles.circular_dependencies)})")
    print(f"Top-10 hotspots:           {hotspots_ms:.2f} ms")
    print(f"Blast radius (depth=3):    {blast_d3_us:.1f} us/query  (avg affected={total_affected_d3 / queries:.1f})")
    print(f"Blast radius (full):       {blast_full_ms:.2f} ms  (affected={len(full_res.affected_nodes):,})")
    print(f"Shortest path (avg):       {path_ms:.2f} ms/query  (found={found_paths}/{queries})")


if __name__ == "__main__":
    run_benchmark()