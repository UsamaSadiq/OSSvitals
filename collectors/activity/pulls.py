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
    number: int
    author: str | None
    is_bot: bool
    is_maintainer: bool
    is_draft: bool
    merged_by_person: bool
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


def login_of(actor: dict[str, Any] | None) -> str:
    return ((actor or {}).get("login") or "").lower()


def _is_person_other_than(actor: dict[str, Any] | None, author: str | None, automation: Automation) -> bool:
    return not automation.is_automation(actor) and login_of(actor) != author


def is_maintainer_reply(item: dict[str, Any], author: str | None, automation: Automation, maintainers: frozenset[str]) -> bool:
    """Another contributor asking for an update is not an answer: only maintainers' comments and reviews count."""
    actor = item.get("author")
    return _is_maintainer(actor, item.get("authorAssociation"), maintainers) and _is_person_other_than(actor, author, automation)


def _reply_times(node: dict[str, Any], author: str | None, automation: Automation, maintainers: frozenset[str]) -> list[datetime | None]:
    comments = ((node.get("comments") or {}).get("nodes")) or []
    reviews = ((node.get("reviews") or {}).get("nodes")) or []
    times = [parse_github_dt(item.get("createdAt")) for item in comments if is_maintainer_reply(item, author, automation, maintainers)]
    times += [parse_github_dt(item.get("submittedAt")) for item in reviews if is_maintainer_reply(item, author, automation, maintainers)]
    if node.get("mergedAt") and login_of(node.get("mergedBy")) != author:
        times.append(parse_github_dt(node.get("mergedAt")))
    return times


def first_response(node: dict[str, Any], author: str | None, automation: Automation, maintainers: frozenset[str] = frozenset()) -> datetime | None:
    """The first maintainer comment or submitted review, or a merge by anyone but the author: a silent or automated
    merge answers the pull request too."""
    return min((moment for moment in _reply_times(node, author, automation, maintainers) if moment), default=None)


def _is_maintainer(actor: dict[str, Any] | None, association: str | None, maintainers: frozenset[str]) -> bool:
    """Members who keep their org membership private look like outsiders to the API; ``maintainers`` names them."""
    return association in MAINTAINER_ASSOCIATIONS or login_of(actor) in maintainers


def parse_pull(repo: str, node: dict[str, Any], automation: Automation, maintainers: frozenset[str] = frozenset()) -> Pull | None:
    created = parse_github_dt(node.get("createdAt"))
    if created is None:
        return None
    actor = node.get("author")
    author = login_of(actor) or None
    return Pull(
        repo=repo,
        number=int(node.get("number") or 0),
        author=author,
        is_bot=automation.is_automation(actor),
        is_maintainer=_is_maintainer(actor, node.get("authorAssociation"), maintainers),
        is_draft=bool(node.get("isDraft")),
        merged_by_person=bool(node.get("mergedAt")) and not automation.is_automation(node.get("mergedBy")),
        created=created,
        merged=parse_github_dt(node.get("mergedAt")),
        closed=parse_github_dt(node.get("closedAt")),
        first_response=first_response(node, author, automation, maintainers),
    )
