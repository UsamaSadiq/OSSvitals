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


class MissingRepositories(ValueError):
    """A repository the tenant names is gone. Collecting without it would drop it from the history and every view
    while the config still promises it, so the run stops and says which name to fix."""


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


def listed_repositories(source: Source, github_org: str, settings: SnapshotSettings) -> list[dict[str, Any]]:
    """Every repository of an org, or only the ones ``include_repos`` names. Naming them is what lets a personal
    account in: its owner chose those repos, so a user that merely shares a tenant's name is never collected."""
    if not settings.include_repos:
        source.require_organization(github_org)
        return source.repositories(github_org)
    # The account's .github repository, when it has one, supplies community files to the named repos as it does for an org.
    listed = source.named_repositories(github_org, settings.include_repos | {ORG_DEFAULTS_REPO})
    missing = settings.missing_repos(listed)
    if missing:
        raise MissingRepositories(f"{github_org} has no public {', '.join(missing)}; fix snapshot.include_repos")
    return listed


def collect_org(source: Source, github_org: str, settings: SnapshotSettings, now: datetime) -> list[dict[str, Any]]:
    listed = listed_repositories(source, github_org, settings)
    public_names = {repo["name"] for repo in listed if not repo.get("private")}
    tracked = sorted(repo["name"] for repo in listed if settings.tracks(repo))
    builder = RowBuilder(source, settings, now, link_checker(settings), org_community_files(source, github_org, public_names))
    rows = (_build_or_skip(builder, github_org, name) for name in tracked)
    return [row for row in rows if row is not None]
