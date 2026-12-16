import re
import subprocess
from collections import Counter
from pathlib import Path

_BRACE_RENAME_RE = re.compile(r"\{[^{}]* => ([^{}]*)\}")


def _normalize_git_path(raw_path: str, git_prefix: str) -> str:
    # Normalize git numstat paths to forward-slash relative paths
    cleaned = _BRACE_RENAME_RE.sub(r"\1", raw_path.strip())
    if " => " in cleaned:
        cleaned = cleaned.split(" => ", 1)[1].strip()
    cleaned = cleaned.replace("\\", "/")
    if git_prefix and cleaned.startswith(git_prefix):
        cleaned = cleaned[len(git_prefix):]
    return cleaned.lstrip("/")


def analyze_git_churn(repo_path: str | Path, max_commits: int = 2000) -> dict[str, dict]:
    """
    Extract per-file commit count, added/deleted lines, last modified timestamp,
    and top authors from git history. Returns {} if repo_path is not a Git repo.
    """
    root = Path(repo_path).resolve()
    if not root.is_dir():
        return {}

    try:
        prefix_proc = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--show-prefix"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
    except FileNotFoundError:
        return {}

    if prefix_proc.returncode != 0:
        return {}

    git_prefix = prefix_proc.stdout.strip().replace("\\", "/")

    log_proc = subprocess.run(
        [
            "git",
            "-C",
            str(root),
            "log",
            f"-n{max_commits}",
            "--numstat",
            "--format=__COMMIT__|%an|%aI",
            "--",
            ".",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if log_proc.returncode != 0:
        return {}

    churn: dict[str, dict] = {}
    author_counts: dict[str, Counter] = {}
    current_author = ""
    current_date = ""

    for line in log_proc.stdout.splitlines():
        if not line:
            continue

        if line.startswith("__COMMIT__|"):
            parts = line.split("|", 2)
            current_author = parts[1].strip() if len(parts) > 1 else "unknown"
            current_date = parts[2].strip() if len(parts) > 2 else ""
            continue

        cols = line.split("\t")
        if len(cols) < 3:
            continue

        added_str, deleted_str, raw_file = cols[0], cols[1], cols[2]
        file_path = _normalize_git_path(raw_file, git_prefix)
        if not file_path:
            continue

        added = int(added_str) if added_str.isdigit() else 0
        deleted = int(deleted_str) if deleted_str.isdigit() else 0

        entry = churn.get(file_path)
        if entry is None:
            entry = {
                "commit_count": 0,
                "lines_added": 0,
                "lines_deleted": 0,
                # git log runs newest -> oldest, so first seen timestamp is last_modified
                "last_modified": current_date,
                "authors": [],
            }
            churn[file_path] = entry
            author_counts[file_path] = Counter()

        entry["commit_count"] += 1
        entry["lines_added"] += added
        entry["lines_deleted"] += deleted
        if current_author:
            author_counts[file_path][current_author] += 1

    for file_path, entry in churn.items():
        entry["authors"] = [name for name, _ in author_counts[file_path].most_common(5)]

    return churn


if __name__ == "__main__":
    import sys

    target = sys.argv[1] if len(sys.argv) > 1 else "."
    stats = analyze_git_churn(target)
    print(f"Git-tracked files with history: {len(stats)}")
    ranked = sorted(stats.items(), key=lambda kv: kv[1]["commit_count"], reverse=True)
    for path, s in ranked[:15]:
        print(
            f"  commits={s['commit_count']:3}  +{s['lines_added']:4}/-{s['lines_deleted']:4}  "
            f"last={s['last_modified'][:10]}  {path}"
        )