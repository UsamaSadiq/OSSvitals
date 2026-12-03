from datetime import datetime, timedelta, timezone

from collectors.health.signals.files import (
    RepoFiles,
    ci_columns,
    community_file_columns,
    dependency_tooling_columns,
)
from collectors.health.signals.history import contributor_count, release_count
from collectors.health.signals.metadata import metadata_columns

NOW = datetime(2026, 12, 3, tzinfo=timezone.utc)


def iso(days_ago: float, suffix: str = "Z") -> str:
    stamp = (NOW - timedelta(days=days_ago)).strftime("%Y-%m-%dT%H:%M:%S")
    return stamp + suffix


def commit_tag(days_ago: float) -> dict:
    return {"target": {"__typename": "Commit", "committedDate": iso(days_ago)}}


def annotated_tag(days_ago: float) -> dict:
    return {"target": {"__typename": "Tag", "tagger": {"date": iso(days_ago, "+05:00")}}}


def test_releases_count_lightweight_and_annotated_tags_from_the_last_year():
    tags = [commit_tag(10), annotated_tag(100), commit_tag(400)]
    assert release_count(tags, iso(800), NOW, young_repo_days=90) == 2


def test_a_young_repo_without_a_release_is_unmeasured_not_zero():
    assert release_count([], iso(20), NOW, young_repo_days=90) is None
    assert release_count([], iso(200), NOW, young_repo_days=90) == 0
    assert release_count([commit_tag(1)], iso(20), NOW, young_repo_days=90) == 1


def test_contributors_are_distinct_emails():
    authors = [{"email": "a@x.org"}, {"email": "a@x.org"}, {"email": "b@x.org"}, {"email": ""}, {}]
    assert contributor_count(authors) == 2


def test_ci_needs_a_workflow_file():
    assert ci_columns(RepoFiles(workflows=frozenset({"ci.yml"})))["github_actions"] is True
    assert ci_columns(RepoFiles(workflows=frozenset({"README.md"})))["github_actions"] is False
    assert ci_columns(RepoFiles())["github_actions"] is False


def test_dependabot_coverage_is_checked_per_detected_ecosystem():
    files = RepoFiles(
        root=frozenset({"package.json", "Cargo.toml"}),
        workflows=frozenset({"ci.yml"}),
        dependabot_text="version: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n",
    )
    result = dependency_tooling_columns(files)
    assert result["dependabot.exists"] is True
    assert result["github.ecosystems"] == "npm,cargo,github-actions"
    assert result["dependabot.has_ecosystem.npm"] is True
    assert result["dependabot.has_ecosystem.cargo"] is False
    assert result["dependabot.has_ecosystem.github-actions"] is False
    assert result["renovate.configured"] is False


def test_renovate_is_found_in_any_of_its_config_places():
    assert dependency_tooling_columns(RepoFiles(root=frozenset({".renovaterc"})))["renovate.configured"]
    assert dependency_tooling_columns(RepoFiles(dot_github=frozenset({"renovate.json5"})))["renovate.configured"]
    assert dependency_tooling_columns(RepoFiles(package_json_text='{"renovate": {}}'))["renovate.configured"]
    assert not dependency_tooling_columns(RepoFiles(package_json_text="not json"))["renovate.configured"]


def test_without_dependabot_no_ecosystem_columns_are_written():
    result = dependency_tooling_columns(RepoFiles(root=frozenset({"package.json"})))
    assert result["dependabot.exists"] is False
    assert not any(column.startswith("dependabot.has_ecosystem") for column in result)


def test_community_files_fall_back_to_the_org_defaults_but_readme_and_licence_do_not():
    files = RepoFiles(root=frozenset({"README.md"}), org_community=frozenset({"SECURITY.md", "CODE_OF_CONDUCT.md"}))
    result = community_file_columns(files)
    assert result["exists.README"] is True
    assert result["exists.LICENSE"] is False
    assert result["exists.SECURITY.md"] is True
    assert result["exists.CODE_OF_CONDUCT.md"] is True
    assert result["exists.CONTRIBUTING.md"] is False


def test_community_files_are_found_in_github_and_docs_folders():
    files = RepoFiles(dot_github=frozenset({"CONTRIBUTING.md"}), docs=frozenset({"security.md"}))
    result = community_file_columns(files)
    assert result["exists.CONTRIBUTING.md"] and result["exists.SECURITY.md"]


def test_metadata_reads_licence_topics_and_last_push():
    result = metadata_columns({
        "description": " Small guards ",
        "licenseInfo": {"name": "Other", "nickname": None, "spdxId": "NOASSERTION"},
        "createdAt": "2025-01-02T03:04:05Z",
        "repositoryTopics": {"nodes": [{"topic": {"name": "typescript"}}, {"topic": {"name": "cli"}}]},
        "pushedAt": "2026-12-03T16:49:09Z",
        "defaultBranchRef": {"name": "main"},
    })
    assert result["github.description"] == "Small guards"
    assert result["github.license"] == "Other"
    assert result["github.created_at"] == "2025-01-02 03:04:05"
    assert metadata_columns({})["github.license"] == ""
    assert metadata_columns({"licenseInfo": {"name": "GNU Affero General Public License v3.0", "nickname": "GNU AGPLv3"}})["github.license"] == "GNU AGPLv3"
    assert result["github.topics"] == "typescript,cli"
    assert result["github.last_push"] == "2026-12-03 16:49:09"
    assert result["github.default_branch"] == "main"
