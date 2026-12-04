from __future__ import annotations

from datetime import date, datetime, timezone


def month_key(moment: datetime | date) -> str:
    return f"{moment.year:04d}-{moment.month:02d}"


def month_start(moment: datetime) -> datetime:
    return datetime(moment.year, moment.month, 1, tzinfo=timezone.utc)


def months_between(start: datetime, end: datetime) -> list[str]:
    keys, year, month = [], start.year, start.month
    while (year, month) <= (end.year, end.month):
        keys.append(f"{year:04d}-{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return keys


def month_end(key: str, now: datetime) -> datetime:
    """The moment a month closes, or ``now`` for the month still running."""
    year, month = map(int, key.split("-"))
    year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return min(datetime(year, month, 1, tzinfo=timezone.utc), now)
