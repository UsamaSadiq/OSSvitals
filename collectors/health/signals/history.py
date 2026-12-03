"""Release and contributor counts, defined as edx-repo-health counts them from a local clone."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from collectors.health.timing import parse_github_dt, parse_iso_dt

RELEASE_WINDOW_DAYS = 365


def tag_created_at(tag: dict[str, Any]) -> datetime | None:
    """git's creatordate: the tagger date of an annotated tag, the commit date of a lightweight one."""
    target = tag.get("target") or {}
    return parse_iso_dt((target.get("tagger") or {}).get("date") or target.get("committedDate"))


def release_count(tags: list[dict[str, Any]], created_at: Any, now: datetime, young_repo_days: int) -> int | None:
    """Tags created in the last year. A repo younger than ``young_repo_days`` with none yet is not
    measured (blank) rather than counted as a repo that stopped releasing."""
    cutoff = now - timedelta(days=RELEASE_WINDOW_DAYS)
    count = sum(1 for tag in tags if (stamp := tag_created_at(tag)) is not None and stamp >= cutoff)
    repo_created = parse_github_dt(created_at)
    is_young = repo_created is not None and repo_created >= now - timedelta(days=young_repo_days)
    return None if count == 0 and is_young else count


def contributor_count(commit_authors: list[dict[str, Any]]) -> int:
    """Distinct commit author emails, bots included, as ``git log --format=%ae`` counts them."""
    return len({email for author in commit_authors if (email := ((author or {}).get("email") or "").strip())})
