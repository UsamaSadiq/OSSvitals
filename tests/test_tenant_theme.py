import json
import re
from pathlib import Path

import pytest

from dashboard.lib.config import read_config_file
from dashboard.lib.schema import validate_config_data
from scripts.list_tenants import load_index

ROOT = Path(__file__).resolve().parent.parent
WEB_TOKENS = ROOT / "web" / "src" / "theme" / "tenantTheme.ts"
SCHEMA = ROOT / "dashboard" / "config" / "schemas" / "org_branding.schema.json"

TEXT_PAIRS = [
    ("text", "page"),
    ("text", "surface"),
    ("text", "surface-alt"),
    ("muted", "page"),
    ("muted", "surface"),
    ("primary", "page"),
    ("primary", "surface"),
    ("on-primary", "sidebar-from"),
    ("on-primary", "sidebar-to"),
    ("table-head-text", "table-head-bg"),
]
GRAPHIC_PAIRS = [("chart-bar", "page"), ("chart-bar", "surface"), ("cat-1", "surface"), ("cat-2", "surface")]


def _luminance(colour: str) -> float:
    channels = [int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(foreground: str, background: str) -> float:
    lighter, darker = sorted((_luminance(foreground), _luminance(background)), reverse=True)
    return (lighter + 0.05) / (darker + 0.05)


def _branding(org: str) -> dict:
    return read_config_file(f"config/{org}/org_branding.yaml") or {}


def _themed_tenants() -> list[tuple[str, str, dict[str, str]]]:
    themed = []
    for org in load_index():
        theme = _branding(org).get("theme") or {}
        themed += [(org, name, values) for name, values in theme.items()]
    return themed


def test_the_schema_allows_exactly_the_tokens_the_web_app_applies():
    web = re.findall(r'^  "([a-z0-9-]+)",$', WEB_TOKENS.read_text(encoding="utf-8"), re.M)
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    assert schema["properties"]["theme"]["properties"]["dark"]["propertyNames"]["enum"] == web


def test_every_tenant_branding_validates_with_its_theme():
    for org in load_index():
        assert validate_config_data("org_branding", _branding(org), strict=True)


def test_a_theme_rejects_unknown_tokens_and_non_hex_colours():
    with pytest.raises(Exception):
        validate_config_data("org_branding", {"theme": {"dark": {"font-sans": "#000000"}}}, strict=True)
    with pytest.raises(Exception):
        validate_config_data("org_branding", {"theme": {"dark": {"page": "red"}}}, strict=True)


def test_necoz_has_a_theme():
    assert {name for org, name, _ in _themed_tenants() if org == "necoz"} == {"dark", "light"}


@pytest.mark.parametrize(("org", "theme", "values"), _themed_tenants())
def test_a_tenant_theme_keeps_text_readable(org, theme, values):
    for minimum, pairs in ((4.5, TEXT_PAIRS), (3.0, GRAPHIC_PAIRS)):
        for foreground, background in pairs:
            if foreground in values and background in values:
                ratio = contrast(values[foreground], values[background])
                assert ratio >= minimum, f"{org} {theme}: {foreground} on {background} is {ratio:.2f}:1"
