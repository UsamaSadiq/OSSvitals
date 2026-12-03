import json
import socket

import pytest
import requests

from collectors.health.signals import readme as readme_module
from collectors.health.signals.readme import HttpLinkChecker, LinkState, offers_help, readme_columns, readme_links


RESOLVES_PUBLICLY = readme_module._resolves_publicly


def states(mapping):
    return lambda url: mapping[url]


def test_rst_hyperlinks_and_parenthesised_urls_are_links():
    text = (
        "See the `issue tracker <https://github.com/acme/proj/issues>`_ and ``https://literal.dev``.\n"
        "Background: [Foo](https://en.wikipedia.org/wiki/Foo_(bar)).\n"
    )
    assert readme_links(text) == ["https://github.com/acme/proj/issues", "https://en.wikipedia.org/wiki/Foo_(bar)"]
    assert offers_help(text) is True


def test_the_obsolete_channel_checks_pass_unless_the_readme_names_them():
    clean = readme_columns("# Tool", has_security_policy=False, check_link=None, max_links=0)
    assert clean["readme.irc-missing"] is True and clean["readme.mailing-list-missing"] is True
    stale = readme_columns("Join the `#edx-code` IRC channel", has_security_policy=False, check_link=None, max_links=0)
    assert stale["readme.irc-missing"] is False


def test_links_are_deduplicated_trimmed_and_capped():
    text = "See https://a.dev/x. Also (https://b.dev) and https://a.dev/x and https://c.dev"
    assert readme_links(text, limit=2) == ["https://a.dev/x", "https://b.dev"]


def test_rst_code_directives_and_indented_fences_are_code():
    text = (
        "Install:\n\n.. code-block:: bash\n\n    curl http://edx.devstack.lms:18000/api/x\n\nDocs: https://docs.real.dev\n"
        "1. Step\n\n   ```sh\n   curl https://internal.corp.dev/x\n   ```\n"
        "<td>https://b.org/y</td>\n"
    )
    assert readme_links(text) == ["https://docs.real.dev", "https://b.org/y"]


@pytest.mark.parametrize("text, expected", [
    ("Uses spring-security for auth.", False),
    ("Report vulnerabilities to security@acme.dev", True),
    ("## Security\nSee our policy.", True),
    ("See https://github.com/o/r/security/advisories", True),
])
def test_security_needs_a_reporting_route_not_the_word(text, expected):
    assert readme_columns(text, has_security_policy=False, check_link=None, max_links=0)["readme.security"] is expected


def test_code_samples_and_placeholder_urls_are_not_links():
    text = (
        "Real: https://is-kit.dev\n"
        "```bash\ncurl https://api.real.dev/v1\n```\n"
        "Use `https://inline.dev` or https://ghe.example.com/api/v3 or https://github.com/<owner>/x or https://github.com/*\n"
        "Example::\n\n    https://rst-literal.dev\n\nAfter: http://localhost:3000\n"
    )
    assert readme_links(text) == ["https://is-kit.dev"]


def test_help_and_security_and_link_outcomes():
    text = "# Tool\nAsk in https://github.com/o/r/discussions\nBroken: https://gone.dev\nFlaky: https://wall.dev\n"
    result = readme_columns(
        text,
        has_security_policy=False,
        check_link=states({
            "https://github.com/o/r/discussions": LinkState.GOOD,
            "https://gone.dev": LinkState.BAD,
            "https://wall.dev": LinkState.UNKNOWN,
        }),
        max_links=25,
    )
    assert result["readme.getting-help"] is True
    assert result["readme.security"] is False
    assert json.loads(result["readme.good_links"]) == ["https://github.com/o/r/discussions"]
    assert json.loads(result["readme.bad_links"]) == ["https://gone.dev"]


def test_a_security_policy_file_counts_as_security_guidance():
    assert readme_columns("# Tool", has_security_policy=True, check_link=None, max_links=0)["readme.security"] is True


def test_without_link_checking_no_link_columns_are_written():
    result = readme_columns("https://a.dev", has_security_policy=False, check_link=None, max_links=25)
    assert "readme.good_links" not in result and "readme.bad_links" not in result


def test_a_repo_without_a_readme_is_measured_as_failing_help_with_no_working_links():
    result = readme_columns(None, has_security_policy=False, check_link=None, max_links=25)
    assert result == {
        "readme.getting-help": False,
        "readme.security": False,
        "readme.irc-missing": True,
        "readme.mailing-list-missing": True,
        "readme.good_links": "[]",
        "readme.bad_links": "[]",
    }


@pytest.mark.parametrize("text", [
    "Adds Python 3.12 support.",
    "Help text formatting is done by click.",
    "[![CI](https://github.com/o/r/actions/workflows/ci.yml/badge.svg)](https://github.com/o/r/issues/12)",
    "## Browser support\n\nChrome only.",
    "## Community guidelines\nBe kind.",
])
def test_prose_mentioning_help_or_support_is_not_a_help_section(text):
    assert offers_help(text) is False


@pytest.mark.parametrize("text", [
    "# Tool\n\n## Getting help\nAsk us.",
    "Community\n=========\nJoin us.",
    "Questions go to https://github.com/o/r/discussions",
    "File bugs at https://github.com/o/r/issues",
])
def test_a_help_heading_or_help_link_offers_help(text):
    assert offers_help(text) is True


class _Response:
    def __init__(self, status_code, location=None):
        self.status_code = status_code
        self.headers = {"location": location} if location else {}
        self.closed = False

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.closed = True


@pytest.fixture(autouse=True)
def public_hosts(monkeypatch):
    monkeypatch.setattr(readme_module, "_resolves_publicly", lambda host: host not in {"internal", "169.254.169.254"})


def test_http_checker_maps_statuses(monkeypatch):
    answers = {"https://ok": 200, "https://gone": 404, "https://auth": 403, "https://nohead": 405}
    monkeypatch.setattr(readme_module.requests, "head", lambda url, **_: _Response(answers[url]))
    monkeypatch.setattr(readme_module.requests, "get", lambda url, **_: _Response(200))
    check = HttpLinkChecker(timeout_seconds=1)
    assert [check(url) for url in answers] == [LinkState.GOOD, LinkState.BAD, LinkState.UNKNOWN, LinkState.GOOD]


def test_a_malformed_url_is_unknown_not_a_crash():
    assert HttpLinkChecker(timeout_seconds=1)("http://a..b/") is LinkState.UNKNOWN


def test_redirects_are_followed_and_an_internal_hop_is_never_requested(monkeypatch):
    requested = []

    def head(url, **_):
        requested.append(url)
        return {"https://moved": _Response(301, "/here"), "https://moved/here": _Response(200),
                "https://sneaky": _Response(302, "http://169.254.169.254/latest")}[url]

    monkeypatch.setattr(readme_module.requests, "head", head)
    check = HttpLinkChecker(timeout_seconds=1)
    assert check("https://moved") is LinkState.GOOD
    assert check("https://sneaky") is LinkState.UNKNOWN
    assert check("http://internal/admin") is LinkState.UNKNOWN
    assert "http://169.254.169.254/latest" not in requested and "http://internal/admin" not in requested


def test_a_url_is_checked_once_per_run(monkeypatch):
    calls = []
    monkeypatch.setattr(readme_module.requests, "head", lambda url, **_: calls.append(url) or _Response(200))
    check = HttpLinkChecker(timeout_seconds=1)
    check("https://shared"), check("https://shared")
    assert calls == ["https://shared"]


@pytest.mark.parametrize("host", ["127.0.0.1", "0x7f000001", "10.1.2.3", "169.254.169.254", "::1"])
def test_loopback_private_and_link_local_addresses_are_not_public(host):
    assert RESOLVES_PUBLICLY(host) is False


def test_http_checker_reads_an_unreachable_host_as_bad_and_a_timeout_as_unknown(monkeypatch):
    def fail(exc):
        def head(url, **_):
            raise exc
        return head

    check = HttpLinkChecker(timeout_seconds=1)
    unresolved = requests.ConnectionError()
    unresolved.__context__ = socket.gaierror("nodename nor servname provided")
    monkeypatch.setattr(readme_module.requests, "head", fail(unresolved))
    assert check("https://nowhere") is LinkState.BAD
    monkeypatch.setattr(readme_module.requests, "head", fail(requests.exceptions.SSLError()))
    assert check("https://badcert") is LinkState.UNKNOWN
    monkeypatch.setattr(readme_module.requests, "head", fail(requests.ConnectionError("connection reset")))
    assert check("https://reset") is LinkState.UNKNOWN
    monkeypatch.setattr(readme_module.requests, "head", fail(requests.Timeout()))
    assert check("https://slow") is LinkState.UNKNOWN
