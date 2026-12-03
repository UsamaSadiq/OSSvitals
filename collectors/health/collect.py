from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from collectors.github import GRAPHQL_NOT_FOUND
from collectors.health.row import RowBuilder
from collectors.health.settings import SnapshotSettings
from collectors.health.signals.files import COMMUNITY_FILES
from collectors.health.signals.readme import HttpLinkChecker, LinkChecker
from collectors.health.source import Source

logger = logging.getLogger(__name__)
ORG_DEFAULTS_REPO = ".github"


def org_community_files(source: Source, org: str, repo_names: set[str]) -> frozenset[str]:
    """Community files an org's public .github repository provides as defaults for every repository without its own."""
    if ORG_DEFAULTS_REPO not in repo_names:
        return frozenset()
    try:
        names = source.tree(org, ORG_DEFAULTS_REPO, "HEAD:") | source.tree(org, ORG_DEFAULTS_REPO, "HEAD:.github")
    except RuntimeError as error:
        logger.warning("%s/%s unreadable, so no org community defaults: %s", org, ORG_DEFAULTS_REPO, error)
        return frozenset()
    return frozenset(name for name in names if any(pattern.match(name) for pattern in COMMUNITY_FILES.values()))


def link_checker(settings: SnapshotSettings) -> LinkChecker | None:
    return HttpLinkChecker(settings.link_check.timeout_seconds) if settings.link_check.enabled else None


def _build_or_skip(builder: RowBuilder, org: str, name: str) -> dict[str, Any] | None:
    """A repository renamed or removed since the listing is skipped. Any other failure (an outage, a rate limit)
    stops the run: a snapshot missing repos would replace today's history block and drop them from every view."""
    try:
        row = builder.build(org, name)
    except RuntimeError as error:
        if GRAPHQL_NOT_FOUND not in str(error):
            raise
        logger.warning("Skipped %s/%s: %s", org, name, error)
        return None
    if row is None:
        logger.warning("Skipped %s/%s: GitHub returned no repository", org, name)
    return row


def collect_org(source: Source, github_org: str, settings: SnapshotSettings, now: datetime) -> list[dict[str, Any]]:
    source.require_organization(github_org)
    listed = source.repositories(github_org)
    public_names = {repo["name"] for repo in listed if not repo.get("private")}
    tracked = sorted(repo["name"] for repo in listed if settings.tracks(repo))
    builder = RowBuilder(source, settings, now, link_checker(settings), org_community_files(source, github_org, public_names))
    rows = (_build_or_skip(builder, github_org, name) for name in tracked)
    return [row for row in rows if row is not None]
