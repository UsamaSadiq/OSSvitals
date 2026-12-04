import json
from datetime import datetime, timedelta, timezone

import pytest

from collectors.activity import measures, report, source
from collectors.activity.measures import Thresholds
from collectors.activity.pulls import parse_pull
from collectors.health.automation import Automation
from scripts import collect_maintenance

NOW = datetime(2026, 12, 4, tzinfo=timezone.utc)
AUTOMATION = Automation()


def stamp(days_ago: float) -> str:
    return (NOW - timedelta(days=days_ago)).isoformat().replace("+00:00", "Z")


def actor(login: str, kind: str = "User") -> dict:
    return {"__typename": kind, "login": login}


def node(author, created, merged=None, closed=None, association="CONTRIBUTOR", comments=(), reviews=()):
    return {
        "createdAt": stamp(created),
        "mergedAt": stamp(merged) if merged is not None else None,
        "closedAt": stamp(closed if closed is not None else merged) if (closed is not None or merged is not None) else None,
        "authorAssociation": association,
        "author": author,
        "comments": {"nodes": [{"createdAt": stamp(at), "author": who} for who, at in comments]},
        "reviews": {"nodes": [{"createdAt": stamp(at), "author": who} for who, at in reviews]},
    }


def pull(repo="o/a", **fields):
    return parse_pull(repo, node(**fields), AUTOMATION)


def test_first_response_ignores_the_author_and_bots():
    item = pull(
        author=actor("Ann"),
        created=10,
        comments=[(actor("ann"), 9.9), (actor("ci", "Bot"), 9.8), (actor("dependabot[bot]"), 9.7), (actor("max"), 9)],
        reviews=[(actor("lee"), 8)],
    )
    assert item.author == "ann"
    assert item.first_response == NOW - timedelta(days=9)


def test_a_pull_without_a_creation_time_is_dropped():
    assert parse_pull("o/a", {"author": actor("ann")}, AUTOMATION) is None


def test_bots_and_maintainers_are_recognised():
    assert pull(author=actor("renovate", "Bot"), created=1).is_bot
    assert pull(author=None, created=1).is_bot
    assert pull(author=actor("owner"), created=1, association="OWNER").is_maintainer


def test_month_rows_split_new_and_returning_authors():
    pulls = [
        pull(author=actor("ann"), created=70, merged=69),
        pull(author=actor("ann"), created=5, merged=4.5),
        pull(author=actor("bob"), created=4.5),
        pull(author=actor("bot", "Bot"), created=4.5, merged=4.2),
    ]
    rows = {row["month"]: row for row in measures.monthly(pulls, ["2026-09", "2026-11", "2026-12"], NOW)}
    november = rows["2026-11"]
    assert (november["opened"], november["merged"], november["new_authors"], november["returning_authors"]) == (3, 2, 1, 1)
    assert november["active_authors"] == 2
    assert november["open_at_end"] == 1
    assert rows["2026-09"]["opened"] == 1 and rows["2026-09"]["new_authors"] == 1


def test_month_rows_leave_medians_empty_without_data():
    row = measures.monthly([pull(author=actor("ann"), created=40)], ["2026-12"], NOW)[0]
    assert row["median_first_response_hours"] is None
    assert row["median_merge_hours"] is None
    assert row["outside_merged_share"] is None


def test_funnel_counts_only_outside_contributors_and_who_came_back():
    pulls = [
        pull(author=actor("ann"), created=40, merged=39, comments=[(actor("max"), 39.5)]),
        pull(author=actor("ann"), created=10),
        pull(author=actor("bob"), created=30, closed=29, comments=[(actor("max"), 29.5)]),
        pull(author=actor("cid"), created=20),
        pull(author=actor("max"), created=5, merged=4, association="MEMBER"),
    ]
    steps = {step["step"]: step["accounts"] for step in measures.funnel(pulls)["steps"]}
    assert steps == {"opened": 3, "got_response": 2, "had_merged": 1, "came_back": 1}


def test_first_prs_bucket_every_outcome():
    thresholds = Thresholds(waiting_days=14)
    pulls = [
        pull(author=actor("ann"), created=40, merged=39),
        pull(author=actor("bob"), created=40, closed=38),
        pull(author=actor("cid"), created=30, comments=[(actor("max"), 29)]),
        pull(author=actor("dee"), created=3),
        pull(author=actor("eve"), created=30),
    ]
    outcomes = measures.first_prs(pulls, NOW, thresholds)["outcomes"]
    assert outcomes == {"merged": 1, "closed": 1, "open_answered": 1, "open_recent": 1, "waiting": 1}


@pytest.mark.parametrize(
    ("pulls", "status"),
    [
        ([dict(author=actor("ann"), created=5, merged=4)], "active"),
        ([dict(author=actor("ann"), created=200, merged=199)], "quiet"),
        ([dict(author=actor("ann"), created=200, merged=199), dict(author=actor("bob"), created=60)], "stalled"),
        ([], "quiet"),
    ],
)
def test_repo_status_tells_quiet_from_stalled(pulls, status):
    row = measures.repo_row("o/a", [pull(**fields) for fields in pulls], NOW, Thresholds())
    assert row["status"] == status


def test_an_old_waiting_pull_is_not_waiting_once_answered_or_from_a_bot():
    thresholds = Thresholds(waiting_days=14)
    assert not measures.is_waiting(pull(author=actor("a"), created=30, comments=[(actor("m"), 29)]), NOW, thresholds)
    assert not measures.is_waiting(pull(author=actor("x", "Bot"), created=30), NOW, thresholds)
    assert measures.is_waiting(pull(author=actor("a"), created=30), NOW, thresholds)


def test_totals_count_new_authors_by_their_first_pull_request():
    pulls = [
        pull(author=actor("ann"), created=200, merged=199),
        pull(author=actor("ann"), created=10),
        pull(author=actor("bob"), created=10, merged=9),
        pull(author=actor("max"), created=10, association="OWNER"),
    ]
    totals = measures.totals(pulls, NOW, Thresholds(recent_days=90))
    assert (totals["authors"], totals["outside_authors"], totals["authors_recent"], totals["new_authors_recent"]) == (3, 2, 3, 2)


def test_report_starts_at_the_first_pull_and_names_nobody():
    pulls = [pull(author=actor("ann"), created=40, merged=39), pull(repo="o/b", author=actor("bob"), created=2)]
    built = report.build("o", ["a", "b", "c"], pulls, NOW, report.ActivitySettings())
    assert built["since"] == (NOW - timedelta(days=40)).date().isoformat()
    assert [row["repo_name"] for row in built["repos"]] == ["o/a", "o/b", "o/c"]
    assert [row["month"] for row in built["months"]] == ["2026-10", "2026-11", "2026-12"]
    text = json.dumps(built)
    assert "ann" not in text and "bob" not in text


def test_settings_add_tenant_automation_logins():
    settings = report.ActivitySettings.from_config({"history_days": 30, "quiet_days": 7}, frozenset({"helper"}))
    assert settings.history_days == 30 and settings.thresholds.quiet_days == 7
    assert settings.automation.is_automation(actor("helper"))


def test_paging_stops_at_pull_requests_older_than_the_window():
    pages = [
        {"nodes": [node(actor("a"), 1), node(actor("b"), 2)], "pageInfo": {"hasNextPage": True, "endCursor": "c1"}},
        {"nodes": [node(actor("c"), 3), node(actor("d"), 50)], "pageInfo": {"hasNextPage": True, "endCursor": "c2"}},
    ]
    calls = []

    def run(query, variables):
        calls.append(variables)
        return {"repository": {"pullRequests": pages[len(calls) - 1]}}

    nodes = source.pull_nodes("o", "a", NOW - timedelta(days=10), run)
    assert len(nodes) == 3
    assert calls[1]["after"] == "c1" and len(calls) == 2


def test_paging_refuses_to_truncate_silently(monkeypatch):
    monkeypatch.setattr(source, "PAGE_LIMIT", 2)
    page = {"nodes": [node(actor("a"), 1)], "pageInfo": {"hasNextPage": True, "endCursor": "c"}}
    with pytest.raises(RuntimeError, match="more than"):
        source.pull_nodes("o", "a", NOW - timedelta(days=10), lambda query, variables: {"repository": {"pullRequests": page}})


def test_a_missing_repository_yields_no_pulls():
    assert source.pull_nodes("o", "gone", NOW, lambda query, variables: {"repository": None}) == []


@pytest.fixture
def necoz_like(monkeypatch):
    repos = [{"name": "a", "isPrivate": False, "isFork": False, "isArchived": False}, {"name": ".github"}]
    nodes = {"a": [node(actor("ann"), 5, merged=4, comments=[(actor("max"), 4.5)])]}
    monkeypatch.setattr(collect_maintenance, "_org_repos", lambda scope, target: repos)
    monkeypatch.setattr(collect_maintenance, "pull_nodes", lambda owner, name, since: nodes.get(name, []))
    monkeypatch.setattr(collect_maintenance, "now_utc", lambda: NOW)


def _collect(tmp_path) -> int:
    return collect_maintenance.collect_activity(tmp_path, scope=None, target=collect_maintenance.Target("necoz", "necoz-oss"))


def test_collector_publishes_repo_rows_and_sections(tmp_path, necoz_like):
    assert _collect(tmp_path) == 0
    published = json.loads((tmp_path / collect_maintenance.ACTIVITY_FILE).read_text(encoding="utf-8"))
    assert [row["repo_name"] for row in published["records"]] == ["necoz-oss/a"]
    meta = published["metadata"]
    assert meta["totals"]["prs"] == 1 and meta["funnel"]["steps"][0]["accounts"] == 1
    assert meta["collector_version"] == report.VERSION
    assert "ann" not in json.dumps(published)


def test_collector_keeps_the_published_file_when_github_fails(tmp_path, necoz_like, monkeypatch, capsys):
    (tmp_path / collect_maintenance.ACTIVITY_FILE).write_text("{}", encoding="utf-8")

    def broken(owner, name, since):
        raise RuntimeError("gh api graphql failed")

    monkeypatch.setattr(collect_maintenance, "pull_nodes", broken)
    assert _collect(tmp_path) == 0
    assert (tmp_path / collect_maintenance.ACTIVITY_FILE).read_text(encoding="utf-8") == "{}"
    assert "kept the published file" in capsys.readouterr().out


def test_activity_never_runs_on_a_merge_run():
    assert "activity" not in collect_maintenance.MERGEABLE
