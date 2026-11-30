import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENEDX_SITE_META, renderRoute } from "../../test/renderRoute";
import { fleetTenant } from "./index";
import { clearFleetViews } from "./useFleetViews";

const monetaTenant = fleetTenant("moneta");

const META = { ...OPENEDX_SITE_META, name: "Moneta FOSS Status", tagline: "Drift", freshness: undefined, githubOrg: "Org" };
const metadata = { schema_version: 1, org: "moneta", generated_at: "2026-10-12T00:00:00Z" };

const APP = {
  repo: "burning",
  class: "fork",
  url: "https://github.com/Org/burning",
  description: "A burning fork",
  licence: "AGPL-3.0",
  licence_note: "Enterprise files are commercial",
  upstream: "up/burning",
  upstream_url: "https://github.com/up/burning",
  upstream_branch: "main",
  production_branch: "foss-main",
  purpose: null,
  what_we_changed: "Patched sign-in.",
  mcp_server: "burning-mcp",
  sso: "Working",
  e2e: "88 requirements",
  runbook_url: "https://example.org/runbook",
  pushed_at: "2026-10-01T00:00:00Z",
  open_pull_requests: 4,
  latest_tag: "v1.0.0",
};

const DRIFT = {
  repo: "burning",
  status: "critical",
  ahead_by: 3,
  behind_by: 900,
  behind_release: 700,
  ahead_release: 3,
  last_upstream_merge: "2026-09-01T00:00:00Z",
  days_since_upstream_merge: 20,
  fork_release: { tag: "v1.0.0", date: "2026-09-10T00:00:00Z" },
  release_candidate: { tag: "v1.1.0-rc.1" },
  upstream_release: { tag: "v2.0.0", date: null },
  status_basis: "release",
  release_gap: { base: "v1.5.0", base_ref: "v1.0.0", latest: "v2.0.0", releases_behind: 6, level: "major", days_behind: 40 },
  release_lag: { upstream_releases_since_sync: 6, upstream_ahead_of_our_release_days: 19 },
  advisories: {
    published: 4,
    since_fork_release: 2,
    severe_since_fork_release: 1,
    affecting_fork_release: 1,
    undetermined_fork_release: 1,
    base_release: "v1.5.0",
    source: "github-published-advisories",
    items: [
      { ghsa_id: "GHSA-1", severity: "high", summary: "Bad thing", url: "https://x/GHSA-1", published_at: "2026-09-12T00:00:00Z", after_our_release: true, affects_fork_release: true },
      { ghsa_id: "GHSA-2", severity: "high", summary: "Other numbering", url: "https://x/GHSA-2", published_at: "2026-09-11T00:00:00Z", after_our_release: true, affects_fork_release: null },
    ],
  },
  promotion: { unpromoted_commits: 5 },
  ci: { state: "failing", total: 5 },
  pull_requests: { open: 2, sync_pull: { number: 4, title: "Sync", url: "https://x/4" } },
  maintainers: [{ login: "alice", merged: 12 }, { login: "bob", merged: 3 }],
  upstream_activity: { pushed_at: "2026-10-01T00:00:00Z", idle_days: 11, quiet: false },
  licence_watch: { present: true, path: "LICENSE", sha: "s1", spdx: "AGPL-3.0", declared: "AGPL-3.0", matches_declared: true, changed_on: null, previous_spdx: null },
  exploitability: { basis: "release", considered: 3, without_cve: 1, known_exploited: [], kev_as_of: "2026-10-12", kev_from_cache: false },
  upstream_health: { contributors: { commits: 900, people: 20, half_of_commits_by: 2, top_share: 0.4 }, releases: { last_year: 6, days_since_latest: 12, median_gap_days: 50 } },
};

const HISTORY = ["2026-09-01", "2026-09-02"].map((date, index) => ({
  date,
  repo: "burning",
  status: "critical",
  behind_by: 800 + index * 100,
  ahead_by: 3,
  advisories_since_release: 2,
}));

const CONFLICTS = [
  {
    repo: "burning",
    against_upstream_head: { clean: false, conflicted_files: ["server/auth.py"], conflicted_total: 1 },
    against_upstream_release: { tag: "v2.0.0", clean: true, conflicted_files: [], conflicted_total: 0 },
  },
];

const weekly = (day: string) => ({ ...metadata, generated_at: `${day}T06:00:00Z` });

function serve(files: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const body = files[url.split("/").pop() ?? ""];
      return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { "Content-Type": "application/json" } });
    }),
  );
}

const FULL = {
  "apps.json": { metadata, records: [APP] },
  "drift.json": { metadata, records: [DRIFT] },
  "drift_history.json": { metadata, records: HISTORY },
  "conflicts.json": { metadata: weekly("2026-10-10"), records: CONFLICTS },
};

beforeEach(() => clearFleetViews());
afterEach(() => vi.unstubAllGlobals());

describe("Moneta app detail with the full data set", () => {
  beforeEach(() => serve(FULL));

  it("shows release, health and integration facts", async () => {
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 1, name: /burning/ });
    for (const term of ["Release candidate pending", "Upstream releases since our last sync", "Checks on our release branch", "Open pull requests", "MCP server", "Single sign-on", "End-to-end tests", "Maintainers"]) {
      expect(screen.getByText(term)).toBeTruthy();
    }
    expect(screen.getByText("Failing")).toBeTruthy();
    expect(screen.getByText("alice (12), bob (3)")).toBeTruthy();
    expect(screen.getByText("Enterprise files are commercial")).toBeTruthy();
    expect(screen.getByRole("link", { name: "v1.0.0 (2026-09-10)" }).getAttribute("href")).toBe("https://github.com/Org/burning/tree/v1.0.0");
    expect(screen.getByRole("link", { name: "burning-mcp" }).getAttribute("href")).toBe("https://github.com/Org/burning-mcp");
    expect(screen.getByRole("link", { name: "Sync runbook" })).toBeTruthy();
  });

  it("lists advisories, the sync forecast and the badge snippet", async () => {
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 2, name: "Upstream advisories" });
    expect(screen.getByRole("link", { name: "GHSA-1" }).getAttribute("href")).toBe("https://x/GHSA-1");
    expect(screen.getByText(/Showing 2 of 4, those that apply to our base release first/)).toBeTruthy();
    expect(screen.getByText("1 file would conflict")).toBeTruthy();
    expect(screen.getByText("no conflicts expected")).toBeTruthy();
    expect(screen.getByText("server/auth.py")).toBeTruthy();
    expect(screen.getByText(/img\.shields\.io\/endpoint/)).toBeTruthy();
  });

  it("shows the distance to the latest upstream release and the advisories that match our base version", async () => {
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 2, name: "Upstream advisories" });
    expect(screen.getByText("700 commits behind v2.0.0")).toBeTruthy();
    expect(screen.getByText("v1.5.0 → v2.0.0, 6 releases behind (a major version behind)")).toBeTruthy();
    expect(screen.getByText(/judged on upstream releases/)).toBeTruthy();
    expect(screen.getByText(/1 affecting v1\.5\.0, the upstream version we are based on, 1 undetermined/)).toBeTruthy();
    expect(screen.getByText("affects our base version")).toBeTruthy();
    expect(screen.getByText("undetermined for our base version")).toBeTruthy();
  });

  it("describes the trend in words", async () => {
    renderRoute("/apps/burning", META, monetaTenant);
    const figure = await screen.findByRole("img", { name: /falling behind/ });
    expect(figure.getAttribute("aria-label")).toContain("from 800 on 2026-09-01 to 900 on 2026-09-02");
  });
});

describe("Moneta app detail status explanation", () => {
  it("says why the fork has its status, on what basis, and how old the data is", async () => {
    serve(FULL);
    renderRoute("/apps/burning", META, monetaTenant);
    const why = await screen.findByRole("region", { name: "Why Critical" });
    for (const reason of ["Built on v1.5.0 → v2.0.0, 6 releases behind (a major version behind)", "1 upstream advisory affects v1.5.0, our base", "Checks are failing on our release branch", "Syncing with upstream would conflict on 1 file"]) {
      expect(within(why).getByText(reason)).toBeTruthy();
    }
    expect(within(why).getByText(/judged on upstream releases/)).toBeTruthy();
    expect(within(why).getByText("Data as of daily status 2026-10-12, weekly sync forecast 2026-10-10.")).toBeTruthy();
  });

  it("explains an in-sync fork too", async () => {
    const inSync = { ...DRIFT, status: "in-sync", status_basis: "commits", release_gap: null, behind_by: 0, advisories: null, ci: null };
    serve({ ...FULL, "drift.json": { metadata, records: [inSync] }, "conflicts.json": undefined });
    renderRoute("/apps/burning", META, monetaTenant);
    const why = await screen.findByRole("region", { name: "Why In sync" });
    expect(within(why).getByText("0 commits behind upstream, last synced 20 days ago")).toBeTruthy();
    expect(within(why).getByText(/judged on commits behind the upstream branch/)).toBeTruthy();
  });
});

describe("Moneta app detail failure states", () => {
  const failed = { repo: "burning", error: "boom" };

  it("shows a failed weekly check as not checked, with each view's own date", async () => {
    serve({
      ...FULL,
      "conflicts.json": { metadata: weekly("2026-10-10"), records: [failed] },
      "carried_patches.json": { metadata: weekly("2026-10-09"), records: [failed] },
      "upgrade_risk.json": { metadata: weekly("2026-10-08"), records: [failed] },
    });
    renderRoute("/apps/burning", META, monetaTenant);
    for (const name of ["Sync forecast", "Carried patches", "Upgrade risk"]) {
      const section = await screen.findByRole("region", { name });
      expect(within(section).getByText("Could not be checked in the last run")).toBeTruthy();
    }
    expect(screen.getByText("Data as of daily status 2026-10-12, weekly sync forecast 2026-10-10, weekly carried patches 2026-10-09, weekly upgrade risk 2026-10-08.")).toBeTruthy();
  });

  it("leaves out the promotion fact when there is no promotion data", async () => {
    serve({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, promotion: null }] } });
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 1, name: /burning/ });
    expect(screen.queryByText("Not yet promoted")).toBeNull();
    expect(screen.queryByText("No staging branch")).toBeNull();
  });

  it("shows a fork whose daily collection failed instead of a missing page", async () => {
    serve({ ...FULL, "drift.json": { metadata, records: [failed] } });
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 1, name: "burning" });
    expect(screen.getByText("Could not be checked in the last run")).toBeTruthy();
    expect(screen.getByText("Data as of daily status 2026-10-12.")).toBeTruthy();
  });
});

describe("Moneta app detail maintainers", () => {
  it.each([
    [[], "No pull requests merged in our fork yet"],
    [null, "Not available"],
  ])("explains %j", async (maintainers, text) => {
    serve({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, maintainers }] } });
    renderRoute("/apps/burning", META, monetaTenant);
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe("Moneta app detail with only the required views", () => {
  it("still renders, without the optional sections", async () => {
    serve({ "apps.json": FULL["apps.json"], "drift.json": FULL["drift.json"] });
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 1, name: /burning/ });
    await waitFor(() => expect(screen.getByText("No history yet.")).toBeTruthy());
    expect(screen.queryByRole("heading", { name: "Sync forecast" })).toBeNull();
    expect(within(screen.getByRole("main")).queryByText("Open pull requests")).toBeTruthy();
  });
});

describe("Fleet app detail for a tenant that does not collect every signal", () => {
  it("renders the core facts and leaves out the signals that are absent", async () => {
    const core = Object.fromEntries(
      Object.entries(DRIFT).filter(([key]) => ["repo", "status", "status_basis", "ahead_by", "behind_by", "last_upstream_merge", "days_since_upstream_merge"].includes(key)),
    );
    serve({ "apps.json": FULL["apps.json"], "drift.json": { metadata, records: [core] } });
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 1, name: /burning/ });
    expect(screen.getByText("Our patches")).toBeTruthy();
    expect(screen.queryByText("Upstream advisories")).toBeNull();
  });
});
