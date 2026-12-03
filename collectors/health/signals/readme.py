"""README checks: help and security guidance, and whether its links resolve."""
from __future__ import annotations

import json
import re
import socket
from dataclasses import dataclass
from enum import Enum
from typing import Any, Callable, Iterator

import requests

HELP_WORDS = r"(getting help|get help|help|support|contact|questions|community)"
MARKDOWN_HELP_HEADING = re.compile(rf"^\s{{0,3}}#{{1,6}}\s+.*\b{HELP_WORDS}\b", re.IGNORECASE | re.MULTILINE)
RST_HELP_HEADING = re.compile(rf"^[^\n]*\b{HELP_WORDS}\b[^\n]*\n[=\-~^\"'`#*+]{{3,}}\s*$", re.IGNORECASE | re.MULTILINE)
HELP_URL = re.compile(r"/(issues|discussions)/?$|/(issues|discussions)\?|discord\.(gg|com)|slack\.com|gitter\.im|/forum|forum\.|stackoverflow\.com", re.IGNORECASE)
SECURITY_MENTION = re.compile(r"\bsecurity\b|\bvulnerabilit(y|ies)\b", re.IGNORECASE)
LINK = re.compile(r"https?://[^\s)\]>\"'`]+")
TRAILING_PUNCTUATION = ".,;:!?"
BROKEN_STATUSES = frozenset({404, 410})
FENCED_CODE = re.compile(r"^(```|~~~).*?^\1", re.MULTILINE | re.DOTALL)
INLINE_CODE = re.compile(r"`[^`\n]+`")
RST_LITERAL = re.compile(r"::\n\n(?:[ \t]+.*\n|\n)+")
TEMPLATE_MARKERS = re.compile(r"[<>*{}$]|\.\.\.")
RESERVED_HOST = re.compile(r"^https?://([^/]+\.)?(example\.(com|org|net)|localhost|127\.0\.0\.1)(:\d+)?(/|$)", re.IGNORECASE)
NO_LINKS = "[]"


class LinkState(Enum):
    GOOD = "good"
    BAD = "bad"
    UNKNOWN = "unknown"


LinkChecker = Callable[[str], LinkState]


def _prose(text: str) -> str:
    """The README without code samples, whose URLs are illustrations rather than links."""
    for code in (FENCED_CODE, RST_LITERAL, INLINE_CODE):
        text = code.sub("", text)
    return text


def _is_real_link(url: str) -> bool:
    return not TEMPLATE_MARKERS.search(url) and not RESERVED_HOST.match(url)


def readme_links(text: str, limit: int | None = None) -> list[str]:
    found = (match.rstrip(TRAILING_PUNCTUATION) for match in LINK.findall(_prose(text)))
    links = list(dict.fromkeys(url for url in found if _is_real_link(url)))
    return links if limit is None else links[:limit]


def offers_help(text: str) -> bool:
    """A help or support heading, or a link to issues, discussions or a chat or forum."""
    has_heading = bool(MARKDOWN_HELP_HEADING.search(text) or RST_HELP_HEADING.search(text))
    return has_heading or any(HELP_URL.search(url) for url in readme_links(text))


def _causes(error: BaseException) -> Iterator[BaseException]:
    seen: set[int] = set()
    pending: list[Any] = [error]
    while pending:
        current = pending.pop()
        if not isinstance(current, BaseException) or id(current) in seen:
            continue
        seen.add(id(current))
        yield current
        pending += [current.__cause__, current.__context__, getattr(current, "reason", None), *current.args]


def _host_is_gone(error: requests.ConnectionError) -> bool:
    """Only a name that does not resolve or a refused connection says the link is dead; TLS faults, proxies and
    dropped connections say nothing about the README."""
    return any(
        isinstance(cause, (socket.gaierror, ConnectionRefusedError)) or type(cause).__name__ == "NameResolutionError"
        for cause in _causes(error)
    )


@dataclass(frozen=True)
class HttpLinkChecker:
    """2xx and 3xx are good; 404, 410, an unresolvable host or a refused connection are bad; anything else
    (auth walls, rate limits, server errors, timeouts, TLS faults) says nothing about the README and is dropped."""

    timeout_seconds: float

    def __call__(self, url: str) -> LinkState:
        try:
            response = requests.head(url, allow_redirects=True, timeout=self.timeout_seconds)
            if response.status_code in (405, 501):
                response = requests.get(url, allow_redirects=True, timeout=self.timeout_seconds, stream=True)
        except requests.Timeout:
            return LinkState.UNKNOWN
        except requests.ConnectionError as error:
            return LinkState.BAD if _host_is_gone(error) else LinkState.UNKNOWN
        except requests.RequestException:
            return LinkState.UNKNOWN
        return _state_of(response.status_code)


def _state_of(status: int) -> LinkState:
    if 200 <= status < 400:
        return LinkState.GOOD
    return LinkState.BAD if status in BROKEN_STATUSES else LinkState.UNKNOWN


def readme_columns(text: str | None, has_security_policy: bool, check_link: LinkChecker | None, max_links: int) -> dict[str, Any]:
    """``readme.bad_links`` anchors the readme_quality metric, so it is written whenever the README was judged:
    with no README there are no broken links and no working ones. With link checking off it stays absent."""
    if text is None:
        return {
            "readme.getting-help": False,
            "readme.security": has_security_policy,
            "readme.good_links": NO_LINKS,
            "readme.bad_links": NO_LINKS,
        }
    columns: dict[str, Any] = {
        "readme.getting-help": offers_help(text),
        "readme.security": has_security_policy or bool(SECURITY_MENTION.search(text)),
    }
    if check_link is None:
        return columns
    states = {url: check_link(url) for url in readme_links(text, max_links)}
    return columns | {
        "readme.good_links": json.dumps([url for url, state in states.items() if state is LinkState.GOOD]),
        "readme.bad_links": json.dumps([url for url, state in states.items() if state is LinkState.BAD]),
    }
