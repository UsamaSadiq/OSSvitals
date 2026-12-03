"""PR, issue, CI and newcomer signals from one repository query.

The definitions mirror openedx/edx-repo-health ``check_pr_activity`` so a tenant
collected here scores on the same terms as the Open edX snapshot.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from collectors.health.automation import Automation
from collectors.health.timing import days_since, in_window, median_seconds, parse_github_dt

WINDOW_DAYS = 90
STALE_ISSUE_DAYS = 180
CLOSED_PR_STATES = frozenset({"CLOSED", "MERGED"})
# GitHub shows FIRST_TIME_CONTRIBUTOR and FIRST_TIMER only to viewers with push access and NONE to anyone
# else, so counting NONE keeps the result the same whichever token collects it.
NEWCOMER_ASSOCIATIONS = frozenset({"FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "NONE"})


class Activity:
    def __init__(self, automation: Automation, now: datetime) -> None:
        self._automation = automation
        self._now = now

    def columns(self, repository: dict[str, Any]) -> dict[str, Any]:
        prs = _nodes(repository, "pullRequests")
        issues = _nodes(repository, "issues")
        return {
            **self._pull_request_columns(prs),
            **self._newcomer_columns(prs),
            **self._issue_columns(issues),
            **self._backlog_columns(repository),
        }

    def _recent(self, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [item for item in items if in_window(item, self._now, WINDOW_DAYS)]

    def _human(self, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [item for item in items if not self._automation.is_automation(item.get("author"))]

    def first_response_seconds(self, item: dict[str, Any]) -> float | None:
        created = parse_github_dt(item.get("createdAt"))
        if created is None:
            return None
        author = ((item.get("author") or {}).get("login") or "").lower()
        events = _nodes(item, "comments") + _nodes(item, "reviews")
        stamps = [
            stamp
            for event in events
            if not self._is_self_or_automation(event.get("author"), author)
            and (stamp := parse_github_dt(event.get("createdAt"))) is not None
        ]
        return (min(stamps) - created).total_seconds() if stamps else None

    def _is_self_or_automation(self, actor: dict[str, Any] | None, author: str) -> bool:
        return self._automation.is_automation(actor) or ((actor or {}).get("login") or "").lower() == author

    def _median_response(self, items: list[dict[str, Any]]) -> int | None:
        return median_seconds([seconds for seconds in map(self.first_response_seconds, items) if seconds is not None])

    def _pull_request_columns(self, prs: list[dict[str, Any]]) -> dict[str, Any]:
        recent = self._recent(prs)
        closed = sum(pr.get("state") in CLOSED_PR_STATES for pr in recent)
        return _present({
            "github.pr_opened_90d": len(recent),
            "github.pr_closure_ratio_90d": round(closed / len(recent), 4) if recent else None,
            "github.median_pr_response_seconds": self._median_response(self._human(recent)),
            "github.median_pr_time_to_merge_seconds": self._median_time_to_merge(prs),
        })

    def _median_time_to_merge(self, prs: list[dict[str, Any]]) -> int | None:
        cutoff = self._now - timedelta(days=WINDOW_DAYS)
        durations = [
            (merged - created).total_seconds()
            for pr in prs
            if (created := parse_github_dt(pr.get("createdAt"))) and (merged := parse_github_dt(pr.get("mergedAt")))
            and merged >= cutoff
        ]
        return median_seconds(durations)

    def _newcomer_columns(self, prs: list[dict[str, Any]]) -> dict[str, Any]:
        firsts = [pr for pr in self._human(self._recent(prs)) if pr.get("authorAssociation") in NEWCOMER_ASSOCIATIONS]
        return _present({
            "github.first_timer_prs_90d": len(firsts),
            "github.first_timer_median_first_response_seconds": self._median_response(firsts),
        })

    def _issue_columns(self, issues: list[dict[str, Any]]) -> dict[str, Any]:
        human = self._human(issues)
        recent = self._recent(human)
        closed = sum(issue.get("state") == "CLOSED" for issue in recent)
        stale_cutoff = self._now - timedelta(days=STALE_ISSUE_DAYS)
        stale = sum(
            issue.get("state") == "OPEN" and (parse_github_dt(issue.get("createdAt")) or self._now) < stale_cutoff
            for issue in human
        )
        return _present({
            "github.issues_opened_90d": len(recent),
            "github.issues_stale_open_180d": stale,
            "github.issue_closure_ratio_90d": round(closed / len(recent), 4) if recent else None,
            "github.median_issue_first_response_seconds": self._median_response(recent),
        })

    def _backlog_columns(self, repository: dict[str, Any]) -> dict[str, Any]:
        target = (repository.get("defaultBranchRef") or {}).get("target") or {}
        oldest = _nodes(repository, "oldestOpenPullRequest")
        good_first = (repository.get("goodFirstIssue") or {}).get("issues") or {}
        return _present({
            "github.default_branch_ci_state": (target.get("statusCheckRollup") or {}).get("state"),
            "github.issues_open": _total(repository, "openIssues"),
            "github.prs_open": _total(repository, "openPullRequests"),
            "github.oldest_open_pr_days": days_since(oldest[0].get("createdAt"), self._now) if oldest else None,
            "github.good_first_issues_open": good_first.get("totalCount") or 0,
        })


def _nodes(container: dict[str, Any], field: str) -> list[dict[str, Any]]:
    return list((container.get(field) or {}).get("nodes") or [])


def _total(repository: dict[str, Any], field: str) -> int | None:
    return (repository.get(field) or {}).get("totalCount")


def _present(columns: dict[str, Any]) -> dict[str, Any]:
    """An undefined ratio or median stays absent rather than reading as zero."""
    return {column: value for column, value in columns.items() if value is not None}
