"""Pure measures over parsed pull requests. Counts, shares and medians only: no account is named."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median
from typing import Any, Iterable

from collectors.activity.months import month_end, month_key
from collectors.activity.pulls import Pull

HOUR = 3600


@dataclass(frozen=True)
class Thresholds:
    quiet_days: int = 30
    waiting_days: int = 14
    recent_days: int = 90


def people(pulls: Iterable[Pull]) -> list[Pull]:
    return [pull for pull in pulls if not pull.is_bot and pull.author]


def hours(start: datetime, end: datetime | None) -> float | None:
    return None if end is None else max((end - start).total_seconds(), 0) / HOUR


def median_or_none(values: Iterable[float | None]) -> float | None:
    present = [value for value in values if value is not None]
    return round(median(present), 1) if present else None


def share(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def first_month_by_author(pulls: Iterable[Pull]) -> dict[str, str]:
    first: dict[str, str] = {}
    for pull in sorted(pulls, key=lambda item: item.created):
        first.setdefault(pull.author, month_key(pull.created))
    return first


def month_row(key: str, pulls: list[Pull], now: datetime, first_month: dict[str, str]) -> dict[str, Any]:
    opened = [pull for pull in pulls if month_key(pull.created) == key]
    merged = [pull for pull in pulls if pull.merged and month_key(pull.merged) == key]
    closed_unmerged = [pull for pull in pulls if pull.closed and not pull.merged and month_key(pull.closed) == key]
    by_people = people(opened)
    authors = {pull.author for pull in by_people}
    merged_by_people = people(merged)
    return {
        "month": key,
        "opened": len(opened),
        "merged": len(merged),
        "closed_unmerged": len(closed_unmerged),
        "open_at_end": sum(pull.open_at(month_end(key, now)) for pull in pulls),
        "median_first_response_hours": median_or_none(hours(pull.created, pull.first_response) for pull in by_people),
        "median_merge_hours": median_or_none(hours(pull.created, pull.merged) for pull in by_people if pull.merged),
        "active_authors": len(authors),
        "new_authors": sum(first_month[author] == key for author in authors),
        "returning_authors": sum(first_month[author] != key for author in authors),
        "outside_merged_share": share(sum(not pull.is_maintainer for pull in merged_by_people), len(merged_by_people)),
    }


def monthly(pulls: list[Pull], months: list[str], now: datetime) -> list[dict[str, Any]]:
    first_month = first_month_by_author(people(pulls))
    return [month_row(key, pulls, now, first_month) for key in months]


def by_author(pulls: Iterable[Pull]) -> dict[str, list[Pull]]:
    groups: dict[str, list[Pull]] = defaultdict(list)
    for pull in sorted(people(pulls), key=lambda item: item.created):
        groups[pull.author].append(pull)
    return groups


def came_back(own: list[Pull]) -> bool:
    first_merge = min((pull.merged for pull in own if pull.merged), default=None)
    return first_merge is not None and any(pull.created > first_merge for pull in own)


def funnel(pulls: list[Pull]) -> dict[str, Any]:
    """Contributors outside the maintainers: how many got an answer, a merge, and came back after it."""
    groups = [own for own in by_author(pulls).values() if not any(pull.is_maintainer for pull in own)]
    steps = {
        "opened": len(groups),
        "got_response": sum(any(pull.first_response for pull in own) for own in groups),
        "had_merged": sum(any(pull.merged for pull in own) for own in groups),
        "came_back": sum(came_back(own) for own in groups),
    }
    return {"steps": [{"step": name, "accounts": count, "share": share(count, steps["opened"])} for name, count in steps.items()]}


def first_pr_outcome(pull: Pull, now: datetime, thresholds: Thresholds) -> str:
    if pull.merged:
        return "merged"
    if pull.closed:
        return "closed"
    if pull.first_response:
        return "open_answered"
    return "waiting" if now - pull.created > timedelta(days=thresholds.waiting_days) else "open_recent"


def first_prs(pulls: list[Pull], now: datetime, thresholds: Thresholds) -> dict[str, Any]:
    firsts = [own[0] for own in by_author(pulls).values()]
    outcomes = [first_pr_outcome(pull, now, thresholds) for pull in firsts]
    names = ("merged", "closed", "open_answered", "open_recent", "waiting")
    return {
        "total": len(firsts),
        "outcomes": {name: outcomes.count(name) for name in names},
        "median_first_response_hours": median_or_none(hours(pull.created, pull.first_response) for pull in firsts),
    }


def is_waiting(pull: Pull, now: datetime, thresholds: Thresholds) -> bool:
    return pull.is_open and not pull.first_response and not pull.is_bot and now - pull.created > timedelta(days=thresholds.waiting_days)


def repo_status(last_activity: datetime | None, waiting: int, now: datetime, thresholds: Thresholds) -> str:
    """Active: a merge or a new pull request lately. A repo without either is quiet when nobody is waiting, which is
    what a finished, stable project looks like, and stalled when contributors are waiting for a first answer."""
    if last_activity and now - last_activity <= timedelta(days=thresholds.quiet_days):
        return "active"
    return "stalled" if waiting else "quiet"


def repo_row(name: str, pulls: list[Pull], now: datetime, thresholds: Thresholds) -> dict[str, Any]:
    recent_start = now - timedelta(days=thresholds.recent_days)
    recent = [pull for pull in pulls if pull.created >= recent_start]
    last_merge = max((pull.merged for pull in pulls if pull.merged), default=None)
    last_opened = max((pull.created for pull in pulls), default=None)
    last_activity = max(filter(None, (last_merge, last_opened)), default=None)
    waiting = sum(is_waiting(pull, now, thresholds) for pull in pulls)
    return {
        "repo_name": name,
        "status": repo_status(last_activity, waiting, now, thresholds),
        "prs_recent": len(recent),
        "merged_recent": sum(bool(pull.merged and pull.merged >= recent_start) for pull in pulls),
        "authors_recent": len({pull.author for pull in people(recent)}),
        "open_prs": sum(pull.is_open for pull in pulls),
        "waiting_prs": waiting,
        "median_first_response_hours_recent": median_or_none(hours(pull.created, pull.first_response) for pull in people(recent)),
        "last_merge": last_merge.date().isoformat() if last_merge else None,
    }


def totals(pulls: list[Pull], now: datetime, thresholds: Thresholds) -> dict[str, Any]:
    by_people = people(pulls)
    authors = {pull.author for pull in by_people}
    recent_start = now - timedelta(days=thresholds.recent_days)
    first_pr = {author: own[0].created for author, own in by_author(by_people).items()}
    recent_people = [pull for pull in by_people if pull.created >= recent_start]
    return {
        "prs": len(pulls),
        "merged": sum(bool(pull.merged) for pull in pulls),
        "authors": len(authors),
        "outside_authors": len({pull.author for pull in by_people if not pull.is_maintainer}),
        "authors_recent": len({pull.author for pull in recent_people}),
        "new_authors_recent": sum(created >= recent_start for created in first_pr.values()),
        "median_first_response_hours_recent": median_or_none(hours(pull.created, pull.first_response) for pull in recent_people),
        "median_merge_hours_recent": median_or_none(hours(pull.created, pull.merged) for pull in recent_people if pull.merged),
    }
