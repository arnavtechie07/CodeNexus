#include "GraphEngine.hpp"

#include <algorithm>
#include <cstdint>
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

    // Pass 1: count degrees per node
    for (const auto& [u, v] : edges) {
        ++fwd_ptr_[static_cast<std::size_t>(u) + 1];
        ++rev_ptr_[static_cast<std::size_t>(v) + 1];
    }

    // Prefix sums give starting offsets for each node's slice
    for (std::size_t i = 0; i < v_size; ++i) {
        fwd_ptr_[i + 1] += fwd_ptr_[i];
        rev_ptr_[i + 1] += rev_ptr_[i];
    }

    fwd_adj_.resize(e_size);
    rev_adj_.resize(e_size);

    // Pass 2: scatter edges into contiguous storage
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

ImpactResult GraphEngine::compute_blast_radius(int target_id, int max_depth) const {
    validate_node(target_id);
    ImpactResult result;
    if (max_depth == 0) {
        return result;
    }

    const auto v_size = static_cast<std::size_t>(num_nodes_);
    std::vector<int> dist(v_size, -1);
    std::vector<int> queue;
    queue.reserve(std::min<std::size_t>(v_size, 64));

    dist[static_cast<std::size_t>(target_id)] = 0;
    queue.push_back(target_id);

    std::size_t head = 0;
    while (head < queue.size()) {
        const int u = queue[head++];
        const int d = dist[static_cast<std::size_t>(u)];

        if (max_depth > 0 && d >= max_depth) {
            continue;
        }

        for (int caller : in_neighbors(u)) {
            const auto c_idx = static_cast<std::size_t>(caller);
            if (dist[c_idx] == -1) {
                dist[c_idx] = d + 1;
                queue.push_back(caller);
                result.affected_nodes.push_back(caller);
                result.depths.push_back(d + 1);
            }
        }
    }

    return result;
}
ImpactResult GraphEngine::compute_multi_blast_radius(
    const std::vector<int>& target_ids,
    int max_depth
) const {
    for (int tid : target_ids) {
        validate_node(tid);
    }

    ImpactResult result;
    if (target_ids.empty() || max_depth == 0) {
        return result;
    }

    std::vector<int> dist(num_nodes_, -1);
    std::vector<int> queue;
    queue.reserve(num_nodes_);

    
    for (int tid : target_ids) {
        if (dist[tid] == -1) {
            dist[tid] = 0;
            queue.push_back(tid);
        }
    }

    std::size_t head = 0;
    while (head < queue.size()) {
        int u = queue[head++];
        int next_depth = dist[u] + 1;
        if (max_depth >= 0 && next_depth > max_depth) {
            continue;
        }

        for (int i = rev_ptr_[u]; i < rev_ptr_[u + 1]; ++i) {
            int caller = rev_adj_[i];
            if (dist[caller] == -1) {
                dist[caller] = next_depth;
                queue.push_back(caller);
                result.affected_nodes.push_back(caller);
                result.depths.push_back(next_depth);
            }
        }
    }

    return result;
}

CycleReport GraphEngine::find_dependency_cycles() const {
    CycleReport report;
    if (num_nodes_ == 0) {
        return report;
    }

    const auto v_size = static_cast<std::size_t>(num_nodes_);
    std::vector<int> disc(v_size, -1);
    std::vector<int> low(v_size, 0);
    std::vector<std::uint8_t> on_stack(v_size, 0);
    std::vector<int> tarjan_stack;
    tarjan_stack.reserve(v_size);

    struct TarjanFrame {
        int u;
        int edge_idx;
    };
    std::vector<TarjanFrame> call_stack;
    call_stack.reserve(std::min<std::size_t>(v_size, 1024));

    int timer = 0;

    for (int start = 0; start < num_nodes_; ++start) {
        const auto s_idx = static_cast<std::size_t>(start);
        if (disc[s_idx] != -1) {
            continue;
        }

        disc[s_idx] = low[s_idx] = timer++;
        tarjan_stack.push_back(start);
        on_stack[s_idx] = 1;
        call_stack.push_back({start, fwd_ptr_[s_idx]});

        while (!call_stack.empty()) {
            const int u = call_stack.back().u;
            const auto u_idx = static_cast<std::size_t>(u);
            const int end_idx = fwd_ptr_[u_idx + 1];

            if (call_stack.back().edge_idx < end_idx) {
                const int e = call_stack.back().edge_idx++;
                const int v = fwd_adj_[static_cast<std::size_t>(e)];
                const auto v_idx = static_cast<std::size_t>(v);

                if (disc[v_idx] == -1) {
                    disc[v_idx] = low[v_idx] = timer++;
                    tarjan_stack.push_back(v);
                    on_stack[v_idx] = 1;
                    call_stack.push_back({v, fwd_ptr_[v_idx]});
                } else if (on_stack[v_idx]) {
                    low[u_idx] = std::min(low[u_idx], disc[v_idx]);
                }
            } else {
                if (low[u_idx] == disc[u_idx]) {
                    std::vector<int> comp;
                    while (true) {
                        const int w = tarjan_stack.back();
                        tarjan_stack.pop_back();
                        on_stack[static_cast<std::size_t>(w)] = 0;
                        comp.push_back(w);
                        if (w == u) {
                            break;
                        }
                    }

                    if (comp.size() > 1) {
                        std::sort(comp.begin(), comp.end());
                        report.circular_dependencies.push_back(std::move(comp));
                    } else {
                        const int single = comp[0];
                        for (int nbr : out_neighbors(single)) {
                            if (nbr == single) {
                                report.self_recursive_nodes.push_back(single);
                                break;
                            }
                        }
                    }
                }

                const int finished_low = low[u_idx];
                call_stack.pop_back();
                if (!call_stack.empty()) {
                    const auto parent_idx = static_cast<std::size_t>(call_stack.back().u);
                    low[parent_idx] = std::min(low[parent_idx], finished_low);
                }
            }
        }
    }

    std::sort(report.circular_dependencies.begin(), report.circular_dependencies.end());
    std::sort(report.self_recursive_nodes.begin(), report.self_recursive_nodes.end());
    return report;
}

std::vector<int> GraphEngine::shortest_call_path(int src_id, int dst_id) const {
    validate_node(src_id);
    validate_node(dst_id);

    if (src_id == dst_id) {
        return {src_id};
    }

    const auto v_size = static_cast<std::size_t>(num_nodes_);
    std::vector<int> parent(v_size, -1);
    std::vector<int> queue;
    queue.reserve(std::min<std::size_t>(v_size, 64));

    parent[static_cast<std::size_t>(src_id)] = src_id;
    queue.push_back(src_id);

    bool found = false;
    std::size_t head = 0;
    while (head < queue.size() && !found) {
        const int u = queue[head++];
        for (int v : out_neighbors(u)) {
            const auto v_idx = static_cast<std::size_t>(v);
            if (parent[v_idx] == -1) {
                parent[v_idx] = u;
                if (v == dst_id) {
                    found = true;
                    break;
                }
                queue.push_back(v);
            }
        }
    }

    if (!found) {
        return {};
    }

    std::vector<int> path;
    for (int cur = dst_id; cur != src_id; cur = parent[static_cast<std::size_t>(cur)]) {
        path.push_back(cur);
    }
    path.push_back(src_id);
    std::reverse(path.begin(), path.end());
    return path;
}

std::vector<NodeMetrics> GraphEngine::get_hotspots(int top_k) const {
    if (top_k <= 0 || num_nodes_ == 0) {
        return {};
    }

    const auto v_size = static_cast<std::size_t>(num_nodes_);
    std::vector<NodeMetrics> metrics;
    metrics.reserve(v_size);

    for (int i = 0; i < num_nodes_; ++i) {
        const auto idx = static_cast<std::size_t>(i);
        metrics.push_back({
            i,
            rev_ptr_[idx + 1] - rev_ptr_[idx],
            fwd_ptr_[idx + 1] - fwd_ptr_[idx]
        });
    }

    const auto k = static_cast<std::size_t>(std::min(top_k, num_nodes_));
    auto cmp = [](const NodeMetrics& a, const NodeMetrics& b) {
        if (a.in_degree != b.in_degree) return a.in_degree > b.in_degree;
        if (a.out_degree != b.out_degree) return a.out_degree > b.out_degree;
        return a.node_id < b.node_id;
    };

    std::partial_sort(metrics.begin(), metrics.begin() + static_cast<std::ptrdiff_t>(k), metrics.end(), cmp);
    metrics.resize(k);
    return metrics;
}

} 