#pragma once

#include <span>
#include <utility>
#include <vector>

namespace codenexus {

struct ImpactResult {
    std::vector<int> affected_nodes;
    std::vector<int> depths;
};

struct NodeMetrics {
    int node_id;
    int in_degree;
    int out_degree;
};

class GraphEngine {
public:
    GraphEngine() = default;

    // Forward and Backward CSR Arrays
    void build(int num_nodes, const std::vector<std::pair<int, int>>& edges);

    int node_count() const noexcept { return num_nodes_; }
    int edge_count() const noexcept { return num_edges_; }

    int out_degree(int u) const;
    int in_degree(int u) const;

    // View into forward and backward adj 
    std::span<const int> out_neighbors(int u) const;
    std::span<const int> in_neighbors(int u) const;

private:
    void validate_node(int u) const;

    int num_nodes_ = 0;
    int num_edges_ = 0;

    // Forward CSR 
    std::vector<int> fwd_ptr_;
    std::vector<int> fwd_adj_;

    // Reverse CSR 
    std::vector<int> rev_ptr_;
    std::vector<int> rev_adj_;
};
} 