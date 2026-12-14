import json

import pytest
from datetime import datetime, timezone

from collectors.invites import issues as invites
from collectors.health.automation import Automation
from scripts import collect_maintenance

NOW = datetime(2026, 12, 6, tzinfo=timezone.utc)
LABELS = ("good first issue", "help wanted")
AUTOMATION = Automation()


def actor(login, kind="User"):
    return {"__typename": kind, "login": login}


def issue(number=1, repo="necoz-oss/a", labels=("Good First Issue",), author=actor("ann"), comments=(), assignees=0, created="2026-12-01T10:00:00Z"):
    return {
        "number": number,
        "title": f"Issue {number}",
        "url": f"https://github.com/{repo}/issues/{number}",
        "createdAt": created,
        "repository": {"nameWithOwner": repo},
        "author": author,
        "labels": {"nodes": [{"name": name} for name in (*labels, "bug")]},
        "assignees": {"totalCount": assignees},
        "comments": {"nodes": [{"authorAssociation": role, "author": who} for who, role in comments]},
    }


def run_returning(*nodes):
    calls = []

    def run(query, variables):
        calls.append(variables)
        return {"search": {"issueCount": len(nodes), "nodes": list(nodes)}}

    return run, calls


def test_search_query_asks_for_any_of_the_labels_newest_first():
    assert invites.search_query("necoz-oss", LABELS) == 'org:necoz-oss is:issue is:open label:"good first issue","help wanted" sort:created-desc'


def test_an_invite_keeps_the_matched_labels_and_no_login():
    item = invites.invite(issue(), LABELS, AUTOMATION, frozenset())
    assert item == {
        "repo": "necoz-oss/a",
        "number": 1,
        "title": "Issue 1",
        "url": "https://github.com/necoz-oss/a/issues/1",
        "labels": ["Good First Issue"],
        "opened": "2026-12-01",
        "assigned": False,
        "replied": False,
    }
    assert "ann" not in json.dumps(item)


def test_only_a_maintainer_other_than_the_author_counts_as_a_reply():
    def replied(comments, author=actor("ann")):
        return invites.invite(issue(author=author, comments=comments), LABELS, AUTOMATION, frozenset())["replied"]

    assert not replied([(actor("bob"), "NONE")])
    assert not replied([(actor("dependabot", "Bot"), "MEMBER")])
    assert not replied([(actor("max"), "MEMBER")], author=actor("max"))
    assert replied([(actor("bob"), "NONE"), (actor("max"), "MEMBER")])


def test_collect_keeps_tracked_repos_and_marks_assigned_issues():
    run, calls = run_returning(issue(1, assignees=1), issue(2, repo="necoz-oss/archived"), issue(3, repo="NECOZ-OSS/A"), None)
    found = invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run)
    assert found["labels"] == list(LABELS)
    assert [(item["number"], item["assigned"]) for item in found["issues"]] == [(1, True), (3, False)]
    assert calls[0]["q"].startswith("org:necoz-oss ")


def test_titles_lose_any_handle_they_mention():
    node = {**issue(), "title": "Port @alice-dev's fix, ask @bob; mail a@b.io"}
    title = invites.invite(node, LABELS, AUTOMATION, frozenset())["title"]
    assert title == "Port @…'s fix, ask @…; mail a@b.io"


def test_a_capped_search_is_marked_truncated():
    def run(query, variables):
        return {"search": {"issueCount": 150, "nodes": [issue(1)]}}

    assert invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run)["truncated"] is True
    run_all, _ = run_returning(issue(1))
    assert invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run_all)["truncated"] is False


def test_the_search_link_matches_the_listed_labels():
    url = invites.search_url("necoz-oss", LABELS)
    assert url.startswith("https://github.com/search?type=issues&q=org%3Anecoz-oss+is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22%2C%22help+wanted%22")
    run, _ = run_returning(issue(1))
    assert invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run)["search_url"] == url


def test_every_page_is_read():
    pages = {None: ([issue(1)], True, "c1"), "c1": ([issue(2)], False, None)}
    calls = []

    def run(query, variables):
        calls.append(variables.get("after"))
        nodes, more, cursor = pages[variables.get("after")]
        return {"search": {"issueCount": 2, "pageInfo": {"hasNextPage": more, "endCursor": cursor}, "nodes": nodes}}

    found = invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run)
    assert [item["number"] for item in found["issues"]] == [1, 2]
    assert calls == [None, "c1"] and found["truncated"] is False


def test_reading_stops_at_the_page_limit(monkeypatch):
    monkeypatch.setattr(invites, "PAGE_LIMIT", 2)

    def run(query, variables):
        return {"search": {"issueCount": 500, "pageInfo": {"hasNextPage": True, "endCursor": "x"}, "nodes": [issue(1)]}}

    assert invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run)["truncated"] is True


@pytest.fixture
def necoz_org(monkeypatch):
    repos = [{"name": "a"}, {"name": "client-acme"}, {"name": "old", "archived": True}]
    monkeypatch.setattr(collect_maintenance, "_org_repos", lambda scope, target: repos)
    monkeypatch.setattr(collect_maintenance, "now_utc", lambda: NOW)


def _collect(tmp_path):
    return collect_maintenance.collect_invites(tmp_path, scope=None, target=collect_maintenance.Target("necoz", "necoz-oss"))


def test_the_collector_publishes_records_and_sections(tmp_path, necoz_org, monkeypatch):
    seen = {}

    def fake(owner, repos, labels, automation, maintainers, search_repos=None):
        seen.update(repos=repos, labels=labels, search_repos=search_repos)
        return {"labels": list(labels), "issues": [invites.invite(issue(1), labels, AUTOMATION, frozenset())], "truncated": False, "search_url": "https://github.com/search?q=x"}

    monkeypatch.setattr(collect_maintenance.invite_issues, "collect", fake)
    monkeypatch.setattr(collect_maintenance, "redact_for_org", lambda value, org: value.replace("client-acme", "[redacted]"))
    assert _collect(tmp_path) == 0
    published = json.loads((tmp_path / collect_maintenance.INVITES_FILE).read_text(encoding="utf-8"))
    assert seen == {"repos": ["a"], "labels": LABELS, "search_repos": None}
    assert [row["number"] for row in published["records"]] == [1]
    assert published["metadata"]["labels"] == list(LABELS) and published["metadata"]["truncated"] is False
    assert published["metadata"]["collector_version"] == invites.VERSION
    assert "ann" not in json.dumps(published)


def test_the_collector_keeps_the_published_file_when_github_fails(tmp_path, necoz_org, monkeypatch, capsys):
    (tmp_path / collect_maintenance.INVITES_FILE).write_text("{}", encoding="utf-8")

    def broken(*args, **kwargs):
        raise RuntimeError("gh api graphql failed")

    monkeypatch.setattr(collect_maintenance.invite_issues, "collect", broken)
    assert _collect(tmp_path) == 0
    assert (tmp_path / collect_maintenance.INVITES_FILE).read_text(encoding="utf-8") == "{}"
    assert "kept the published file" in capsys.readouterr().out


def test_invites_never_run_on_a_merge_run():
    assert "invites" not in collect_maintenance.MERGEABLE


def test_an_issue_repeated_across_pages_is_kept_once():
    pages = {None: ([issue(1), issue(2)], True, "c1"), "c1": ([issue(2), issue(3)], True, None)}

    def run(query, variables):
        nodes, more, cursor = pages[variables.get("after")]
        return {"search": {"issueCount": 3, "pageInfo": {"hasNextPage": more, "endCursor": cursor}, "nodes": nodes}}

    found = invites.collect("necoz-oss", ["a"], LABELS, AUTOMATION, frozenset(), run=run)
    assert [item["number"] for item in found["issues"]] == [1, 2, 3]


def test_search_query_names_the_repos_of_a_tenant_that_lists_them():
    query = invites.search_query("bee", LABELS, ["hive", "wax"])
    assert query.startswith("repo:bee/hive repo:bee/wax is:issue") and "org:" not in query
    assert "repo%3Abee%2Fhive" in invites.search_url("bee", LABELS, ["hive"])


def test_named_repos_narrow_the_search_itself():
    run, calls = run_returning(issue(repo="bee/hive"))
    found = invites.collect("bee", ["hive"], LABELS, AUTOMATION, frozenset(), run=run, search_repos=["hive"])
    assert calls[0]["q"].startswith("repo:bee/hive ")
    assert [item["repo"] for item in found["issues"]] == ["bee/hive"]
    assert "repo%3Abee%2Fhive" in found["search_url"]


def test_an_empty_list_of_named_repos_searches_nothing():
    run, calls = run_returning(issue(repo="bee/hive"))
    found = invites.collect("bee", [], LABELS, AUTOMATION, frozenset(), run=run, search_repos=[])
    assert calls == [] and found["issues"] == [] and found["truncated"] is False


def test_the_collector_searches_only_named_repos_it_may_show(tmp_path, necoz_org, monkeypatch):
    """A redacted repo stays out of the search too: the published search link would otherwise name it."""
    seen = {}

    def fake(owner, repos, labels, automation, maintainers, search_repos=None):
        seen.update(repos=repos, search_repos=search_repos)
        return {"labels": list(labels), "issues": [], "truncated": False, "search_url": "https://github.com/search?q=x"}

    settings = collect_maintenance.load_settings("necoz")
    named = {**settings, "snapshot": {**settings["snapshot"], "include_repos": ["a", "client-acme"]}}
    monkeypatch.setattr(collect_maintenance, "load_settings", lambda org: named)
    monkeypatch.setattr(collect_maintenance.invite_issues, "collect", fake)
    monkeypatch.setattr(collect_maintenance, "redact_for_org", lambda value, org: value.replace("client-acme", "[redacted]"))
    assert _collect(tmp_path) == 0
    assert seen == {"repos": ["a"], "search_repos": ["a"]}
