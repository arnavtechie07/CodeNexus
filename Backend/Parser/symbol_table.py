from dataclasses import dataclass, field
from pathlib import Path
from ast_extractor import FileParseResult, SymbolRecord


@dataclass
class GraphNode:
    id: int
    name: str
    qualified_name: str
    kind: str
    file_path: str
    start_line: int
    end_line: int


@dataclass(frozen=True)
class GraphEdge:
    caller_id: int
    callee_id: int
    call_line: int


@dataclass
class CallGraph:
    nodes: list[GraphNode] = field(default_factory=list)
    edges: list[GraphEdge] = field(default_factory=list)
    external_calls_skipped: int = 0
    files_parsed: int = 0


def _resolve_cpp_include(include_target: str, all_files: list[str]) -> list[str]:
    """Match #include 'OrderBook.h' to both the header and its companion .cpp file."""
    target_norm = include_target.replace("\\", "/")
    target_stem = Path(target_norm).stem.lower()
    matched: list[str] = []

    for f in all_files:
        f_norm = f.replace("\\", "/")
        if f_norm.endswith(target_norm) or Path(f_norm).name == Path(target_norm).name:
            matched.append(f)
        # Bridge header declarations to same-stem .cpp implementations
        elif Path(f_norm).stem.lower() == target_stem and Path(f_norm).suffix.lower() in (".cpp", ".cc", ".cxx"):
            matched.append(f)
    return matched


def _resolve_py_module(module_name: str, all_files: list[str]) -> str | None:
    """Match a Python module path like 'parser.repo_scanner' to a parsed .py file."""
    rel_candidate = module_name.replace(".", "/") + ".py"
    short_candidate = module_name.split(".")[-1] + ".py"
    for f in all_files:
        if f.endswith(rel_candidate) or Path(f).name == short_candidate:
            return f
    return None


def build_call_graph(parsed_files: list[FileParseResult]) -> CallGraph:
    graph = CallGraph(files_parsed=len(parsed_files))
    all_file_paths = [pf.file_path for pf in parsed_files]

    id_by_qualified: dict[str, int] = {}
    file_symbols: dict[str, dict[str, int]] = {}                    # file_path -> short_name -> id
    class_methods: dict[tuple[str, str], int] = {}                  # (ClassName, method_name) -> id
    global_by_short: dict[str, list[int]] = {}                      # short_name -> [id, ...]

    def register_node(sym: SymbolRecord) -> int:
        if sym.qualified_name in id_by_qualified:
            return id_by_qualified[sym.qualified_name]
        node_id = len(graph.nodes)
        graph.nodes.append(GraphNode(
            id=node_id,
            name=sym.name,
            qualified_name=sym.qualified_name,
            kind=sym.kind,
            file_path=sym.file_path,
            start_line=sym.start_line,
            end_line=sym.end_line,
        ))
        id_by_qualified[sym.qualified_name] = node_id
        file_symbols.setdefault(sym.file_path, {})[sym.name] = node_id
        global_by_short.setdefault(sym.name, []).append(node_id)

        parts = sym.qualified_name.split("::")
        if sym.kind == "method" and len(parts) >= 3:
            class_methods[(parts[-2], parts[-1])] = node_id
        return node_id

    # --- PASS 1: Register all vertices (0 .. V-1) and import maps ---
    cpp_includes: dict[str, list[str]] = {}
    py_module_aliases: dict[str, dict[str, str]] = {}               # file -> alias -> target_file
    py_symbol_aliases: dict[str, dict[str, tuple[str, str]]] = {}   # file -> local_name -> (target_file, orig_name)

    for pf in parsed_files:
        # Register a <module> vertex so top-level script calls have a valid caller_id
        register_node(SymbolRecord(
            name="<module>",
            qualified_name=f"{pf.file_path}::<module>",
            kind="module",
            file_path=pf.file_path,
            start_line=1,
            end_line=1,
        ))
        for sym in pf.symbols:
            register_node(sym)

        if pf.language == "cpp":
            linked: list[str] = []
            for imp in pf.imports:
                linked.extend(_resolve_cpp_include(imp.target, all_file_paths))
            cpp_includes[pf.file_path] = list(dict.fromkeys(linked))

        elif pf.language == "python":
            mod_map = py_module_aliases.setdefault(pf.file_path, {})
            sym_map = py_symbol_aliases.setdefault(pf.file_path, {})
            for imp in pf.imports:
                target_file = _resolve_py_module(imp.target, all_file_paths)
                if target_file is None:
                    continue
                if imp.imported_name:
                    local_name = imp.alias or imp.imported_name
                    sym_map[local_name] = (target_file, imp.imported_name)
                else:
                    local_name = imp.alias or imp.target.split(".")[-1]
                    mod_map[local_name] = target_file

    # --- PASS 2: Resolve raw calls into directed integer edges ---
    seen_edges: set[GraphEdge] = set()

    for pf in parsed_files:
        for call in pf.calls:
            caller_id = id_by_qualified.get(call.caller_qualified_name)
            if caller_id is None:
                continue

            callee_id: int | None = None
            raw = call.callee_name
            caller_parts = call.caller_qualified_name.split("::")
            enclosing_class = caller_parts[-2] if len(caller_parts) >= 3 else None

            if pf.language == "python":
                if raw.startswith("self."):
                    method = raw.split(".", 1)[1]
                    if enclosing_class:
                        callee_id = class_methods.get((enclosing_class, method))
                elif "." in raw:
                    prefix, attr = raw.rsplit(".", 1)
                    target_file = py_module_aliases.get(pf.file_path, {}).get(prefix)
                    if target_file:
                        callee_id = file_symbols.get(target_file, {}).get(attr)
                else:
                    # 1. Same file -> 2. Explicit `from x import y`
                    callee_id = file_symbols.get(pf.file_path, {}).get(raw)
                    if callee_id is None:
                        imported = py_symbol_aliases.get(pf.file_path, {}).get(raw)
                        if imported:
                            callee_id = file_symbols.get(imported[0], {}).get(imported[1])

            else:  # C++
                short = raw.split("::")[-1]
                # 1. Explicit Class::method
                if "::" in raw:
                    cls_name = raw.split("::")[-2]
                    callee_id = class_methods.get((cls_name, short))
                # 2. Same enclosing class
                if callee_id is None and enclosing_class:
                    callee_id = class_methods.get((enclosing_class, short))
                # 3. Same file
                if callee_id is None:
                    callee_id = file_symbols.get(pf.file_path, {}).get(short)
                # 4. Included headers and their companion .cpp files
                if callee_id is None:
                    for inc_file in cpp_includes.get(pf.file_path, []):
                        callee_id = file_symbols.get(inc_file, {}).get(short)
                        if callee_id is not None:
                            break
                # 5. Unique repo-wide internal symbol (handles obj.method() without full type inference)
                if callee_id is None:
                    candidates = global_by_short.get(short, [])
                    if len(candidates) == 1:
                        callee_id = candidates[0]

            if callee_id is None:
                graph.external_calls_skipped += 1
                continue

            edge = GraphEdge(caller_id=caller_id, callee_id=callee_id, call_line=call.call_line)
            if edge not in seen_edges:
                seen_edges.add(edge)
                graph.edges.append(edge)

    return graph


if __name__ == "__main__":
    import sys
    from repo_scanner import scan_repository
    from ast_extractor import parse_file

    target = sys.argv[1] if len(sys.argv) > 1 else "."
    parsed = [parse_file(sf.abs_path, sf.rel_path, sf.language) for sf in scan_repository(target)]
    g = build_call_graph(parsed)

    print(f"Files parsed:           {g.files_parsed}")
    print(f"Vertices (symbols):     {len(g.nodes)}")
    print(f"Internal edges:         {len(g.edges)}")
    print(f"External calls skipped: {g.external_calls_skipped}\n")

    print("Sample resolved edges:")
    for e in g.edges[:20]:
        u = g.nodes[e.caller_id]
        v = g.nodes[e.callee_id]
        print(f"  [{u.id} -> {v.id}] L{e.call_line}: {u.qualified_name}  -->  {v.qualified_name}")