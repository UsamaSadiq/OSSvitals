"""Plain-language description of the scoring method, built from ``scoring.yaml``.

Everything the Scoring page shows comes from the config and the scored
snapshot, never from hardcoded numbers, so the explanation cannot drift from
what ``scoring.py`` actually computes.
"""
from __future__ import annotations

from collections import Counter
from typing import Any

import pandas as pd

from dashboard.lib.scoring import CONFIDENCE_DEFAULTED, CONFIDENCE_MEASURED, DEFAULT_LETTER_GRADES

SECONDS_PER_DAY = 86400

FIXED_RULES: dict[str, str] = {
    "boolean": "100 if the check passes, 0 if it fails",
    "boolean_any_dep_tool": "100 if Renovate or Dependabot is configured, 0 otherwise",
}

README_SUB_CHECKS: dict[str, str] = {
    "readme.getting-help": "help link",
    "readme.security": "security contact",
    "readme.irc-missing": "no obsolete IRC reference",
    "readme.mailing-list-missing": "no obsolete mailing-list reference",
    "readme.bad_links": "no broken links",
    "readme.good_links": "has working links",
}


BOTH_OBSOLETE_CHANNELS = "no obsolete IRC or mailing-list references"


def _readme_labels(columns: frozenset[str] | None) -> list[str]:
    measured = [label for column, label in README_SUB_CHECKS.items() if columns is None or column in columns]
    pair = [README_SUB_CHECKS["readme.irc-missing"], README_SUB_CHECKS["readme.mailing-list-missing"]]
    if not set(pair) <= set(measured):
        return measured
    at = measured.index(pair[0])
    return [*measured[:at], BOTH_OBSOLETE_CHANNELS, *measured[at + 2 :]]


def _readme_rule(columns: frozenset[str] | None) -> str:
    """Names only the sub-checks the snapshot carries, as _score_readme_quality skips the rest."""
    return f"share of README sub-checks that pass ({', '.join(_readme_labels(columns))}), × 100"


def _days(seconds: float) -> str:
    days = seconds / SECONDS_PER_DAY
    return f"{days:g} day" + ("" if days == 1 else "s")


def _threshold_steps(parse_rule: str, thresholds: list[dict[str, Any]]) -> list[str]:
    if parse_rule == "threshold_days":
        ordered = sorted(thresholds, key=lambda item: int(item["days"]))
        steps = [f"≤ {item['days']} days → {item['score']}" for item in ordered]
        return steps + ["older → 0"]
    if parse_rule == "threshold_max_days":
        ordered = sorted(thresholds, key=lambda item: float(item["days"]))
        steps = [f"≤ {item['days']} days → {item['score']}" for item in ordered]
        return steps + ["older → 0"]
    if parse_rule == "threshold_max_seconds":
        ordered = sorted(thresholds, key=lambda item: float(item["max"]))
        steps = [f"≤ {_days(float(item['max']))} → {item['score']}" for item in ordered]
        return steps + ["slower → 0"]
    ordered = sorted(thresholds, key=lambda item: float(item.get("min", 0)), reverse=True)
    return [f"≥ {item.get('min', 0):g} → {item['score']}" for item in ordered]


def rule_text(cfg: dict[str, Any], columns: frozenset[str] | None = None) -> str:
    parse_rule = str(cfg.get("parse_rule", ""))
    if parse_rule == "readme_sub_checks":
        return _readme_rule(columns)
    if parse_rule in FIXED_RULES:
        return FIXED_RULES[parse_rule]
    if parse_rule == "pass_values":
        return f"100 if {' or '.join(cfg.get('pass_values', []))}, 0 if {' or '.join(cfg.get('fail_values', []))}"
    if parse_rule == "required_columns":
        fields = [cfg.get("column", "")] + list(cfg.get("also_required", []))
        return f"share of required fields that are set ({', '.join(f'`{field}`' for field in fields)}), × 100"
    thresholds = cfg.get("thresholds") or []
    if not thresholds:
        return parse_rule or "not specified"
    return "; ".join(_threshold_steps(parse_rule, thresholds))


def letter_bands(config: dict[str, Any]) -> list[dict[str, Any]]:
    grades = config.get("letter_grades") or DEFAULT_LETTER_GRADES
    ordered = sorted(grades.items(), key=lambda item: float(item[1][0]), reverse=True)
    return [{"grade": letter, "from": low, "to": high} for letter, (low, high) in ordered]


def _confidence_counts(scored: pd.DataFrame) -> dict[str, Counter]:
    counts: dict[str, Counter] = {}
    if "score_metric_confidence" not in scored.columns:
        return counts
    for confidence in scored["score_metric_confidence"]:
        if not isinstance(confidence, dict):
            continue
        for metric, state in confidence.items():
            counts.setdefault(metric, Counter())[state] += 1
    return counts


def _percent(part: int, whole: int) -> float | None:
    return round(part / whole * 100, 1) if whole else None


def _missing_scores_as(cfg: dict) -> float:
    """A metric that measures a blank as unset never falls back to its default: a repo with nothing set scores 0."""
    return 0 if cfg.get("blank_is_unset") else cfg.get("default_when_missing", 50)


def metric_rows(config: dict[str, Any], scored: pd.DataFrame) -> list[dict[str, Any]]:
    """One row per configured metric, with its weight share and live measured coverage."""
    metrics = config.get("metrics", {})
    total_weight = sum(float(cfg.get("weight", 0)) for cfg in metrics.values()) or 1.0
    counts = _confidence_counts(scored)
    repos = len(scored)
    columns = frozenset(scored.columns) if repos else None
    rows = []
    for name, cfg in metrics.items():
        metric_counts = counts.get(name, Counter())
        rows.append(
            {
                "metric": name.replace("_", " "),
                "category": str(cfg.get("category", "")),
                "weight_pct": round(float(cfg.get("weight", 0)) / total_weight * 100, 1),
                "source": str(cfg.get("column", "")),
                "rule": rule_text(cfg, columns),
                "missing_scores_as": _missing_scores_as(cfg),
                "measured_pct": _percent(metric_counts[CONFIDENCE_MEASURED], repos),
                "defaulted_pct": _percent(metric_counts[CONFIDENCE_DEFAULTED], repos),
                "chaoss_metric": str(cfg.get("chaoss_metric", "")),
                "provisional": bool(cfg.get("provisional", False)),
                "limitation": str(cfg.get("limitation", "")),
            }
        )
    return rows



def scoring_columns(config: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Map each scoring column to its metric name, weight and weight-share."""
    metrics = config.get("metrics", {})
    total_weight = sum(float(cfg.get("weight", 0)) for cfg in metrics.values()) or 1.0
    mapping: dict[str, dict[str, Any]] = {}
    for metric_name, cfg in metrics.items():
        column = cfg.get("column")
        if not column:
            continue
        weight = float(cfg.get("weight", 0))
        mapping[column] = {
            "metric": metric_name,
            "weight": weight,
            "weight_pct": round(weight / total_weight * 100, 1),
            "status": cfg.get("status", "unavailable"),
        }
    return mapping
