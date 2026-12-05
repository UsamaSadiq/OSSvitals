from pathlib import Path

import pandas as pd

from dashboard.lib import badges


def test_badge_colours_follow_the_grade():
    assert badges.badge("A") == {"schemaVersion": 1, "label": "OSSvitals health", "message": "grade A", "color": "brightgreen"}
    assert badges.badge("F")["color"] == "red"
    assert badges.badge(None) == {"schemaVersion": 1, "label": "OSSvitals health", "message": "not graded", "color": "lightgrey"}
    assert badges.badge(float("nan"))["message"] == "not graded"


def test_badge_path_only_takes_owner_and_name():
    assert badges.badge_path("necoz-oss/is-kit") == Path("badges/necoz-oss/is-kit.json")
    assert badges.badge_path("is-kit") is None
    assert badges.badge_path("../etc/passwd") is None
    assert badges.badge_path("o/..") is None
    assert badges.badge_path("o/a/b") is None


def test_badges_skip_unusable_names():
    scored = pd.DataFrame({"repo_name": ["o/a", "bad"], "score_letter": ["B", "C"]})
    assert badges.badges(scored) == {Path("badges/o/a.json"): badges.badge("B")}
    assert badges.badges(pd.DataFrame()) == {}


def test_a_redacted_repo_gets_no_badge():
    scored = pd.DataFrame({"repo_name": ["o/public", "o/secret"], "score_letter": ["A", "B"]})
    assert list(badges.badges(scored, lambda repo: "secret" in repo)) == [Path("badges/o/public.json")]
