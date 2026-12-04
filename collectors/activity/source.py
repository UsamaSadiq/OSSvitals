"""Pull requests of one repository, newest first, paged until they predate the window."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Callable

from collectors.health.source import gh_graphql
from collectors.health.timing import parse_github_dt

PAGE_LIMIT = 50

PULLS = """
query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 50, after: $after, orderBy: {field: CREATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        createdAt mergedAt closedAt authorAssociation
        author { __typename login }
        comments(first: 10) { nodes { createdAt author { __typename login } } }
        reviews(first: 10) { nodes { createdAt author { __typename login } } }
      }
    }
  }
}
"""

Run = Callable[[str, dict[str, str]], dict[str, Any]]


def pull_nodes(owner: str, name: str, since: datetime, run: Run = gh_graphql) -> list[dict[str, Any]]:
    """Every pull request created at or after ``since``. Stops at PAGE_LIMIT pages and says so by raising."""
    nodes: list[dict[str, Any]] = []
    after: str | None = None
    for _ in range(PAGE_LIMIT):
        variables = {"owner": owner, "name": name, **({"after": after} if after else {})}
        page = ((run(PULLS, variables).get("repository") or {}).get("pullRequests")) or {}
        batch = page.get("nodes") or []
        kept = [node for node in batch if (parse_github_dt(node.get("createdAt")) or since) >= since]
        nodes += kept
        info = page.get("pageInfo") or {}
        if len(kept) < len(batch) or not info.get("hasNextPage"):
            return nodes
        after = info.get("endCursor")
    raise RuntimeError(f"{owner}/{name}: more than {PAGE_LIMIT * 50} pull requests in the window; raise PAGE_LIMIT or shorten history_days")
