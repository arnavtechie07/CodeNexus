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

struct CycleReport {
    // SCC>1, Members of ith SCC
    std::vector<std::vector<int>> circular_dependencies;
    // Nodes with self edge
    std::vector<int> self_recursive_nodes;
};

class GraphEngine {
public:
    GraphEngine() = default;

    // Builds forward and reverse CSR arrays in O(V + E) time and memory.
    // 0 indexed
    void build(int num_nodes, const std::vector<std::pair<int, int>>& edges);

    int node_count() const noexcept { return num_nodes_; }
    int edge_count() const noexcept { return num_edges_; }

    int out_degree(int u) const;
    int in_degree(int u) const;

    // contiguous view into fwd_adj_ and rev_adj_
    std::span<const int> out_neighbors(int u) const;
    std::span<const int> in_neighbors(int u) const;

    // Unweighted BFS on Reverse CSR: returns all transitive callers of target_id and their distance.
    // max_depth < 0 all the callers; max_depth == 0 returns empty.
    ImpactResult compute_blast_radius(int target_id, int max_depth = -1) const;
    ImpactResult compute_multi_blast_radius(const std::vector<int>& target_ids, int max_depth = -1) const;
    // Iterative Tarjan's SCC over forward CSR, separating multi-node cycles from self-loops.
    CycleReport find_dependency_cycles() const;

    // Unweighted BFS on Forward CSR:from source_id to destination_id 
    std::vector<int> shortest_call_path(int src_id, int dst_id) const;

    // O(1) degree extraction from CSR pointers, sorted by desc in_degree and desc out_degree.
    std::vector<NodeMetrics> get_hotspots(int top_k = 10) const;

private:
    void validate_node(int u) const;

    int num_nodes_ = 0;
    int num_edges_ = 0;

    // Forward CSR (caller -> callees)
    std::vector<int> fwd_ptr_;
    std::vector<int> fwd_adj_;

    // Reverse CSR (callee -> callers)
    std::vector<int> rev_ptr_;
    std::vector<int> rev_adj_;
};

}