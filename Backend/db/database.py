import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS repositories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    repo_path TEXT NOT NULL UNIQUE,
    files_parsed INTEGER NOT NULL,
    symbols_count INTEGER NOT NULL,
    edges_count INTEGER NOT NULL,
    external_calls_skipped INTEGER NOT NULL,
    parse_time_ms REAL NOT NULL,
    indexed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
    repo_id INTEGER NOT NULL,
    node_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    qualified_name TEXT NOT NULL,
    kind TEXT NOT NULL,
    file_path TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    PRIMARY KEY (repo_id, node_id),
    FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS edges (
    repo_id INTEGER NOT NULL,
    caller_id INTEGER NOT NULL,
    callee_id INTEGER NOT NULL,
    call_line INTEGER NOT NULL,
    PRIMARY KEY (repo_id, caller_id, callee_id, call_line),
    FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS file_churn (
    repo_id INTEGER NOT NULL,
    file_path TEXT NOT NULL,
    commit_count INTEGER NOT NULL,
    lines_added INTEGER NOT NULL,
    lines_deleted INTEGER NOT NULL,
    last_modified TEXT NOT NULL,
    authors_json TEXT NOT NULL,
    PRIMARY KEY (repo_id, file_path),
    FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_nodes_repo_file ON nodes(repo_id, file_path);
CREATE INDEX IF NOT EXISTS idx_edges_repo_caller ON edges(repo_id, caller_id);
CREATE INDEX IF NOT EXISTS idx_edges_repo_callee ON edges(repo_id, callee_id);
"""


class Database:
    def __init__(self, db_path: str | Path = "codenexus.db") -> None:
        self.db_path = Path(db_path)
        self.init_schema()

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(SCHEMA_SQL)

    def save_repository_graph(
        self,
        repo_path: str | Path,
        files_parsed: int,
        nodes: list[dict],
        edges: list[dict],
        external_calls_skipped: int,
        parse_time_ms: float,
        file_churn: dict[str, dict],
    ) -> int:
        resolved = Path(repo_path).resolve()
        repo_path_str = str(resolved)
        repo_name = resolved.name
        indexed_at = datetime.now(timezone.utc).isoformat()

        with self.connect() as conn:
            cur = conn.cursor()
            existing = cur.execute(
                "SELECT id FROM repositories WHERE repo_path = ?",
                (repo_path_str,),
            ).fetchone()

            if existing is not None:
                repo_id = int(existing["id"])
                cur.execute(
                    """
                    UPDATE repositories
                    SET name = ?, files_parsed = ?, symbols_count = ?, edges_count = ?,
                        external_calls_skipped = ?, parse_time_ms = ?, indexed_at = ?
                    WHERE id = ?
                    """,
                    (
                        repo_name,
                        files_parsed,
                        len(nodes),
                        len(edges),
                        external_calls_skipped,
                        parse_time_ms,
                        indexed_at,
                        repo_id,
                    ),
                )
                cur.execute("DELETE FROM nodes WHERE repo_id = ?", (repo_id,))
                cur.execute("DELETE FROM edges WHERE repo_id = ?", (repo_id,))
                cur.execute("DELETE FROM file_churn WHERE repo_id = ?", (repo_id,))
            else:
                cur.execute(
                    """
                    INSERT INTO repositories (
                        name, repo_path, files_parsed, symbols_count, edges_count,
                        external_calls_skipped, parse_time_ms, indexed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        repo_name,
                        repo_path_str,
                        files_parsed,
                        len(nodes),
                        len(edges),
                        external_calls_skipped,
                        parse_time_ms,
                        indexed_at,
                    ),
                )
                repo_id = int(cur.lastrowid)

            cur.executemany(
                """
                INSERT INTO nodes (
                    repo_id, node_id, name, qualified_name, kind, file_path, start_line, end_line
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        repo_id,
                        n["id"],
                        n["name"],
                        n["qualified_name"],
                        n["kind"],
                        n["file_path"],
                        n["start_line"],
                        n["end_line"],
                    )
                    for n in nodes
                ],
            )

            cur.executemany(
                """
                INSERT INTO edges (repo_id, caller_id, callee_id, call_line)
                VALUES (?, ?, ?, ?)
                """,
                [
                    (repo_id, e["caller_id"], e["callee_id"], e["call_line"])
                    for e in edges
                ],
            )

            cur.executemany(
                """
                INSERT INTO file_churn (
                    repo_id, file_path, commit_count, lines_added, lines_deleted,
                    last_modified, authors_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        repo_id,
                        path,
                        stats["commit_count"],
                        stats["lines_added"],
                        stats["lines_deleted"],
                        stats["last_modified"],
                        json.dumps(stats["authors"]),
                    )
                    for path, stats in file_churn.items()
                ],
            )

        return repo_id

    def list_repositories(self) -> list[dict]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM repositories ORDER BY indexed_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_repository(self, repo_id: int) -> dict | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT * FROM repositories WHERE id = ?",
                (repo_id,),
            ).fetchone()
            return dict(row) if row is not None else None

    def load_repository_graph(self, repo_id: int) -> dict | None:
        #Load repo metadata, dense 0..V-1 nodes, edges, and file churn in flat queries.
        with self.connect() as conn:
            repo_row = conn.execute(
                "SELECT * FROM repositories WHERE id = ?",
                (repo_id,),
            ).fetchone()
            if repo_row is None:
                return None

            node_rows = conn.execute(
                """
                SELECT node_id AS id, name, qualified_name, kind, file_path, start_line, end_line
                FROM nodes
                WHERE repo_id = ?
                ORDER BY node_id ASC
                """,
                (repo_id,),
            ).fetchall()

            edge_rows = conn.execute(
                """
                SELECT caller_id, callee_id, call_line
                FROM edges
                WHERE repo_id = ?
                """,
                (repo_id,),
            ).fetchall()

            churn_rows = conn.execute(
                """
                SELECT file_path, commit_count, lines_added, lines_deleted, last_modified, authors_json
                FROM file_churn
                WHERE repo_id = ?
                """,
                (repo_id,),
            ).fetchall()

        churn_map: dict[str, dict] = {}
        for r in churn_rows:
            churn_map[r["file_path"]] = {
                "commit_count": r["commit_count"],
                "lines_added": r["lines_added"],
                "lines_deleted": r["lines_deleted"],
                "last_modified": r["last_modified"],
                "authors": json.loads(r["authors_json"]),
            }

        return {
            "repo": dict(repo_row),
            "nodes": [dict(r) for r in node_rows],
            "edges": [dict(r) for r in edge_rows],
            "file_churn": churn_map,
        }

    def delete_repository(self, repo_id: int) -> bool:
        with self.connect() as conn:
            cur = conn.execute("DELETE FROM repositories WHERE id = ?", (repo_id,))
            return cur.rowcount > 0