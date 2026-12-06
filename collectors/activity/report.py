"""The activity file collect_maintenance publishes: every measure for one org's window, aggregates only."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Callable, Sequence

from collectors.activity import measures
from collectors.activity.measures import Thresholds
from collectors.activity.months import month_start, months_between
from collectors.activity.pulls import Pull, parse_pull
from collectors.activity.source import TooManyPulls
from collectors.fleet.errors import public_message
from collectors.health.automation import Automation

SOURCE = "GitHub GraphQL API: pull requests, their first comments, reviews and merges; open issues labelled for newcomers"
VERSION = 2
NOTE = (
    "Pull requests, plus the open issues labelled for newcomers; other issues and discussions are not collected. "
    "Counts and medians; no account is named."
)

PullSource = Callable[[str, str, datetime], list[dict[str, Any]]]


@dataclass(frozen=True)
class ActivitySettings:
    history_days: int = 730
    lookback_days: int = 365
    automation: Automation = Automation()
    maintainers: frozenset[str] = frozenset()
    thresholds: Thresholds = Thresholds()
    invite_labels: tuple[str, ...] = ("good first issue", "help wanted")

    @classmethod
    def from_config(cls, block: dict[str, Any], automation: Automation) -> ActivitySettings:
        return cls(
            history_days=int(block.get("history_days", 730)),
            lookback_days=int(block.get("lookback_days", 365)),
            automation=automation,
            maintainers=frozenset(str(login).lower() for login in block.get("maintainer_logins") or []),
            thresholds=Thresholds(
                quiet_days=int(block.get("quiet_days", 30)),
                waiting_days=int(block.get("waiting_days", 14)),
                recent_days=int(block.get("recent_days", 90)),
            ),
            invite_labels=tuple(str(label) for label in block.get("invite_labels", cls.invite_labels)),
        )

    def chart_start(self, now: datetime) -> datetime:
        """Whole months only, so the first point is not a partial month."""
        return month_start(now - timedelta(days=self.history_days))

    def fetch_start(self, now: datetime) -> datetime:
        """A year before the chart, so someone back after a break is not counted as new."""
        return self.chart_start(now) - timedelta(days=self.lookback_days)


@dataclass(frozen=True)
class Collected:
    pulls: list[Pull]
    skipped: list[str]


def _repo_pulls(owner: str, name: str, since: datetime, source: PullSource, settings: ActivitySettings) -> list[Pull]:
    parsed = (parse_pull(f"{owner}/{name}", node, settings.automation, settings.maintainers) for node in source(owner, name, since))
    return [pull for pull in parsed if pull is not None]


def collect_pulls(owner: str, repos: list[str], since: datetime, source: PullSource, settings: ActivitySettings) -> Collected:
    """One repo GitHub cannot serve whole is left out and named, rather than holding back the rest of the org."""
    pulls: list[Pull] = []
    skipped: list[str] = []
    for name in repos:
        try:
            pulls += _repo_pulls(owner, name, since, source, settings)
        except TooManyPulls as error:
            print(f"::warning::Activity: left out {public_message(error)}")
            skipped.append(f"{owner}/{name}")
    return Collected(pulls, skipped)


def window_start(pulls: list[Pull], chart_start: datetime) -> datetime:
    """A young org's charts open at its first pull request's month rather than on empty months."""
    first = min((pull.created for pull in pulls), default=chart_start)
    return max(chart_start, month_start(first))


def by_repo(pulls: list[Pull], repos: list[str], owner: str) -> dict[str, list[Pull]]:
    groups: dict[str, list[Pull]] = defaultdict(list, {f"{owner}/{name}": [] for name in repos})
    for pull in pulls:
        groups[pull.repo].append(pull)
    return groups


def build(
    owner: str,
    repos: list[str],
    pulls: list[Pull],
    now: datetime,
    settings: ActivitySettings,
    skipped: Sequence[str] = (),
    invites: dict[str, Any] | None = None,
) -> dict[str, Any]:
    start = window_start(pulls, settings.chart_start(now))
    thresholds = settings.thresholds
    measured = [name for name in repos if f"{owner}/{name}" not in skipped]
    repo_rows = [measures.repo_row(name, own, now, thresholds) for name, own in sorted(by_repo(pulls, measured, owner).items())]
    return {
        "since": start.date().isoformat(),
        "until": now.date().isoformat(),
        "thresholds": {"quiet_days": thresholds.quiet_days, "waiting_days": thresholds.waiting_days, "recent_days": thresholds.recent_days},
        "note": NOTE,
        "skipped_repos": sorted(skipped),
        "totals": measures.totals(pulls, start, now, thresholds),
        "months": measures.monthly(pulls, months_between(start, now), now),
        "funnel": measures.funnel(pulls, start),
        "first_prs": measures.first_prs(pulls, start, now, thresholds),
        "invites": invites,
        "repos": repo_rows,
    }
