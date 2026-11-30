from __future__ import annotations

import re
from datetime import datetime
from functools import cached_property
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable

from collectors.fleet import conflicts, fork
from collectors.fleet.repos import full_name, owner_of
from collectors.fleet.ranges import version_key
from collectors.fleet.release_gap import release_gap, tag_release_gap

if TYPE_CHECKING:
    from collectors.fleet.feeds import Feeds
    from collectors.fleet.settings import FleetSettings

Api = Callable[[str], Any]
MergedBy = Callable[[str, str, str], list[str] | None]


class ForkContext:
    """What the signals of one fork share. Each part is fetched once, and only when a signal asks for it."""

    def __init__(
        self,
        api: Api,
        org: str,
        app: dict[str, Any],
        settings: FleetSettings,
        now: datetime,
        merged_by: MergedBy = lambda *_: None,
        previous: dict[str, Any] | None = None,
        feeds: Feeds | None = None,
        workspace: Path | None = None,
    ) -> None:
        self.api = api
        self.org = org
        self.app = app
        self.settings = settings
        self.now = now
        self.merged_by = merged_by
        self.previous = previous
        self.feeds = feeds
        self.workspace = workspace
        self._clone: Path | Exception | None = None
        self.fork_owner = owner_of(org, app)
        self.full_name = full_name(org, app)
        self.base = f"repos/{self.full_name}"
        self.upstream = app["upstream"]
        self.owner = self.upstream.split("/")[0]
        self.production = app.get("production_branch", settings.production)
        self.staging = None if "production_branch" in app else settings.staging
        self.upstream_ref = f"{self.owner}:{app['upstream_branch']}"
        self.fork_pattern = re.compile(app.get("fork_release_tag", settings.fork_release_tag))
        self.upstream_pattern = re.compile(app["release_tag"]) if "release_tag" in app else None

    @cached_property
    def comparison(self) -> dict[str, Any]:
        comparison = self.api(f"{self.base}/compare/{self.upstream_ref}...{self.production}")
        if comparison is None:
            raise LookupError(f"cannot compare {self.upstream_ref} with {self.production}")
        return comparison

    @cached_property
    def merged_at(self) -> str:
        return self.comparison["merge_base_commit"]["commit"]["committer"]["date"]

    @cached_property
    def code_since(self) -> str:
        return fork.code_since(self.merged_at, self.fork_release["date"] if self.fork_release else None)

    @cached_property
    def tags(self) -> list[dict[str, Any]]:
        return fork.list_tags(self.api, self.base, self.fork_pattern)

    @cached_property
    def fork_release(self) -> dict[str, Any] | None:
        return fork.latest_fork_release(self.api, self.base, self.upstream_ref, self.tags, self.fork_pattern)

    @cached_property
    def upstream_releases(self) -> list[dict[str, Any]]:
        return fork.all_upstream_releases(self.api, self.upstream, self.upstream_pattern)

    @cached_property
    def upstream_release_tags(self) -> list[dict[str, Any]]:
        """Upstream's stable tags, which stand in for releases when it publishes none (Zammad); empty otherwise."""
        if self.upstream_releases:
            return []
        return fork.upstream_release_tags(self.api, self.upstream, self.upstream_pattern)

    @cached_property
    def upstream_release(self) -> dict[str, Any] | None:
        return fork.latest_upstream_release(self.api, self.upstream, self.upstream_releases, self.upstream_pattern, self.upstream_release_tags)

    @cached_property
    def highest_release_tag(self) -> str | None:
        """Upstream's highest release version, which on a multi-line upstream (a 6.0.x patch published after 7.0.0)
        is not its most recently published one."""
        names = [release["tag_name"] for release in self.upstream_releases] or [tag["name"] for tag in self.upstream_release_tags]
        return max(names, key=version_key, default=None)

    @property
    def fork_url(self) -> str:
        return f"https://github.com/{self.full_name}.git"

    @property
    def upstream_url(self) -> str:
        return f"https://github.com/{self.upstream}.git"

    @cached_property
    def clone_release_lookup(self) -> tuple[str | None, Exception | None]:
        """The upstream release the rest of the dashboard compares against: the app's ``release_tag`` line, every
        releases page, and the newest stable tag when upstream publishes no releases.

        A failed lookup is kept, not raised: only the forecast needs the release, the clone and other signals do not.
        """
        try:
            release = self.upstream_release
        except RuntimeError as error:
            return None, error
        return (release["tag"] if release else None), None

    @property
    def clone_release_tag(self) -> str | None:
        tag, error = self.clone_release_lookup
        if error:
            raise error
        return tag

    @property
    def clone(self) -> Path:
        """One blob-less clone holding our production branch and upstream's head and release, shared by the weekly
        signals of this fork; a failed clone fails each of them the same way instead of being retried."""
        if self._clone is None:
            self._clone = self._prepare_clone()
        if isinstance(self._clone, Exception):
            raise self._clone
        return self._clone

    def _prepare_clone(self) -> Path | Exception:
        if self.workspace is None:
            return RuntimeError("no clone workspace for this run")
        directory = self.workspace / "clone.git"
        try:
            conflicts.prepare_clone(directory, self.fork_url, self.production, self.upstream_url, self.app["upstream_branch"], self.clone_release_lookup[0])
        except RuntimeError as error:
            return error
        return directory

    @cached_property
    def upstream_repo(self) -> dict[str, Any] | None:
        return self.api(f"repos/{self.upstream}")

    @cached_property
    def upstream_advisories(self) -> list[dict[str, Any]]:
        return self.api(f"repos/{self.upstream}/security-advisories?per_page=100") or []

    @cached_property
    def base_ref(self) -> str:
        """Our latest release, or the production branch before the first one."""
        return self.fork_release["tag"] if self.fork_release else self.production

    @cached_property
    def base_release(self) -> str | None:
        return self._base_release_of(self.base_ref)

    @cached_property
    def production_base_release(self) -> str | None:
        """The upstream release in the history of the production branch, which can be newer than ``base_release``
        (computed from our latest release) when upstream was merged after our last release."""
        if self.base_ref == self.production:
            return self.base_release
        return self._base_release_of(self.production)

    def _base_release_of(self, ref: str) -> str | None:
        if self.upstream_releases:
            return fork.fork_base_release(self.api, self.base, self.upstream, ref, self.upstream_releases, self.merged_at, self._off_branch_from)
        return fork.fork_base_tag(self.api, self.base, self.upstream, ref, self.upstream_release_tags, self._off_branch_from)

    @property
    def _off_branch_from(self) -> str | None:
        return self.app["upstream_branch"] if self.app.get("release_commit_off_branch") else None

    @cached_property
    def release_gap(self) -> dict[str, Any] | None:
        if self.upstream_releases:
            return release_gap(self.base_release, self.base_ref, self.upstream_releases, self.now)
        return tag_release_gap(self.base_release, self.base_ref, self.upstream_release_tags, self.now, lambda tag: fork.tag_date(self.api, self.upstream, tag))
