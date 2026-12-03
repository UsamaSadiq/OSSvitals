from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from collectors.health.row import RowBuilder
from collectors.health.settings import SnapshotSettings
from collectors.health.signals.files import COMMUNITY_FILES
from collectors.health.signals.readme import HttpLinkChecker, LinkChecker
from collectors.health.source import Source

logger = logging.getLogger(__name__)
ORG_DEFAULTS_REPO = ".github"


def org_community_files(source: Source, org: str) -> frozenset[str]:
    """Community files an org's .github repository provides as defaults for every repository without its own."""
    try:
        names = source.tree(org, ORG_DEFAULTS_REPO, "HEAD:") | source.tree(org, ORG_DEFAULTS_REPO, "HEAD:.github")
    except RuntimeError:
        return frozenset()
    return frozenset(name for name in names if any(pattern.match(name) for pattern in COMMUNITY_FILES.values()))


def link_checker(settings: SnapshotSettings) -> LinkChecker | None:
    return HttpLinkChecker(settings.link_check.timeout_seconds) if settings.link_check.enabled else None


def collect_org(source: Source, github_org: str, settings: SnapshotSettings, now: datetime) -> list[dict[str, Any]]:
    source.require_organization(github_org)
    tracked = sorted(repo["name"] for repo in source.repositories(github_org) if settings.tracks(repo))
    builder = RowBuilder(source, settings, now, link_checker(settings), org_community_files(source, github_org))
    rows = []
    for name in tracked:
        row = builder.build(github_org, name)
        if row is None:
            logger.warning("Skipped %s/%s: GitHub returned no repository", github_org, name)
            continue
        rows.append(row)
    return rows
