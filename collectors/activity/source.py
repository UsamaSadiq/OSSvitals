"""Pull requests of one repository: every one updated since a date, and every one still open however old."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Callable

from collectors.health.source import gh_graphql
from collectors.health.timing import parse_github_dt

PAGE_SIZE = 50
PAGE_LIMIT = 200

_QUERY = """
query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 50, after: $after, FILTER orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number createdAt updatedAt mergedAt closedAt isDraft authorAssociation
        author { __typename login }
        mergedBy { __typename login }
        comments(first: 30) { nodes { createdAt authorAssociation author { __typename login } } }
        reviews(first: 30) { nodes { submittedAt authorAssociation author { __typename login } } }
      }
    }
  }
}
"""
PULLS = _QUERY.replace("FILTER ", "")
OPEN_PULLS = _QUERY.replace("FILTER ", "states: OPEN, ")

Run = Callable[[str, dict[str, str]], dict[str, Any]]


class TooManyPulls(RuntimeError):
    """A repo with more pull requests than the page limit reads; any other failure is GitHub's and stops the run."""


def _pages(owner: str, name: str, run: Run, query: str, keep: Callable[[dict[str, Any]], bool]) -> list[dict[str, Any]]:
    """Newest first until ``keep`` turns one away. Raises rather than return a silently truncated list."""
    nodes: list[dict[str, Any]] = []
    after: str | None = None
    for _ in range(PAGE_LIMIT):
        variables = {"owner": owner, "name": name, **({"after": after} if after else {})}
        page = ((run(query, variables).get("repository") or {}).get("pullRequests")) or {}
        batch = page.get("nodes") or []
        kept = [node for node in batch if keep(node)]
        nodes += kept
        info = page.get("pageInfo") or {}
        if len(kept) < len(batch) or not info.get("hasNextPage"):
            return nodes
        after = info.get("endCursor")
    raise TooManyPulls(f"{owner}/{name}: more than {PAGE_LIMIT * PAGE_SIZE} pull requests to read; raise PAGE_LIMIT or shorten history_days")


def pull_nodes(owner: str, name: str, since: datetime, run: Run = gh_graphql) -> list[dict[str, Any]]:
    """Every pull request updated at or after ``since``, so one opened earlier and merged since still counts,
    plus the older ones still open."""
    recent = _pages(owner, name, run, PULLS, lambda node: (parse_github_dt(node.get("updatedAt")) or since) >= since)
    seen = {node.get("number") for node in recent}
    still_open = _pages(owner, name, run, OPEN_PULLS, lambda node: True)
    return recent + [node for node in still_open if node.get("number") not in seen]
