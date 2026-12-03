from __future__ import annotations

from dataclasses import dataclass
from typing import Any

DEFAULT_AUTOMATION_LOGINS = frozenset({"web-flow", "codecov-commenter", "sonarcloud"})


@dataclass(frozen=True)
class Automation:
    """GitHub Apps report __typename Bot; the listed logins are automation that GitHub reports as plain users."""

    logins: frozenset[str] = DEFAULT_AUTOMATION_LOGINS

    def is_automation(self, actor: dict[str, Any] | None) -> bool:
        actor = actor or {}
        login = (actor.get("login") or "").lower()
        return (
            not login
            or actor.get("__typename") == "Bot"
            or login.endswith(("[bot]", "-bot"))
            or login in self.logins
        )
