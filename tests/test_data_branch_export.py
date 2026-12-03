from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXPORT_SCRIPT = ROOT / "scripts" / "data_branch_export.sh"

TENANTS = {
    "pub": {"kind": "health", "site": "https://pub.ossvitals.org"},
    "explicit": {"kind": "fleet", "site": "https://explicit.ossvitals.org", "visibility": "public"},
    "draft": {"kind": "health", "site": "https://draft.ossvitals.org", "visibility": "draft"},
    "priv": {"kind": "fleet", "site": "https://priv.ossvitals.org", "visibility": "private"},
}
DATA_ORGS = ["pub", "explicit", "draft", "priv", "unlisted"]


def _git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def _commit_all(repo: Path, message: str) -> None:
    _git(repo, "add", "-A")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", message)


def _origin_with_data_branch(path: Path) -> Path:
    path.mkdir()
    _git(path, "init", "-q", "-b", "data")
    for org in DATA_ORGS:
        (path / org / "views").mkdir(parents=True)
        (path / org / "views" / "meta.json").write_text("{}")
        (path / org / "snapshot").mkdir()
        (path / org / "snapshot" / "raw.csv").write_text("x")
    _commit_all(path, "data")
    return path


def _checkout_with_index(path: Path, origin: Path) -> Path:
    path.mkdir()
    _git(path, "init", "-q", "-b", "main")
    _git(path, "remote", "add", "origin", str(origin))
    (path / "scripts").mkdir()
    shutil.copy(EXPORT_SCRIPT, path / "scripts" / EXPORT_SCRIPT.name)
    (path / "dashboard" / "config").mkdir(parents=True)
    (path / "dashboard" / "config" / "tenants.json").write_text(json.dumps(TENANTS))
    _commit_all(path, "main")
    return path


@pytest.fixture
def exported(tmp_path: Path) -> Path:
    if not shutil.which("jq"):
        pytest.skip("jq is not installed")
    origin = _origin_with_data_branch(tmp_path / "origin")
    checkout = _checkout_with_index(tmp_path / "checkout", origin)
    out = tmp_path / "out"
    subprocess.run(["bash", "scripts/data_branch_export.sh", str(out)], cwd=checkout, check=True, capture_output=True)
    return out


def test_only_public_tenants_listed_in_the_index_are_exported(exported: Path):
    assert sorted(entry.name for entry in exported.iterdir()) == ["explicit", "pub"]


def test_only_the_published_folders_of_a_tenant_are_exported(exported: Path):
    assert sorted(entry.name for entry in (exported / "pub").iterdir()) == ["views"]


def test_the_export_refuses_when_no_public_tenant_has_data(tmp_path: Path):
    if not shutil.which("jq"):
        pytest.skip("jq is not installed")
    origin = _origin_with_data_branch(tmp_path / "origin")
    checkout = _checkout_with_index(tmp_path / "checkout", origin)
    only_hidden = {org: TENANTS[org] for org in ("draft", "priv")}
    (checkout / "dashboard" / "config" / "tenants.json").write_text(json.dumps(only_hidden))
    out = tmp_path / "out"
    result = subprocess.run(["bash", "scripts/data_branch_export.sh", str(out)], cwd=checkout, capture_output=True)
    assert result.returncode != 0
    assert not out.exists() or not any(out.iterdir())
