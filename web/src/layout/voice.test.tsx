import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { RepoName } from "../components/RepoName";
import { wholeTicks } from "../components/gradeHistoryChart";
import { metaFixture } from "../data/fixtures";
import { VIEW_SCHEMAS } from "../data/schemas";
import { toSiteMeta } from "../data/siteMeta";
import { NotFound } from "../pages/NotFound";
import { listsOverlap, rankedUnion } from "../pages/Overview/Highlights";
import { isAllClear } from "../pages/Overview/TriageCards";
import { passRateChip } from "../pages/RepoDetail/CategoryCards";
import { DEFAULT_SITE_META, SiteMetaProvider, type SiteMeta } from "./siteMeta";

const NECOZ: SiteMeta = {
  ...DEFAULT_SITE_META,
  artwork: { src: "/brand/necoz/come-on.webp", alt: "UFO" },
  repoIcons: { "necoz-oss/is-kit": "/brand/necoz/repos/is-kit.png" },
  voice: { notFoundTitle: "This page got beamed up", notFoundBody: "Gone." },
};

function withMeta(meta: SiteMeta, children: React.ReactNode) {
  return render(
    <MemoryRouter>
      <SiteMetaProvider value={meta}>{children}</SiteMetaProvider>
    </MemoryRouter>,
  );
}

describe("tenant voice", () => {
  it("reads the voice block and drops what it cannot use", () => {
    const meta = metaFixture();
    const parsed = VIEW_SCHEMAS.meta.parse({
      ...meta,
      branding: { ...meta.branding, voice: { all_clear: "Good cats.", invite: { label: "Come on", url: "javascript:alert(1)" }, playful: "yes" } },
    });
    expect(toSiteMeta(parsed).voice).toEqual({ allClear: "Good cats." });
  });

  it("gives a tenant without one the neutral wording", () => {
    expect(toSiteMeta(VIEW_SCHEMAS.meta.parse(metaFixture())).voice).toEqual({});
  });

  it("puts the artwork and the tenant's words on the not-found page", () => {
    const { container } = withMeta(NECOZ, <NotFound />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("This page got beamed up");
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("");
  });

  it("keeps the plain not-found page elsewhere", () => {
    const { container } = withMeta(DEFAULT_SITE_META, <NotFound />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Page not found");
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("small honest fixes", () => {
  it("celebrates a zero only when the data is current", () => {
    expect(isAllClear(0, "fresh")).toBe(true);
    expect(isAllClear(0, "stale")).toBe(false);
    expect(isAllClear(0, "unknown")).toBe(false);
    expect(isAllClear(0, undefined)).toBe(false);
    expect(isAllClear(3, "fresh")).toBe(false);
  });

  it("shows one ranked list when top and bottom share repositories", () => {
    const row = (repo_name: string) => ({ repo_name }) as never;
    expect(listsOverlap([row("a"), row("b")], [row("b"), row("a")])).toBe(true);
    expect(listsOverlap([row("a")], [row("z")])).toBe(false);
    const names = (rows: readonly { repo_name: string }[]) => rows.map((r) => r.repo_name);
    const top = ["r1", "r2", "r3", "r4", "r5"].map(row);
    const bottom = ["r7", "r6", "r5", "r4", "r3"].map(row);
    expect(names(rankedUnion(top, bottom))).toEqual(["r1", "r2", "r3", "r4", "r5", "r6", "r7"]);
  });

  it("ticks a small repository axis at whole numbers only", () => {
    expect(wholeTicks(4)).toEqual({ ticks: [0, 1, 2, 3, 4] });
    expect(wholeTicks(40)).toEqual({});
  });

  it("counts instead of a percentage for a category with one or two checks", () => {
    const card = { name: "CI", pass: 0, fail: 1, na: 0, pass_rate: 0, level: "bad" } as never;
    expect(passRateChip(card).label).toBe("0 of 1 pass");
  });

  it("treats a repo_icons block with no usable entry as none", () => {
    const meta = metaFixture();
    const parsed = VIEW_SCHEMAS.meta.parse({ ...meta, branding: { ...meta.branding, repo_icons: { foo: "/brand/x/bad.gif" } } });
    expect(toSiteMeta(parsed).repoIcons).toBeUndefined();
  });

  it("keeps an icon slot for a repository without one so names line up", () => {
    const { container } = withMeta(NECOZ, <RepoName name="necoz-oss/safe-paste" />);
    expect(container.querySelector(".repo-name__icon--blank")).not.toBeNull();
  });
});
