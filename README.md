# CodeNexus

Call-graph and change-impact tool for Python and C++ repos. It parses source files with Tree-sitter, stores symbols and git churn in SQLite, runs graph queries in a C++20 CSR engine via Pybind11, and renders the graph in React Flow.

## Demo

https://github.com/user-attachments/assets/1fa95508-e61d-4620-b68a-d4cb2cef7ba1

| Blast radius (Ripple) | Code and churn inspector |
| :---: | :---: |
| ![Blast radius](docs/ripple.png) | ![Code inspector](docs/inspector.png) |

## How it works

1. Tree-sitter parses `.py`, `.cpp`, and `.hpp` files and resolves call edges into SQLite (WAL mode) along with file commit churn.
2. FastAPI loads the edges into a C++20 Compressed Sparse Row (CSR) engine through Pybind11, releasing the GIL during traversals.
3. The React Flow frontend queries the API for blast radius, git diff impact, cycles, shortest paths, hotspots, and source snippets.

## Features

- Reverse BFS blast radius from any symbol with hop depth limits and step-by-step wave playback
- Git diff impact: parses `git diff -U0` against `HEAD` or another ref, maps changed lines to symbols, runs multi-source reverse BFS, and exports a markdown summary
- Circular dependency and self-recursion detection via iterative Tarjan's SCC
- Shortest call path between any two symbols
- Hotspot ranking (fan-in x git churn), `Ctrl+K` fuzzy search, file filter, and a source drawer with clickable callers and callees

## Benchmark

Tested on a synthetic 100,000-node, 500,000-edge graph (`python Backend/benchmark_engine.py`) against a pure-Python adjacency-list baseline (`list[list[int]]`, iterative Tarjan, `deque` BFS). Both sides match on all output counts.

| Operation | C++20 CSR | Python | Speedup |
| :--- | ---: | ---: | ---: |
| Graph build (incl. Pybind11 copy) | 191.42 ms | 429.85 ms | 2.2x |
| Tarjan's SCC (full graph) | 20.13 ms | 572.79 ms | 28.5x |
| Top-10 hotspots | 0.60 ms | 15.31 ms | 25.3x |
| Blast radius (depth=3, avg 200) | 28.2 us | 56.7 us | 2.0x |
| Blast radius (full, 99,287 nodes) | 16.00 ms | 309.83 ms | 19.4x |
| Shortest path (avg 50) | 2.91 ms | 54.82 ms | 18.9x |

Graph build and depth-3 queries (~88 affected nodes on average) only get ~2x because Pybind11 tuple/object conversion dominates runtime. Full-graph traversals show the CSR cache locality speedup.

## Running locally

Needs Python 3.11+, a C++20 compiler (`g++` via MSYS2/MinGW on Windows, or GCC/Clang), and Node 18+.

Backend:
```bash
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python build_engine.py
uvicorn Backend.api.main:app --reload
```

Frontend:
```bash
cd Frontend
npm install
npm run dev
```

Open `http://localhost:5173`, paste a local Python/C++ git repo path, and click Index.

Tests and benchmark:
```bash
python -m pytest -v
python Backend/benchmark_engine.py
```