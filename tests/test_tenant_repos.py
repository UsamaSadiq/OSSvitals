"""A tenant that names its repositories (snapshot.include_repos): how they are read and searched, for an org or a
personal account."""
import pytest

from collectors import github
from collectors.fix_prs import MARKER_SEARCH
from scripts import collect_maintenance

REPOS = {
    "bee/hive": {"name": "hive", "full_name": "bee/hive"},
    "bee/old": {"name": "old", "full_name": "bee/old", "archived": True},
    # GitHub answers a renamed repository's old name with the new one.
    "bee/engine-v2": {"name": "engine", "full_name": "bee/engine"},
}


@pytest.fixture
def lookups(monkeypatch):
    seen = []
    monkeypatch.setattr(github, "api_optional", lambda path: seen.append(path) or REPOS.get(path.removeprefix("repos/")))
    monkeypatch.setattr(github, "org_repos", lambda org: pytest.fail("a tenant that names its repos never lists the account"))
    return seen


def test_named_repos_are_looked_up_one_by_one(lookups):
    assert github.named_repos("bee", ["hive"]) == [REPOS["bee/hive"]]
    assert lookups == ["repos/bee/hive"]


def test_missing_renamed_and_archived_repos_are_left_out(lookups, capsys):
    assert github.named_repos("bee", ["hive", "gone", "engine-v2", "old"]) == [REPOS["bee/hive"]]
    assert "bee/engine-v2 now redirects to bee/engine" in capsys.readouterr().out
    assert github.named_repos("bee", ["old"], include_archived=True) == [REPOS["bee/old"]]


def test_tenant_repos_lists_the_org_only_when_no_repos_are_named(monkeypatch):
    monkeypatch.setattr(github, "org_repos", lambda org: [{"name": "everything"}])
    assert github.tenant_repos("acme") == [{"name": "everything"}]


def test_tenant_repos_uses_the_named_repos(lookups):
    assert github.tenant_repos("bee", {"hive"}) == [REPOS["bee/hive"]]


def test_search_scope():
    assert github.search_scope("acme") == "org:acme"
    assert github.search_scope("bee", {"wax", "hive"}) == "repo:bee/hive repo:bee/wax"


@pytest.fixture
def searches(monkeypatch):
    calls = []
    monkeypatch.setattr(github.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(github, "gh_json", lambda *args: calls.append(args) or [])
    return calls


def test_pr_searches_name_the_repos_instead_of_the_owner(searches):
    github.search_open_prs("bee", "bump", {"hive"})
    github.search_open_prs_by_author("bee", "bot", "chore", {"hive"})
    for call in searches:
        assert ("--repo", "bee/hive") == call[2:4] and "--owner" not in call


def test_pr_searches_of_an_org_are_unchanged(searches):
    github.search_open_prs("acme", "bump")
    assert searches[0][2:4] == ("--owner", "acme")


def test_body_search_names_the_repos(searches):
    github.search_open_prs_by_body("bee", MARKER_SEARCH, {"hive"})
    assert any(arg == f"q={MARKER_SEARCH} repo:bee/hive" for arg in searches[0])


def test_target_names_repos_case_insensitively():
    target = collect_maintenance.Target("bee", "bee", frozenset({"Hive"}))
    assert target.names("hive") and not target.names("wax")
    assert collect_maintenance.Target("acme", "acme").names("anything")


def test_fix_prs_of_unnamed_repos_are_dropped(monkeypatch, tmp_path):
    seen = {}

    def hits(org, search, repos):
        seen["repos"] = repos
        return []

    monkeypatch.setattr(collect_maintenance.github, "search_open_prs_by_body", hits)
    records = [{"repo_name": "bee/hive"}, {"repo_name": "bee/wax"}]
    monkeypatch.setattr(collect_maintenance.fix_prs, "records", lambda found: records)
    published = {}
    monkeypatch.setattr(collect_maintenance, "_publish", lambda path, found, **kwargs: published.setdefault("found", found))
    target = collect_maintenance.Target("bee", "bee", frozenset({"hive"}))
    collect_maintenance.collect_fix_prs(tmp_path, collect_maintenance.Scope(repos=[], merge=False), target)
    assert seen["repos"] == frozenset({"hive"})
    assert published["found"] == [{"repo_name": "bee/hive"}]
