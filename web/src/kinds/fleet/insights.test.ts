import { describe, expect, it } from "vitest";
import { attentionEntries, attentionReasons, issueReasons, statusChanges, trendDirection } from "./insights";
import type { ForkRow } from "./rows";
import type { HistoryRow } from "./schemas";

function row(date: string, repo: string, status: string, behind: number): HistoryRow {
  return { date, repo, status, behind_by: behind, ahead_by: 1, advisories_since_release: 0 };
}

const HISTORY = [
  row("2026-08-02", "a", "critical", 120),
  row("2026-08-01", "a", "stale", 100),
  row("2026-08-03", "a", "critical", 130),
  row("2026-08-01", "b", "lagging", 10),
  row("2026-08-02", "b", "lagging", 11),
];

describe("statusChanges", () => {
  it("reports each transition once, newest first, regardless of row order", () => {
    expect(statusChanges(HISTORY, 10)).toEqual([{ date: "2026-08-02", repo: "a", from: "stale", to: "critical" }]);
  });

  it("limits the feed and reports nothing for a single day of history", () => {
    expect(statusChanges(HISTORY, 0)).toEqual([]);
    expect(statusChanges([row("2026-08-01", "a", "stale", 1)], 5)).toEqual([]);
  });
});

describe("trendDirection", () => {
  it("calls the direction from the first and last day", () => {
    expect(trendDirection([{ date: "d1", behind: 3 }, { date: "d2", behind: 9 }])).toBe("falling-behind");
    expect(trendDirection([{ date: "d1", behind: 9 }, { date: "d2", behind: 3 }])).toBe("catching-up");
    expect(trendDirection([{ date: "d1", behind: 5 }, { date: "d2", behind: 5 }])).toBe("steady");
    expect(trendDirection([{ date: "d1", behind: 5 }])).toBe("unknown");
  });
});

describe("attentionReasons", () => {
  function fork(overrides: Partial<ForkRow["drift"]>): ForkRow {
    return {
      app: { repo: "x", class: "fork", url: "", description: null, licence: null, upstream: "a/x", upstream_url: null, upstream_branch: "main", production_branch: "foss-main", purpose: null, what_we_changed: null, pushed_at: "", open_pull_requests: 0, latest_tag: null },
      drift: {
        repo: "x",
        status: "critical",
        ahead_by: 1,
        behind_by: 4849,
        last_upstream_merge: "",
        days_since_upstream_merge: 164,
        fork_release: { tag: "v1", date: null },
        upstream_release: null,
        advisories: { published: 0, since_fork_release: 0, source: "x" },
        promotion: null,
        ...overrides,
      },
    };
  }

  it("always explains the drift", () => {
    expect(attentionReasons(fork({}), undefined)).toEqual(["4,849 commits behind upstream, last synced 164 days ago"]);
  });

  it("explains the drift by upstream release when the base release is known", () => {
    const row = fork({ release_gap: { base: "v1.7.1", base_ref: "v1", latest: "v1.10.1", releases_behind: 8, level: "minor", days_behind: 120 } });
    expect(attentionReasons(row, undefined)).toEqual(["Built on v1.7.1 → v1.10.1, 8 releases behind (a minor version behind)"]);
  });

  it("adds a line for each other problem it can see", () => {
    const row = fork({
      advisories: { published: 3, since_fork_release: 2, source: "x" },
      ci: { state: "failing", total: 3 },
      fork_release: null,
      upstream_activity: { pushed_at: "", idle_days: 400, quiet: true },
    });
    const conflict = { repo: "x", against_upstream_head: { clean: false, conflicted_files: ["a"], conflicted_total: 1 } };
    expect(attentionReasons(row, conflict)).toEqual([
      "4,849 commits behind upstream, last synced 164 days ago",
      "2 new upstream advisories since our latest release",
      "Checks are failing on our release branch",
      "We have not cut a release of our own yet",
      "Syncing with upstream would conflict on 1 file",
      "Upstream has gone quiet",
    ]);
  });
});

describe("attentionEntries", () => {
  function fork(repo: string, status: string, overrides: Partial<ForkRow["drift"]> = {}): ForkRow {
    return {
      app: { repo, class: "fork", url: "", description: null, licence: null, upstream: `a/${repo}`, upstream_url: null, upstream_branch: "main", production_branch: "foss-main", purpose: null, what_we_changed: null, pushed_at: "", open_pull_requests: 0, latest_tag: null },
      drift: {
        repo,
        status,
        ahead_by: 1,
        behind_by: 10,
        last_upstream_merge: "",
        days_since_upstream_merge: 5,
        fork_release: { tag: "v1", date: null },
        upstream_release: null,
        advisories: { published: 0, since_fork_release: 0, source: "x" },
        promotion: null,
        ...overrides,
      },
    };
  }

  const none = { conflicts: [], upgrade: [] };

  it("keeps stale and critical forks and any fork with an issue, worst first", () => {
    const forks = [fork("calm", "in-sync"), fork("slow", "lagging", { ci: { state: "failing", total: 1 } }), fork("old", "stale"), fork("hot", "critical")];
    const entries = attentionEntries(forks, none);
    expect(entries.map((entry) => entry.row.app.repo)).toEqual(["hot", "old", "slow"]);
    expect(entries[2]?.issues).toEqual(["Checks are failing on our release branch"]);
    expect(entries[2]?.reasons[0]).toBe("10 commits behind upstream, last synced 5 days ago");
  });

  it("ignores an issue from a hidden signal and a weekly record that failed", () => {
    const slow = fork("slow", "lagging", { ci: { state: "failing", total: 1 } });
    expect(attentionEntries([slow], none, (key) => key !== "ci")).toEqual([]);
    const errored = { repo: "calm", error: "clone failed" } as never;
    expect(attentionEntries([fork("calm", "in-sync")], { conflicts: [errored], upgrade: [errored] })).toEqual([]);
  });

  it("lists an issue on the card but admits only actionable ones", () => {
    const quiet = fork("quiet", "in-sync", { fork_release: null, upstream_activity: { quiet: true } as never });
    expect(attentionEntries([quiet], none)).toEqual([]);
    const both = fork("both", "lagging", { fork_release: null, ci: { state: "failing", total: 1 } });
    expect(attentionEntries([both], none)[0]?.issues).toEqual(["Checks are failing on our release branch", "We have not cut a release of our own yet"]);
  });

  it("separates issues from the distance line", () => {
    expect(issueReasons(fork("calm", "in-sync"), undefined)).toEqual([]);
  });
});
