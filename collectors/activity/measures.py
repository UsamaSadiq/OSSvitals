"""Pure measures over parsed pull requests. Counts, shares and medians only: no account is named.

``pulls`` always holds the lookback before the charted window too, so an author's first pull request is judged
against more history than is drawn; ``start`` is where the charted window opens."""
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


def outside(pulls: Iterable[Pull]) -> list[Pull]:
    """Pull requests by people other than the maintainers: the ones a reply time means something for."""
    return [pull for pull in people(pulls) if not pull.is_maintainer]


def since(pulls: Iterable[Pull], start: datetime) -> list[Pull]:
    return [pull for pull in pulls if pull.created >= start]


def hours(start: datetime, end: datetime | None) -> float | None:
    return None if end is None else max((end - start).total_seconds(), 0) / HOUR


def median_or_none(values: Iterable[float | None]) -> float | None:
    present = [value for value in values if value is not None]
    return round(median(present), 1) if present else None


def share(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def answered_share(pulls: list[Pull]) -> float | None:
    """The median reply time only covers answered pull requests; this says how many that is."""
    return share(sum(pull.first_response is not None for pull in pulls), len(pulls))


def by_author(pulls: Iterable[Pull]) -> dict[str, list[Pull]]:
    groups: dict[str, list[Pull]] = defaultdict(list)
    for pull in sorted(people(pulls), key=lambda item: item.created):
        groups[pull.author].append(pull)
    return groups


def first_seen(pulls: Iterable[Pull]) -> dict[str, datetime]:
    return {author: own[0].created for author, own in by_author(pulls).items()}


def month_row(key: str, pulls: list[Pull], now: datetime, first: dict[str, datetime]) -> dict[str, Any]:
    opened = [pull for pull in pulls if month_key(pull.created) == key]
    merged = [pull for pull in pulls if pull.merged and month_key(pull.merged) == key]
    closed_unmerged = [pull for pull in pulls if pull.closed and not pull.merged and month_key(pull.closed) == key]
    by_people = people(opened)
    authors = {pull.author for pull in by_people}
    merged_by_people = people(merged)
    new = sum(month_key(first[author]) == key for author in authors)
    return {
        "month": key,
        "opened": len(opened),
        "merged": len(merged),
        "closed_unmerged": len(closed_unmerged),
        "open_at_end": sum(pull.open_at(month_end(key, now)) for pull in pulls),
        "median_first_response_hours": median_or_none(hours(pull.created, pull.first_response) for pull in outside(opened)),
        "answered_share": answered_share(outside(opened)),
        "median_merge_hours": median_or_none(hours(pull.created, pull.merged) for pull in by_people if pull.merged),
        "active_authors": len(authors),
        "new_authors": new,
        "returning_authors": len(authors) - new,
        "outside_merged_share": share(sum(not pull.is_maintainer for pull in merged_by_people), len(merged_by_people)),
    }


def monthly(pulls: list[Pull], months: list[str], now: datetime) -> list[dict[str, Any]]:
    first = first_seen(pulls)
    return [month_row(key, pulls, now, first) for key in months]


def newcomers(pulls: list[Pull], start: datetime) -> list[list[Pull]]:
    """Each outside contributor whose first pull request falls in the window, with their pull requests in order."""
    return [
        own
        for own in by_author(pulls).values()
        if own[0].created >= start and not any(pull.is_maintainer for pull in own)
    ]


def came_back(own: list[Pull]) -> bool:
    first_merge = min((pull.merged for pull in own if pull.merged), default=None)
    return first_merge is not None and any(pull.created > first_merge for pull in own)


def funnel(pulls: list[Pull], start: datetime) -> dict[str, Any]:
    """Outside contributors new in the window: how many got an answer, a merge, and came back after it.

    A merge by someone else is an answer, so each step is a subset of the one before it."""
    groups = newcomers(pulls, start)
    steps = {
        "opened": len(groups),
        "got_response": sum(any(pull.first_response for pull in own) for own in groups),
        "had_merged": sum(any(pull.merged for pull in own) for own in groups),
        "came_back": sum(came_back(own) for own in groups),
    }
    return {"steps": [{"step": name, "accounts": count, "share": share(count, steps["opened"])} for name, count in steps.items()]}


def is_waiting(pull: Pull, now: datetime, thresholds: Thresholds) -> bool:
    """An outside contributor's ready pull request nobody has answered for a while."""
    return (
        pull.is_open
        and not pull.first_response
        and not (pull.is_bot or pull.is_maintainer or pull.is_draft)
        and now - pull.created > timedelta(days=thresholds.waiting_days)
    )


def first_pr_outcome(pull: Pull, now: datetime, thresholds: Thresholds) -> str:
    if pull.merged:
        return "merged"
    if pull.closed:
        return "closed"
    if pull.first_response:
        return "open_answered"
    return "waiting" if is_waiting(pull, now, thresholds) else "open_recent"


def first_prs(pulls: list[Pull], start: datetime, now: datetime, thresholds: Thresholds) -> dict[str, Any]:
    firsts = [own[0] for own in newcomers(pulls, start)]
    outcomes = [first_pr_outcome(pull, now, thresholds) for pull in firsts]
    names = ("merged", "closed", "open_answered", "open_recent", "waiting")
    return {
        "total": len(firsts),
        "outcomes": {name: outcomes.count(name) for name in names},
        "median_first_response_hours": median_or_none(hours(pull.created, pull.first_response) for pull in firsts),
        "answered_share": answered_share(firsts),
    }


def repo_status(last_activity: datetime | None, waiting: int, now: datetime, thresholds: Thresholds) -> str:
    """Stalled when a contributor is waiting for a first answer. Otherwise active when maintainers merged or answered
    lately, and quiet when not: what a finished, stable project looks like."""
    if waiting:
        return "stalled"
    if last_activity and now - last_activity <= timedelta(days=thresholds.quiet_days):
        return "active"
    return "quiet"


def maintainer_activity(pulls: Iterable[Pull]) -> datetime | None:
    """The latest merge by a person or maintainer answer: a bot opening or merging pull requests is not someone
    looking after the repo."""
    merges = (pull.merged for pull in pulls if pull.merged_by_person)
    answers = (pull.first_response for pull in pulls)
    return max((moment for moment in (*merges, *answers) if moment), default=None)


def repo_row(name: str, pulls: list[Pull], now: datetime, thresholds: Thresholds) -> dict[str, Any]:
    recent_start = now - timedelta(days=thresholds.recent_days)
    recent = since(pulls, recent_start)
    last_merge = max((pull.merged for pull in pulls if pull.merged), default=None)
    waiting = sum(is_waiting(pull, now, thresholds) for pull in pulls)
    return {
        "repo_name": name,
        "status": repo_status(maintainer_activity(pulls), waiting, now, thresholds),
        "prs_recent": len(recent),
        "merged_recent": sum(bool(pull.merged and pull.merged >= recent_start) for pull in pulls),
        "authors_recent": len({pull.author for pull in people(recent)}),
        "open_prs": sum(pull.is_open for pull in pulls),
        "waiting_prs": waiting,
        "median_first_response_hours_recent": median_or_none(hours(pull.created, pull.first_response) for pull in outside(recent)),
        "last_merge": last_merge.date().isoformat() if last_merge else None,
    }


def totals(pulls: list[Pull], start: datetime, now: datetime, thresholds: Thresholds) -> dict[str, Any]:
    in_window = people(since(pulls, start))
    recent_start = now - timedelta(days=thresholds.recent_days)
    recent = since(in_window, recent_start)
    return {
        "prs": len(since(pulls, start)),
        "merged": sum(bool(pull.merged) for pull in since(pulls, start)),
        "authors": len({pull.author for pull in in_window}),
        "outside_authors": len({pull.author for pull in in_window if not pull.is_maintainer}),
        "authors_recent": len({pull.author for pull in recent}),
        "new_authors_recent": sum(created >= recent_start for created in first_seen(pulls).values()),
        "median_first_response_hours_recent": median_or_none(hours(pull.created, pull.first_response) for pull in outside(recent)),
        "answered_share_recent": answered_share(outside(recent)),
        "median_merge_hours_recent": median_or_none(hours(pull.created, pull.merged) for pull in recent if pull.merged),
    }
