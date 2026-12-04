"""Writes the two CSVs the scoring pipeline reads, in the shape openedx/wg-maintenance publishes."""
from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pandas as pd

from dashboard.lib.fixtures import HISTORY_FILENAME, SNAPSHOT_FILENAME

TIMESTAMP = "TIMESTAMP"
# Columns this collector wrote once and no longer does. Dropped from the carried-over history too, so earlier
# snapshots are scored on the same checks as today's and a method change does not read as every repo slipping.
RETIRED_COLUMNS = ("readme.irc-missing", "readme.mailing-list-missing")
LEADING_COLUMNS = ["repo_name", TIMESTAMP]


def snapshot_frame(rows: list[dict[str, Any]]) -> pd.DataFrame:
    frame = pd.DataFrame(rows)
    rest = sorted(column for column in frame.columns if column not in LEADING_COLUMNS)
    return frame.reindex(columns=LEADING_COLUMNS + rest).sort_values("repo_name", ignore_index=True)


def merged_history(previous: pd.DataFrame | None, today: pd.DataFrame, today_date: date, history_days: int) -> pd.DataFrame:
    """Today's block replaces any earlier run on the same date; blocks older than ``history_days`` drop off."""
    if previous is None or previous.empty:
        return today
    previous = previous.drop(columns=list(RETIRED_COLUMNS), errors="ignore")
    stamps = pd.to_datetime(previous[TIMESTAMP], errors="coerce").dt.date
    cutoff = today_date - timedelta(days=history_days)
    kept = previous[(stamps != today_date) & (stamps > cutoff)]
    combined = pd.concat([kept, today], ignore_index=True)
    rest = sorted(column for column in combined.columns if column not in LEADING_COLUMNS)
    return combined.reindex(columns=LEADING_COLUMNS + rest)


def read_previous_history(path: Path | None) -> pd.DataFrame | None:
    """A history path that was given but is missing is an error: carrying on would publish a history of one day."""
    if path is None:
        return None
    if not path.is_file():
        raise FileNotFoundError(f"previous history {path} does not exist; omit --previous-history to start a new one")
    return pd.read_csv(path, dtype=str, keep_default_na=False)


def write_snapshot(rows: list[dict[str, Any]], out_dir: Path, previous_history: Path | None, today_date: date, history_days: int) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    today = snapshot_frame(rows)
    snapshot_path = out_dir / SNAPSHOT_FILENAME
    history_path = out_dir / HISTORY_FILENAME
    today.to_csv(snapshot_path, index=False)
    merged_history(read_previous_history(previous_history), today, today_date, history_days).to_csv(history_path, index=False)
    return snapshot_path, history_path
