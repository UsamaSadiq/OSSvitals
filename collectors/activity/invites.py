"""Open issues labelled for newcomers. Each one's title, number, labels and age are published; no login is."""
from __future__ import annotations

import re
from urllib.parse import quote_plus
from typing import Any, Callable, Sequence

from collectors.activity.pulls import is_maintainer_reply, login_of
from collectors.health.automation import Automation
from collectors.health.source import gh_graphql
from collectors.health.timing import parse_github_dt

QUERY = """
query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    issueCount
    nodes {
      ... on Issue {
        number title url createdAt
        repository { nameWithOwner }
        author { __typename login }
        labels(first: 20) { nodes { name } }
        assignees { totalCount }
        comments(first: 30) { nodes { authorAssociation author { __typename login } } }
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


def search_query(owner: str, labels: Sequence[str]) -> str:
    quoted = ",".join(f'"{label}"' for label in labels)
    return f"org:{owner} is:issue is:open label:{quoted} sort:created-desc"


def search_url(owner: str, labels: Sequence[str]) -> str:
    return f"https://github.com/search?type=issues&q={quote_plus(search_query(owner, labels))}"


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


def collect(
    owner: str,
    repos: Sequence[str],
    labels: Sequence[str],
    automation: Automation,
    maintainers: frozenset[str],
    run: Run = gh_graphql,
) -> dict[str, Any]:
    """Newest first: one search page of 100, kept to the repos the dashboard tracks; ``truncated`` when the org has more."""
    tracked = {f"{owner}/{name}".lower() for name in repos}
    found = (run(QUERY, {"q": search_query(owner, labels)}).get("search")) or {}
    nodes = found.get("nodes") or []
    parsed = (invite(node, labels, automation, maintainers) for node in nodes if node)
    return {
        "labels": list(labels),
        "issues": [item for item in parsed if item is not None and item["repo"].lower() in tracked],
        "truncated": int(found.get("issueCount") or 0) > len(nodes),
        "search_url": search_url(owner, labels),
    }
