from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from collectors.health.automation import DEFAULT_AUTOMATION_LOGINS, Automation


@dataclass(frozen=True)
class LinkCheck:
    enabled: bool = True
    max_links: int = 25
    timeout_seconds: float = 5.0


@dataclass(frozen=True)
class SnapshotSettings:
    """The ``snapshot`` block of a health tenant's health.yaml: whether and how this repository collects its data."""

    collect: bool = False
    exclude_repos: frozenset[str] = frozenset({".github"})
    include_forks: bool = False
    include_archived: bool = False
    young_repo_days: int = 90
    automation: Automation = Automation()
    link_check: LinkCheck = LinkCheck()

    @classmethod
    def from_config(cls, health: dict[str, Any]) -> SnapshotSettings:
        block = health.get("snapshot") or {}
        links = block.get("link_check") or {}
        extra_logins = {str(login).lower() for login in block.get("automation_logins") or []}
        return cls(
            collect=bool(block.get("collect", False)),
            exclude_repos=frozenset(block.get("exclude_repos", [".github"])),
            include_forks=bool(block.get("include_forks", False)),
            include_archived=bool(block.get("include_archived", False)),
            young_repo_days=int(block.get("young_repo_days", 90)),
            automation=Automation(DEFAULT_AUTOMATION_LOGINS | extra_logins),
            link_check=LinkCheck(
                enabled=bool(links.get("enabled", True)),
                max_links=int(links.get("max_links", 25)),
                timeout_seconds=float(links.get("timeout_seconds", 5.0)),
            ),
        )

    def tracks(self, repo: dict[str, Any]) -> bool:
        """Private repositories are never tracked, whatever token the run holds: the output is published."""
        return (
            not repo.get("private")
            and repo["name"] not in self.exclude_repos
            and (self.include_forks or not repo.get("fork"))
            and (self.include_archived or not repo.get("archived"))
        )
