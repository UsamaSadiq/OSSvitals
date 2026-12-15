from datetime import date, datetime, timezone

import pandas as pd
import pytest

from collectors.health.collect import MissingRepositories, collect_org
from collectors.health.settings import SnapshotSettings
from collectors.health.snapshot import merged_history, write_snapshot
from collectors.health.source import GitHubSource, NotAnOrganization

NOW = datetime(2026, 12, 3, tzinfo=timezone.utc)
SETTINGS = SnapshotSettings.from_config({"snapshot": {"collect": True, "link_check": {"enabled": False}}})


def tree(*names):
    return {"entries": [{"name": name, "type": "blob"} for name in names]}


REPOSITORY = {
    "nameWithOwner": "acme/kit",
    "description": "A kit",
    "createdAt": "2025-01-01T00:00:00Z",
    "pushedAt": "2026-12-01T10:00:00Z",
    "licenseInfo": {"spdxId": "MIT"},
    "repositoryTopics": {"nodes": []},
    "defaultBranchRef": {"name": "main", "target": {"statusCheckRollup": {"state": "SUCCESS"}}},
    "root": tree("README.md", "LICENSE", "package.json"),
    "workflows": tree("ci.yml"),
    "pullRequests": {"nodes": []},
    "issues": {"nodes": []},
}


class FakeSource:
    def __init__(self, owner_type="Organization", fail_tags=False, broken_repo=None, tag_error=RuntimeError, repo_error="Could not resolve to a Repository"):
        self.owner_type = owner_type
        self.fail_tags = fail_tags
        self.broken_repo = broken_repo
        self.tag_error = tag_error
        self.repo_error = repo_error

    def require_organization(self, login):
        if self.owner_type != "Organization":
            raise NotAnOrganization(login)

    def repositories(self, org):
        return [
            {"name": "kit", "fork": False, "archived": False},
            {"name": ".github", "fork": False, "archived": False},
            {"name": "old", "fork": False, "archived": True},
            {"name": "upstream-copy", "fork": True, "archived": False},
            {"name": "secret", "fork": False, "archived": False, "private": True},
            {"name": "gone", "fork": False, "archived": False},
        ]

    def named_repositories(self, owner, names):
        self.named = sorted(names)
        wanted = {name.lower() for name in names}
        return [repo for repo in self.repositories(owner) if repo["name"].lower() in wanted]

    def repository(self, owner, name):
        if name == self.broken_repo:
            raise RuntimeError(self.repo_error)
        return REPOSITORY if name == "kit" else None

    def text(self, owner, name, expression):
        return "# Kit\n## Getting help\nOpen an issue." if expression == "HEAD:README.md" else None

    def tree(self, owner, name, expression):
        return frozenset({"SECURITY.md"}) if (name, expression) == (".github", "HEAD:") else frozenset()

    def tags(self, owner, name):
        if self.fail_tags:
            raise self.tag_error("tags unavailable")
        return [{"target": {"committedDate": "2026-11-01T00:00:00Z"}}]

    def commit_authors(self, owner, name, since):
        return [{"email": "a@acme.dev"}, {"email": "b@acme.dev"}]


def test_collects_only_tracked_repos_with_org_community_defaults():
    rows = collect_org(FakeSource(), "acme", SETTINGS, NOW)
    assert [row["repo_name"] for row in rows] == ["acme/kit"]
    row = rows[0]
    assert row["TIMESTAMP"] == "2026-12-03"
    assert row["exists.SECURITY.md"] is True
    assert row["readme.security"] is True
    assert row["readme.getting-help"] is True
    assert row["github.release_count_12mo"] == 1
    assert row["github.contributor_count_90d"] == 2
    assert row["github_actions"] is True


def test_a_failing_signal_leaves_its_columns_blank_and_keeps_the_row():
    row = collect_org(FakeSource(fail_tags=True), "acme", SETTINGS, NOW)[0]
    assert "github.release_count_12mo" not in row
    assert row["github.contributor_count_90d"] == 2


def test_a_user_account_is_refused():
    with pytest.raises(NotAnOrganization):
        collect_org(FakeSource(owner_type="User"), "acme", SETTINGS, NOW)


def only(*names):
    return SnapshotSettings.from_config({"snapshot": {"include_repos": list(names), "link_check": {"enabled": False}}})


def test_a_user_account_is_collected_when_its_repos_are_named():
    source = FakeSource(owner_type="User")
    rows = collect_org(source, "acme", only("Kit"), NOW)
    assert [row["repo_name"] for row in rows] == ["acme/kit"]
    # Only the named repos are looked up, plus .github, whose community files still count as the account's defaults.
    assert source.named == [".github", "Kit"]
    assert rows[0]["exists.SECURITY.md"] is True


def test_an_org_can_name_its_repos_too():
    source = FakeSource()
    assert [row["repo_name"] for row in collect_org(source, "acme", only("kit"), NOW)] == ["acme/kit"]
    assert source.named == [".github", "kit"]


def test_a_named_repo_that_is_missing_stops_the_run():
    with pytest.raises(MissingRepositories, match="renamed-away, secret"):
        collect_org(FakeSource(owner_type="User"), "acme", only("kit", "secret", "renamed-away"), NOW)


def test_include_repos_matches_names_case_insensitively():
    settings = only("BeeSchool")
    assert settings.tracks({"name": "beeschool"})
    assert not settings.tracks({"name": "BeeEngine"})
    assert settings.missing_repos([{"name": "beeschool"}]) == []


def test_an_empty_include_list_tracks_every_repo():
    assert SnapshotSettings.from_config({"snapshot": {"include_repos": []}}).tracks({"name": "anything"})


def test_github_source_checks_the_owner_type():
    source = GitHubSource(run=lambda query, variables: {"repositoryOwner": {"__typename": "User", "login": "necoz"}})
    with pytest.raises(NotAnOrganization):
        source.require_organization("necoz")


def test_github_source_follows_pages():
    pages = iter([
        {"repository": {"refs": {"nodes": [{"n": 1}], "pageInfo": {"hasNextPage": True, "endCursor": "c1"}}}},
        {"repository": {"refs": {"nodes": [{"n": 2}], "pageInfo": {"hasNextPage": False}}}},
    ])
    seen = []

    def run(query, variables):
        seen.append(variables.get("after"))
        return next(pages)

    assert GitHubSource(run=run).tags("acme", "kit") == [{"n": 1}, {"n": 2}]
    assert seen == [None, "c1"]


def test_settings_track_forks_and_archived_repos_only_when_asked():
    settings = SnapshotSettings.from_config({"snapshot": {"include_forks": True, "exclude_repos": []}})
    assert settings.tracks({"name": ".github", "fork": False})
    assert settings.tracks({"name": "copy", "fork": True})
    assert not settings.tracks({"name": "old", "archived": True})


def _block(day, repos):
    return pd.DataFrame([{"repo_name": repo, "TIMESTAMP": day, "x": "1"} for repo in repos])


def test_history_replaces_a_same_day_rerun_and_trims_old_blocks():
    previous = pd.concat([_block("2026-08-01", ["a"]), _block("2026-12-02", ["a"]), _block("2026-12-03", ["a", "b"])])
    merged = merged_history(previous, _block("2026-12-03", ["a"]), date(2026, 12, 3), history_days=90)
    assert merged.groupby("TIMESTAMP").size().to_dict() == {"2026-12-02": 1, "2026-12-03": 1}


def test_write_snapshot_writes_both_csvs(tmp_path):
    rows = collect_org(FakeSource(), "acme", SETTINGS, NOW)
    snapshot, history = write_snapshot(rows, tmp_path, None, NOW.date(), 90)
    frame = pd.read_csv(snapshot)
    assert list(frame.columns[:2]) == ["repo_name", "TIMESTAMP"]
    assert pd.read_csv(history).shape == frame.shape


def test_a_repository_github_cannot_answer_for_is_skipped_not_fatal():
    rows = collect_org(FakeSource(broken_repo="gone"), "acme", SETTINGS, NOW)
    assert [row["repo_name"] for row in rows] == ["acme/kit"]


def test_private_repositories_are_never_collected():
    assert not SETTINGS.tracks({"name": "secret", "private": True})
    assert not SnapshotSettings.from_config({"snapshot": {"include_forks": True, "include_archived": True}}).tracks(
        {"name": "secret", "private": True, "fork": True, "archived": True}
    )


def test_a_coding_error_in_a_signal_is_not_swallowed():
    with pytest.raises(TypeError):
        collect_org(FakeSource(fail_tags=True, tag_error=TypeError), "acme", SETTINGS, NOW)


def test_the_readme_github_shows_from_the_github_folder_is_read():
    from collectors.health.signals.files import RepoFiles

    files = RepoFiles(root=frozenset({"README.md"}), dot_github=frozenset({"README.md"}))
    assert files.readme_path() == ".github/README.md"
    assert RepoFiles(docs=frozenset({"readme.rst"})).readme_path() == "docs/readme.rst"


def test_a_graphql_not_found_is_not_retried():
    from collectors.github import is_retryable

    assert not is_retryable("GraphQL: Could not resolve to a Repository with the name 'acme/.github'. (repository)")


def test_an_outage_partway_through_stops_the_run_instead_of_publishing_a_partial_snapshot():
    with pytest.raises(RuntimeError, match="RATE_LIMITED"):
        collect_org(FakeSource(broken_repo="gone", repo_error="gh api graphql failed: RATE_LIMITED"), "acme", SETTINGS, NOW)


def test_the_kind_defaults_reach_the_collector_merged_and_validated():
    from dashboard.lib.health_settings import load_settings

    settings = SnapshotSettings.from_config(load_settings("openedx"))
    assert settings.collect is False
    assert settings.link_check.max_links == 25 and settings.exclude_repos == frozenset({".github"})
