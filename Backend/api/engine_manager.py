from dataclasses import dataclass
import threading

from Backend import codenexus_engine as ce
from Backend.db.database import Database


@dataclass(frozen=True)
class LoadedRepo:
    repo: dict
    nodes: list[dict]
    edges: list[dict]
    file_churn: dict[str, dict]
    engine: ce.GraphEngine


class EngineManager:
    #Thread-safe in-memory registry of C++20 GraphEngine instance.

    def __init__(self, db: Database) -> None:
        self._db = db
        self._lock = threading.RLock()
        self._cache: dict[int, LoadedRepo] = {}

    def _hydrate_from_db(self, repo_id: int) -> LoadedRepo | None:
        raw = self._db.load_repository_graph(repo_id)
        if raw is None:
            return None

        engine = ce.GraphEngine()
        edge_pairs = [(e["caller_id"], e["callee_id"]) for e in raw["edges"]]
        engine.build(len(raw["nodes"]), edge_pairs)

        return LoadedRepo(
            repo=raw["repo"],
            nodes=raw["nodes"],
            edges=raw["edges"],
            file_churn=raw["file_churn"],
            engine=engine,
        )

    def get(self, repo_id: int) -> LoadedRepo | None:
        with self._lock:
            cached = self._cache.get(repo_id)
            if cached is not None:
                return cached

            loaded = self._hydrate_from_db(repo_id)
            if loaded is not None:
                self._cache[repo_id] = loaded
            return loaded

    def reload(self, repo_id: int) -> LoadedRepo | None:
        with self._lock:
            loaded = self._hydrate_from_db(repo_id)
            if loaded is None:
                self._cache.pop(repo_id, None)
            else:
                self._cache[repo_id] = loaded
            return loaded

    def evict(self, repo_id: int) -> None:
        with self._lock:
            self._cache.pop(repo_id, None)