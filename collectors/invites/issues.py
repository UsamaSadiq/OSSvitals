"""Open issues labelled for newcomers. Each one's title, number, labels and age are published; no login is."""
from __future__ import annotations

import re
from urllib.parse import quote_plus
from typing import Any, Callable, Sequence

from collectors.activity.pulls import is_maintainer_reply, login_of
from collectors.github import search_scope
from collectors.health.automation import Automation
from collectors.health.source import gh_graphql
from collectors.health.timing import parse_github_dt

SOURCE = "GitHub GraphQL API: open issues labelled for newcomers"
VERSION = 1
PAGE_LIMIT = 10

QUERY = """
query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 100, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue {
        number title url createdAt
        repository { nameWithOwner }
        author { __typename login }
        labels(first: 50) { nodes { name } }
        assignees { totalCount }
        comments(last: 30) { nodes { authorAssociation author { __typename login } } }
      }
    }
  }
}
"""

Run = Callable[[str, dict[str, str]], dict[str, Any]]

HANDLE = re.compile(r"(?<![\w.])@[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})")


def without_handles(title: str) -> str:
    """A title can @-mention an account; the published copy must name none."""
    return HANDLE.sub("@…", title)


def search_query(owner: str, labels: Sequence[str], repos: Sequence[str] = ()) -> str:
    """The whole org's issues, or only the named ``repos`` of a tenant that lists them (a personal account always does)."""
    quoted = ",".join(f'"{label}"' for label in labels)
    return f"{search_scope(owner, repos)} is:issue is:open label:{quoted} sort:created-desc"


def search_url(owner: str, labels: Sequence[str], repos: Sequence[str] = ()) -> str:
    return f"https://github.com/search?type=issues&q={quote_plus(search_query(owner, labels, repos))}"


def _matched_labels(node: dict[str, Any], wanted: Sequence[str]) -> list[str]:
    names = {(label.get("name") or "").lower(): label.get("name") for label in ((node.get("labels") or {}).get("nodes") or [])}
    return [names[label.lower()] for label in wanted if label.lower() in names]


def _replied(node: dict[str, Any], automation: Automation, maintainers: frozenset[str]) -> bool:
    author = login_of(node.get("author")) or None
    comments = ((node.get("comments") or {}).get("nodes")) or []
    return any(is_maintainer_reply(comment, author, automation, maintainers) for comment in comments)


def invite(node: dict[str, Any], wanted: Sequence[str], automation: Automation, maintainers: frozenset[str]) -> dict[str, Any] | None:
    opened = parse_github_dt(node.get("createdAt"))
    repo = (node.get("repository") or {}).get("nameWithOwner")
    if opened is None or not repo:
        return None
    return {
        "repo": repo,
        "number": int(node.get("number") or 0),
        "title": without_handles(str(node.get("title") or "")),
        "url": str(node.get("url") or ""),
        "labels": _matched_labels(node, wanted),
        "opened": opened.date().isoformat(),
        "assigned": bool((node.get("assignees") or {}).get("totalCount")),
        "replied": _replied(node, automation, maintainers),
    }


def _search(query: str, run: Run) -> tuple[list[dict[str, Any]], int]:
    """Every page GitHub serves, up to the 1,000 results its search API returns at most. Cursors are positions, so an
    issue opened mid-read pushes one onto the next page again: each URL is kept once."""
    by_url: dict[str, dict[str, Any]] = {}
    after: str | None = None
    count = 0
    for _ in range(PAGE_LIMIT):
        found = (run(QUERY, {"q": query, **({"after": after} if after else {})}).get("search")) or {}
        for node in found.get("nodes") or []:
            if node:
                by_url.setdefault(str(node.get("url")), node)
        count = int(found.get("issueCount") or 0)
        info = found.get("pageInfo") or {}
        after = info.get("endCursor")
        if not info.get("hasNextPage") or not after:
            break
    return list(by_url.values()), count


def collect(
    owner: str,
    repos: Sequence[str],
    labels: Sequence[str],
    automation: Automation,
    maintainers: frozenset[str],
    run: Run = gh_graphql,
    search_repos: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Newest first, kept to the repos the dashboard tracks; ``truncated`` when the org has more than were read.
    ``search_repos`` narrows the search itself to those repos, for a tenant that names its repos: an empty list
    searches nothing, since the whole-org search it would fall back to may not even exist for a personal account."""
    tracked = {f"{owner}/{name}".lower() for name in repos}
    scoped = sorted(search_repos or ())
    nodes, count = ([], 0) if search_repos is not None and not scoped else _search(search_query(owner, labels, scoped), run)
    parsed = (invite(node, labels, automation, maintainers) for node in nodes)
    return {
        "labels": list(labels),
        "issues": [item for item in parsed if item is not None and item["repo"].lower() in tracked],
        "truncated": count > len(nodes),
        "search_url": search_url(owner, labels, scoped),
    }
