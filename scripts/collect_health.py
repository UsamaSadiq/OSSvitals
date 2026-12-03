#!/usr/bin/env python3
"""Collect a health tenant's repo-health snapshot from the public GitHub API.

Writes <out-dir>/dashboard_main.csv (today) and <out-dir>/dashboard_history.csv (the previous history plus today),
the two files build_scores.py and build_views.py read for a tenant that has no upstream snapshot of its own.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from collectors.health.collect import collect_org
from collectors.health.settings import SnapshotSettings
from collectors.health.snapshot import write_snapshot
from collectors.health.source import GitHubSource
from dashboard.lib.clock import now_utc
from dashboard.lib.config import get_config
from dashboard.lib.health_settings import load_settings

DEFAULT_HISTORY_DAYS = 90


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--org", required=True, help="Config folder under dashboard/config.")
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--previous-history", type=Path, help="dashboard_history.csv published by the last run; must exist when given.")
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    settings = SnapshotSettings.from_config(load_settings(args.org))
    if not settings.collect:
        print(f"{args.org}: health.yaml snapshot.collect is off", file=sys.stderr)
        return 1
    if args.previous_history and not args.previous_history.is_file():
        print(f"{args.org}: previous history {args.previous_history} does not exist; omit the flag on a first run", file=sys.stderr)
        return 1
    data_source = get_config("data_source", args.org)
    github_org = data_source.get("github_org") or args.org
    now = now_utc()
    rows = collect_org(GitHubSource(), github_org, settings, now)
    if not rows:
        print(f"{args.org}: no repositories collected from {github_org}", file=sys.stderr)
        return 1
    history_days = int(data_source.get("history_days", DEFAULT_HISTORY_DAYS))
    snapshot, history = write_snapshot(rows, args.out_dir, args.previous_history, now.date(), history_days)
    print(f"{args.org}: {len(rows)} repos from {github_org} to {snapshot} and {history}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
