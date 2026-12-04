"""A health tenant's settings: the kind defaults with the tenant's optional ``health.yaml`` merged over them."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from dashboard.lib.config import read_config_file
from dashboard.lib.kinds import defaults_path, merge, override_path
from dashboard.lib.schema import validate_config_data

KIND = "health"
# The web hides these from anyone without maintainer views (web/src/pages/catalog.ts maintainerOnly), and
# /repo_detail needs a repository to show, so none can be the page everyone lands on.
UNFIT_HOMES = frozenset({"/at_risk", "/ownership_views", "/repo_detail"})


class HealthConfigError(ValueError):
    pass


def read_override(path: Path) -> dict[str, Any]:
    """No file means the defaults; a file that cannot be read must stop the run, not fall back to them."""
    if not path.is_file():
        return {}
    try:
        override = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as error:
        raise HealthConfigError(f"{path} is not valid YAML: {error}") from error
    if not isinstance(override, dict):
        raise HealthConfigError(f"{path} must be a mapping")
    return override


def build_settings(defaults: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    """The default pages are every route the health web module has, so any other page is a typo that would hide one."""
    if not isinstance(defaults.get("pages"), list):
        raise HealthConfigError(f"{defaults_path(KIND)} is missing or has no pages")
    values = merge(defaults, override)
    validate_config_data(KIND, values, strict=True)
    unknown = [page for page in [*values["pages"], *values["page_collectors"]] if page not in defaults["pages"]]
    if unknown:
        raise HealthConfigError(f"unknown pages: {', '.join(unknown)}")
    if values["home"] not in published_pages(values):
        raise HealthConfigError(f"home {values['home']} is not a published page")
    if values["home"] in UNFIT_HOMES:
        raise HealthConfigError(f"home {values['home']} cannot be the page everyone lands on")
    return values


def load_settings(org: str) -> dict[str, Any]:
    return build_settings(read_config_file(defaults_path(KIND)), read_override(override_path(org, KIND)))


def enabled_collectors(values: dict[str, Any]) -> list[str]:
    return [name for name, on in values["collectors"].items() if on]


def published_pages(values: dict[str, Any]) -> list[str]:
    """The configured pages, less any page whose collector is off; its views ignore that collector's files."""
    collectors = values["collectors"]
    needs = values["page_collectors"]
    return [page for page in values["pages"] if page not in needs or collectors[needs[page]]]
