from dashboard.lib.config import get_config
from scripts.list_tenants import load_index, orgs_of_kind


def _descriptions(org: str) -> dict:
    return get_config("check_descriptions", org)["checks"]


def test_only_openedx_describes_its_checks_in_open_edx_terms():
    for org in orgs_of_kind(load_index(), "health"):
        if org == "openedx":
            continue
        checks = _descriptions(org)
        for name in ("readme.getting-help", "readme.security", "dependabot.exists"):
            text = f"{checks[name].get('description', '')} {checks[name].get('source_url', '')}"
            assert "Open edX" not in text and "openedx" not in text, f"{org} {name}: {text}"


def test_openedx_keeps_its_own_wording():
    checks = _descriptions("openedx")
    assert "Open edX" in checks["readme.getting-help"]["description"]
    assert "security@openedx.org" in checks["readme.security"]["description"]
    assert checks["dependabot.exists"]["source_url"].startswith("https://github.com/openedx/")
