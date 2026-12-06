#include "GraphEngine.hpp"

#include <stdexcept>
#include <string>

namespace codenexus {

void GraphEngine::validate_node(int u) const {
    if (u < 0 || u >= num_nodes_) {
        throw std::out_of_range(
            "Node ID " + std::to_string(u) + " out of bounds for V=" + std::to_string(num_nodes_)
        );
    }
}

void GraphEngine::build(int num_nodes, const std::vector<std::pair<int, int>>& edges) {
    if (num_nodes < 0) {
        throw std::invalid_argument("num_nodes cannot be negative");
    }

    for (const auto& [u, v] : edges) {
        if (u < 0 || u >= num_nodes || v < 0 || v >= num_nodes) {
            throw std::out_of_range(
                "Edge (" + std::to_string(u) + ", " + std::to_string(v) +
                ") out of bounds for V=" + std::to_string(num_nodes)
            );
        }
    }

    num_nodes_ = num_nodes;
    num_edges_ = static_cast<int>(edges.size());

    const auto v_size = static_cast<std::size_t>(num_nodes_);
    const auto e_size = edges.size();

    fwd_ptr_.assign(v_size + 1, 0);
    rev_ptr_.assign(v_size + 1, 0);

    // count degrees per node
    for (const auto& [u, v] : edges) {
        ++fwd_ptr_[static_cast<std::size_t>(u) + 1];
        ++rev_ptr_[static_cast<std::size_t>(v) + 1];
    }

    // Prefix sums
    for (std::size_t i = 0; i < v_size; ++i) {
        fwd_ptr_[i + 1] += fwd_ptr_[i];
        rev_ptr_[i + 1] += rev_ptr_[i];
    }

    fwd_adj_.resize(e_size);
    rev_adj_.resize(e_size);

    // creating adj_list
    std::vector<int> fwd_cursor = fwd_ptr_;
    std::vector<int> rev_cursor = rev_ptr_;

    for (const auto& [u, v] : edges) {
        const auto u_idx = static_cast<std::size_t>(u);
        const auto v_idx = static_cast<std::size_t>(v);
        fwd_adj_[static_cast<std::size_t>(fwd_cursor[u_idx]++)] = v;
        rev_adj_[static_cast<std::size_t>(rev_cursor[v_idx]++)] = u;
    }
}

int GraphEngine::out_degree(int u) const {
    validate_node(u);
    const auto idx = static_cast<std::size_t>(u);
    return fwd_ptr_[idx + 1] - fwd_ptr_[idx];
}

int GraphEngine::in_degree(int u) const {
    validate_node(u);
    const auto idx = static_cast<std::size_t>(u);
    return rev_ptr_[idx + 1] - rev_ptr_[idx];
}

std::span<const int> GraphEngine::out_neighbors(int u) const {
    validate_node(u);
    const auto idx = static_cast<std::size_t>(u);
    const int start = fwd_ptr_[idx];
    const int count = fwd_ptr_[idx + 1] - start;
    if (count == 0) {
        return {};
    }
    return std::span<const int>(fwd_adj_.data() + start, static_cast<std::size_t>(count));
}

std::span<const int> GraphEngine::in_neighbors(int u) const {
    validate_node(u);
    const auto idx = static_cast<std::size_t>(u);
    const int start = rev_ptr_[idx];
    const int count = rev_ptr_[idx + 1] - start;
    if (count == 0) {
        return {};
    }
    return std::span<const int>(rev_adj_.data() + start, static_cast<std::size_t>(count));
}

} // namespace codenexus