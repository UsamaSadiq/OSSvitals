import pytest

from dashboard.lib import config


@pytest.fixture
def layout(tmp_path, monkeypatch):
    (tmp_path / "_kinds" / "health").mkdir(parents=True)
    (tmp_path / "acme").mkdir()
    (tmp_path / "loner").mkdir()
    (tmp_path / "_kinds" / "health" / "strings.yaml").write_text("common:\n  a: kind\n  b: kind\n", encoding="utf-8")
    monkeypatch.setattr(config, "CONFIG_DIR", tmp_path)
    monkeypatch.setattr(config, "_tenant_kinds", lambda: {"acme": "health"})
    config._load_config.cache_clear()
    yield tmp_path
    config._load_config.cache_clear()


def test_a_tenant_without_its_own_file_gets_the_kind_default(layout):
    assert config.get_config("strings", "acme") == {"common": {"a": "kind", "b": "kind"}}


def test_a_tenant_file_is_merged_over_the_kind_default(layout):
    (layout / "acme" / "strings.yaml").write_text("common:\n  b: tenant\n", encoding="utf-8")
    assert config.get_config("strings", "acme") == {"common": {"a": "kind", "b": "tenant"}}


def test_an_org_outside_the_tenant_index_reads_only_its_own_folder(layout):
    assert config.get_config("strings", "loner") == {}


def test_every_tenant_in_the_index_has_a_known_kind():
    assert config.tenant_kind("openedx") == "health"
    assert config.tenant_kind("moneta") == "fleet"
    assert config.tenant_kind("not-a-tenant") is None


def test_patching_the_config_dir_moves_the_kind_defaults_too(layout):
    assert config.kinds_dir() == layout / "_kinds"



def test_a_tenant_without_a_proposed_method_compares_against_its_live_scoring(monkeypatch):
    from dashboard.lib import pipeline

    live = {"metrics": {"m": {"weight": 1}}}
    monkeypatch.setattr(pipeline, "get_config", lambda section, org: {})
    assert pipeline.proposed_scoring(live, "acme") is live


def test_the_openedx_yaml_metric_is_scored_for_openedx_only():
    kind_default = config.read_config_file(config.kinds_dir() / "health" / "scoring.yaml")
    assert "openedx_yaml_compliance" not in kind_default["metrics"]
    assert config.get_config("scoring", "openedx")["metrics"]["openedx_yaml_compliance"]["weight"] == 0.10


def test_every_health_tenant_scores_with_weights_that_total_one():
    from scripts.list_tenants import load_index

    for org in (org for org, tenant in load_index().items() if tenant["kind"] == "health"):
        weights = [metric["weight"] for metric in config.get_config("scoring", org)["metrics"].values()]
        assert abs(sum(weights) - 1.0) < 1e-9, org
