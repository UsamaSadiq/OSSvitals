import json
from pathlib import Path
from urllib.parse import urlparse

from collectors.fleet.settings import load_settings
from dashboard.lib.config import CONFIG_DIR
import pytest
import yaml
from jsonschema import ValidationError

from dashboard.lib.schema import validate_config_data
from scripts.list_tenants import DRAFT, PRIVATE, PUBLIC, is_private, load_index, orgs_collecting_snapshots, orgs_of_kind, orgs_with, orgs_with_own_site, REPUBLISHER, own_sites, visibility_of

ROOT = Path(__file__).resolve().parents[1]
WRANGLER = ROOT / "web" / "wrangler.json"
GATE_WRANGLER = ROOT / "gate" / "wrangler.json"


def _hosts(tenants) -> set[str]:
    return {urlparse(tenant["site"]).hostname for tenant in tenants}


def _routes(wrangler: Path) -> set[str]:
    return {route["pattern"] for route in json.loads(wrangler.read_text())["routes"]}


def _public(index):
    return [tenant for tenant in index.values() if visibility_of(tenant) == PUBLIC]


def _private(index):
    return [tenant for tenant in index.values() if is_private(tenant)]


def _draft(index):
    return [tenant for tenant in index.values() if visibility_of(tenant) == DRAFT]


def test_the_index_validates_and_every_public_org_has_a_config_folder():
    index = load_index()
    assert all((CONFIG_DIR / org / "org_branding.yaml").is_file() for org, tenant in index.items() if not is_private(tenant))


def test_a_private_tenant_keeps_its_config_out_of_this_public_repository():
    """Its runner repository holds the config; a folder here would publish the names of its private repos."""
    assert not any((CONFIG_DIR / org).exists() for org in orgs_with(load_index(), visibility=PRIVATE))


def test_every_fleet_tenant_has_working_settings_and_an_app_inventory():
    for org in orgs_of_kind(load_index(), "fleet"):
        assert load_settings(org).org == org
        assert (CONFIG_DIR / org / "apps.yaml").is_file()


def test_every_site_is_the_orgs_own_subdomain():
    """The web app picks the tenant from the subdomain; any other host falls back to openedx."""
    assert all(urlparse(tenant["site"]).hostname == f"{org}.ossvitals.org" for org, tenant in load_index().items())


def _own_site(index):
    own = set(orgs_with_own_site(index))
    return [tenant for org, tenant in index.items() if org in own]


def test_public_sites_are_routed_by_the_web_worker_and_private_ones_only_by_the_gate():
    index = load_index()
    shared = [tenant for tenant in _public(index) if tenant not in _own_site(index)]
    assert _hosts(shared) <= _routes(WRANGLER)
    assert _hosts(_private(index)) <= _routes(GATE_WRANGLER)
    assert not _hosts(_private(index)) & _routes(WRANGLER)
    assert not _hosts(_public(index)) & _routes(GATE_WRANGLER)


def test_draft_sites_are_routed_by_neither_worker():
    index = load_index()
    assert not _hosts(_draft(index)) & (_routes(WRANGLER) | _routes(GATE_WRANGLER))


def test_every_public_health_tenant_but_openedx_collects_its_own_snapshot():
    """openedx reads the Maintenance Working Group's published snapshot; any other health tenant has none to read."""
    index = load_index()
    assert set(orgs_of_kind(index, "health")) - {"openedx"} == set(orgs_collecting_snapshots(index))


def test_orgs_of_kind_lists_only_that_kind_in_order():
    index = {"b": {"kind": "fleet"}, "a": {"kind": "fleet"}, "c": {"kind": "health"}}
    assert orgs_of_kind(index, "fleet") == ["a", "b"]


def test_public_workflows_never_list_a_private_tenant():
    index = {"a": {"kind": "fleet"}, "p": {"kind": "fleet", "visibility": "private"}}
    assert orgs_of_kind(index, "fleet") == ["a"]
    assert orgs_with(index, visibility=PRIVATE) == ["p"]


def test_public_workflows_never_list_a_draft_tenant():
    index = {"a": {"kind": "health"}, "d": {"kind": "health", "visibility": "draft"}}
    assert orgs_of_kind(index, "health") == ["a"]
    assert orgs_with(index, visibility=DRAFT) == ["d"]


def test_the_schema_accepts_a_draft_tenant_without_sign_in_rules():
    validate_config_data("tenants", {"d": {"kind": "health", "site": "https://d.ossvitals.org", "visibility": "draft"}}, strict=True)


def test_the_schema_rejects_sign_in_rules_on_a_draft_tenant():
    draft = {"kind": "health", "site": "https://d.ossvitals.org", "visibility": "draft", "access": {"email_domains": ["d.com"]}}
    with pytest.raises(ValidationError):
        validate_config_data("tenants", {"d": draft}, strict=True)


PRIVATE_SITE = {"kind": "fleet", "site": "https://p.ossvitals.org", "visibility": "private"}


@pytest.mark.parametrize(
    "tenant",
    [
        PRIVATE_SITE,
        {**PRIVATE_SITE, "access": {"email_domains": []}},
        {**PRIVATE_SITE, "access": {"email_domains": ["Not A Domain"]}},
        {"kind": "fleet", "site": "https://a.ossvitals.org", "access": {"email_domains": ["a.com"]}},
    ],
)
def test_the_schema_requires_sign_in_rules_exactly_for_private_tenants(tenant):
    with pytest.raises(ValidationError):
        validate_config_data("tenants", {"p": tenant}, strict=True)


def test_the_schema_accepts_a_private_tenant_with_email_domains():
    validate_config_data("tenants", {"p": {**PRIVATE_SITE, "access": {"email_domains": ["example.com", "example.org"]}}}, strict=True)


def test_only_public_health_tenants_with_collection_on_are_listed_for_snapshots():
    from scripts.list_tenants import orgs_collecting_snapshots

    index = {
        "on": {"kind": "health"},
        "off": {"kind": "health"},
        "draft": {"kind": "health", "visibility": "draft"},
        "fleet": {"kind": "fleet"},
    }
    collecting = {"on", "draft", "fleet"}

    def health_settings(org):
        return {"snapshot": {"collect": org in collecting}}

    assert orgs_collecting_snapshots(index, health_settings) == ["on"]


def test_every_tenant_listed_for_snapshots_reads_the_snapshot_published_for_it():
    from dashboard.lib.config import get_config
    from scripts.list_tenants import orgs_collecting_snapshots

    for org in orgs_collecting_snapshots(load_index()):
        data_source = get_config("data_source", org)
        assert data_source.get("github_org"), org
        assert data_source["csv_url"].endswith(f"/data/{org}/snapshot/dashboard_main.csv"), org


def test_necoz_collects_from_the_necoz_oss_org_not_the_unrelated_user():
    from dashboard.lib.config import get_config

    assert get_config("data_source", "necoz")["github_org"] == "necoz-oss"
    assert visibility_of(load_index()["necoz"]) == PUBLIC


def test_a_tenant_with_its_own_build_is_left_off_the_shared_worker():
    """deploy-web.yml deploys it to its own Worker; two Workers cannot hold one custom domain."""
    assert not _hosts(_own_site(load_index())) & _routes(WRANGLER)


def test_only_public_tenants_with_a_share_card_get_their_own_build():
    index = {"a": {"kind": "health", "site": "x"}, "b": {"kind": "health", "site": "y"}, "c": {"kind": "health", "site": "z", "visibility": "draft"}}
    image_of = lambda org: None if org == "a" else f"/brand/{org}/share.png"  # noqa: E731
    assert orgs_with_own_site(index, image_of) == ["b"]
    assert own_sites(index, image_of) == [{"org": "b", "image": "/brand/b/share.png", "republisher": "Build scores"}]


def test_an_own_site_names_the_workflow_that_republishes_its_card():
    index = {"h": {"kind": "health", "site": "x"}, "f": {"kind": "fleet", "site": "y"}}
    sites = own_sites(index, lambda org: f"/brand/{org}/share.png")
    assert {site["org"]: site["republisher"] for site in sites} == {"h": "Build scores", "f": "Collect fleet status"}


def test_every_republisher_is_a_workflow_deploy_web_runs_after():
    workflows = ROOT / ".github" / "workflows"
    triggers = yaml.safe_load((workflows / "deploy-web.yml").read_text())[True]["workflow_run"]["workflows"]
    names = {yaml.safe_load(path.read_text())["name"] for path in workflows.glob("*.yml")}
    assert set(REPUBLISHER.values()) <= set(triggers) & names
