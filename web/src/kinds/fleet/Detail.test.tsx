import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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

const HISTORY = [
  { date: "2026-09-01", repo: "burning", status: "stale", behind_by: 800, ahead_by: 3, advisories_since_release: 2 },
  { date: "2026-09-02", repo: "burning", status: "critical", behind_by: 900, ahead_by: 3, advisories_since_release: 2 },
];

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

function region(name: string | RegExp): HTMLElement {
  return screen.getByRole("region", { name });
}

function tile(name: string): HTMLElement {
  return screen.getByRole("group", { name });
}

function factsOf(label: string): HTMLElement {
  return screen.getByRole("group", { name: label });
}

function factValue(table: HTMLElement, term: string): HTMLElement {
  return within(table).getByText(term, { selector: "dt" }).nextElementSibling as HTMLElement;
}

async function openBurning(files: Record<string, unknown> = FULL) {
  serve(files);
  const rendered = renderRoute("/apps/burning", META, monetaTenant);
  await screen.findByRole("heading", { level: 1, name: "burning" });
  return rendered;
}

describe("Moneta app screen section links", () => {
  it("scrolls to the section a link names once the page has loaded", async () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    try {
      serve(FULL);
      renderRoute("/apps/burning#security", META, monetaTenant);
      await screen.findByRole("heading", { level: 1, name: "burning" });
      expect(scrolled).toEqual(["security"]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe("Moneta app screen header", () => {
  it("shows the status, licence and the actions for this fork", async () => {
    await openBurning();
    const header = screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement;
    expect(within(header).getByText("Critical")).toBeTruthy();
    expect(within(header).getByText("AGPL-3.0")).toBeTruthy();
    expect(within(header).queryByText("Web app")).toBeNull();
    const links = screen.getByRole("list", { name: "Links" });
    expect(within(links).getByRole("link", { name: "Our repository" }).getAttribute("href")).toBe("https://github.com/Org/burning");
    expect(within(links).getByRole("link", { name: "Compare our branch with upstream" }).getAttribute("href")).toBe("https://github.com/Org/burning/compare/up:main...foss-main");
    expect(within(links).getByRole("link", { name: "Sync runbook" }).getAttribute("href")).toBe("https://example.org/runbook");
    expect(within(links).getByRole("link", { name: "Upstream sync PR #4" }).getAttribute("href")).toBe("https://x/4");
  });

  it("links to each section on the page, in order", async () => {
    await openBurning();
    const nav = screen.getByRole("navigation", { name: "On this page" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Where we are", "#where"],
      ["Security", "#security"],
      ["Next sync", "#next-sync"],
      ["Our fork and upstream", "#fork-upstream"],
      ["About", "#about"],
    ]);
    expect(document.getElementById("security")?.tagName).toBe("SECTION");
  });

  it("shows the platform when the fleet has more than one", async () => {
    const desktop = { ...APP, platform: "desktop" };
    const other = { ...APP, repo: "other", platform: "web" };
    await openBurning({ ...FULL, "apps.json": { metadata, records: [desktop, other] }, "drift.json": { metadata, records: [DRIFT, { ...DRIFT, repo: "other" }] } });
    expect(screen.getByText("Desktop app")).toBeTruthy();
    expect(screen.getByText(/the build people download for that version, not what any particular user has installed/)).toBeTruthy();
  });

  it("describes a web app's release as published source", async () => {
    await openBurning();
    expect(screen.getByText(/the source published for that version, not what any particular server is running/)).toBeTruthy();
  });

  it("goes back to the apps page with the filters the reader came from", async () => {
    serve(FULL);
    renderRoute("/apps?status=critical", META, monetaTenant);
    const card = await screen.findByRole("article", { name: "burning" });
    fireEvent.click(within(card).getByRole("link", { name: "burning" }));
    const back = await screen.findByRole("link", { name: "← All apps" });
    expect(back.getAttribute("href")).toBe("/apps?status=critical");
  });
});

describe("Moneta app screen headline numbers", () => {
  it("leads with releases behind, advisories that apply, the last sync, our patches and the next sync", async () => {
    await openBurning();
    expect(within(tile("Releases behind")).getByText("6")).toBeTruthy();
    expect(within(tile("Advisories that apply")).getByText("1")).toBeTruthy();
    expect(within(tile("Last upstream sync")).getByText("20 days ago")).toBeTruthy();
    expect(within(tile("Our patches")).getByText("3")).toBeTruthy();
    expect(within(tile("Next sync")).getByText("1 file conflict")).toBeTruthy();
  });

  it("falls back to commits behind and leaves out tiles whose data is absent", async () => {
    const core = { ...DRIFT, release_gap: null, status_basis: "commits", advisories: undefined };
    await openBurning({ "apps.json": FULL["apps.json"], "drift.json": { metadata, records: [core] } });
    expect(within(tile("Commits behind")).getByText("900")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Advisories that apply" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Next sync" })).toBeNull();
  });
});

describe("Moneta app screen, where we are", () => {
  it("draws the version track from our base to upstream's latest, with the commit counts", async () => {
    await openBurning();
    const where = region("Where we are");
    const track = within(where).getByRole("list", { name: "Version track" });
    expect(within(track).getByText("v1.5.0")).toBeTruthy();
    expect(within(track).getByText("6 releases behind, a major version behind")).toBeTruthy();
    expect(within(track).getByText("v2.0.0")).toBeTruthy();
    expect(within(where).getByText("The oldest upstream release we lack came out 40 days ago.")).toBeTruthy();
    const counts = within(where).getByRole("list", { name: "Commit counts" });
    for (const text of ["900 commits behind upstream main", "700 commits behind v2.0.0", "3 commits of our own", "Last synced 2026-09-01"]) {
      expect(within(counts).getByText(text)).toBeTruthy();
    }
  });

  it("describes the drift chart in words, with the status changes", async () => {
    await openBurning();
    expect(
      within(region("Where we are")).getByText(
        "Commits behind upstream from 800 on 2026-09-01 to 900 on 2026-09-02: falling behind. Status changed to Critical on 2026-09-02.",
      ),
    ).toBeTruthy();
    const legend = within(region("Where we are")).getByRole("list", { name: "Status change markers" });
    expect(within(legend).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Changed to Critical"]);
  });

  it("says when there is no upstream release in our history", async () => {
    await openBurning({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, release_gap: null, status_basis: "commits" }] } });
    expect(within(region("Built on upstream")).getByText("No upstream release found in our history")).toBeTruthy();
  });
});

describe("Moneta app screen security", () => {
  it("counts the advisories and lists those that apply to our base first", async () => {
    await openBurning();
    const security = region("Security");
    const counts = within(security).getByRole("group", { name: "Advisory counts" });
    expect(factValue(counts, "Affecting v1.5.0, our base").textContent).toBe("1");
    expect(factValue(counts, "Undetermined for our base").textContent).toBe("1");
    expect(factValue(counts, "After our latest release").textContent).toBe("2, 1 severe");
    expect(factValue(counts, "Published in total").textContent).toBe("4");
    const table = within(security).getByRole("table", { name: "Upstream advisories" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["ID", "Severity", "Published", "Applies to base", "After our release", "Summary"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0] as HTMLElement).getByRole("link", { name: "GHSA-1" }).getAttribute("href")).toBe("https://x/GHSA-1");
    expect(within(rows[0] as HTMLElement).getByText("Applies")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("Undetermined")).toBeTruthy();
    expect(within(security).getByText("Showing 2 of 4, those that apply to our base release first.")).toBeTruthy();
  });

  it("captions the advisory list only when it is cut short", async () => {
    const none = { ...DRIFT.advisories, published: 0, since_fork_release: 0, severe_since_fork_release: 0, affecting_fork_release: 0, undetermined_fork_release: 0, items: [] };
    await openBurning({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, advisories: none }] } });
    const security = region("Security");
    expect(within(security).getByText("No upstream advisories published on GitHub.")).toBeTruthy();
    expect(within(security).queryByText(/^Showing /)).toBeNull();
  });

  it("calls an older newest-first list newest first and an absent list unavailable", async () => {
    const reversed = { ...DRIFT.advisories, items: [...(DRIFT.advisories.items ?? [])].reverse() };
    await openBurning({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, advisories: reversed }] } });
    expect(within(region("Security")).getByText("Showing 2 of 4, newest first.")).toBeTruthy();
  });

  it("does not claim nothing was published when only the list is missing", async () => {
    const { items: _items, ...withoutItems } = DRIFT.advisories;
    await openBurning({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, advisories: withoutItems }] } });
    expect(within(region("Security")).getByText("The advisory list is not available in this run.")).toBeTruthy();
  });

  it("shows what is known exploited and how it was checked", async () => {
    await openBurning();
    const exploited = region("Known exploited");
    expect(within(exploited).getByText("None in CISA's catalog")).toBeTruthy();
    expect(within(exploited).getByText(/3 advisories affecting the upstream release we are built on, 1 without a CVE id/)).toBeTruthy();
  });
});

describe("Moneta app screen next sync", () => {
  it("forecasts the sync against upstream's head and latest release", async () => {
    await openBurning();
    const forecast = region("Sync forecast");
    const table = within(forecast).getByRole("table");
    expect(within(table).getByRole("row", { name: "Upstream latest commit 1 file would conflict" })).toBeTruthy();
    expect(within(table).getByRole("row", { name: "Upstream v2.0.0 no conflicts expected" })).toBeTruthy();
    expect(within(forecast).getByText("Files that would conflict with upstream's latest commit (1)")).toBeTruthy();
    expect(within(forecast).getByText("server/auth.py")).toBeTruthy();
    expect((within(forecast).getByText("server/auth.py").closest("details") as HTMLDetailsElement).open).toBe(false);
  });

  it("splits our patches into carried and already upstream, with the commit lists collapsed", async () => {
    const patch = (sha: string, subject: string) => ({ sha, subject, date: "2026-10-01T00:00:00Z" });
    const carried = { repo: "burning", compared: true, commits: 3, carried: 2, already_upstream: 1, carried_items: [patch("a1", "Patch sign-in"), patch("a2", "Brand")], already_upstream_items: [patch("b1", "Fix typo")] };
    await openBurning({ ...FULL, "carried_patches.json": { metadata: weekly("2026-10-09"), records: [carried] } });
    const section = await screen.findByRole("region", { name: "Carried patches" });
    expect(within(section).getByRole("img", { name: "2 carried, 1 already in upstream" })).toBeTruthy();
    for (const label of ["Carried", "Already in upstream"]) expect(within(section).getByText(label, { selector: "li" })).toBeTruthy();
    for (const subject of ["Patch sign-in", "Fix typo"]) {
      expect((within(section).getByRole("link", { name: subject }).closest("details") as HTMLDetailsElement).open).toBe(false);
    }
  });
});

describe("Moneta app screen, our fork and upstream", () => {
  it("lists our fork's releases, checks, pull requests and maintainers", async () => {
    await openBurning();
    const ours = factsOf("Our fork");
    expect(within(factValue(ours, "Our latest release")).getByRole("link", { name: "v1.0.0 (2026-09-10)" }).getAttribute("href")).toBe("https://github.com/Org/burning/tree/v1.0.0");
    expect(factValue(ours, "Release candidate pending").textContent).toBe("v1.1.0-rc.1");
    expect(factValue(ours, "Not yet promoted").textContent).toBe("5 commits on staging not yet released");
    expect(factValue(ours, "Checks on our release branch").textContent).toBe("Failing");
    expect(within(factValue(ours, "Open pull requests")).getByRole("link", { name: "upstream sync open (#4)" })).toBeTruthy();
    expect(within(factValue(ours, "Maintainers")).getByText("alice (12), bob (3)", { exact: false })).toBeTruthy();
  });

  it("lists upstream's release, activity, health and licence", async () => {
    await openBurning();
    const upstream = factsOf("Upstream");
    expect(within(factValue(upstream, "Upstream latest release")).getByRole("link", { name: "v2.0.0" }).getAttribute("href")).toBe("https://github.com/up/burning/releases");
    expect(within(factValue(upstream, "Upstream releases since our last sync")).getByText("Upstream's newest is 19 days newer than ours.")).toBeTruthy();
    expect(factValue(upstream, "Upstream activity").textContent).toBe("Last push 2026-10-01");
    const health = factValue(upstream, "Upstream health");
    for (const stat of ["20 people committed", "2 made half the commits", "6 releases last year"]) {
      expect(within(health).getByText((_, element) => element?.tagName === "LI" && element.textContent === stat)).toBeTruthy();
    }
    expect(within(factValue(upstream, "Upstream licence")).getByRole("link", { name: "LICENSE on main" })).toBeTruthy();
  });

  it("leaves out the promotion fact when there is no promotion data", async () => {
    await openBurning({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, promotion: null }] } });
    expect(screen.queryByText("Not yet promoted")).toBeNull();
    expect(screen.queryByText("No staging branch")).toBeNull();
  });

  it("says when no pull request has been merged into our fork yet", async () => {
    await openBurning({ ...FULL, "drift.json": { metadata, records: [{ ...DRIFT, maintainers: [] }] } });
    expect(within(factValue(factsOf("Our fork"), "Maintainers")).getByText("No pull requests merged in our fork yet", { exact: false })).toBeTruthy();
  });
});

describe("Moneta app screen about", () => {
  it("shows the licence, our changes and integrations, with the README badge collapsed", async () => {
    await openBurning();
    const about = factsOf("About this app");
    expect(factValue(about, "Licence").textContent).toBe("AGPL-3.0Enterprise files are commercial");
    expect(factValue(about, "Our changes in brief").textContent).toBe("Patched sign-in.");
    expect(within(factValue(about, "MCP server")).getByRole("link", { name: "burning-mcp" }).getAttribute("href")).toBe("https://github.com/Org/burning-mcp");
    expect(factValue(about, "Single sign-on").textContent).toBe("Working");
    expect(factValue(about, "End-to-end tests").textContent).toBe("88 requirements");
    const badge = screen.getByText("README badge").closest("details") as HTMLDetailsElement;
    expect(badge.open).toBe(false);
    expect(within(badge).getByText(/img\.shields\.io\/endpoint/)).toBeTruthy();
    expect(screen.queryByText("Upstream project")).toBeNull();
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

describe("Moneta app screen failure states", () => {
  const failed = { repo: "burning", error: "boom" };

  it("shows a failed weekly check as not checked, with each view's own date", async () => {
    await openBurning({
      ...FULL,
      "conflicts.json": { metadata: weekly("2026-10-10"), records: [failed] },
      "carried_patches.json": { metadata: weekly("2026-10-09"), records: [failed] },
      "upgrade_risk.json": { metadata: weekly("2026-10-08"), records: [failed] },
    });
    for (const name of ["Sync forecast", "Carried patches", "Upgrade risk"]) {
      expect(within(await screen.findByRole("region", { name })).getByText("Could not be checked in the last run")).toBeTruthy();
    }
    expect(within(tile("Next sync")).getByText("Could not be checked in the last run")).toBeTruthy();
    expect(screen.getByText("Data as of daily status 2026-10-12, weekly sync forecast 2026-10-10, weekly carried patches 2026-10-09, weekly upgrade risk 2026-10-08.")).toBeTruthy();
  });

  it("shows a daily signal whose collection failed as not checked rather than clean", async () => {
    const broken = { ...DRIFT, advisories: null, exploitability: null, ci: null, upstream_activity: null };
    await openBurning({ ...FULL, "drift.json": { metadata, records: [broken] } });
    expect(within(region("Upstream advisories")).getByText("Could not be checked in the last run")).toBeTruthy();
    expect(within(region("Known exploited")).getByText("Could not be checked in the last run")).toBeTruthy();
    expect(factValue(factsOf("Our fork"), "Checks on our release branch").textContent).toBe("Could not be checked in the last run");
    expect(factValue(factsOf("Upstream"), "Upstream activity").textContent).toBe("Could not be checked in the last run");
    expect(within(tile("Advisories that apply")).getByText("Could not be checked in the last run")).toBeTruthy();
  });

  it("shows a fork whose daily collection failed instead of a missing page", async () => {
    serve({ ...FULL, "drift.json": { metadata, records: [failed] } });
    renderRoute("/apps/burning", META, monetaTenant);
    await screen.findByRole("heading", { level: 1, name: "burning" });
    expect(screen.getByText("Could not be checked in the last run")).toBeTruthy();
    expect(screen.getByText("Data as of daily status 2026-10-12.")).toBeTruthy();
  });
});

describe("Moneta app screen with only the required views", () => {
  it("still renders, without the weekly sections", async () => {
    await openBurning({ "apps.json": FULL["apps.json"], "drift.json": FULL["drift.json"] });
    await waitFor(() => expect(screen.getByText("No history yet.")).toBeTruthy());
    expect(screen.queryByRole("region", { name: "Next sync" })).toBeNull();
    expect(within(screen.getByRole("navigation", { name: "On this page" })).queryByRole("link", { name: "Next sync" })).toBeNull();
    expect(within(factsOf("Our fork")).getByText("Open pull requests")).toBeTruthy();
  });
});

describe("Fleet app screen for a tenant that does not collect every signal", () => {
  it("renders the core numbers and leaves out the signals that are absent", async () => {
    const core = Object.fromEntries(
      Object.entries(DRIFT).filter(([key]) => ["repo", "status", "status_basis", "ahead_by", "behind_by", "last_upstream_merge", "days_since_upstream_merge"].includes(key)),
    );
    await openBurning({ "apps.json": FULL["apps.json"], "drift.json": { metadata, records: [core] } });
    expect(within(tile("Our patches")).getByText("3")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Security" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Our fork and upstream" })).toBeNull();
    expect(screen.queryByText("Upstream advisories")).toBeNull();
    expect(screen.queryByText("Built on upstream")).toBeNull();
  });
});
