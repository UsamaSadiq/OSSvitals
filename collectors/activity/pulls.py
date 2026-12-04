"""One pull request reduced to the facts the activity measures need. Logins stay in memory: nothing here is published."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from collectors.health.automation import Automation
from collectors.health.timing import parse_github_dt

MAINTAINER_ASSOCIATIONS = frozenset({"OWNER", "MEMBER", "COLLABORATOR"})


@dataclass(frozen=True)
class Pull:
    repo: str
    author: str | None
    is_bot: bool
    is_maintainer: bool
    created: datetime
    merged: datetime | None
    closed: datetime | None
    first_response: datetime | None

    @property
    def is_open(self) -> bool:
        return self.closed is None and self.merged is None

    def open_at(self, moment: datetime) -> bool:
        ended = self.merged or self.closed
        return self.created <= moment and (ended is None or ended > moment)


def _responses(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [*((node.get("comments") or {}).get("nodes") or []), *((node.get("reviews") or {}).get("nodes") or [])]


def first_response(node: dict[str, Any], author: str | None, automation: Automation) -> datetime | None:
    """The first comment or review by a person other than the author."""
    times = [
        parse_github_dt(response.get("createdAt"))
        for response in _responses(node)
        if not automation.is_automation(response.get("author"))
        and (response.get("author") or {}).get("login", "").lower() != author
    ]
    return min((moment for moment in times if moment), default=None)


def parse_pull(repo: str, node: dict[str, Any], automation: Automation) -> Pull | None:
    created = parse_github_dt(node.get("createdAt"))
    if created is None:
        return None
    actor = node.get("author")
    author = ((actor or {}).get("login") or "").lower() or None
    return Pull(
        repo=repo,
        author=author,
        is_bot=automation.is_automation(actor),
        is_maintainer=node.get("authorAssociation") in MAINTAINER_ASSOCIATIONS,
        created=created,
        merged=parse_github_dt(node.get("mergedAt")),
        closed=parse_github_dt(node.get("closedAt")),
        first_response=first_response(node, author, automation),
    )
