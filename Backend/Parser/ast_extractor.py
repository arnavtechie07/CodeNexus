from dataclasses import dataclass, field
from pathlib import Path
import tree_sitter_python as tspython
import tree_sitter_cpp as tscpp
from tree_sitter import Language, Parser, Node

PY_LANGUAGE = Language(tspython.language())
CPP_LANGUAGE = Language(tscpp.language())

@dataclass
class SymbolRecord:
    name: str
    qualified_name: str
    kind: str            # "class", "struct", "function", "method"
    file_path: str
    start_line: int      # 1-indexed
    end_line: int        # 1-indexed

@dataclass
class RawCall:
    caller_qualified_name: str
    callee_name: str
    call_line: int
    file_path: str

@dataclass
class ImportRecord:
    source_file: str
    target: str          # module name or header path
    imported_name: str | None = None
    alias: str | None = None

@dataclass
class FileParseResult:
    file_path: str
    language: str
    symbols: list[SymbolRecord] = field(default_factory=list)
    calls: list[RawCall] = field(default_factory=list)
    imports: list[ImportRecord] = field(default_factory=list)

def _text(src: bytes, node: Node | None) -> str:
    if node is None:
        return ""
    return src[node.start_byte:node.end_byte].decode("utf-8", errors="replace")

def _unwrap_cpp_func_name(src: bytes, decl: Node | None) -> str:
    """Peel pointer/reference declarators (e.g. Order* getOrder()) to reach the function name."""
    cur = decl
    while cur is not None:
        if cur.type == "function_declarator":
            inner = cur.child_by_field_name("declarator")
            return _text(src, inner)
        cur = cur.child_by_field_name("declarator")
    return ""

def _extract_call_name(src: bytes, func_node: Node | None, lang: str) -> str:
    if func_node is None:
        return ""
    if lang == "python":
        return _text(src, func_node)
    # C++: extract method name from obj.method() or ptr->method()
    if func_node.type == "field_expression":
        return _text(src, func_node.child_by_field_name("field"))
    return _text(src, func_node)

def parse_file(abs_path: Path, rel_path: str, language: str) -> FileParseResult:
    src = abs_path.read_bytes()
    parser = Parser(PY_LANGUAGE if language == "python" else CPP_LANGUAGE)
    tree = parser.parse(src)

    result = FileParseResult(file_path=rel_path, language=language)
    scope_stack: list[tuple[str, str]] = []  # (kind, name)

    def current_caller() -> str:
        if not scope_stack:
            return f"{rel_path}::<module>"
        return f"{rel_path}::" + "::".join(name for _, name in scope_stack)

    def dfs(node: Node) -> None:
        pushed = False

        # --- 1. Class / Struct Definitions ---
        if language == "python" and node.type == "class_definition":
            name = _text(src, node.child_by_field_name("name"))
            if name:
                scope_stack.append(("class", name))
                pushed = True
                result.symbols.append(SymbolRecord(
                    name=name,
                    qualified_name=current_caller(),
                    kind="class",
                    file_path=rel_path,
                    start_line=node.start_point.row + 1,
                    end_line=node.end_point.row + 1,
                ))

        elif language == "cpp" and node.type in ("class_specifier", "struct_specifier"):
            name = _text(src, node.child_by_field_name("name"))
            if name and node.child_by_field_name("body") is not None:
                kind = "class" if node.type == "class_specifier" else "struct"
                scope_stack.append((kind, name))
                pushed = True
                result.symbols.append(SymbolRecord(
                    name=name,
                    qualified_name=current_caller(),
                    kind=kind,
                    file_path=rel_path,
                    start_line=node.start_point.row + 1,
                    end_line=node.end_point.row + 1,
                ))

        # --- 2. Function / Method Definitions ---
        elif node.type == "function_definition":
            if language == "python":
                name = _text(src, node.child_by_field_name("name"))
            else:
                name = _unwrap_cpp_func_name(src, node.child_by_field_name("declarator"))

            if name:
                in_class = any(k in ("class", "struct") for k, _ in scope_stack) or ("::" in name)
                kind = "method" if in_class else "function"
                scope_stack.append((kind, name))
                pushed = True
                result.symbols.append(SymbolRecord(
                    name=name.split("::")[-1],
                    qualified_name=current_caller(),
                    kind=kind,
                    file_path=rel_path,
                    start_line=node.start_point.row + 1,
                    end_line=node.end_point.row + 1,
                ))

        # --- 3. Function Calls ---
        elif (language == "python" and node.type == "call") or (
            language == "cpp" and node.type == "call_expression"
        ):
            callee = _extract_call_name(src, node.child_by_field_name("function"), language)
            if callee:
                result.calls.append(RawCall(
                    caller_qualified_name=current_caller(),
                    callee_name=callee,
                    call_line=node.start_point.row + 1,
                    file_path=rel_path,
                ))

        # --- 4. Imports / C++ Includes ---
        elif language == "cpp" and node.type == "preproc_include":
            raw_path = _text(src, node.child_by_field_name("path")).strip('"<>')
            if raw_path:
                result.imports.append(ImportRecord(source_file=rel_path, target=raw_path))

        elif language == "python" and node.type == "import_statement":
            for child in node.named_children:
                if child.type == "dotted_name":
                    result.imports.append(ImportRecord(source_file=rel_path, target=_text(src, child)))
                elif child.type == "aliased_import":
                    mod = _text(src, child.child_by_field_name("name"))
                    alias = _text(src, child.child_by_field_name("alias"))
                    result.imports.append(ImportRecord(source_file=rel_path, target=mod, alias=alias))

        elif language == "python" and node.type == "import_from_statement":
            mod = _text(src, node.child_by_field_name("module_name"))
            for child in node.named_children:
                if child == node.child_by_field_name("module_name"):
                    continue
                if child.type == "dotted_name":
                    result.imports.append(ImportRecord(source_file=rel_path, target=mod, imported_name=_text(src, child)))
                elif child.type == "aliased_import":
                    sym = _text(src, child.child_by_field_name("name"))
                    alias = _text(src, child.child_by_field_name("alias"))
                    result.imports.append(ImportRecord(source_file=rel_path, target=mod, imported_name=sym, alias=alias))

        for child in node.named_children:
            dfs(child)

        if pushed:
            scope_stack.pop()

    dfs(tree.root_node)
    return result

if __name__ == "__main__":
    import sys
    from repo_scanner import scan_repository

    target = sys.argv[1] if len(sys.argv) > 1 else "."
    for sf in scan_repository(target):
        parsed = parse_file(sf.abs_path, sf.rel_path, sf.language)
        print(f"\n=== {parsed.file_path} ({parsed.language}) ===")
        print(f"  Imports ({len(parsed.imports)}): {[i.target for i in parsed.imports]}")
        print(f"  Symbols ({len(parsed.symbols)}):")
        for s in parsed.symbols:
            print(f"    [{s.kind:8}] {s.qualified_name} (L{s.start_line}-L{s.end_line})")
        print(f"  Calls ({len(parsed.calls)}):")
        for c in parsed.calls[:10]:
            print(f"    L{c.call_line}: {c.caller_qualified_name} -> {c.callee_name}")