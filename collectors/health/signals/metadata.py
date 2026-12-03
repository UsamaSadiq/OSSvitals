from __future__ import annotations

from typing import Any

from collectors.health.timing import LAST_PUSH_FORMAT, parse_github_dt

def github_timestamp(value: Any) -> str | None:
    """edx-repo-health's ``%Y-%m-%d %H:%M:%S``, which last_push and created_at share."""
    stamp = parse_github_dt(value)
    return stamp.strftime(LAST_PUSH_FORMAT) if stamp else None


def _license(info: dict[str, Any]) -> str:
    return (info.get("nickname") or info.get("name") or "").strip()


def metadata_columns(repository: dict[str, Any]) -> dict[str, Any]:
    """An unset licence, description or topic list is an empty string, which metadata compliance reads as missing.
    The licence is GitHub's nickname or name for it, as upstream writes it: an unidentified licence file is "Other"."""
    topics = [node["topic"]["name"] for node in (repository.get("repositoryTopics") or {}).get("nodes") or []]
    return {
        "github.description": (repository.get("description") or "").strip(),
        "github.license": _license(repository.get("licenseInfo") or {}),
        "github.topics": ",".join(topics),
        "github.homepage": (repository.get("homepageUrl") or "").strip(),
        "github.created_at": github_timestamp(repository.get("createdAt")) or "",
        "github.last_push": github_timestamp(repository.get("pushedAt")),
        "github.default_branch": ((repository.get("defaultBranchRef") or {}).get("name")) or "",
    }
