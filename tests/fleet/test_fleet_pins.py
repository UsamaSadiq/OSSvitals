import json
import re

import pytest
from jsonschema import ValidationError

from collectors import github
from collectors.fleet import fork, inventory, pins
from collectors.fleet.ranges import version_key
from collectors.fleet.repos import duplicate_repos, full_name
from collectors.fleet.settings import load_settings
from dashboard.lib.schema import validate_config_data
from scripts import collect_fleet

FORK = {"repo": "edx-platform", "class": "fork", "upstream": "openedx/openedx-platform", "upstream_branch": "master", "pin": "acme-21.0.1"}
DEPENDENCY = {"repo": "tutor", "class": "dependency", "owner": "overhangio", "pin": "v21.0.0"}


def api_for(responses):
    def api(path):
        return responses.get(path)

    return api


def refs(*names):
    return [{"ref": f"refs/tags/{name}", "object": {"sha": name, "type": "commit"}} for name in names]


def test_a_fork_pin_counts_our_newer_releases_from_every_tag_under_the_patterns_prefix():
    api = api_for({
        "repos/acme-org/edx-platform/git/matching-refs/tags/acme-21": refs("acme-21.0.0", "acme-21.0.1", "acme-21.0.3", "acme-21.0.2", "acme-21.0.3-rc1"),
        "repos/acme-org/edx-platform/compare/acme-21.0.1...acme-21.0.3": {"ahead_by": 12},
    })
    record = pins.pin_record(api, "acme-org", FORK, r"^acme-21\.\d+\.\d+$")
    assert record == {
        "repo": "edx-platform",
        "full_name": "acme-org/edx-platform",
        "class": "fork",
        "group": None,
        "pin": "acme-21.0.1",
        "pin_kind": "tag",
        "pin_note": None,
        "latest_release": "acme-21.0.3",
        "releases_behind": 2,
        "commits_behind": 12,
        "status": "behind",
    }


def test_a_dependency_reads_its_own_owner_and_stable_tags():
    api = api_for({
        "repos/overhangio/tutor/tags?per_page=100": [{"name": "v21.0.0"}, {"name": "v20.0.4"}, {"name": "nightly"}],
    })
    record = pins.pin_record(api, "acme-org", DEPENDENCY, r"^acme-21\.\d+\.\d+$")
    assert (record["full_name"], record["latest_release"], record["releases_behind"], record["commits_behind"], record["status"]) == (
        "overhangio/tutor", "v21.0.0", 0, 0, "current",
    )


def test_a_branch_pin_is_counted_in_commits_not_releases():
    app = {**FORK, "pin": "develop-ulmo", "fork_release_tag": r"^acme-ulmo-v\d+\.\d+\.\d+$"}
    api = api_for({
        "repos/acme-org/edx-platform/git/matching-refs/tags/acme-ulmo-v": refs("acme-ulmo-v9.14.3"),
        "repos/acme-org/edx-platform/branches/develop-ulmo": {"name": "develop-ulmo"},
        "repos/acme-org/edx-platform/compare/develop-ulmo...acme-ulmo-v9.14.3": {"ahead_by": 0},
    })
    record = pins.pin_record(api, "acme-org", app, "unused")
    assert (record["pin_kind"], record["releases_behind"], record["commits_behind"], record["status"]) == ("branch", None, 0, "current")


def test_a_pin_without_any_release_is_unknown():
    api = api_for({"repos/overhangio/tutor/git/ref/tags/abc1234": None})
    record = pins.pin_record(api, "acme-org", {**DEPENDENCY, "pin": "abc1234"}, "unused")
    assert (record["latest_release"], record["pin_kind"], record["status"]) == (None, "commit", "unknown")


@pytest.mark.parametrize(
    ("latest", "releases_behind", "commits_behind", "expected"),
    [(None, None, None, "unknown"), ("v1", 0, 5, "current"), ("v1", 1, 0, "behind"), ("v1", None, 3, "behind"), ("v1", None, None, "unknown")],
)
def test_status_prefers_releases_over_commits(latest, releases_behind, commits_behind, expected):
    assert pins.status(latest, releases_behind, commits_behind) == expected


def test_an_app_owner_overrides_the_tenant_org_in_the_inventory():
    api = api_for({
        "repos/acme-partner/journal_xblock": {"html_url": "https://github.com/acme-partner/journal_xblock", "default_branch": "main", "pushed_at": "2026-10-01T00:00:00Z"},
    })
    app = {"repo": "journal_xblock", "class": "original", "owner": "acme-partner", "pin": "develop-ulmo"}
    record = inventory.collect_app(api, "acme-org", app, "develop-ulmo")
    assert (record["full_name"], record["pin"], record["production_branch"]) == ("acme-partner/journal_xblock", "develop-ulmo", None)
    assert full_name("acme-org", {"repo": "x"}) == "acme-org/x"


@pytest.mark.parametrize(("declared", "expected"), [({"platform": "desktop"}, "desktop"), ({}, None)])
def test_the_inventory_carries_the_declared_platform(declared, expected):
    api = api_for({"repos/Org/app": {"html_url": "https://github.com/Org/app", "default_branch": "main", "pushed_at": "2026-10-01T00:00:00Z"}})
    record = inventory.collect_app(api, "Org", {"repo": "app", "class": "original", **declared}, "main")
    assert record["platform"] == expected


def test_repo_names_must_be_unique_across_owners():
    assert duplicate_repos([{"repo": "a"}, {"repo": "b", "owner": "o"}, {"repo": "a", "owner": "p"}]) == ["a"]


def test_the_pins_page_is_listed_only_when_an_app_is_pinned():
    settings = load_settings("moneta")
    assert collect_fleet.pages(settings, False) == settings.values["pages"]
    assert collect_fleet.pages(settings, True) == [*settings.values["pages"], "/pins"]


APPS = {"github_org": "acme-org"}


def test_the_schema_requires_an_owner_and_pin_for_a_dependency_and_no_fork_fields():
    validate_config_data("apps", {**APPS, "apps": [DEPENDENCY]}, strict=True)
    for broken in ({**DEPENDENCY, "owner": None}, {"repo": "tutor", "class": "dependency", "owner": "o"}, {**DEPENDENCY, "upstream": "a/b"}):
        with pytest.raises(ValidationError):
            validate_config_data("apps", {**APPS, "apps": [{key: value for key, value in broken.items() if value is not None}]}, strict=True)


def test_each_owner_reads_with_its_own_token(monkeypatch):
    monkeypatch.setenv(github.OWNER_TOKENS_ENV, json.dumps({"acme-org": "acme-token", "Acme-Partner": "partner-token"}))
    monkeypatch.setenv("GH_TOKEN", "default")
    assert github._env(("api", "repos/acme-org/x/tags"))["GH_TOKEN"] == "acme-token"
    assert github._env(("api", "repos/acme-partner/y"))["GH_TOKEN"] == "partner-token"
    assert github._env(("api", "graphql", "-f", "query=q", "-f", "owner=Acme-Partner"))["GH_TOKEN"] == "partner-token"
    assert github._env(("api", "repos/openedx/z")) is None
    assert github._env(("api", "users/someone")) is None


def test_no_owner_tokens_keeps_the_default_token(monkeypatch):
    monkeypatch.delenv(github.OWNER_TOKENS_ENV, raising=False)
    assert github._env(("api", "repos/acme-org/x")) is None


@pytest.mark.parametrize(
    ("pattern", "prefix"),
    [(r"^acme-21\.\d+$", "acme-21"), (r"^v?\d+(\.\d+)+$", ""), (r"^twenty/v\d+$", "twenty/v"), (r"^ab*c$", "a"), (r"^a|^b", ""), (r"v\d+", "")],
)
def test_the_tag_prefix_is_only_what_every_match_starts_with(pattern, prefix):
    assert fork.literal_prefix(re.compile(pattern)) == prefix


def test_a_named_release_line_counts_its_last_number():
    app = {"repo": "frontend-app-learning", "class": "dependency", "owner": "openedx", "pin": "release/ulmo.1", "release_tag": r"^release/ulmo\.\d+$", "group": "MFE"}
    api = api_for({
        "repos/openedx/frontend-app-learning/git/matching-refs/tags/release/ulmo": refs("release/ulmo.1", "release/ulmo.10", "release/ulmo.2"),
        "repos/openedx/frontend-app-learning/compare/release%2Fulmo.1...release%2Fulmo.10": {"ahead_by": 7},
    })
    record = pins.pin_record(api, "acme-org", app, "unused")
    assert (record["latest_release"], record["releases_behind"], record["commits_behind"], record["group"]) == ("release/ulmo.10", 2, 7, "MFE")


def test_version_key_reads_dotted_versions_first_then_a_trailing_number():
    assert version_key("acme-21.0.3") == (21, 0, 3)
    assert version_key("release/ulmo.3") == (3,)
    assert version_key("nightly") == ()


def test_listed_tags_keep_a_commit_sha_and_name_an_annotated_tag_by_itself():
    api = api_for({"repos/o/r/git/matching-refs/tags/v": [
        {"ref": "refs/tags/v1.0.0", "object": {"sha": "abc", "type": "commit"}},
        {"ref": "refs/tags/v2.0.0", "object": {"sha": "tagobj", "type": "tag"}},
    ]})
    assert fork.list_tags(api, "repos/o/r", re.compile(r"^v\d+\.\d+\.\d+$")) == [
        {"name": "v1.0.0", "commit": {"sha": "abc"}},
        {"name": "v2.0.0", "commit": {"sha": "v2.0.0"}},
    ]


def test_a_pattern_without_a_literal_prefix_reads_the_tags_endpoint():
    api = api_for({"repos/o/r/tags?per_page=100": [{"name": "1.2.3", "commit": {"sha": "s"}}]})
    assert fork.list_tags(api, "repos/o/r", re.compile(r"^\d+\.\d+\.\d+$")) == [{"name": "1.2.3", "commit": {"sha": "s"}}]


def test_the_fork_release_finds_our_tags_beyond_the_first_hundred():
    from collectors.fleet.context import ForkContext

    settings = load_settings("moneta")
    app = {**FORK, "fork_release_tag": r"^acme-21\.\d+\.\d+$", "production_branch": "develop-ulmo"}
    api = api_for({
        "repos/acme-org/edx-platform/git/matching-refs/tags/acme-21": refs("acme-21.0.0", "acme-21.0.1"),
        "repos/acme-org/edx-platform/compare/openedx:master...acme-21.0.1": {"ahead_by": 30},
        "repos/acme-org/edx-platform/commits/acme-21.0.1": {"commit": {"committer": {"date": "2026-10-01T00:00:00Z"}}},
    })
    ctx = ForkContext(api, "acme-org", app, settings, None)
    assert ctx.fork_release == {"tag": "acme-21.0.1", "date": "2026-10-01T00:00:00Z"}
