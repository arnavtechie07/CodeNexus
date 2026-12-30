#include <pybind11/pybind11.h>
#include <pybind11/stl.h>

#include "GraphEngine.hpp"

#include <string>
#include <vector>

namespace py = pybind11;
using codenexus::CycleReport;
using codenexus::GraphEngine;
using codenexus::ImpactResult;
using codenexus::NodeMetrics;

PYBIND11_MODULE(codenexus_engine, m) {
    m.doc() = "C++20 CSR call-graph analysis engine for CodeNexus";

    py::class_<ImpactResult>(m, "ImpactResult")
        .def_readonly("affected_nodes", &ImpactResult::affected_nodes)
        .def_readonly("depths", &ImpactResult::depths)
        .def("__repr__", [](const ImpactResult& r) {
            return "<ImpactResult affected=" + std::to_string(r.affected_nodes.size()) + ">";
        });

    py::class_<NodeMetrics>(m, "NodeMetrics")
        .def_readonly("node_id", &NodeMetrics::node_id)
        .def_readonly("in_degree", &NodeMetrics::in_degree)
        .def_readonly("out_degree", &NodeMetrics::out_degree)
        .def("__repr__", [](const NodeMetrics& n) {
            return "<NodeMetrics id=" + std::to_string(n.node_id) +
                   " in=" + std::to_string(n.in_degree) +
                   " out=" + std::to_string(n.out_degree) + ">";
        });

    py::class_<CycleReport>(m, "CycleReport")
        .def_readonly("circular_dependencies", &CycleReport::circular_dependencies)
        .def_readonly("self_recursive_nodes", &CycleReport::self_recursive_nodes)
        .def("__repr__", [](const CycleReport& c) {
            return "<CycleReport circular=" + std::to_string(c.circular_dependencies.size()) +
                   " self_recursive=" + std::to_string(c.self_recursive_nodes.size()) + ">";
        });

    py::class_<GraphEngine>(m, "GraphEngine")
        .def(py::init<>())
        .def(
            "build",
            &GraphEngine::build,
            py::arg("num_nodes"),
            py::arg("edges"),
            py::call_guard<py::gil_scoped_release>(),
            "Build forward and reverse CSR arrays from (u, v) edges."
        )
        .def("node_count", &GraphEngine::node_count)
        .def("edge_count", &GraphEngine::edge_count)
        .def("out_degree", &GraphEngine::out_degree, py::arg("u"))
        .def("in_degree", &GraphEngine::in_degree, py::arg("u"))
        .def(
            "out_neighbors",
            [](const GraphEngine& self, int u) {
                auto s = self.out_neighbors(u);
                return std::vector<int>(s.begin(), s.end());
            },
            py::arg("u")
        )
        .def(
            "in_neighbors",
            [](const GraphEngine& self, int u) {
                auto s = self.in_neighbors(u);
                return std::vector<int>(s.begin(), s.end());
            },
            py::arg("u")
        )
        .def(
            "compute_blast_radius",
            &GraphEngine::compute_blast_radius,
            py::arg("target_id"),
            py::arg("max_depth") = -1,
            py::call_guard<py::gil_scoped_release>(),
            "Reverse-CSR BFS returning all transitive callers and hop depths."
        )
        .def(
            "compute_multi_blast_radius",
            &codenexus::GraphEngine::compute_multi_blast_radius,
            py::arg("target_ids"),
            py::arg("max_depth") = -1,
            "Multi-source Reverse BFS from multiple modified symbols"
        )
        .def(
            "find_dependency_cycles",
            &GraphEngine::find_dependency_cycles,
            py::call_guard<py::gil_scoped_release>(),
            "Iterative Tarjan's SCC separating multi-node cycles from direct recursion."
        )
        .def(
            "shortest_call_path",
            &GraphEngine::shortest_call_path,
            py::arg("src_id"),
            py::arg("dst_id"),
            py::call_guard<py::gil_scoped_release>(),
            "Forward-CSR BFS returning shortest call chain [src_id, ..., dst_id]."
        )
        .def(
            "get_hotspots",
            &GraphEngine::get_hotspots,
            py::arg("top_k") = 10,
            py::call_guard<py::gil_scoped_release>(),
            "Return top-k symbols ranked by fan-in, then fan-out."
        );
}