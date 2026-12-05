"""Shields.io endpoint payloads for README badges: one per scored repo, at badges/<owner>/<repo>.json under views."""
from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

import pandas as pd

from dashboard.lib.schema import REPO_COL

LABEL = "OSSvitals health"
UNGRADED = "lightgrey"
GRADE_COLORS = {"A": "brightgreen", "B": "green", "C": "yellow", "D": "orange", "F": "red"}


def badge(letter: Any) -> dict[str, Any]:
    grade = str(letter) if isinstance(letter, str) and letter in GRADE_COLORS else None
    return {
        "schemaVersion": 1,
        "label": LABEL,
        "message": f"grade {grade}" if grade else "not graded",
        "color": GRADE_COLORS.get(grade or "", UNGRADED),
    }


def badge_path(repo: str) -> Path | None:
    """``owner/name`` only: anything else could write outside the badges folder."""
    parts = repo.split("/")
    if len(parts) != 2 or not all(part and part not in {".", ".."} for part in parts):
        return None
    return Path("badges", parts[0], f"{parts[1]}.json")


def badges(scored: pd.DataFrame, hidden: Callable[[str], bool] = lambda repo: False) -> dict[Path, dict[str, Any]]:
    """A repo the tenant redacts gets no badge: its name would show in the file's public path."""
    if scored.empty or "score_letter" not in scored.columns:
        return {}
    rows = scored[[REPO_COL, "score_letter"]].itertuples(index=False)
    pairs = ((badge_path(str(repo)), badge(letter)) for repo, letter in rows if not hidden(str(repo)))
    return {path: payload for path, payload in pairs if path is not None}
