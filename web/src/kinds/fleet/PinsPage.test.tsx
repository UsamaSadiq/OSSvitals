import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENEDX_SITE_META, renderRoute } from "../../test/renderRoute";
import { fleetTenant } from "./index";
import { compareUrl, releaseUrl, repoFullName } from "./paths";
import { distanceText } from "./PinsPage";
import type { PinRecord } from "./schemas";
import { clearFleetViews } from "./useFleetViews";

const tenant = fleetTenant("acme");
const META = { ...OPENEDX_SITE_META, name: "Acme", tagline: "Pins", freshness: undefined };
const metadata = { schema_version: 1, org: "acme", generated_at: "2026-11-01T00:00:00Z" };

function pin(overrides: Partial<PinRecord>): PinRecord {
  return {
    repo: "edx-platform",
    full_name: "acme-org/edx-platform",
    class: "fork",
    pin: "acme-21.0.1",
    pin_kind: "tag",
    pin_note: null,
    latest_release: "acme-21.0.3",
    releases_behind: 2,
    commits_behind: 40,
    status: "behind",
    ...overrides,
  };
}

const PINS = [
  pin({}),
  pin({ repo: "tutor", full_name: "overhangio/tutor", class: "dependency", group: "Tutor plugin", pin: "v21.0.0", latest_release: "v21.0.0", releases_behind: 0, commits_behind: 0, status: "current" }),
  { repo: "broken", error: "not found" },
];

let files: Record<string, unknown>;

beforeEach(() => {
  clearFleetViews();
  files = {
    "apps.json": {
      metadata,
      records: [{ repo: "tutor", full_name: "overhangio/tutor", class: "dependency", archived: true, url: "https://github.com/overhangio/tutor", description: null, licence: null, upstream: null, upstream_url: null, upstream_branch: null, production_branch: null, purpose: null, what_we_changed: null, pushed_at: "2026-10-01T00:00:00Z", latest_tag: "v21.0.0" }],
    },
    "drift.json": { metadata, records: [] },
    "pins.json": { metadata, records: PINS },
    "meta.json": { kind: "fleet", pages: ["/", "/apps", "/attention", "/pins", "/signals"] },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const body = files[url.split("/").pop() ?? ""];
      return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { "Content-Type": "application/json" } });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("Pins page", () => {
  it("lists each pin with how far it is behind, links forks to their page and third-party repos to GitHub", async () => {
    renderRoute("/pins", META, tenant);
    const fork = (await screen.findByRole("link", { name: "edx-platform" })).closest("tr") as HTMLElement;
    expect(within(fork).getByText("2 releases behind acme-21.0.3")).toBeTruthy();
    expect(within(fork).getByText("Behind")).toBeTruthy();
    expect(screen.getByRole("link", { name: "edx-platform" }).getAttribute("href")).toBe("/apps/edx-platform");
    const dependency = screen.getByRole("link", { name: "overhangio/tutor" });
    expect(dependency.getAttribute("href")).toBe("https://github.com/overhangio/tutor");
    const dependencyRow = within(dependency.closest("tr") as HTMLElement);
    expect(dependencyRow.getByText("Third-party")).toBeTruthy();
    expect(dependencyRow.getByText("Tutor plugin")).toBeTruthy();
    expect(dependencyRow.getByText("Archived on GitHub")).toBeTruthy();
    expect(screen.getByText(/broken/)).toBeTruthy();
  });

  it("never requests pins.json for a tenant whose pages do not list Pins", async () => {
    files["meta.json"] = { kind: "fleet", pages: ["/", "/apps"] };
    renderRoute("/pins", META, tenant);
    expect(await screen.findByText("No app has a production pin yet.")).toBeTruthy();
    const requested = vi.mocked(fetch).mock.calls.map(([url]) => String(url).split("/").pop());
    expect(requested).not.toContain("pins.json");
  });

  it("says so when the tenant pins nothing", async () => {
    delete files["pins.json"];
    renderRoute("/pins", META, tenant);
    expect(await screen.findByText("No app has a production pin yet.")).toBeTruthy();
  });
});

describe("distanceText", () => {
  it("counts releases first, then commits", () => {
    expect(distanceText(pin({ releases_behind: 1 }))).toBe("1 release behind acme-21.0.3");
    expect(distanceText(pin({ pin_kind: "branch", releases_behind: null, commits_behind: 3 }))).toBe("3 commits behind acme-21.0.3");
    expect(distanceText(pin({ releases_behind: 0, commits_behind: 0 }))).toBe("At acme-21.0.3");
    expect(distanceText(pin({ latest_release: null, releases_behind: null, commits_behind: null }))).toBe("No release found");
  });
});

describe("repo links", () => {
  it("use the app's own owner when it has one", () => {
    expect(repoFullName({ repo: "journal_xblock", full_name: "acme-partner/journal_xblock" }, "acme-org")).toBe("acme-partner/journal_xblock");
    expect(repoFullName({ repo: "x" }, "acme-org")).toBe("acme-org/x");
    expect(repoFullName({ repo: "x" }, undefined)).toBeUndefined();
    expect(compareUrl("acme-partner/a", "up/a", "main", "develop-ulmo")).toBe("https://github.com/acme-partner/a/compare/up:main...develop-ulmo");
    expect(releaseUrl("acme-org/a", "acme-21.0.1")).toBe("https://github.com/acme-org/a/tree/acme-21.0.1");
  });
});
