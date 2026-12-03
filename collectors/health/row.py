"""One repository's snapshot row: each signal adds its own columns, and one that fails leaves them blank."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Callable

from collectors.health.settings import SnapshotSettings
from collectors.health.signals.activity import WINDOW_DAYS, Activity
from collectors.health.signals.files import (
    RepoFiles,
    ci_columns,
    community_file_columns,
    dependency_tooling_columns,
)
from collectors.health.signals.history import contributor_count, release_count
from collectors.health.signals.metadata import metadata_columns
from collectors.health.signals.readme import LinkChecker, readme_columns
from collectors.health.source import Source, entry_names

Columns = dict[str, Any]
logger = logging.getLogger(__name__)


def guarded(repo: str, signal: str, collect: Callable[[], Columns]) -> Columns:
    """A GitHub call that fails leaves that signal's columns blank for the repo; a coding error still raises."""
    try:
        return collect()
    except RuntimeError as error:
        logger.warning("%s: %s left blank: %s", repo, signal, error)
        return {}


def repo_files(repository: dict[str, Any], org_community: frozenset[str]) -> RepoFiles:
    def text(alias: str) -> str | None:
        return (repository.get(alias) or {}).get("text")

    return RepoFiles(
        root=entry_names(repository.get("root")),
        dot_github=entry_names(repository.get("dotGithub")),
        docs=entry_names(repository.get("docs")),
        workflows=entry_names(repository.get("workflows")),
        dependabot_text=text("dependabotYml") or text("dependabotYaml"),
        package_json_text=text("packageJson"),
        org_community=org_community,
    )


@dataclass(frozen=True)
class RowBuilder:
    source: Source
    settings: SnapshotSettings
    now: datetime
    check_link: LinkChecker | None
    org_community: frozenset[str] = frozenset()

    def build(self, owner: str, name: str) -> Columns | None:
        repository = self.source.repository(owner, name)
        if not repository:
            return None
        files = repo_files(repository, self.org_community)
        community = community_file_columns(files)
        full_name = repository["nameWithOwner"]
        return {
            "repo_name": full_name,
            "TIMESTAMP": self.now.strftime("%Y-%m-%d"),
            **metadata_columns(repository),
            **Activity(self.settings.automation, self.now).columns(repository),
            **ci_columns(files),
            **dependency_tooling_columns(files),
            **community,
            **guarded(full_name, "readme", lambda: self._readme(owner, name, files, community["exists.SECURITY.md"])),
            **guarded(full_name, "releases", lambda: self._releases(owner, name, repository)),
            **guarded(full_name, "contributors", lambda: self._contributors(owner, name)),
        }

    def _readme(self, owner: str, name: str, files: RepoFiles, has_security_policy: bool) -> Columns:
        readme = files.readme_path()
        text = self.source.text(owner, name, f"HEAD:{readme}") if readme else None
        links = self.settings.link_check
        return readme_columns(text, has_security_policy, self.check_link, links.max_links)

    def _releases(self, owner: str, name: str, repository: dict[str, Any]) -> Columns:
        count = release_count(self.source.tags(owner, name), repository.get("createdAt"), self.now, self.settings.young_repo_days)
        return {} if count is None else {"github.release_count_12mo": count}

    def _contributors(self, owner: str, name: str) -> Columns:
        authors = self.source.commit_authors(owner, name, self.now - timedelta(days=WINDOW_DAYS))
        return {"github.contributor_count_90d": contributor_count(authors)}
