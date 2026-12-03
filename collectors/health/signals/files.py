"""Checks read from the repository tree: CI, dependency update tooling and community files."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

import yaml

WORKFLOW_SUFFIXES = (".yml", ".yaml")
RENOVATE_ROOT_FILES = frozenset({"renovate.json", "renovate.json5", ".renovaterc", ".renovaterc.json"})
RENOVATE_GITHUB_FILES = frozenset({"renovate.json", "renovate.json5"})
PIP_MANIFEST = re.compile(r"^(pyproject\.toml|setup\.py|setup\.cfg|requirements.*\.txt)$")
ECOSYSTEM_MANIFESTS = (
    ("npm", re.compile(r"^package\.json$")),
    ("cargo", re.compile(r"^Cargo\.toml$")),
    ("pip", PIP_MANIFEST),
    ("gomod", re.compile(r"^go\.mod$")),
)
README = re.compile(r"^readme(\.(md|markdown|rst|txt))?$", re.IGNORECASE)
LICENSE = re.compile(r"^(licen[cs]e|copying)(\.(md|txt|rst))?$", re.IGNORECASE)
COMMUNITY_FILES = {
    "exists.SECURITY.md": re.compile(r"^security\.(md|rst|txt)$", re.IGNORECASE),
    "exists.CONTRIBUTING.md": re.compile(r"^contributing\.(md|rst|txt)$", re.IGNORECASE),
    "exists.CODE_OF_CONDUCT.md": re.compile(r"^code_of_conduct\.(md|rst|txt)$", re.IGNORECASE),
}


@dataclass(frozen=True)
class RepoFiles:
    """File names in the places GitHub looks for repository files, plus the texts the checks parse."""

    root: frozenset[str] = frozenset()
    dot_github: frozenset[str] = frozenset()
    docs: frozenset[str] = frozenset()
    workflows: frozenset[str] = frozenset()
    dependabot_text: str | None = None
    package_json_text: str | None = None
    org_community: frozenset[str] = field(default_factory=frozenset)

    def readme_path(self) -> str | None:
        """The README GitHub shows: the one in .github/ first, then the root, then docs/."""
        for folder, names in ((".github/", self.dot_github), ("", self.root), ("docs/", self.docs)):
            name = next((name for name in sorted(names) if README.match(name)), None)
            if name:
                return folder + name
        return None


def _any_match(pattern: re.Pattern[str], *places: frozenset[str]) -> bool:
    return any(pattern.match(name) for place in places for name in place)


def ci_columns(files: RepoFiles) -> dict[str, Any]:
    return {"github_actions": any(name.endswith(WORKFLOW_SUFFIXES) for name in files.workflows)}


def ecosystems(files: RepoFiles) -> list[str]:
    found = [name for name, manifest in ECOSYSTEM_MANIFESTS if _any_match(manifest, files.root)]
    return found + (["github-actions"] if files.workflows else [])


def _package_json_has_renovate(text: str | None) -> bool:
    try:
        return isinstance(payload := json.loads(text or ""), dict) and "renovate" in payload
    except ValueError:
        return False


def _dependabot_ecosystems(text: str | None) -> set[str]:
    try:
        config = yaml.safe_load(text or "") or {}
    except yaml.YAMLError:
        return set()
    updates = config.get("updates") if isinstance(config, dict) else None
    return {str(update.get("package-ecosystem")) for update in updates or [] if isinstance(update, dict)}


def dependency_tooling_columns(files: RepoFiles) -> dict[str, Any]:
    renovate = (
        bool(files.root & RENOVATE_ROOT_FILES)
        or bool(files.dot_github & RENOVATE_GITHUB_FILES)
        or _package_json_has_renovate(files.package_json_text)
    )
    detected = ecosystems(files)
    columns: dict[str, Any] = {
        "renovate.configured": renovate,
        "dependabot.exists": files.dependabot_text is not None,
        "github.ecosystems": ",".join(detected),
    }
    if files.dependabot_text is not None:
        covered = _dependabot_ecosystems(files.dependabot_text)
        columns |= {f"dependabot.has_ecosystem.{name}": name in covered for name in detected}
    return columns


def community_file_columns(files: RepoFiles) -> dict[str, Any]:
    """GitHub falls back to the org's .github repository for community files, but never for a README or licence."""
    own = (files.root, files.dot_github, files.docs)
    columns = {
        "exists.README": _any_match(README, files.root, files.dot_github, files.docs),
        "exists.LICENSE": _any_match(LICENSE, files.root),
    }
    return columns | {
        column: _any_match(pattern, *own, files.org_community) for column, pattern in COMMUNITY_FILES.items()
    }
