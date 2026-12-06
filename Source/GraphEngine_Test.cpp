#include "GraphEngine.hpp"

#include <cassert>
#include <iostream>
#include <stdexcept>
#include <utility>
#include <vector>

using codenexus::GraphEngine;

static void print_span(std::span<const int> s) {
    std::cout << "[";
    for (std::size_t i = 0; i < s.size(); ++i) {
        std::cout << s[i] << (i + 1 < s.size() ? ", " : "");
    }
    std::cout << "]";
}

int main() {
    GraphEngine engine;
    std::vector<std::pair<int, int>> edges = {
        {0, 1}, {0, 2}, {1, 3}, {2, 3}, {3, 9},
        {4, 5}, {5, 6}, {6, 4},
        {7, 7}
    };

    engine.build(10, edges);

    assert(engine.node_count() == 10);
    assert(engine.edge_count() == 9);


    assert(engine.in_degree(3) == 2);
    assert(engine.out_degree(3) == 1);
    assert(engine.out_neighbors(3)[0] == 9);

    
    assert(engine.out_degree(7) == 1);
    assert(engine.in_degree(7) == 1);
    assert(engine.out_neighbors(7)[0] == 7);
    assert(engine.in_neighbors(7)[0] == 7);

    
    assert(engine.out_degree(8) == 0);
    assert(engine.in_degree(8) == 0);
    assert(engine.out_neighbors(8).empty());
    assert(engine.in_neighbors(8).empty());


    for (int u = 0; u < engine.node_count(); ++u) {
        std::cout << "Node " << u << " | out=";
        print_span(engine.out_neighbors(u));
        std::cout << " | in=";
        print_span(engine.in_neighbors(u));
        std::cout << "\n";
    }

    
    GraphEngine empty_edges_graph;
    empty_edges_graph.build(5, {});
    assert(empty_edges_graph.node_count() == 5);
    assert(empty_edges_graph.edge_count() == 0);
    assert(empty_edges_graph.out_neighbors(0).empty());

    
    bool caught = false;
    try {
        engine.build(5, {{0, 5}});
    } catch (const std::out_of_range&) {
        caught = true;
    }
    assert(caught);

    std::cout << "\nAll Day 1 CSR tests passed.\n";
    return 0;
}