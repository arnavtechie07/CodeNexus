from __future__ import annotations

import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Mapping, Sequence



_SAFE_REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/~^-]{0,127}$")
_HUNK_HEADER_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")


@dataclass(frozen=True)
class DiffSummary:
    base_ref: str
    changed_files: list[str]
    changed_ranges: dict[str, list[tuple[int, int]]]


def validate_git_ref(base_ref: str) -> str:
    ref = base_ref.strip()
    if not ref or not _SAFE_REF_RE.match(ref) or ".." in ref and "..." not in ref and ref.startswith("."):
        raise ValueError(f"Invalid git reference: {base_ref!r}")
    return ref


def _normalize_rel_path(path_str: str) -> str:
    return path_str.replace("\\", "/").lstrip("./")


def parse_unified_diff(diff_text: str) -> dict[str, list[tuple[int, int]]]:
    
    changed_ranges: dict[str, list[tuple[int, int]]] = {}
    current_file: str | None = None

    for line in diff_text.splitlines():
        if line.startswith("+++ "):
            target = line[4:].strip()
            if target == "/dev/null":
                current_file = None
            elif target.startswith("b/"):
                current_file = _normalize_rel_path(target[2:])
                changed_ranges.setdefault(current_file, [])
            else:
                current_file = _normalize_rel_path(target)
                changed_ranges.setdefault(current_file, [])
            continue

        if current_file is None or not line.startswith("@@ "):
            continue

        match = _HUNK_HEADER_RE.match(line)
        if not match:
            continue

        new_start = int(match.group(1))
        new_count = int(match.group(2)) if match.group(2) is not None else 1

        if new_count == 0:
            
            anchor = max(1, new_start)
            changed_ranges[current_file].append((anchor, anchor))
        else:
            changed_ranges[current_file].append((new_start, new_start + new_count - 1))

    return changed_ranges


def get_git_diff_ranges(repo_path: str | Path, base_ref: str = "HEAD") -> DiffSummary:
    
    ref = validate_git_ref(base_ref)
    repo_dir = Path(repo_path).resolve()

    if not repo_dir.is_dir():
        raise ValueError(f"Repository path does not exist: {repo_dir}")

    # Verify if this directory is inside a git repository
    check = subprocess.run(
        ["git", "-C", str(repo_dir), "rev-parse", "--is-inside-work-tree"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=10,
    )
    if check.returncode != 0 or check.stdout.strip().lower() != "true":
        raise ValueError(f"Not a Git repository: {repo_dir}")

    
    proc = subprocess.run(
        [
            "git",
            "-C",
            str(repo_dir),
            "-c",
            "core.quotepath=false",
            "diff",
            "-U0",
            "--no-color",
            ref,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=15,
    )
    if proc.returncode != 0:
        err = proc.stderr.strip() or f"git diff failed for ref {ref!r}"
        raise ValueError(err)

    changed_ranges = parse_unified_diff(proc.stdout)
    changed_files = sorted(changed_ranges.keys())
    return DiffSummary(
        base_ref=ref,
        changed_files=changed_files,
        changed_ranges=changed_ranges,
    )


def map_diff_to_symbol_ids(
    nodes: Iterable[Mapping[str, object]],
    changed_ranges: Mapping[str, Sequence[tuple[int, int]]],
) -> list[int]:
    
    if not changed_ranges:
        return []

    normalized_ranges = {
        _normalize_rel_path(path): ranges for path, ranges in changed_ranges.items()
    }
    matched_ids: list[int] = []

    for node in nodes:
        file_path = _normalize_rel_path(str(node["file_path"]))
        ranges = normalized_ranges.get(file_path)
        if not ranges:
            continue

        start_line = int(node["start_line"])  
        end_line = int(node["end_line"])      

        if any(lo <= end_line and hi >= start_line for lo, hi in ranges):
            node_id = int(node.get("id", node.get("node_id")))  
            matched_ids.append(node_id)

    return sorted(set(matched_ids))