from datetime import datetime, timedelta, timezone

import pytest

from collectors.health.automation import Automation
from collectors.health.signals.activity import Activity

NOW = datetime(2026, 12, 3, tzinfo=timezone.utc)
HUMAN = {"__typename": "User", "login": "alice"}
MAINTAINER = {"__typename": "User", "login": "bob"}
BOT = {"__typename": "Bot", "login": "dependabot"}


def stamp(days_ago: float) -> str:
    return (NOW - timedelta(days=days_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")


def event(days_ago: float, author: dict) -> dict:
    return {"createdAt": stamp(days_ago), "author": author}


def pr(days_ago: float, *, author=HUMAN, state="OPEN", association="CONTRIBUTOR", comments=(), reviews=(), merged_days_ago=None) -> dict:
    return {
        "createdAt": stamp(days_ago),
        "mergedAt": stamp(merged_days_ago) if merged_days_ago is not None else None,
        "state": state,
        "authorAssociation": association,
        "author": author,
        "comments": {"nodes": list(comments)},
        "reviews": {"nodes": list(reviews)},
    }


def columns(**repository) -> dict:
    return Activity(Automation(), NOW).columns(repository)


def test_first_response_ignores_the_author_and_bots():
    item = pr(10, comments=[event(9.5, HUMAN), event(9.0, BOT), event(8.0, MAINTAINER)])
    assert Activity(Automation(), NOW).first_response_seconds(item) == 2 * 86400


def test_pull_request_flow_counts_the_90_day_window_only():
    prs = [pr(10, state="MERGED", merged_days_ago=9), pr(20, state="OPEN"), pr(200, state="CLOSED")]
    result = columns(pullRequests={"nodes": prs})
    assert result["github.pr_opened_90d"] == 2
    assert result["github.pr_closure_ratio_90d"] == 0.5
    assert result["github.median_pr_time_to_merge_seconds"] == 86400


def test_an_undefined_ratio_or_median_is_left_out_not_zero():
    result = columns(pullRequests={"nodes": []}, issues={"nodes": []})
    assert result["github.pr_opened_90d"] == 0
    assert "github.pr_closure_ratio_90d" not in result
    assert "github.median_pr_response_seconds" not in result
    assert "github.issue_closure_ratio_90d" not in result


def test_bot_authored_prs_do_not_count_toward_response_time():
    prs = [pr(10, author=BOT, comments=[event(1, MAINTAINER)]), pr(5, comments=[event(4, MAINTAINER)])]
    assert columns(pullRequests={"nodes": prs})["github.median_pr_response_seconds"] == 86400


@pytest.mark.parametrize("association", ["FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER", "NONE"])
def test_newcomers_count_every_association_github_may_show(association):
    prs = [pr(10, association=association, comments=[event(9, MAINTAINER)]), pr(10, association="MEMBER")]
    result = columns(pullRequests={"nodes": prs})
    assert result["github.first_timer_prs_90d"] == 1
    assert result["github.first_timer_median_first_response_seconds"] == 86400


def test_a_bot_is_never_a_newcomer():
    assert columns(pullRequests={"nodes": [pr(10, author=BOT, association="NONE")]})["github.first_timer_prs_90d"] == 0


def test_issue_flow_and_stale_count():
    issues = [
        {"createdAt": stamp(10), "state": "CLOSED", "author": HUMAN, "comments": {"nodes": [event(9, MAINTAINER)]}},
        {"createdAt": stamp(20), "state": "OPEN", "author": HUMAN, "comments": {"nodes": []}},
        {"createdAt": stamp(400), "state": "OPEN", "author": HUMAN, "comments": {"nodes": []}},
        {"createdAt": stamp(400), "state": "OPEN", "author": BOT, "comments": {"nodes": []}},
    ]
    result = columns(issues={"nodes": issues})
    assert result["github.issues_opened_90d"] == 2
    assert result["github.issue_closure_ratio_90d"] == 0.5
    assert result["github.median_issue_first_response_seconds"] == 86400
    assert result["github.issues_stale_open_180d"] == 1


def test_backlog_reads_totals_ci_state_and_good_first_issues():
    result = columns(
        defaultBranchRef={"target": {"statusCheckRollup": {"state": "SUCCESS"}}},
        openIssues={"totalCount": 4},
        openPullRequests={"totalCount": 2},
        oldestOpenPullRequest={"nodes": [{"createdAt": stamp(13)}]},
        goodFirstIssue={"issues": {"totalCount": 3}},
    )
    assert result["github.default_branch_ci_state"] == "SUCCESS"
    assert (result["github.issues_open"], result["github.prs_open"]) == (4, 2)
    assert result["github.oldest_open_pr_days"] == 13
    assert result["github.good_first_issues_open"] == 3


def test_a_repo_without_checks_or_the_label_has_no_ci_state_and_zero_good_first_issues():
    result = columns(defaultBranchRef={"target": {"statusCheckRollup": None}}, goodFirstIssue=None)
    assert "github.default_branch_ci_state" not in result
    assert result["github.good_first_issues_open"] == 0


def test_configured_automation_logins_are_treated_as_bots():
    automation = Automation(frozenset({"release-helper"}))
    assert automation.is_automation({"__typename": "User", "login": "Release-Helper"})
    assert automation.is_automation({"__typename": "User", "login": "renovate-bot"})
    assert not automation.is_automation(HUMAN)
