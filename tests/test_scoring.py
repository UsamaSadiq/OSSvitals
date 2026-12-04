from datetime import date

import pandas as pd
import pytest

from dashboard.lib.scoring import calculate_scores


def _sample_frame(**overrides) -> pd.DataFrame:
    row = {
        "repo_name": "openedx/edx-platform",
        "TIMESTAMP": "2026-05-15",
        "github.last_push": "2026-05-15 00:00:00",
        "github_actions": True,
        "exists.openedx.yaml": True,
        "dependabot.exists": True,
        "renovate.configured": False,
        "readme.getting-help": True,
        "readme.security": True,
    }
    row.update(overrides)
    return pd.DataFrame([row])


def test_calculate_scores_adds_expected_columns():
    scored = calculate_scores(_sample_frame())
    for col in (
        "score_composite",
        "score_letter",
        "score_per_metric",
        "score_per_metric_weight",
        "score_unavailable_metrics",
        "score_coverage",
    ):
        assert col in scored.columns
    assert scored.iloc[0]["score_letter"] in {"A", "B", "C", "D", "F"}
    coverage = scored.iloc[0]["score_coverage"]
    assert 0.0 < coverage <= 1.0


def test_commit_recency_uses_snapshot_date_not_wall_clock():
    """Re-scoring the same snapshot later must not drift the recency component."""
    df = _sample_frame()
    snapshot_when_fresh = calculate_scores(df, as_of=date(2026, 5, 16))
    snapshot_a_year_later = calculate_scores(df, as_of=date(2027, 5, 16))
    fresh = snapshot_when_fresh.iloc[0]["score_per_metric"]["commit_recency"]
    later = snapshot_a_year_later.iloc[0]["score_per_metric"]["commit_recency"]
    assert fresh > later, "commit_recency must degrade as reference time advances"

    df_with_timestamp = _sample_frame()
    scored_via_timestamp = calculate_scores(df_with_timestamp)
    assert (
        scored_via_timestamp.iloc[0]["score_per_metric"]["commit_recency"]
        == snapshot_when_fresh.iloc[0]["score_per_metric"]["commit_recency"]
    )


def test_structural_and_activity_subscores_emitted():
    scored = calculate_scores(_sample_frame())
    row = scored.iloc[0]
    # Sample data only populates structural metrics (commit_recency is activity);
    # both sub-scores should be present and floats in [0, 100].
    assert row["score_structural"] is not None
    assert row["score_activity"] is not None
    assert 0 <= row["score_structural"] <= 100
    assert 0 <= row["score_activity"] <= 100
    # Composite must lie within the convex hull of the two sub-scores
    # (since each is a weighted-average partition of the available set).
    lo = min(row["score_structural"], row["score_activity"])
    hi = max(row["score_structural"], row["score_activity"])
    assert lo - 0.01 <= row["score_composite"] <= hi + 0.01


def test_activity_metrics_score_when_columns_present():
    """The four activity metrics are computable and score from their columns."""
    df = _sample_frame(**{
        "github.median_pr_response_seconds": 3600,   # 1h → best bucket (<=1d)
        "github.pr_closure_ratio_90d": 0.9,          # → 100 (>=0.8)
        "github.release_count_12mo": 6,              # → 80 (>=4)
        "github.contributor_count_90d": 4,           # → 80 (>=3)
    })
    scored = calculate_scores(df)
    per_metric = scored.iloc[0]["score_per_metric"]
    assert per_metric["pr_response_time"] == 100.0
    assert per_metric["pr_closure_ratio"] == 100.0
    assert per_metric["release_frequency"] == 80.0
    assert per_metric["contributor_absence_factor"] == 80.0
    # With all activity columns present, none of the four remain unavailable.
    unavailable = set(scored.iloc[0]["score_unavailable_metrics"])
    assert not ({"pr_response_time", "pr_closure_ratio", "release_frequency",
                 "contributor_absence_factor"} & unavailable)


def test_pr_response_time_is_lower_is_better():
    """A fast median response must outscore a slow one."""
    fast = calculate_scores(_sample_frame(**{"github.median_pr_response_seconds": 3600}))
    slow = calculate_scores(_sample_frame(**{"github.median_pr_response_seconds": 5_000_000}))
    fast_score = fast.iloc[0]["score_per_metric"]["pr_response_time"]
    slow_score = slow.iloc[0]["score_per_metric"]["pr_response_time"]
    assert fast_score > slow_score


def test_score_by_max_threshold_helper():
    from dashboard.lib.scoring import _score_by_max_threshold

    thresholds = [{"max": 86400, "score": 100}, {"max": 604800, "score": 50}]
    assert _score_by_max_threshold(1000, thresholds, default=0) == 100.0
    assert _score_by_max_threshold(100000, thresholds, default=0) == 50.0
    assert _score_by_max_threshold(10_000_000, thresholds, default=0) == 0.0


def test_letter_grade_boundary_is_half_open():
    """A 79.5 score must land in B, not fall through to F."""
    from dashboard.lib.scoring import _get_letter_grade

    grades = {"A": [80, 100], "B": [60, 79], "C": [40, 59], "D": [20, 39], "F": [0, 19]}
    assert _get_letter_grade(79.5, grades) == "B"
    assert _get_letter_grade(80.0, grades) == "A"
    assert _get_letter_grade(0.0, grades) == "F"


def test_boolean_parse_rule_scores_any_metric_not_just_known_names():
    config = {
        "version": "t",
        "letter_grades": {"A": [80, 100], "F": [0, 79]},
        "metrics": {
            "has_security_policy": {
                "weight": 1.0,
                "category": "structural",
                "column": "exists.security_policy",
                "parse_rule": "boolean",
                "status": "computable",
                "default_when_missing": 50,
            }
        },
    }
    frame = pd.concat(
        [
            _sample_frame(**{"exists.security_policy": True}),
            _sample_frame(**{"exists.security_policy": False}),
            _sample_frame(**{"exists.security_policy": "maybe"}),
        ],
        ignore_index=True,
    )
    scored = calculate_scores(frame, config=config)
    assert [row["has_security_policy"] for row in scored["score_per_metric"]] == [100.0, 0.0, 50.0]


def _boolean_metric(column: str, weight: float) -> dict:
    return {"weight": weight, "category": "structural", "column": column, "parse_rule": "boolean",
            "status": "computable", "default_when_missing": 50}


def test_the_letter_grade_does_not_depend_on_metric_order():
    """Summed in this order the composite is 79.99999999999999, which used to grade B while showing 80.0."""
    metrics = [("a", 0.15, False), ("b", 0.2, True), ("c", 0.4, True)]
    row = pd.DataFrame([{"repo_name": "o/r", "TIMESTAMP": "2026-05-15", **{name: value for name, _w, value in metrics}}])
    grades = {"A": [80, 100], "B": [60, 79], "F": [0, 59]}

    def letter(ordered):
        config = {"version": "t", "letter_grades": grades,
                  "metrics": {name: _boolean_metric(name, weight) for name, weight, _v in ordered}}
        return calculate_scores(row, config=config)["score_letter"].iloc[0]

    assert letter(metrics) == letter(list(reversed(metrics))) == "A"


@pytest.mark.parametrize("row, expected", [
    ({"github.description": float("nan"), "github.license": float("nan"), "github.topics": float("nan")}, 0.0),
    ({"github.description": "A kit", "github.license": float("nan"), "github.topics": float("nan")}, 33.33),
    ({"github.description": float("nan"), "github.license": "MIT", "github.topics": "cli"}, 66.67),
    ({"github.description": "A kit", "github.license": "MIT", "github.topics": "cli"}, 100.0),
])
def test_a_metric_with_blank_is_unset_measures_a_blank_anchor(row, expected):
    from datetime import datetime, timezone

    from dashboard.lib.scoring import _metric_score

    cfg = {"column": "github.description", "parse_rule": "required_columns", "also_required": ["github.license", "github.topics"], "default_when_missing": 50, "blank_is_unset": True}
    series = pd.Series(row)
    assert _metric_score("metadata_compliance", cfg, series["github.description"], series, reference_dt=datetime.now(timezone.utc)) == (expected, False)


def test_a_blank_is_unset_metric_is_described_as_scoring_zero_when_nothing_is_set():
    from dashboard.lib.scoring_method import _missing_scores_as

    assert _missing_scores_as({"blank_is_unset": True, "default_when_missing": 50}) == 0
    assert _missing_scores_as({"default_when_missing": 40}) == 40
