"""Reads one org's public repositories from GitHub. The transport is injected so tests replay recorded answers."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Callable, Collection, Protocol

from collectors import github
from collectors.health import queries

Run = Callable[[str, dict[str, str]], dict[str, Any]]
PAGE_LIMIT = 10


class NotAnOrganization(ValueError):
    pass


ListNamed = Callable[[str, Collection[str]], list[dict[str, Any]]]


def gh_graphql(query: str, variables: dict[str, str]) -> dict[str, Any]:
    args = ["api", "graphql", "-f", f"query={query}"]
    for key, value in variables.items():
        args += ["-f", f"{key}={value}"]
    return (github.gh_json(*args) or {}).get("data") or {}


class Source(Protocol):
    def require_organization(self, login: str) -> None: ...
    def repositories(self, org: str) -> list[dict[str, Any]]: ...
    def named_repositories(self, owner: str, names: Collection[str]) -> list[dict[str, Any]]: ...
    def repository(self, owner: str, name: str) -> dict[str, Any] | None: ...
    def text(self, owner: str, name: str, expression: str) -> str | None: ...
    def tree(self, owner: str, name: str, expression: str) -> frozenset[str]: ...
    def tags(self, owner: str, name: str) -> list[dict[str, Any]]: ...
    def commit_authors(self, owner: str, name: str, since: datetime) -> list[dict[str, Any]]: ...


class GitHubSource:
    def __init__(
        self, run: Run = gh_graphql, list_repos: Callable[[str], list[dict[str, Any]]] | None = None, list_named: ListNamed | None = None
    ) -> None:
        self._run = run
        self._list_repos = list_repos or (lambda org: github.org_repos(org, include_archived=True))
        self._list_named = list_named or (lambda owner, names: github.named_repos(owner, sorted(names), include_archived=True))

    def require_organization(self, login: str) -> None:
        """A user account that happens to share a tenant's name must never be collected in its place."""
        owner = self._run(queries.ORGANIZATION, {"login": login}).get("repositoryOwner") or {}
        if owner.get("__typename") != "Organization":
            raise NotAnOrganization(f"{login} is not a GitHub organization")

    def repositories(self, org: str) -> list[dict[str, Any]]:
        return self._list_repos(org)

    def named_repositories(self, owner: str, names: Collection[str]) -> list[dict[str, Any]]:
        return self._list_named(owner, names)

    def repository(self, owner: str, name: str) -> dict[str, Any] | None:
        return self._run(queries.REPOSITORY, {"owner": owner, "name": name}).get("repository")

    def _object(self, query: str, owner: str, name: str, expression: str) -> dict[str, Any]:
        repository = self._run(query, {"owner": owner, "name": name, "expression": expression}).get("repository") or {}
        return repository.get("object") or {}

    def text(self, owner: str, name: str, expression: str) -> str | None:
        return self._object(queries.BLOB_TEXT, owner, name, expression).get("text")

    def tree(self, owner: str, name: str, expression: str) -> frozenset[str]:
        return entry_names(self._object(queries.TREE_ENTRIES, owner, name, expression))

    def _pages(self, query: str, variables: dict[str, str], connection: Callable[[dict[str, Any]], dict[str, Any] | None]) -> list[dict[str, Any]]:
        nodes: list[dict[str, Any]] = []
        after: dict[str, str] = {}
        for _ in range(PAGE_LIMIT):
            page = connection(self._run(query, variables | after)) or {}
            nodes += page.get("nodes") or []
            info = page.get("pageInfo") or {}
            if not info.get("hasNextPage"):
                break
            after = {"after": info["endCursor"]}
        return nodes

    def tags(self, owner: str, name: str) -> list[dict[str, Any]]:
        return self._pages(queries.TAGS, {"owner": owner, "name": name}, lambda data: (data.get("repository") or {}).get("refs"))

    def commit_authors(self, owner: str, name: str, since: datetime) -> list[dict[str, Any]]:
        def history(data: dict[str, Any]) -> dict[str, Any] | None:
            target = ((data.get("repository") or {}).get("defaultBranchRef") or {}).get("target") or {}
            return target.get("history")

        variables = {"owner": owner, "name": name, "since": since.strftime("%Y-%m-%dT%H:%M:%SZ")}
        return [node.get("author") or {} for node in self._pages(queries.COMMIT_AUTHORS, variables, history)]


def entry_names(tree: dict[str, Any] | None) -> frozenset[str]:
    return frozenset(entry["name"] for entry in (tree or {}).get("entries") or [])
