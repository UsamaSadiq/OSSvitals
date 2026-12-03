"""README checks: help and security guidance, and whether its links resolve."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from enum import Enum
from typing import Any, Callable

import requests

HELP_HEADING = re.compile(r"^\s*(#{1,6}|=+|-+)?\s*(getting help|get help|help|support|contact|questions)\b", re.IGNORECASE | re.MULTILINE)
HELP_LINK = re.compile(r"/(issues|discussions)\b|\bsupport\b|discord\.(gg|com)|slack\.com|gitter\.im|forum", re.IGNORECASE)
SECURITY_MENTION = re.compile(r"\bsecurity\b|\bvulnerabilit(y|ies)\b", re.IGNORECASE)
LINK = re.compile(r"https?://[^\s)\]>\"'`]+")
TRAILING_PUNCTUATION = ".,;:!?"
BROKEN_STATUSES = frozenset({404, 410})


class LinkState(Enum):
    GOOD = "good"
    BAD = "bad"
    UNKNOWN = "unknown"


LinkChecker = Callable[[str], LinkState]


def readme_links(text: str, limit: int) -> list[str]:
    links = (match.rstrip(TRAILING_PUNCTUATION) for match in LINK.findall(text))
    return list(dict.fromkeys(links))[:limit]


@dataclass(frozen=True)
class HttpLinkChecker:
    """2xx and 3xx are good; 404, 410 and a host that does not resolve are bad; anything else
    (auth walls, rate limits, server errors) says nothing about the README and is dropped."""

    timeout_seconds: float

    def __call__(self, url: str) -> LinkState:
        try:
            response = requests.head(url, allow_redirects=True, timeout=self.timeout_seconds)
            if response.status_code in (405, 501):
                response = requests.get(url, allow_redirects=True, timeout=self.timeout_seconds, stream=True)
        except requests.Timeout:
            return LinkState.UNKNOWN
        except requests.ConnectionError:
            return LinkState.BAD
        except requests.RequestException:
            return LinkState.UNKNOWN
        return _state_of(response.status_code)


def _state_of(status: int) -> LinkState:
    if 200 <= status < 400:
        return LinkState.GOOD
    return LinkState.BAD if status in BROKEN_STATUSES else LinkState.UNKNOWN


def readme_columns(text: str | None, has_security_policy: bool, check_link: LinkChecker | None, max_links: int) -> dict[str, Any]:
    if text is None:
        return {"readme.getting-help": False, "readme.security": has_security_policy, "readme.good_links": "[]"}
    columns: dict[str, Any] = {
        "readme.getting-help": bool(HELP_HEADING.search(text) or HELP_LINK.search(text)),
        "readme.security": has_security_policy or bool(SECURITY_MENTION.search(text)),
    }
    if check_link is None:
        return columns
    states = {url: check_link(url) for url in readme_links(text, max_links)}
    return columns | {
        "readme.good_links": json.dumps([url for url, state in states.items() if state is LinkState.GOOD]),
        "readme.bad_links": json.dumps([url for url, state in states.items() if state is LinkState.BAD]),
    }
