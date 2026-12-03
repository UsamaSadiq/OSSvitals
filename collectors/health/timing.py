from __future__ import annotations

import statistics
from datetime import datetime, timedelta, timezone
from typing import Any

GITHUB_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
LAST_PUSH_FORMAT = "%Y-%m-%d %H:%M:%S"


def parse_github_dt(value: Any) -> datetime | None:
    try:
        return datetime.strptime(value, GITHUB_FORMAT).replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def parse_iso_dt(value: Any) -> datetime | None:
    """Any ISO-8601 timestamp with an offset or ``Z``, such as a GitTimestamp."""
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(timezone.utc)
    except (ValueError, TypeError):
        return None


def in_window(item: dict[str, Any], now: datetime, window_days: int) -> bool:
    created = parse_github_dt(item.get("createdAt"))
    return created is not None and created >= now - timedelta(days=window_days)


def median_seconds(values: list[float]) -> int | None:
    return int(statistics.median(values)) if values else None


def days_since(value: Any, now: datetime) -> int | None:
    stamp = parse_github_dt(value)
    return (now - stamp).days if stamp else None
