"""Views built from the collect-maintenance files: Components, Upgrades, Support Window and Platform."""
from __future__ import annotations

from collections.abc import Collection
from pathlib import Path
from typing import Any

import pandas as pd

from dashboard.lib import catalog, maintenance
from dashboard.lib.health_settings import enabled_collectors, load_settings
from dashboard.lib.redaction import DEFAULT_REPLACEMENT, compile_patterns, redact
from dashboard.lib.schema import REPO_COL
from dashboard.lib.upgrades import campaign_gaps, campaign_rule, done_rule, gaps
from dashboard.lib.views_common import BuildContext, envelope, records

CATALOG_KEY = catalog.CATALOG_FILE
COMPONENT_FIELDS = [
    REPO_COL, "has_file", "type", "lifecycle", "owner", "release",
    "score_letter", "score_composite", "finding_count", "backstage_url",
]
UPGRADE_JOB_FIELDS = [
    REPO_COL, "state", "reason", "github.upgrade_job_runs_failed", "github.upgrade_job_runs_total",
    "github.requirements_pr_last_merged", "workflow_url",
]
WAVE_RECORD_FIELDS = [REPO_COL, "status", "pr_url", "pr_title", "pr_age_days"]
CAMPAIGN_RECORD_FIELDS = [*WAVE_RECORD_FIELDS, "pinned", "runtime_exposed"]
SUPPORT_WINDOW_SOURCE = "endoflife.date, Tutor release files and repo-tools barcalendar.py"
PLATFORM_SOURCE = "openedx-platform source files and git history on GitHub"
REDUNDANT_FIELDS = [REPO_COL, "bot_pr_url", "superseded_by_url", "superseded_by_merged", "confidence"]


def maintenance_keys(
    waves_config: dict[str, Any],
    campaigns_config: dict[str, Any] | None = None,
    collectors: Collection[str] | None = None,
) -> list[str]:
    """The files the views read; with ``collectors``, only those collectors' files, so a turned-off one's last file is ignored."""
    by_collector = {
        "catalog": [catalog.CATALOG_FILE],
        "upgrade_jobs": [maintenance.UPGRADE_JOBS],
        "redundant_prs": [maintenance.REDUNDANT_PRS],
        "fix_prs": [maintenance.FIX_PRS],
        "support_windows": [maintenance.SUPPORT_WINDOWS],
        "modularization": [maintenance.MODULARIZATION],
        "platform_trends": [maintenance.PLATFORM_TRENDS],
        "extension_points": [maintenance.EXTENSION_POINTS],
        "upgrade_cost": [maintenance.UPGRADE_COST],
        "activity": [maintenance.ACTIVITY],
        "waves": [maintenance.wave_file(wave_id) for wave_id in waves_config],
        "campaigns": [maintenance.campaign_file(campaign_id) for campaign_id in campaigns_config or {}],
    }
    return [key for name, keys in by_collector.items() if collectors is None or name in collectors for key in keys]


def _generated(payload: dict[str, Any]) -> str | None:
    return payload["metadata"].get("generated_at")


def _stamps(payload: dict[str, Any]) -> dict[str, str | None]:
    """When the whole file was collected, and when a repo-scoped run last refreshed part of it."""
    return {"collected_at": _generated(payload), "refreshed_at": payload["metadata"].get("refreshed_at")}


def _present(frame: pd.DataFrame, fields: list[str]) -> pd.DataFrame:
    return frame[[field for field in fields if field in frame.columns]]


def _finding_rows(payload: dict[str, Any], components: pd.DataFrame) -> list[dict[str, Any]]:
    by_repo = components.set_index(REPO_COL)
    return [
        {
            **row,
            "repos": records(
                by_repo.loc[[repo for repo in row["repos"] if repo in by_repo.index], ["score_letter", "owner"]]
                .reset_index()
            ),
        }
        for row in catalog.finding_rows(payload)
    ]


def build_components(ctx: BuildContext) -> dict[str, Any]:
    payload = ctx.maintenance.get(CATALOG_KEY)
    if payload is None:
        return envelope(ctx, "catalog-info.yaml snapshot", available=False)
    components = catalog.components_frame(payload, ctx.data.scored)
    return envelope(
        ctx,
        "catalog-info.yaml snapshot",
        available=True,
        **_stamps(payload),
        summary=payload["metadata"].get("summary") or {},
        findings=_finding_rows(payload, components),
        components=records(_present(components, COMPONENT_FIELDS)),
        relations=catalog.relation_rows(payload),
    )


def _upgrade_jobs(payload: dict[str, Any] | None) -> dict[str, Any] | None:
    if payload is None:
        return None
    return {
        **_stamps(payload),
        "states": payload["metadata"].get("states", {}),
        "records": records(_present(pd.DataFrame(payload["records"]), UPGRADE_JOB_FIELDS)),
    }


def _wave_records(payload: dict[str, Any]) -> list[dict[str, Any]]:
    frame = pd.DataFrame(payload["records"])
    if frame.empty:
        return []
    with_gaps = frame.assign(
        gaps=[gaps(missing, leftover) for missing, leftover in zip(frame.get("missing", []), frame.get("leftover", []))]
    )
    return records(_present(with_gaps, [*WAVE_RECORD_FIELDS, "gaps"]))


def _wave(wave_id: str, wave: dict[str, Any], payload: dict[str, Any] | None) -> dict[str, Any]:
    base = {"id": wave_id, "title": wave.get("title", wave_id), "epic": wave.get("epic"), "done_rule": done_rule(wave)}
    if payload is None:
        return {**base, "available": False}
    return {
        **base,
        "available": True,
        **_stamps(payload),
        "summary": payload["metadata"].get("summary", {}),
        "records": _wave_records(payload),
    }


def _campaign_records(payload: dict[str, Any]) -> list[dict[str, Any]]:
    frame = pd.DataFrame(payload["records"])
    if frame.empty:
        return []
    with_gaps = frame.assign(gaps=[campaign_gaps(stale) for stale in frame.get("below_floor", [])])
    return records(_present(with_gaps, [*CAMPAIGN_RECORD_FIELDS, "gaps"]))


def _campaign(campaign_id: str, campaign: dict[str, Any], payload: dict[str, Any] | None) -> dict[str, Any]:
    base = {
        "id": campaign_id,
        "title": campaign.get("title", campaign_id),
        "epic": campaign.get("epic"),
        "advisory": campaign.get("advisory"),
        "done_rule": campaign_rule(campaign),
    }
    if payload is None:
        return {**base, "available": False}
    return {
        **base,
        "available": True,
        **_stamps(payload),
        "summary": payload["metadata"].get("summary", {}),
        "records": _campaign_records(payload),
    }


def _redundant(payload: dict[str, Any] | None) -> dict[str, Any] | None:
    if payload is None:
        return None
    meta = payload["metadata"]
    return {
        **_stamps(payload),
        "redundant": meta.get("redundant", 0),
        "bot_prs_checked": meta.get("bot_prs_checked", 0),
        "records": records(_present(pd.DataFrame(payload["records"]), REDUNDANT_FIELDS)),
    }


def build_upgrades(ctx: BuildContext) -> dict[str, Any]:
    collectors = enabled_collectors(load_settings(ctx.org))
    waves_config = ctx.config("waves").get("waves", {}) if "waves" in collectors else {}
    campaigns_config = ctx.config("campaigns").get("campaigns", {}) if "campaigns" in collectors else {}
    return envelope(
        ctx,
        "collect-maintenance files",
        collectors=collectors,
        upgrade_jobs=_upgrade_jobs(ctx.maintenance.get(maintenance.UPGRADE_JOBS)),
        waves=[
            _wave(wave_id, wave, ctx.maintenance.get(maintenance.wave_file(wave_id)))
            for wave_id, wave in waves_config.items()
        ],
        campaigns=[
            _campaign(campaign_id, campaign, ctx.maintenance.get(maintenance.campaign_file(campaign_id)))
            for campaign_id, campaign in campaigns_config.items()
        ],
        redundant_prs=_redundant(ctx.maintenance.get(maintenance.REDUNDANT_PRS)),
    )


def build_support_window(ctx: BuildContext) -> dict[str, Any]:
    payload = ctx.maintenance.get(maintenance.SUPPORT_WINDOWS)
    if payload is None:
        return envelope(ctx, SUPPORT_WINDOW_SOURCE, available=False)
    meta = payload["metadata"]
    return envelope(
        ctx,
        SUPPORT_WINDOW_SOURCE,
        available=True,
        **_stamps(payload),
        declared_url=meta.get("declared_url"),
        edit_url=meta.get("edit_url"),
        refs=meta.get("refs", {}),
        window=meta.get("window", {}),
        summary=meta.get("summary", {}),
        products=payload["records"],
    )


def _modularization(payload: dict[str, Any] | None) -> dict[str, Any]:
    if payload is None:
        return {"available": False}
    meta = payload["metadata"]
    return {
        "available": True,
        **_stamps(payload),
        "repo": meta.get("repo"),
        "ref": meta.get("ref"),
        "toggles_url": meta.get("toggles_url"),
        "extracted_package": meta.get("extracted_package"),
        "pins": meta.get("pins", {}),
        "pins_url": meta.get("pins_url"),
        "legacy_frontend": meta.get("legacy_frontend", {}),
        "summary": meta.get("summary", {}),
        "blocks": payload["records"],
    }


def _trends(payload: dict[str, Any] | None) -> dict[str, Any]:
    if payload is None:
        return {"available": False}
    meta = payload["metadata"]
    settings = meta.get("settings", {})
    return {
        "available": True,
        **_stamps(payload),
        "repo": meta.get("repo"),
        "ref": meta.get("ref"),
        "head": meta.get("head"),
        "since": meta.get("since"),
        "through": meta.get("through"),
        "mechanical_max_files": settings.get("mechanical", {}).get("max_files"),
        "summary": meta.get("summary", {}),
        "years": meta.get("years", []),
        "months": payload["records"],
    }


def _extension_points(payload: dict[str, Any] | None) -> dict[str, Any]:
    if payload is None:
        return {"available": False}
    meta = payload["metadata"]
    settings = meta.get("settings", {})
    return {
        "available": True,
        **_stamps(payload),
        "packages": {name: package.get("package") for name, package in settings.get("packages", {}).items()},
        "slots_roots": settings.get("frontend", {}).get("slots_roots", []),
        "summary": meta.get("summary", {}),
        "releases": payload["records"],
    }


def _upgrade_cost(payload: dict[str, Any] | None) -> dict[str, Any]:
    if payload is None:
        return {"available": False}
    meta = payload["metadata"]
    return {
        "available": True,
        **_stamps(payload),
        "deprecations_url": meta.get("deprecations_url"),
        "unscheduled": meta.get("unscheduled", {}),
        "earlier": meta.get("earlier", {}),
        "withdrawn": meta.get("withdrawn", {}),
        "summary": meta.get("summary", {}),
        "releases": payload["records"],
    }


OPTIONAL_SECTIONS = {
    "trends": (maintenance.PLATFORM_TRENDS, _trends),
    "extension_points": (maintenance.EXTENSION_POINTS, _extension_points),
    "upgrade_cost": (maintenance.UPGRADE_COST, _upgrade_cost),
}


def build_platform(ctx: BuildContext) -> dict[str, Any]:
    """Modularization always; the other sections only for a tenant whose collector for them is on."""
    sections = {"modularization": _modularization(ctx.maintenance.get(maintenance.MODULARIZATION))}
    for name, (key, build) in OPTIONAL_SECTIONS.items():
        if key in ctx.maintenance:
            sections[name] = build(ctx.maintenance[key])
    return envelope(
        ctx,
        PLATFORM_SOURCE,
        available=any(section["available"] for section in sections.values()),
        **sections,
    )


ACTIVITY_SOURCE = "Pull requests, comments and reviews, and open issues labelled for newcomers, from the GitHub API"
ACTIVITY_SECTIONS = ("since", "until", "thresholds", "note", "skipped_repos", "totals", "months", "funnel", "first_prs")


def _visible_invites(ctx: BuildContext, invites: dict[str, Any] | None) -> dict[str, Any] | None:
    """An issue in a repo the tenant redacts is left out whole: redacting only its name would keep its title."""
    if not invites:
        return invites
    config = ctx.config("redact")
    patterns = compile_patterns(config)
    replacement = config.get("replacement", DEFAULT_REPLACEMENT)
    kept = [issue for issue in invites.get("issues", []) if redact(issue.get("repo", ""), patterns, replacement) == issue.get("repo", "")]
    return {**invites, "issues": kept}


def build_activity(ctx: BuildContext) -> dict[str, Any]:
    """Unavailable for a tenant whose activity collector is off or has not published yet. ``invites`` is None
    when the file predates them or the issue search failed."""
    payload = ctx.maintenance.get(maintenance.ACTIVITY)
    if payload is None:
        return envelope(ctx, ACTIVITY_SOURCE, available=False)
    meta = payload["metadata"]
    return envelope(
        ctx,
        ACTIVITY_SOURCE,
        available=True,
        **_stamps(payload),
        **{section: meta[section] for section in ACTIVITY_SECTIONS},
        invites=_visible_invites(ctx, meta.get("invites")),
        repos=payload["records"],
    )


def load_maintenance_dir(
    directory: Path | None,
    waves_config: dict[str, Any],
    campaigns_config: dict[str, Any] | None = None,
    collectors: Collection[str] | None = None,
) -> dict[str, dict[str, Any] | None]:
    """Every maintenance file the views read, from a local directory; all None without one."""
    keys = maintenance_keys(waves_config, campaigns_config, collectors)
    if directory is None:
        return dict.fromkeys(keys)
    return {key: maintenance.load_file(directory, key) for key in keys}
