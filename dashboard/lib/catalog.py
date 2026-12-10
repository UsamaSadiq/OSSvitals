"""Read side of the catalog snapshot published by the collect-maintenance workflow.

The collector owns the finding codes and their wording (``metadata.findings``);
everything here only reshapes the published records for the pages.
"""
from __future__ import annotations

from typing import Any

import pandas as pd

from dashboard.lib.schema import REPO_COL

CATALOG_FILE = "catalog.json"
PROBLEM = "problem"
RELATIONS = {"depends_on": "Depends on", "subcomponent_of": "Part of", "dependency_of": "Dependency of"}
RELATION_STATUS = {"known": "In catalog", "not_in_catalog": "Not in catalog", "placeholder": "Template placeholder"}
GRADE_COLUMNS = ["score_letter", "score_composite"]
FILE_URL = "https://github.com/{repo}/blob/HEAD/catalog-info.yaml"


def file_url(entry: dict[str, Any]) -> str | None:
    """The repo's catalog-info.yaml on GitHub, or None when it has none."""
    repo = entry.get(REPO_COL)
    return FILE_URL.format(repo=repo) if repo and entry.get("has_file") else None


def file_urls(payload: dict[str, Any] | None) -> dict[str, str]:
    """``file_url`` for every repo of the snapshot that has the file."""
    if payload is None:
        return {}
    return {entry[REPO_COL]: url for entry in payload["records"] if (url := file_url(entry))}


def unscored_entries(payload: dict[str, Any] | None, scored_repos: set[str]) -> list[dict[str, Any]]:
    """Records of repos that have a catalog-info.yaml but no row in the scored snapshot."""
    if payload is None:
        return []
    return [entry for entry in payload["records"] if entry.get("has_file") and entry[REPO_COL] not in scored_repos]


UNSCORED_OWNERSHIP_COLUMNS = {
    "owner_name": "ownership.owner_name",
    "owner_kind": "ownership.owner_kind",
    "lifecycle": "ownership.lifecycle",
    "release": "ownership.release",
}


def unscored_frame(payload: dict[str, Any] | None, scored_repos: set[str]) -> pd.DataFrame:
    """``unscored_entries`` with their catalog fields under the scored snapshot's ``ownership.*`` names."""
    rows = [
        {REPO_COL: entry[REPO_COL], **{name: entry.get(field) for field, name in UNSCORED_OWNERSHIP_COLUMNS.items()}}
        for entry in unscored_entries(payload, scored_repos)
    ]
    return pd.DataFrame(rows, columns=[REPO_COL, *UNSCORED_OWNERSHIP_COLUMNS.values()])


def legend(payload: dict[str, Any]) -> dict[str, dict[str, str]]:
    return payload["metadata"].get("findings") or {}


def record_for(payload: dict[str, Any] | None, repo: str) -> dict[str, Any] | None:
    if payload is None:
        return None
    return next((entry for entry in payload["records"] if entry.get(REPO_COL) == repo), None)


def finding_labels(entry: dict[str, Any], findings_legend: dict[str, dict[str, str]]) -> list[tuple[str, str]]:
    """``(severity, label)`` for each finding on a record, problems first."""
    labelled = [
        (findings_legend.get(code, {}).get("severity", PROBLEM), findings_legend.get(code, {}).get("label", code))
        for code in entry.get("findings", [])
    ]
    return sorted(labelled, key=lambda item: item[0] != PROBLEM)


def finding_rows(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """One row per finding code present in the snapshot, problems first, then by count."""
    findings_legend = legend(payload)
    repos_by_code: dict[str, list[str]] = {}
    for entry in payload["records"]:
        for code in entry.get("findings", []):
            repos_by_code.setdefault(code, []).append(entry[REPO_COL])
    rows = [
        {
            "code": code,
            "label": findings_legend.get(code, {}).get("label", code),
            "severity": findings_legend.get(code, {}).get("severity", PROBLEM),
            "repos": sorted(repos),
        }
        for code, repos in repos_by_code.items()
    ]
    return sorted(rows, key=lambda row: (row["severity"] != PROBLEM, -len(row["repos"]), row["code"]))


def components_frame(payload: dict[str, Any], scored: pd.DataFrame) -> pd.DataFrame:
    """One row per repo with its declared catalog fields and today's grade."""
    frame = pd.DataFrame(payload["records"])
    for column in ["type", "lifecycle", "owner", "release", "findings"]:
        if column not in frame.columns:
            frame[column] = None
    frame = frame.assign(
        findings=frame["findings"].apply(lambda value: value if isinstance(value, list) else []),
        has_file=frame["has_file"].fillna(False).astype(bool),
    )
    grades = scored[[REPO_COL, *GRADE_COLUMNS]] if set(GRADE_COLUMNS) <= set(scored.columns) else None
    if grades is not None:
        frame = frame.merge(grades, on=REPO_COL, how="left")
    urls = file_urls(payload)
    return frame.assign(
        finding_count=frame["findings"].apply(len),
        file_url=frame[REPO_COL].map(urls.get),
    )


def relation_rows(payload: dict[str, Any]) -> list[dict[str, str]]:
    """Every declared relation across the org, with the status the collector resolved."""
    return [
        {
            REPO_COL: entry[REPO_COL],
            "relation": RELATIONS.get(relation["relation"], relation["relation"]),
            "target": relation["target"],
            "status": RELATION_STATUS.get(relation["status"], relation["status"]),
        }
        for entry in payload["records"]
        for relation in entry.get("relations") or []
    ]
