import sqlite3
from pathlib import Path

import pytest
import subprocess
from fastapi.testclient import TestClient

from Backend.api.main import create_app


SAMPLE_PY = """
def core():
    return 42

def left():
    return core()

def right():
    return core()

def entry():
    return left() + right()

def ping():
    return pong()

def pong():
    return ping()

def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

def orphan():
    return 0
""".lstrip()

SAMPLE_CPP = """
int leaf_helper(int x) {
    return x + 1;
}

int cpp_compute(int x) {
    return leaf_helper(x);
}
""".lstrip()


@pytest.fixture()
def sample_repo(tmp_path: Path) -> Path:
    repo_dir = tmp_path / "mini_repo"
    repo_dir.mkdir()
    (repo_dir / "app.py").write_text(SAMPLE_PY, encoding="utf-8")
    (repo_dir / "math_utils.cpp").write_text(SAMPLE_CPP, encoding="utf-8")
    return repo_dir


@pytest.fixture()
def test_db_path(tmp_path: Path) -> Path:
    return tmp_path / "test_codenexus.db"


@pytest.fixture()
def client(test_db_path: Path) -> TestClient:
    app = create_app(db_path=test_db_path)
    return TestClient(app)


def _index_sample(client: TestClient, sample_repo: Path) -> tuple[int, dict[str, int]]:
    resp = client.post("/api/repos/index", json={"repo_path": str(sample_repo)})
    assert resp.status_code == 200, resp.text
    repo_id = resp.json()["id"]

    graph_resp = client.get(f"/api/repos/{repo_id}/graph")
    assert graph_resp.status_code == 200, graph_resp.text
    name_to_id = {n["name"]: n["id"] for n in graph_resp.json()["nodes"]}
    return repo_id, name_to_id


def test_health_check(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_index_is_idempotent_and_lists_repo(client: TestClient, sample_repo: Path) -> None:
    first = client.post("/api/repos/index", json={"repo_path": str(sample_repo)})
    assert first.status_code == 200
    first_data = first.json()
    assert first_data["files_parsed"] == 2
    assert first_data["symbols_count"] >= 10

    # Re-indexing the same path must reuse the same repo_id without duplicating rows
    second = client.post("/api/repos/index", json={"repo_path": str(sample_repo)})
    assert second.status_code == 200
    second_data = second.json()
    assert second_data["id"] == first_data["id"]
    assert second_data["symbols_count"] == first_data["symbols_count"]
    assert second_data["edges_count"] == first_data["edges_count"]

    listing = client.get("/api/repos")
    assert listing.status_code == 200
    assert len(listing.json()) == 1


def test_index_validation_errors(client: TestClient, tmp_path: Path) -> None:
    # Non-existent directory -> 400
    missing = client.post("/api/repos/index", json={"repo_path": str(tmp_path / "does_not_exist")})
    assert missing.status_code == 400

    # Empty repo_path -> Pydantic 422
    empty = client.post("/api/repos/index", json={"repo_path": ""})
    assert empty.status_code == 422


def test_blast_radius_full_and_depth_limited(client: TestClient, sample_repo: Path) -> None:
    repo_id, ids = _index_sample(client, sample_repo)

    # Full blast radius of core: depth 1 = {left, right}, depth 2 = {entry}
    full = client.get(f"/api/repos/{repo_id}/blast-radius/{ids['core']}")
    assert full.status_code == 200
    body = full.json()
    assert body["total_affected"] == 3
    assert body["query_time_us"] >= 0
    depth_by_name = {item["node"]["name"]: item["depth"] for item in body["affected"]}
    assert depth_by_name == {"left": 1, "right": 1, "entry": 2}

    # Depth-limited (max_depth=1): only {left, right}
    limited = client.get(f"/api/repos/{repo_id}/blast-radius/{ids['core']}?max_depth=1")
    assert limited.status_code == 200
    assert limited.json()["total_affected"] == 2
    assert {item["node"]["name"] for item in limited.json()["affected"]} == {"left", "right"}

    # max_depth=0 -> empty
    zero = client.get(f"/api/repos/{repo_id}/blast-radius/{ids['core']}?max_depth=0")
    assert zero.status_code == 200
    assert zero.json()["total_affected"] == 0


def test_cycles_separates_mutual_from_self_recursion(client: TestClient, sample_repo: Path) -> None:
    repo_id, _ = _index_sample(client, sample_repo)

    resp = client.get(f"/api/repos/{repo_id}/cycles")
    assert resp.status_code == 200
    data = resp.json()

    assert data["circular_dependency_count"] == 1
    cycle_names = {n["name"] for n in data["circular_dependencies"][0]["nodes"]}
    assert cycle_names == {"ping", "pong"}

    assert data["self_recursive_count"] == 1
    assert data["self_recursive_nodes"][0]["name"] == "factorial"


def test_shortest_call_path_reachable_and_unreachable(client: TestClient, sample_repo: Path) -> None:
    repo_id, ids = _index_sample(client, sample_repo)

    # Reachable in Python: entry -> left/right -> core (2 hops)
    ok = client.get(f"/api/repos/{repo_id}/path?src={ids['entry']}&dst={ids['core']}")
    assert ok.status_code == 200
    ok_data = ok.json()
    assert ok_data["reachable"] is True
    assert ok_data["hops"] == 2
    assert ok_data["path"][0]["name"] == "entry"
    assert ok_data["path"][-1]["name"] == "core"

    # Reachable in C++: cpp_compute -> leaf_helper (1 hop)
    cpp_ok = client.get(f"/api/repos/{repo_id}/path?src={ids['cpp_compute']}&dst={ids['leaf_helper']}")
    assert cpp_ok.status_code == 200
    assert cpp_ok.json()["reachable"] is True
    assert cpp_ok.json()["hops"] == 1

    # Unreachable: core -> orphan
    no_path = client.get(f"/api/repos/{repo_id}/path?src={ids['core']}&dst={ids['orphan']}")
    assert no_path.status_code == 200
    assert no_path.json()["reachable"] is False
    assert no_path.json()["path"] == []


def test_hotspots_ranks_core_first(client: TestClient, sample_repo: Path) -> None:
    repo_id, _ = _index_sample(client, sample_repo)

    resp = client.get(f"/api/repos/{repo_id}/hotspots?top_k=5&sort_by=fan_in")
    assert resp.status_code == 200
    hotspots = resp.json()["hotspots"]
    assert len(hotspots) == 5
    # core has in_degree=2 (called by left and right), highest in mini_repo
    assert hotspots[0]["node"]["name"] == "core"
    assert hotspots[0]["in_degree"] == 2


def test_snippet_extraction_and_missing_file_404(client: TestClient, sample_repo: Path) -> None:
    repo_id, ids = _index_sample(client, sample_repo)

    resp = client.get(f"/api/repos/{repo_id}/snippet/{ids['cpp_compute']}?context_lines=0")
    assert resp.status_code == 200
    body = resp.json()
    assert "cpp_compute" in body["code"]
    assert "leaf_helper" in body["code"]

    # Delete the file on disk after indexing -> clean 404 (not 500)
    (sample_repo / "math_utils.cpp").unlink()
    missing = client.get(f"/api/repos/{repo_id}/snippet/{ids['cpp_compute']}")
    assert missing.status_code == 404


def test_snippet_blocks_path_traversal(
    client: TestClient,
    sample_repo: Path,
    test_db_path: Path,
    tmp_path: Path,
) -> None:
    repo_id, ids = _index_sample(client, sample_repo)

    # Create a file outside repo_root and tamper with a node's file_path in SQLite
    secret_file = tmp_path / "outside_secret.txt"
    secret_file.write_text("TOP_SECRET", encoding="utf-8")

    conn = sqlite3.connect(test_db_path)
    conn.execute(
        "UPDATE nodes SET file_path = ? WHERE repo_id = ? AND node_id = ?",
        ("../outside_secret.txt", repo_id, ids["core"]),
    )
    conn.commit()
    conn.close()

    # Fresh app instance so EngineManager reloads the tampered row from SQLite
    fresh_client = TestClient(create_app(db_path=test_db_path))
    resp = fresh_client.get(f"/api/repos/{repo_id}/snippet/{ids['core']}")
    assert resp.status_code == 403


def test_lazy_hydration_across_server_restart(
    client: TestClient,
    sample_repo: Path,
    test_db_path: Path,
) -> None:
    repo_id, ids = _index_sample(client, sample_repo)

    # Simulate Uvicorn restart with a brand-new FastAPI app & empty EngineManager
    restarted_client = TestClient(create_app(db_path=test_db_path))
    resp = restarted_client.get(f"/api/repos/{repo_id}/blast-radius/{ids['core']}")
    assert resp.status_code == 200
    assert resp.json()["total_affected"] == 3


def test_not_found_and_delete_repo(client: TestClient, sample_repo: Path) -> None:
    repo_id, _ = _index_sample(client, sample_repo)

    assert client.get("/api/repos/9999/graph").status_code == 404
    assert client.get(f"/api/repos/{repo_id}/blast-radius/9999").status_code == 404

    deleted = client.delete(f"/api/repos/{repo_id}")
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True, "repo_id": repo_id}

    # Evicted from cache and removed from SQLite
    assert client.get(f"/api/repos/{repo_id}/graph").status_code == 404
    assert client.delete(f"/api/repos/{repo_id}").status_code == 404

def test_diff_blast_radius_maps_uncommitted_edits(client: TestClient, sample_repo: Path) -> None:
    # Turn sample_repo into a real Git repo with an initial commit
    subprocess.run(["git", "-C", str(sample_repo), "init"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(sample_repo), "config", "user.email", "test@codenexus.dev"], check=True)
    subprocess.run(["git", "-C", str(sample_repo), "config", "user.name", "CodeNexus Test"], check=True)
    subprocess.run(["git", "-C", str(sample_repo), "add", "."], check=True)
    subprocess.run(["git", "-C", str(sample_repo), "commit", "-m", "init"], check=True, capture_output=True)

    repo_id, _ = _index_sample(client, sample_repo)

    # Clean working tree -> 0 modified symbols, 0 affected
    clean = client.get(f"/api/repos/{repo_id}/diff-blast?base_ref=HEAD")
    assert clean.status_code == 200
    assert clean.json()["modified_symbols"] == []
    assert clean.json()["total_affected"] == 0

    # Edit only `core()` in app.py without committing
    app_py = sample_repo / "app.py"
    app_py.write_text(app_py.read_text(encoding="utf-8").replace("return 42", "return 99"), encoding="utf-8")

    dirty = client.get(f"/api/repos/{repo_id}/diff-blast?base_ref=HEAD")
    assert dirty.status_code == 200
    body = dirty.json()
    assert [s["name"] for s in body["modified_symbols"]] == ["core"]
    assert body["total_affected"] == 3
    depth_by_name = {item["node"]["name"]: item["depth"] for item in body["affected"]}
    assert depth_by_name == {"left": 1, "right": 1, "entry": 2}

    # Block argument injection refs -> 400
    bad_ref = client.get(f"/api/repos/{repo_id}/diff-blast?base_ref=--exec=calc")
    assert bad_ref.status_code == 400