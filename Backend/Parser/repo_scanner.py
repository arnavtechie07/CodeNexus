from dataclasses import dataclass
from pathlib import Path

SUPPORTED_EXTENSIONS = {
    ".py": "python",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".h": "cpp",
    ".hpp": "cpp",
}

IGNORED_DIRS = {
    ".git", ".venv", "venv", "__pycache__", "node_modules",
    "build", "dist", ".vs", ".vscode", "out",
}

@dataclass(frozen=True)
class SourceFile:
    abs_path: Path
    rel_path: str
    language: str

def scan_repository(repo_root: str | Path) -> list[SourceFile]:
    root = Path(repo_root).resolve()
    discovered: list[SourceFile] = []

    for path in root.rglob("*"):
        if any(part in IGNORED_DIRS for part in path.parts):
            continue
        if not path.is_file():
            continue

        lang = SUPPORTED_EXTENSIONS.get(path.suffix.lower())
        if lang is None:
            continue

        rel = path.relative_to(root).as_posix()
        discovered.append(SourceFile(abs_path=path, rel_path=rel, language=lang))

    return sorted(discovered, key=lambda f: f.rel_path)

if __name__ == "__main__":
    import sys
    target = sys.argv[1] if len(sys.argv) > 1 else "."
    files = scan_repository(target)
    print(f"Found {len(files)} source files in {target}:")
    for f in files:
        print(f"  [{f.language:6}] {f.rel_path}")