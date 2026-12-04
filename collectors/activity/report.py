"""The activity file collect_maintenance publishes: every measure for one org's window, aggregates only."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Callable

from collectors.activity import measures
from collectors.activity.measures import Thresholds
from collectors.activity.months import months_between
from collectors.activity.pulls import Pull, parse_pull
from collectors.health.automation import Automation

SOURCE = "GitHub GraphQL API: pull requests, their first comments and reviews"
VERSION = 1
NOTE = "Pull requests only: issues and discussions are not collected. Counts and medians; no account is named."

PullSource = Callable[[str, str, datetime], list[dict[str, Any]]]


@dataclass(frozen=True)
class ActivitySettings:
    history_days: int = 730
    automation: Automation = Automation()
    thresholds: Thresholds = Thresholds()

    @classmethod
    def from_config(cls, block: dict[str, Any], automation_logins: frozenset[str] = frozenset()) -> ActivitySettings:
        return cls(
            history_days=int(block.get("history_days", 730)),
            automation=Automation(Automation().logins | automation_logins),
            thresholds=Thresholds(
                quiet_days=int(block.get("quiet_days", 30)),
                waiting_days=int(block.get("waiting_days", 14)),
                recent_days=int(block.get("recent_days", 90)),
            ),
        )


def collect_pulls(owner: str, repos: list[str], since: datetime, source: PullSource, automation: Automation) -> list[Pull]:
    parsed = (parse_pull(f"{owner}/{name}", node, automation) for name in repos for node in source(owner, name, since))
    return [pull for pull in parsed if pull is not None]


def window_start(pulls: list[Pull], since: datetime) -> datetime:
    """The window opens at the first pull request, so a young org's charts do not start with empty months."""
    return max(since, min((pull.created for pull in pulls), default=since))


def by_repo(pulls: list[Pull], repos: list[str], owner: str) -> dict[str, list[Pull]]:
    groups: dict[str, list[Pull]] = defaultdict(list, {f"{owner}/{name}": [] for name in repos})
    for pull in pulls:
        groups[pull.repo].append(pull)
    return groups


def build(owner: str, repos: list[str], pulls: list[Pull], now: datetime, settings: ActivitySettings) -> dict[str, Any]:
    since = window_start(pulls, now - timedelta(days=settings.history_days))
    thresholds = settings.thresholds
    repo_rows = [measures.repo_row(name, own, now, thresholds) for name, own in sorted(by_repo(pulls, repos, owner).items())]
    return {
        "since": since.date().isoformat(),
        "until": now.date().isoformat(),
        "thresholds": {"quiet_days": thresholds.quiet_days, "waiting_days": thresholds.waiting_days, "recent_days": thresholds.recent_days},
        "note": NOTE,
        "totals": measures.totals(pulls, now, thresholds),
        "months": measures.monthly(pulls, months_between(since, now), now),
        "funnel": measures.funnel(pulls),
        "first_prs": measures.first_prs(pulls, now, thresholds),
        "repos": repo_rows,
    }
