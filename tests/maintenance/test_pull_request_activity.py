import json
from datetime import datetime, timedelta, timezone
from itertools import count

import pytest

from collectors.activity import measures, report, source
from collectors.activity.measures import Thresholds
from collectors.activity.pulls import parse_pull
from collectors.health.automation import Automation
from scripts import collect_maintenance

NOW = datetime(2026, 12, 4, tzinfo=timezone.utc)
LONG_AGO = datetime(2000, 1, 1, tzinfo=timezone.utc)
AUTOMATION = Automation()
NUMBERS = count(1)


def stamp(days_ago: float) -> str:
    return (NOW - timedelta(days=days_ago)).isoformat().replace("+00:00", "Z")


def actor(login: str, kind: str = "User") -> dict:
    return {"__typename": kind, "login": login}


MAX = actor("max")


def said(items):
    """(who, days ago) is a maintainer's; (who, days ago, association) says otherwise."""
    return [(item[0], item[1], item[2] if len(item) > 2 else "MEMBER") for item in items]


def node(author, created, merged=None, closed=None, association="CONTRIBUTOR", comments=(), reviews=(), merged_by=MAX, draft=False):
    ended = closed if closed is not None else merged
    touched = [created, *(at for at in (merged, closed) if at is not None), *(item[1] for item in (*comments, *reviews))]
    return {
        "number": next(NUMBERS),
        "createdAt": stamp(created),
        "updatedAt": stamp(min(touched)),
        "mergedAt": stamp(merged) if merged is not None else None,
        "closedAt": stamp(ended) if ended is not None else None,
        "isDraft": draft,
        "authorAssociation": association,
        "author": author,
        "mergedBy": merged_by if merged is not None else None,
        "comments": {"nodes": [{"createdAt": stamp(at), "authorAssociation": role, "author": who} for who, at, role in said(comments)]},
        "reviews": {"nodes": [{"submittedAt": stamp(at), "authorAssociation": role, "author": who} for who, at, role in said(reviews)]},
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


def test_a_review_counts_from_when_it_was_submitted():
    item = pull(author=actor("ann"), created=10, reviews=[(actor("lee"), 5)])
    assert item.first_response == NOW - timedelta(days=5)


def test_a_silent_merge_by_someone_else_is_an_answer_but_a_self_merge_is_not():
    assert pull(author=actor("ann"), created=10, merged=9).first_response == NOW - timedelta(days=9)
    assert pull(author=actor("ann"), created=10, merged=9, merged_by=actor("ann")).first_response is None


def test_a_pull_without_a_creation_time_is_dropped():
    assert parse_pull("o/a", {"author": actor("ann")}, AUTOMATION) is None


def test_bots_maintainers_and_drafts_are_recognised():
    assert pull(author=actor("renovate", "Bot"), created=1).is_bot
    assert pull(author=None, created=1).is_bot
    assert pull(author=actor("owner"), created=1, association="OWNER").is_maintainer
    assert pull(author=actor("ann"), created=1, draft=True).is_draft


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
    assert november["answered_share"] == 0.5
    assert rows["2026-09"]["opened"] == 1 and rows["2026-09"]["new_authors"] == 1


def test_month_rows_leave_medians_empty_without_data():
    row = measures.monthly([pull(author=actor("ann"), created=40)], ["2026-12"], NOW)[0]
    assert row["median_first_response_hours"] is None
    assert row["median_merge_hours"] is None
    assert row["outside_merged_share"] is None


def test_someone_seen_in_the_lookback_is_returning_not_new():
    pulls = [pull(author=actor("ann"), created=400), pull(author=actor("ann"), created=5)]
    row = measures.monthly(pulls, ["2026-11"], NOW)[0]
    assert (row["new_authors"], row["returning_authors"]) == (0, 1)


def test_funnel_steps_never_grow_and_count_only_newcomers_from_outside():
    start = NOW - timedelta(days=100)
    pulls = [
        pull(author=actor("ann"), created=40, merged=39),
        pull(author=actor("ann"), created=10),
        pull(author=actor("bob"), created=30, closed=29, comments=[(actor("max"), 29.5)]),
        pull(author=actor("cid"), created=20),
        pull(author=actor("max"), created=5, merged=4, association="MEMBER"),
        pull(author=actor("old"), created=300, merged=299),
        pull(author=actor("old"), created=10),
    ]
    steps = [step["accounts"] for step in measures.funnel(pulls, start)["steps"]]
    assert steps == [3, 2, 1, 1]
    assert steps == sorted(steps, reverse=True)


def test_first_prs_bucket_every_outcome_and_leave_out_maintainers():
    start = NOW - timedelta(days=100)
    pulls = [
        pull(author=actor("ann"), created=40, merged=39),
        pull(author=actor("bob"), created=40, closed=38),
        pull(author=actor("cid"), created=30, comments=[(actor("max"), 29)]),
        pull(author=actor("dee"), created=3),
        pull(author=actor("eve"), created=30),
        pull(author=actor("fay"), created=30, draft=True),
        pull(author=actor("max"), created=30, association="OWNER"),
    ]
    firsts = measures.first_prs(pulls, start, NOW, Thresholds(waiting_days=14))
    assert firsts["outcomes"] == {"merged": 1, "closed": 1, "open_answered": 1, "open_recent": 2, "waiting": 1}
    assert firsts["total"] == 6
    assert firsts["answered_share"] == 0.3333


@pytest.mark.parametrize(
    ("pulls", "status"),
    [
        ([dict(author=actor("ann"), created=5, merged=4)], "active"),
        ([dict(author=actor("ann"), created=200, merged=199)], "quiet"),
        ([dict(author=actor("ann"), created=200, merged=199), dict(author=actor("bob"), created=60)], "stalled"),
        ([dict(author=actor("renovate", "Bot"), created=1), dict(author=actor("bob"), created=60)], "stalled"),
        ([dict(author=actor("ann"), created=200, merged=199), dict(author=actor("renovate", "Bot"), created=1)], "quiet"),
        ([dict(author=actor("ann"), created=5, merged=4), dict(author=actor("bob"), created=60)], "stalled"),
        ([], "quiet"),
    ],
)
def test_repo_status_tells_quiet_from_stalled(pulls, status):
    row = measures.repo_row("o/a", [pull(**fields) for fields in pulls], NOW, Thresholds())
    assert row["status"] == status


@pytest.mark.parametrize(
    ("fields", "waiting"),
    [
        (dict(author=actor("a"), created=30), True),
        (dict(author=actor("a"), created=30, comments=[(actor("m"), 29)]), False),
        (dict(author=actor("x", "Bot"), created=30), False),
        (dict(author=actor("o"), created=30, association="OWNER"), False),
        (dict(author=actor("a"), created=30, draft=True), False),
        (dict(author=actor("a"), created=3), False),
    ],
)
def test_only_an_outside_ready_unanswered_pull_is_waiting(fields, waiting):
    assert measures.is_waiting(pull(**fields), NOW, Thresholds(waiting_days=14)) is waiting


def test_totals_count_the_window_and_new_authors_by_their_first_pull_request():
    start = NOW - timedelta(days=300)
    pulls = [
        pull(author=actor("old"), created=500),
        pull(author=actor("ann"), created=200, merged=199),
        pull(author=actor("ann"), created=10),
        pull(author=actor("old"), created=10),
        pull(author=actor("bob"), created=10, merged=9),
        pull(author=actor("max"), created=10, association="OWNER"),
    ]
    totals = measures.totals(pulls, start, NOW, Thresholds(recent_days=90))
    assert totals["prs"] == 5
    assert (totals["authors"], totals["outside_authors"], totals["authors_recent"], totals["new_authors_recent"]) == (4, 3, 4, 2)
    assert totals["answered_share_recent"] == 0.3333


def test_report_starts_on_a_whole_month_at_the_first_pull_and_names_nobody():
    pulls = [pull(author=actor("ann"), created=40, merged=39), pull(repo="o/b", author=actor("bob"), created=2)]
    built = report.build("o", ["a", "b", "c"], pulls, NOW, report.ActivitySettings())
    assert built["since"] == "2026-10-01"
    assert [row["repo_name"] for row in built["repos"]] == ["o/a", "o/b", "o/c"]
    assert [row["month"] for row in built["months"]] == ["2026-10", "2026-11", "2026-12"]
    text = json.dumps(built)
    assert "ann" not in text and "bob" not in text


def test_an_old_org_charts_whole_months_and_fetches_a_lookback_before_them():
    settings = report.ActivitySettings(history_days=365, lookback_days=365)
    assert settings.chart_start(NOW) == datetime(2025, 12, 1, tzinfo=timezone.utc)
    assert settings.fetch_start(NOW) == datetime(2024, 12, 1, tzinfo=timezone.utc)
    built = report.build("o", ["a"], [pull(author=actor("ann"), created=800)], NOW, settings)
    assert built["since"] == "2025-12-01" and built["months"][0]["month"] == "2025-12"


def test_settings_take_the_tenant_automation():
    automation = Automation(frozenset({"helper"}))
    settings = report.ActivitySettings.from_config({"history_days": 30, "quiet_days": 7, "lookback_days": 0}, automation)
    assert settings.history_days == 30 and settings.thresholds.quiet_days == 7 and settings.lookback_days == 0
    assert settings.automation is automation


def _runner(recent_pages, open_pages):
    calls = []

    def run(query, variables):
        calls.append((query, variables))
        pages = open_pages if query == source.OPEN_PULLS else recent_pages
        index = sum(1 for q, _ in calls if q == query) - 1
        return {"repository": {"pullRequests": pages[index]}}

    return run, calls


def test_paging_stops_at_pull_requests_not_updated_in_the_window_and_adds_old_open_ones():
    old_open = node(actor("z"), 900)
    recent = [
        {"nodes": [node(actor("a"), 1), node(actor("b"), 400, merged=2)], "pageInfo": {"hasNextPage": True, "endCursor": "c1"}},
        {"nodes": [node(actor("c"), 3), node(actor("d"), 50)], "pageInfo": {"hasNextPage": True, "endCursor": "c2"}},
    ]
    still_open = [{"nodes": [recent[0]["nodes"][0], old_open], "pageInfo": {"hasNextPage": False}}]
    run, calls = _runner(recent, still_open)
    nodes = source.pull_nodes("o", "a", NOW - timedelta(days=10), run)
    assert [item["number"] for item in nodes] == [*(item["number"] for item in recent[0]["nodes"]), recent[1]["nodes"][0]["number"], old_open["number"]]
    assert calls[1][1]["after"] == "c1"
    assert "states: OPEN" in source.OPEN_PULLS and "states" not in source.PULLS
    assert "UPDATED_AT" in source.PULLS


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
    seen = {}

    def fake_nodes(owner, name, since):
        seen["since"] = since
        return nodes.get(name, [])

    monkeypatch.setattr(collect_maintenance, "_org_repos", lambda scope, target: repos)
    monkeypatch.setattr(collect_maintenance, "pull_nodes", fake_nodes)
    monkeypatch.setattr(collect_maintenance, "now_utc", lambda: NOW)
    monkeypatch.setattr(collect_maintenance.activity_invites, "collect", lambda *args, **kwargs: {"labels": ["good first issue"], "issues": []})
    return seen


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
    assert necoz_like["since"] < report.ActivitySettings().chart_start(NOW)


def test_collector_lowercases_tenant_automation_logins(tmp_path, necoz_like, monkeypatch):
    settings = collect_maintenance.load_settings("necoz")
    settings["snapshot"]["automation_logins"] = ["MyHelper"]
    monkeypatch.setattr(collect_maintenance, "load_settings", lambda org: settings)
    built = {}
    monkeypatch.setattr(
        collect_maintenance.activity_report,
        "collect_pulls",
        lambda owner, repos, since, src, settings: built.setdefault("a", settings.automation) and report.Collected([], []),
    )
    _collect(tmp_path)
    assert built["a"].is_automation(actor("MyHelper"))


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


def test_reply_times_leave_out_the_maintainers_own_pull_requests():
    pulls = [
        pull(author=actor("max"), created=5, merged=4.9, merged_by=actor("max"), association="OWNER"),
        pull(author=actor("ann"), created=5, comments=[(actor("max"), 4.5)]),
    ]
    row = measures.monthly(pulls, ["2026-11"], NOW)[0]
    assert row["answered_share"] == 1.0 and row["median_first_response_hours"] == 12.0


def test_another_contributor_asking_for_news_is_not_a_reply():
    item = pull(author=actor("alice"), created=40, comments=[(actor("bob"), 5, "CONTRIBUTOR")], reviews=[(actor("cy"), 4, "NONE")])
    assert item.first_response is None
    assert measures.is_waiting(item, NOW, Thresholds())
    assert measures.repo_row("o/a", [item], NOW, Thresholds())["status"] == "stalled"


def test_a_bot_merging_a_bot_pull_request_does_not_make_a_repo_active():
    item = pull(author=actor("renovate", "Bot"), created=3, merged=2, merged_by=actor("renovate", "Bot"))
    assert not item.merged_by_person
    assert measures.repo_row("o/a", [item], NOW, Thresholds())["status"] == "quiet"
    assert pull(author=actor("renovate", "Bot"), created=3, merged=2).merged_by_person


def test_one_unreadable_repo_is_left_out_and_named():
    def source_(owner, name, since):
        if name == "huge":
            raise source.TooManyPulls("o/huge: more than 10000 pull requests")
        return [node(actor("ann"), 5)]

    collected = report.collect_pulls("o", ["a", "huge"], NOW, source_, report.ActivitySettings())
    assert collected.skipped == ["o/huge"] and len(collected.pulls) == 1
    built = report.build("o", ["a", "huge"], collected.pulls, NOW, report.ActivitySettings(), collected.skipped)
    assert built["skipped_repos"] == ["o/huge"]
    assert [row["repo_name"] for row in built["repos"]] == ["o/a"]


def test_a_github_failure_on_one_repo_stops_the_run_instead_of_publishing_part_of_the_org():
    def flaky(owner, name, since):
        if name == "b":
            raise RuntimeError("gh api graphql failed: API rate limit exceeded")
        return [node(actor("ann"), 5)]

    with pytest.raises(RuntimeError, match="rate limit"):
        report.collect_pulls("o", ["a", "b"], NOW, flaky, report.ActivitySettings())


def test_paging_past_the_limit_raises_too_many_pulls(monkeypatch):
    monkeypatch.setattr(source, "PAGE_LIMIT", 1)
    page = {"nodes": [node(actor("a"), 1)], "pageInfo": {"hasNextPage": True, "endCursor": "c"}}
    with pytest.raises(source.TooManyPulls):
        source.pull_nodes("o", "a", NOW - timedelta(days=10), lambda query, variables: {"repository": {"pullRequests": page}})


def test_an_automated_merge_still_answers_the_pull_request():
    item = pull(author=actor("ann"), created=10, merged=9, merged_by=actor("mergify", "Bot"))
    assert item.first_response == NOW - timedelta(days=9) and not item.merged_by_person
    ghost = pull(author=actor("ann"), created=10, merged=9, merged_by=None)
    assert ghost.first_response is not None


def test_named_maintainers_count_even_with_private_membership():
    automation = AUTOMATION
    settings = report.ActivitySettings.from_config({"maintainer_logins": ["Pat"]}, automation)
    own = parse_pull("o/a", node(actor("pat"), 5), automation, settings.maintainers)
    assert own.is_maintainer
    answered = parse_pull("o/a", node(actor("ann"), 30, comments=[(actor("PAT"), 29, "CONTRIBUTOR")]), automation, settings.maintainers)
    assert answered.first_response == NOW - timedelta(days=29)
