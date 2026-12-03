from __future__ import annotations

from typing import Any

from collectors.health.timing import LAST_PUSH_FORMAT, parse_github_dt

NO_LICENSE = frozenset({"", "NOASSERTION"})


def last_push(pushed_at: Any) -> str | None:
    stamp = parse_github_dt(pushed_at)
    return stamp.strftime(LAST_PUSH_FORMAT) if stamp else None


def metadata_columns(repository: dict[str, Any]) -> dict[str, Any]:
    """An unset licence, description or topic list is an empty string, which metadata compliance reads as missing."""
    spdx = ((repository.get("licenseInfo") or {}).get("spdxId") or "").strip()
    topics = [node["topic"]["name"] for node in (repository.get("repositoryTopics") or {}).get("nodes") or []]
    return {
        "github.description": (repository.get("description") or "").strip(),
        "github.license": "" if spdx in NO_LICENSE else spdx,
        "github.topics": ",".join(topics),
        "github.homepage": (repository.get("homepageUrl") or "").strip(),
        "github.created_at": repository.get("createdAt") or "",
        "github.last_push": last_push(repository.get("pushedAt")),
        "github.default_branch": ((repository.get("defaultBranchRef") or {}).get("name")) or "",
    }
