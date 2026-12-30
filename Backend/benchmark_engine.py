import heapq
import random
import sys
import time
from collections import deque
from pathlib import Path

try:
    from Backend import codenexus_engine as ce
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import codenexus_engine as ce  # type: ignore


def py_build(num_nodes: int, edges: list[tuple[int, int]]) -> tuple[list[list[int]], list[list[int]]]:
    fwd: list[list[int]] = [[] for _ in range(num_nodes)]
    rev: list[list[int]] = [[] for _ in range(num_nodes)]
    for u, v in edges:
        fwd[u].append(v)
        rev[v].append(u)
    return fwd, rev


def py_tarjan_scc(num_nodes: int, fwd: list[list[int]]) -> int:
    index_counter = 0
    disc = [-1] * num_nodes
    low = [0] * num_nodes
    on_stack = [False] * num_nodes
    tarjan_stack: list[int] = []
    scc_gt_1 = 0

    for start in range(num_nodes):
        if disc[start] != -1:
            continue

        call_stack = [[start, 0]]
        disc[start] = low[start] = index_counter
        index_counter += 1
        tarjan_stack.append(start)
        on_stack[start] = True

        while call_stack:
            frame = call_stack[-1]
            u = frame[0]
            idx = frame[1]
            adj = fwd[u]

            if idx < len(adj):
                frame[1] = idx + 1
                v = adj[idx]
                if disc[v] == -1:
                    disc[v] = low[v] = index_counter
                    index_counter += 1
                    tarjan_stack.append(v)
                    on_stack[v] = True
                    call_stack.append([v, 0])
                elif on_stack[v] and disc[v] < low[u]:
                    low[u] = disc[v]
            else:
                call_stack.pop()
                if call_stack:
                    parent = call_stack[-1][0]
                    if low[u] < low[parent]:
                        low[parent] = low[u]
                if low[u] == disc[u]:
                    size = 0
                    while True:
                        w = tarjan_stack.pop()
                        on_stack[w] = False
                        size += 1
                        if w == u:
                            break
                    if size > 1:
                        scc_gt_1 += 1

    return scc_gt_1


def py_hotspots(rev: list[list[int]], top_k: int) -> list[int]:
    return heapq.nlargest(top_k, range(len(rev)), key=lambda i: len(rev[i]))


def py_blast_radius(rev: list[list[int]], target: int, max_depth: int) -> int:
    visited = {target}
    q = deque([(target, 0)])
    affected = 0
    while q:
        u, d = q.popleft()
        if max_depth != -1 and d >= max_depth:
            continue
        nd = d + 1
        for caller in rev[u]:
            if caller not in visited:
                visited.add(caller)
                affected += 1
                q.append((caller, nd))
    return affected


def py_shortest_path(fwd: list[list[int]], src: int, dst: int) -> list[int]:
    if src == dst:
        return [src]
    parent = {src: -1}
    q = deque([src])
    while q:
        u = q.popleft()
        for v in fwd[u]:
            if v not in parent:
                parent[v] = u
                if v == dst:
                    path = [dst]
                    cur = u
                    while cur != -1:
                        path.append(cur)
                        cur = parent[cur]
                    path.reverse()
                    return path
                q.append(v)
    return []


def run_benchmark(
    num_nodes: int = 100_000,
    num_edges: int = 500_000,
    blast_queries: int = 200,
    path_queries: int = 50,
) -> None:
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

    sample_nodes = [rng.randrange(num_nodes) for _ in range(blast_queries)]
    pairs = [(rng.randrange(num_nodes), rng.randrange(num_nodes)) for _ in range(path_queries)]

    # --- C++20 CSR Engine ---
    engine = ce.GraphEngine()

    t0 = time.perf_counter()
    engine.build(num_nodes, edges)
    cpp_build_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    cpp_cycles = engine.find_dependency_cycles()
    cpp_tarjan_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    cpp_hotspots = engine.get_hotspots(10)
    cpp_hotspots_ms = (time.perf_counter() - t0) * 1000

    top_node = cpp_hotspots[0].node_id

    t0 = time.perf_counter()
    cpp_d3_total = 0
    for target in sample_nodes:
        cpp_d3_total += len(engine.compute_blast_radius(target, max_depth=3).affected_nodes)
    cpp_d3_us = ((time.perf_counter() - t0) * 1_000_000) / blast_queries

    t0 = time.perf_counter()
    cpp_full_count = len(engine.compute_blast_radius(top_node, max_depth=-1).affected_nodes)
    cpp_full_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    cpp_found = 0
    for s, d in pairs:
        if engine.shortest_call_path(s, d):
            cpp_found += 1
    cpp_path_ms = ((time.perf_counter() - t0) * 1000) / path_queries

    # --- Pure Python Adjacency List Baseline ---
    t0 = time.perf_counter()
    fwd, rev = py_build(num_nodes, edges)
    py_build_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    py_cycles = py_tarjan_scc(num_nodes, fwd)
    py_tarjan_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    _ = py_hotspots(rev, 10)
    py_hotspots_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    py_d3_total = 0
    for target in sample_nodes:
        py_d3_total += py_blast_radius(rev, target, max_depth=3)
    py_d3_us = ((time.perf_counter() - t0) * 1_000_000) / blast_queries

    t0 = time.perf_counter()
    py_full_count = py_blast_radius(rev, top_node, max_depth=-1)
    py_full_ms = (time.perf_counter() - t0) * 1000

    t0 = time.perf_counter()
    py_found = 0
    for s, d in pairs:
        if py_shortest_path(fwd, s, d):
            py_found += 1
    py_path_ms = ((time.perf_counter() - t0) * 1000) / path_queries

    rows = [
        ("Graph build (incl. bridge)", f"{cpp_build_ms:.2f} ms", f"{py_build_ms:.2f} ms", py_build_ms / cpp_build_ms),
        ("Tarjan's SCC (full)", f"{cpp_tarjan_ms:.2f} ms", f"{py_tarjan_ms:.2f} ms", py_tarjan_ms / cpp_tarjan_ms),
        ("Top-10 hotspots", f"{cpp_hotspots_ms:.2f} ms", f"{py_hotspots_ms:.2f} ms", py_hotspots_ms / cpp_hotspots_ms),
        ("Blast radius (depth=3)", f"{cpp_d3_us:.1f} us", f"{py_d3_us:.1f} us", py_d3_us / cpp_d3_us),
        ("Blast radius (full)", f"{cpp_full_ms:.2f} ms", f"{py_full_ms:.2f} ms", py_full_ms / cpp_full_ms),
        ("Shortest path (avg)", f"{cpp_path_ms:.2f} ms", f"{py_path_ms:.2f} ms", py_path_ms / cpp_path_ms),
    ]

    print(f"\nBenchmark (V={num_nodes:,}, E={num_edges:,})")
    print(f"{'Operation':<28} {'C++20 CSR':>12} {'Python':>12} {'Speedup':>10}")
    print("-" * 66)
    for name, cpp_str, py_str, speedup in rows:
        print(f"{name:<28} {cpp_str:>12} {py_str:>12} {speedup:>9.1f}x")

    print("\nParity check:")
    print(f"  SCCs (size > 1):   C++={len(cpp_cycles.circular_dependencies)}, Py={py_cycles}")
    print(f"  Depth-3 affected:  C++={cpp_d3_total:,}, Py={py_d3_total:,}")
    print(f"  Full affected:     C++={cpp_full_count:,}, Py={py_full_count:,}")
    print(f"  Paths found:       C++={cpp_found}/{path_queries}, Py={py_found}/{path_queries}")


if __name__ == "__main__":
    run_benchmark()