import json
from datetime import datetime, timezone

from collectors.activity import invites, report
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
        return {"search": {"nodes": list(nodes)}}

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


def test_settings_read_the_invite_labels():
    settings = report.ActivitySettings.from_config({"invite_labels": ["first-timers-only"]}, AUTOMATION)
    assert settings.invite_labels == ("first-timers-only",)
    assert report.ActivitySettings.from_config({}, AUTOMATION).invite_labels == LABELS


def _settings(labels):
    return report.ActivitySettings(invite_labels=labels)


def test_empty_labels_turn_the_list_off_without_a_search(monkeypatch):
    monkeypatch.setattr(invites, "collect", lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError("searched")))
    assert collect_maintenance._activity_invites("necoz", "necoz-oss", ["a"], _settings(())) is None


def test_a_failed_search_leaves_the_list_out(monkeypatch, capsys):
    def broken(*args, **kwargs):
        raise RuntimeError("gh api graphql failed")

    monkeypatch.setattr(invites, "collect", broken)
    assert collect_maintenance._activity_invites("necoz", "necoz-oss", ["a"], _settings(LABELS)) is None
    assert "newcomer issues left out" in capsys.readouterr().out


def test_build_publishes_the_invites():
    built = report.build("o", ["a"], [], NOW, report.ActivitySettings(), invites={"labels": ["x"], "issues": []})
    assert built["invites"] == {"labels": ["x"], "issues": []}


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


def test_a_redacted_repo_is_never_searched(monkeypatch):
    seen = {}
    monkeypatch.setattr(collect_maintenance, "redact_for_org", lambda value, org: value.replace("client-acme", "[redacted]"))
    monkeypatch.setattr(invites, "collect", lambda owner, repos, *rest: seen.setdefault("repos", repos))
    collect_maintenance._activity_invites("necoz", "o", ["public", "client-acme"], _settings(LABELS))
    assert seen["repos"] == ["public"]
