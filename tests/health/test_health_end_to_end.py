"""A collected snapshot for an org with none of openedx's extras scores and builds every view."""
from __future__ import annotations

import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

import pytest

from collectors.health.collect import collect_org
from collectors.health.settings import SnapshotSettings
from collectors.health.snapshot import write_snapshot
from dashboard.lib import config, fixtures, health_settings, kinds
from dashboard.lib.pipeline import score_org
from dashboard.lib.views_export import BUILDERS, BuildContext, write_views
from tests.health.test_health_collect import FakeSource

ROOT = Path(__file__).resolve().parents[2]
NOW = datetime(2026, 12, 3, tzinfo=timezone.utc)
ORG = "acme"
HEALTH_YAML = """snapshot:
  collect: true
pages: [/, /repos, /repo_detail, /failing_checks, /what_changed, /needing_attention, /glossary, /scoring]
"""
DATA_SOURCE_YAML = """csv_url: "https://example.invalid/acme/snapshot/dashboard_main.csv"
site_url: "https://acme.ossvitals.org"
github_org: "acme"
history_days: 90
expected_min_rows: 1
expected_min_columns: 10
"""


@pytest.fixture
def acme_config(tmp_path, monkeypatch):
    config_dir = tmp_path / "config"
    shutil.copytree(ROOT / "dashboard" / "config", config_dir, ignore=shutil.ignore_patterns("__pycache__"))
    tenant = config_dir / ORG
    tenant.mkdir()
    shutil.copy(config_dir / "openedx" / "org_branding.yaml", tenant / "org_branding.yaml")
    (tenant / "health.yaml").write_text(HEALTH_YAML, encoding="utf-8")
    (tenant / "data_source.yaml").write_text(DATA_SOURCE_YAML, encoding="utf-8")
    index = json.loads((config_dir / "tenants.json").read_text())
    index[ORG] = {"kind": "health", "site": "https://acme.ossvitals.org", "visibility": "draft"}
    (config_dir / "tenants.json").write_text(json.dumps(index))
    monkeypatch.setattr(config, "CONFIG_DIR", config_dir)
    monkeypatch.setattr(kinds, "CONFIG_DIR", config_dir)
    monkeypatch.setattr(config, "_tenant_kinds", lambda: {org: tenant["kind"] for org, tenant in index.items()})
    config._load_config.cache_clear()
    yield config_dir
    config._load_config.cache_clear()


@pytest.fixture
def views(acme_config, tmp_path, monkeypatch):
    settings = SnapshotSettings.from_config(health_settings.load_settings(ORG))
    assert settings.collect, "the acme health.yaml was not read"
    rows = collect_org(FakeSource(), ORG, settings, NOW)
    snapshot_dir = tmp_path / "snapshot"
    write_snapshot(rows, snapshot_dir, None, NOW.date(), 90)
    monkeypatch.setenv(fixtures.FIXTURE_DIR_ENV, str(snapshot_dir))
    out = tmp_path / "views"
    write_views(BuildContext(data=score_org(ORG), generated_at=NOW), out)
    return {path.name: json.loads(path.read_text(encoding="utf-8")) for path in out.iterdir() if path.is_file()}


def test_every_view_is_written_for_the_collected_org(views):
    assert set(views) == set(BUILDERS)
    assert {payload["metadata"]["org"] for payload in views.values()} == {ORG}


def test_the_collected_repo_is_scored_and_the_openedx_metric_is_absent(views):
    [repo] = views["repos.json"]["records"]
    assert repo["repo_name"] == "acme/kit"
    assert 0 <= repo["score_composite"] <= 100
    assert "openedx_yaml_compliance" not in repo["score_per_metric"]


def test_meta_lists_the_tenant_pages_and_github_org(views):
    meta = views["meta.json"]
    assert "/components" not in meta["pages"]
    assert meta["github_org"] == "acme"
