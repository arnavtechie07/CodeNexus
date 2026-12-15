#include "GraphEngine.hpp"

#include <algorithm>
#include <cassert>
#include <iostream>
#include <stdexcept>
#include <utility>
#include <vector>

using codenexus::GraphEngine;

static void test_day1_csr() {
    GraphEngine engine;
    std::vector<std::pair<int, int>> edges = {
        {0, 1}, {0, 2}, {1, 3}, {2, 3}, {3, 9},
        {4, 5}, {5, 6}, {6, 4},
        {7, 7}
    };
    engine.build(10, edges);

    assert(engine.node_count() == 10);
    assert(engine.edge_count() == 9);
    assert(engine.in_degree(3) == 2 && engine.out_degree(3) == 1);
    assert(engine.out_degree(8) == 0 && engine.in_degree(8) == 0);

    bool caught = false;
    try {
        engine.build(5, {{0, 5}});
    } catch (const std::out_of_range&) {
        caught = true;
    }
    assert(caught);
}

static void test_blast_radius() {
    // 0 -> 1 -> 3 -> 9
    // 0 -> 2 -> 3
    // Also add 10 -> 0 so depth-3 from 9 reaches 0 and depth-4 reaches 10
    GraphEngine engine;
    engine.build(11, {
        {10, 0}, {0, 1}, {0, 2}, {1, 3}, {2, 3}, {3, 9}
    });

    // Full blast radius of node 9:
    // depth 1: {3}, depth 2: {1, 2}, depth 3: {0}, depth 4: {10}
    auto full = engine.compute_blast_radius(9);
    assert(full.affected_nodes.size() == 5);
    assert(full.affected_nodes[0] == 3 && full.depths[0] == 1);
    assert(full.depths[1] == 2 && full.depths[2] == 2);
    assert(full.affected_nodes[3] == 0 && full.depths[3] == 3);
    assert(full.affected_nodes[4] == 10 && full.depths[4] == 4);

    // Depth-limited (max_depth = 2): only {3, 1, 2}
    auto limited = engine.compute_blast_radius(9, 2);
    assert(limited.affected_nodes.size() == 3);
    assert(limited.depths.back() == 2);

    // max_depth = 0 returns empty
    auto zero = engine.compute_blast_radius(9, 0);
    assert(zero.affected_nodes.empty());
}

static void test_dependency_cycles() {
    // 0 -> 1 -> 2 (acyclic)
    // 3 -> 4 -> 5 -> 3 (3-node cycle) + tail 5 -> 6
    // 7 -> 7 (direct self-recursion)
    // 8 -> 9 -> 8 (2-node cycle)
    GraphEngine engine;
    engine.build(10, {
        {0, 1}, {1, 2},
        {3, 4}, {4, 5}, {5, 3}, {5, 6},
        {7, 7},
        {8, 9}, {9, 8}
    });

    auto report = engine.find_dependency_cycles();
    assert(report.circular_dependencies.size() == 2);
    assert((report.circular_dependencies[0] == std::vector<int>{3, 4, 5}));
    assert((report.circular_dependencies[1] == std::vector<int>{8, 9}));
    assert((report.self_recursive_nodes == std::vector<int>{7}));
}

static void test_shortest_call_path() {
    // Two paths from 0 to 4:
    //   0 -> 1 -> 2 -> 4 (length 3 edges)
    //   0 -> 3 -> 4      (length 2 edges, shortest)
    // Disconnected node: 5
    GraphEngine engine;
    engine.build(6, {
        {0, 1}, {1, 2}, {2, 4},
        {0, 3}, {3, 4}
    });

    auto path = engine.shortest_call_path(0, 4);
    assert((path == std::vector<int>{0, 3, 4}));

    auto self_path = engine.shortest_call_path(2, 2);
    assert((self_path == std::vector<int>{2}));

    auto none = engine.shortest_call_path(0, 5);
    assert(none.empty());
}

static void test_hotspots() {
    // Node 3 has in_degree=3, out_degree=0
    // Node 2 has in_degree=1, out_degree=2
    // Node 1 has in_degree=1, out_degree=1
    GraphEngine engine;
    engine.build(5, {
        {0, 3}, {1, 3}, {2, 3},
        {0, 1}, {0, 2}, {2, 4}
    });

    auto top3 = engine.get_hotspots(3);
    assert(top3.size() == 3);
    assert(top3[0].node_id == 3 && top3[0].in_degree == 3 && top3[0].out_degree == 0);
    assert(top3[1].node_id == 2 && top3[1].in_degree == 1 && top3[1].out_degree == 2);
    assert(top3[2].node_id == 1 && top3[2].in_degree == 1 && top3[2].out_degree == 1);
}

static void test_deep_chain_stack_safety() {
    // 100,000-node single cycle: recursive Tarjan overflows default Windows stack
    constexpr int N = 100000;
    std::vector<std::pair<int, int>> edges;
    edges.reserve(N);
    for (int i = 0; i < N; ++i) {
        edges.emplace_back(i, (i + 1) % N);
    }

    GraphEngine engine;
    engine.build(N, edges);

    auto report = engine.find_dependency_cycles();
    assert(report.circular_dependencies.size() == 1);
    assert(report.circular_dependencies[0].size() == N);
    assert(report.self_recursive_nodes.empty());
}

int main() {
    test_day1_csr();
    test_blast_radius();
    test_dependency_cycles();
    test_shortest_call_path();
    test_hotspots();
    test_deep_chain_stack_safety();

    std::cout << "All Day 2 GraphEngine algorithm tests passed (including 100k-node cycle).\n";
    return 0;
}