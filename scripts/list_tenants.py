#!/usr/bin/env python3
"""Print tenant orgs as a JSON array, for a workflow matrix: one kind's public tenants (optionally only the health
tenants whose snapshot this repository collects, or only those deployed from their own build), or every private or
draft tenant."""
from __future__ import annotations

import argparse
import json
import sys
from typing import Any, Callable

from dashboard.lib.config import CONFIG_DIR, read_config_file
from dashboard.lib.health_settings import load_settings
from dashboard.lib.schema import validate_config_data

INDEX_PATH = CONFIG_DIR / "tenants.json"
PUBLIC = "public"
PRIVATE = "private"
DRAFT = "draft"


def load_index() -> dict[str, Any]:
    index = read_config_file(INDEX_PATH)
    validate_config_data("tenants", index, strict=True)
    return index


def visibility_of(tenant: dict[str, Any]) -> str:
    return tenant.get("visibility", PUBLIC)


def is_private(tenant: dict[str, Any]) -> bool:
    return visibility_of(tenant) == PRIVATE


def orgs_with(index: dict[str, Any], *, kind: str | None = None, visibility: str = PUBLIC) -> list[str]:
    return sorted(
        org for org, tenant in index.items() if visibility_of(tenant) == visibility and (kind is None or tenant["kind"] == kind)
    )


def orgs_of_kind(index: dict[str, Any], kind: str) -> list[str]:
    """Public tenants only: the workflows of this repository never collect or publish a private or draft one."""
    return orgs_with(index, kind=kind)


HealthSettings = Callable[[str], dict[str, Any]]


def collects_snapshot(org: str, health_settings: HealthSettings = load_settings) -> bool:
    return bool(health_settings(org)["snapshot"]["collect"])


def orgs_collecting_snapshots(index: dict[str, Any], health_settings: HealthSettings = load_settings) -> list[str]:
    """Public health tenants whose repo-health snapshot this repository collects, for collect-health.yml."""
    return [org for org in orgs_of_kind(index, "health") if collects_snapshot(org, health_settings)]


def has_share_card(org: str) -> bool:
    branding = read_config_file(CONFIG_DIR / org / "org_branding.yaml") or {}
    return bool((branding.get("share") or {}).get("image"))


def orgs_with_own_site(index: dict[str, Any], share_card: Callable[[str], bool] = has_share_card) -> list[str]:
    """Public tenants deployed from their own single-tenant build, so link previews carry their share card; the
    shared web Worker must not route their hosts."""
    return [org for org in orgs_with(index) if share_card(org)]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", choices=["health", "fleet"])
    parser.add_argument("--visibility", choices=[PUBLIC, PRIVATE, DRAFT], default=PUBLIC)
    parser.add_argument("--snapshot", action="store_true", help="Only public health tenants with snapshot.collect on.")
    parser.add_argument("--own-site", action="store_true", help="Only public tenants with a share card, deployed from their own build.")
    args = parser.parse_args()
    if args.own_site:
        print(json.dumps(orgs_with_own_site(load_index())))
        return 0
    if args.snapshot and (args.kind or args.visibility != PUBLIC):
        parser.error("--snapshot lists public health tenants only; drop --kind and --visibility")
    if args.snapshot:
        print(json.dumps(orgs_collecting_snapshots(load_index())))
        return 0
    print(json.dumps(orgs_with(load_index(), kind=args.kind, visibility=args.visibility)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
