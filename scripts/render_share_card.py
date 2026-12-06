#!/usr/bin/env python3
"""Render a tenant's link-preview card (1200x630 PNG) from its org_branding.yaml, with Playwright's Chromium.

    python scripts/render_share_card.py --org necoz

Writes web/public/brand/<org>/share.png; set ``share.image`` in the tenant's org_branding.yaml to publish it.
"""
from __future__ import annotations

import argparse
import base64
import html
import mimetypes
import sys
from pathlib import Path
from typing import Any

import yaml
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dashboard.lib.health_settings import enabled_collectors, load_settings  # noqa: E402
from scripts.list_tenants import load_index  # noqa: E402

PUBLIC = ROOT / "web" / "public"
FONT = ROOT / "web" / "node_modules" / "@fontsource-variable" / "source-sans-3" / "files" / "source-sans-3-latin-wght-normal.woff2"
WIDTH, HEIGHT = 1200, 630
DEFAULT_COLORS = {"page": "#0f172a", "text": "#f8fafc", "muted": "#94a3b8", "primary": "#60a5fa", "border": "#334155"}


def data_uri(path: Path) -> str:
    kind = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{kind};base64,{base64.b64encode(path.read_bytes()).decode()}"


def public_file(src: str | None) -> Path | None:
    if not src or not src.startswith("/"):
        return None
    path = (PUBLIC / src.lstrip("/")).resolve()
    return path if path.is_file() and PUBLIC.resolve() in path.parents else None


def image_tag(src: str | None, css_class: str) -> str:
    path = public_file(src)
    return f'<img class="{css_class}" src="{data_uri(path)}" alt="">' if path else ""


def palette(branding: dict[str, Any]) -> dict[str, str]:
    """The tenant's dark theme, or its brand colours for a tenant without one."""
    brand = branding.get("colors") or {}
    from_brand = {key: value for key, value in {"page": brand.get("primary"), "primary": brand.get("accent")}.items() if value}
    return {**DEFAULT_COLORS, **from_brand, **((branding.get("theme") or {}).get("dark") or {})}


def what_it_shows(org: str) -> str:
    kind = load_index()[org]["kind"]
    if kind == "fleet":
        return "Fork status against upstream, updated daily"
    if "activity" in enabled_collectors(load_settings(org)):
        return "Repository health and activity, updated daily"
    return "Repository health, graded daily"


def card_html(org: str, branding: dict[str, Any], what: str) -> str:
    colors = palette(branding)
    title = html.escape(str(branding.get("short_name") or branding.get("name") or org))
    tagline = html.escape(str(branding.get("tagline") or ""))
    font = f"@font-face {{ font-family: card; src: url({data_uri(FONT)}) format('woff2'); font-weight: 200 900; }}" if FONT.is_file() else ""
    return f"""<!doctype html><html><head><style>
{font}
* {{ box-sizing: border-box; margin: 0; }}
body {{ width: {WIDTH}px; height: {HEIGHT}px; background: {colors['page']}; color: {colors['text']};
  font-family: card, system-ui, sans-serif; display: flex; align-items: center; gap: 56px; padding: 64px 72px;
  border-bottom: 14px solid {colors['primary']}; }}
.text {{ flex: 1; display: flex; flex-direction: column; gap: 22px; }}
.brand {{ display: flex; align-items: center; gap: 24px; }}
.logo {{ width: 112px; height: 112px; image-rendering: pixelated; }}
h1 {{ font-size: 104px; font-weight: 800; line-height: 1; letter-spacing: -1px; }}
.tagline {{ font-size: 38px; line-height: 1.25; color: {colors['muted']}; }}
.what {{ font-size: 30px; font-weight: 600; color: {colors['primary']}; }}
.art {{ width: 380px; height: 380px; border-radius: 24px; border: 2px solid {colors['border']}; object-fit: cover; }}
</style></head><body>
<div class="text">
  <div class="brand">{image_tag((branding.get('logo') or {}).get('src'), 'logo')}<h1>{title}</h1></div>
  <p class="tagline">{tagline}</p>
  <p class="what">{html.escape(what)}</p>
</div>
{image_tag((branding.get('artwork') or {}).get('src'), 'art')}
</body></html>"""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--org", required=True)
    args = parser.parse_args()
    branding = yaml.safe_load((ROOT / "dashboard" / "config" / args.org / "org_branding.yaml").read_text(encoding="utf-8")) or {}
    target = PUBLIC / "brand" / args.org / "share.png"
    target.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT})
        page.set_content(card_html(args.org, branding, what_it_shows(args.org)), wait_until="load")
        page.screenshot(path=str(target))
        browser.close()
    print(f"Wrote {target.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
