"""README checks: help and security guidance, and whether its links resolve."""
from __future__ import annotations

import ipaddress
import json
import re
import socket
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Iterator
from urllib.parse import urljoin, urlsplit

import requests
from urllib3.exceptions import LocationValueError

HELP_TITLE = r"[^\w\n]*(getting help|get help|help|support|contact|contact us|questions|community|asking for help|where to get help)[^\w\n]*"
MARKDOWN_HELP_HEADING = re.compile(rf"^\s{{0,3}}#{{1,6}}\s+{HELP_TITLE}\s*#*\s*$", re.IGNORECASE | re.MULTILINE)
RST_HELP_HEADING = re.compile(rf"^{HELP_TITLE}\s*\n[=\-~^\"'`#*+]{{3,}}\s*$", re.IGNORECASE | re.MULTILINE)
HELP_URL = re.compile(r"/(issues|discussions)/?$|/(issues|discussions)\?|discord\.(gg|com)|slack\.com|gitter\.im|/forum|forum\.|stackoverflow\.com", re.IGNORECASE)
SECURITY_CONTACT = re.compile(
    r"\bsecurity@[\w.-]+|/security/advisories|/security/policy|SECURITY\.(md|rst|txt)\b"
    r"|^\s{0,3}#{1,6}\s+.*\b(security|vulnerabilit(y|ies))\b|\breport(ing)?\s+(a\s+)?(security|vulnerabilit)",
    re.IGNORECASE | re.MULTILINE,
)
LINK = re.compile(r"https?://(?:[^\s()<>\]\"'`]|\([^\s()]*\))+")
TRAILING_PUNCTUATION = ".,;:!?"
BROKEN_STATUSES = frozenset({404, 410})
FENCED_CODE = re.compile(r"^[ \t]*(```|~~~).*?^[ \t]*\1", re.MULTILINE | re.DOTALL)
RST_CODE_DIRECTIVE = re.compile(r"^([ \t]*)\.\. (code-block|code|sourcecode)::.*\n(?:\1[ \t]+.*\n|[ \t]*\n)*", re.MULTILINE)
INLINE_CODE = re.compile(r"``[^`\n]+``|`[^`\n]+`(?!_)")
RST_LITERAL = re.compile(r"::\n\n(?:[ \t]+.*\n|\n)+")
PLACEHOLDER_START = re.compile(r"<[A-Za-z_][\w-]*>|\{")
TEMPLATE_MARKERS = re.compile(r"[<>*{}$]|\.\.\.")
RESERVED_HOST = re.compile(r"^https?://([^/]+\.)?(example\.(com|org|net)|localhost|127\.0\.0\.1)(:\d+)?(/|$)", re.IGNORECASE)
NO_LINKS = "[]"
MAX_REDIRECTS = 5
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})
OBSOLETE_GUIDANCE = {
    "readme.irc-missing": re.compile(r"(?i)`#?edx-code`? IRC channel"),
    "readme.mailing-list-missing": re.compile(r"https?://groups.google.com/forum/#!forum/edx-code"),
}


class LinkState(Enum):
    GOOD = "good"
    BAD = "bad"
    UNKNOWN = "unknown"


LinkChecker = Callable[[str], LinkState]


def _prose(text: str) -> str:
    """The README without code samples, whose URLs are illustrations rather than links."""
    for code in (FENCED_CODE, RST_CODE_DIRECTIVE, RST_LITERAL, INLINE_CODE):
        text = code.sub("", text)
    return text


def _is_real_link(url: str) -> bool:
    return not TEMPLATE_MARKERS.search(url) and not RESERVED_HOST.match(url)


def _ends_in_a_placeholder(prose: str, match: re.Match[str]) -> bool:
    """``https://github.com/<owner>/x`` stops matching at ``<``: the URL is a template, not a cut-short link."""
    return bool(PLACEHOLDER_START.match(prose, match.end()))


def readme_links(text: str, limit: int | None = None) -> list[str]:
    prose = _prose(text)
    found = (
        match.group().rstrip(TRAILING_PUNCTUATION)
        for match in LINK.finditer(prose)
        if not _ends_in_a_placeholder(prose, match)
    )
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


def _resolves_publicly(host: str) -> bool:
    """A host on a loopback, private, link-local or reserved address is never requested: a README must not make the
    runner probe its own network. A name that does not resolve is left to the request, which reports it."""
    try:
        addresses = {info[4][0] for info in socket.getaddrinfo(host, None)}
    except (socket.gaierror, UnicodeError):
        return True
    return all(ipaddress.ip_address(address.split("%")[0]).is_global for address in addresses)


def _fetch_status(url: str, timeout: float) -> int | None:
    """Follows redirects by hand so every hop is checked; None when a hop leaves the public internet or loops."""
    for _ in range(MAX_REDIRECTS + 1):
        host = urlsplit(url).hostname
        if not host or not _resolves_publicly(host):
            return None
        with requests.head(url, allow_redirects=False, timeout=timeout) as response:
            status, location = response.status_code, response.headers.get("location")
        if status in (405, 501):
            with requests.get(url, allow_redirects=False, timeout=timeout, stream=True) as response:
                status, location = response.status_code, response.headers.get("location")
        if status not in REDIRECT_STATUSES or not location:
            return status
        url = urljoin(url, location)
    return None


@dataclass(frozen=True)
class HttpLinkChecker:
    """2xx and 3xx are good; 404, 410, an unresolvable host or a refused connection are bad; anything else
    (auth walls, rate limits, server errors, timeouts, TLS faults, malformed or internal addresses) says nothing
    about the README and is dropped. Each URL is checked once per run, however many READMEs share it."""

    timeout_seconds: float
    _seen: dict[str, LinkState] = field(default_factory=dict, compare=False, repr=False)

    def __call__(self, url: str) -> LinkState:
        if url not in self._seen:
            self._seen[url] = self._check(url)
        return self._seen[url]

    def _check(self, url: str) -> LinkState:
        try:
            status = _fetch_status(url, self.timeout_seconds)
        except requests.Timeout:
            return LinkState.UNKNOWN
        except requests.ConnectionError as error:
            return LinkState.BAD if _host_is_gone(error) else LinkState.UNKNOWN
        except (requests.RequestException, LocationValueError, ValueError):
            return LinkState.UNKNOWN
        return LinkState.UNKNOWN if status is None else _state_of(status)


def _state_of(status: int) -> LinkState:
    if 200 <= status < 400:
        return LinkState.GOOD
    return LinkState.BAD if status in BROKEN_STATUSES else LinkState.UNKNOWN


def _obsolete_guidance_absent(text: str) -> dict[str, bool]:
    """Upstream's inverted checks, True when the README avoids the obsolete channel, so readme_quality is judged
    on the same six checks for every tenant."""
    return {column: not pattern.search(text) for column, pattern in OBSOLETE_GUIDANCE.items()}


def readme_columns(text: str | None, has_security_policy: bool, check_link: LinkChecker | None, max_links: int) -> dict[str, Any]:
    """``readme.bad_links`` anchors the readme_quality metric, so it is written whenever the README was judged:
    with no README there are no broken links and no working ones. With link checking off it stays absent."""
    if text is None:
        return {
            "readme.getting-help": False,
            "readme.security": has_security_policy,
            **_obsolete_guidance_absent(""),
            "readme.good_links": NO_LINKS,
            "readme.bad_links": NO_LINKS,
        }
    columns: dict[str, Any] = {
        "readme.getting-help": offers_help(text),
        "readme.security": has_security_policy or bool(SECURITY_CONTACT.search(text)),
        **_obsolete_guidance_absent(text),
    }
    if check_link is None:
        return columns
    states = {url: check_link(url) for url in readme_links(text, max_links)}
    return columns | {
        "readme.good_links": json.dumps([url for url, state in states.items() if state is LinkState.GOOD]),
        "readme.bad_links": json.dumps([url for url, state in states.items() if state is LinkState.BAD]),
    }
