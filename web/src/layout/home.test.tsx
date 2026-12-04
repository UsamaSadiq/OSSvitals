import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NAV_SECTIONS, visibleSections } from "../pages/catalog";
import { OPENEDX_SITE_META, renderRoute } from "../test/renderRoute";
import { HOME_STORAGE_KEY, rememberedHome, rememberHome } from "../data/rememberedHome";
import type { SiteMeta } from "./siteMeta";

const ACTIVITY_HOME: SiteMeta = {
  ...OPENEDX_SITE_META,
  shortName: "Necoz",
  home: "/activity",
  pages: ["/", "/repos", "/activity", "/glossary"],
  logo: { src: "/brand/necoz/icon.png", alt: "The Necoz cat" },
};

function navLinks(): HTMLAnchorElement[] {
  return within(screen.getByRole("navigation", { name: "Pages" })).getAllByRole("link") as HTMLAnchorElement[];
}

describe("a tenant that opens on another page", () => {
  it("lists that page's section first and the Overview at its alias", () => {
    const sections = visibleSections(NAV_SECTIONS, { maintainerViews: false, manifest: ACTIVITY_HOME.pages, home: "/activity" });
    expect(sections.map((section) => section.title)).toEqual(["Community", "Health", "Reference"]);
    expect(sections[1]?.pages[0]).toEqual({ path: "/overview", title: "Overview" });
  });

  it("leaves the nav alone for a tenant that opens on the Overview", () => {
    const sections = visibleSections(NAV_SECTIONS, { maintainerViews: false, home: "/" });
    expect(sections[0]?.title).toBe("Health");
    expect(sections[0]?.pages[0]?.path).toBe("/");
  });

  it("sends / to the home page and serves the Overview at /overview", async () => {
    const { router } = renderRoute("/", ACTIVITY_HOME);
    await waitFor(() => expect(router.state.location.pathname).toBe("/activity"));
    expect(navLinks().map((link) => link.getAttribute("href"))).toEqual(["/activity", "/overview", "/repos", "/glossary"]);
  });

  it("shows the Overview at its alias", async () => {
    renderRoute("/overview", ACTIVITY_HOME);
    expect(await screen.findByRole("heading", { level: 1 })).not.toHaveTextContent("Activity");
  });

  it("draws nothing at / until meta says where home is", () => {
    const { router } = renderRoute("/", { ...OPENEDX_SITE_META, home: undefined, homeConfirmed: false });
    expect(router.state.location.pathname).toBe("/");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("does not follow a remembered home until meta.json confirms it", () => {
    const { router } = renderRoute("/", { ...ACTIVITY_HOME, homeConfirmed: false });
    expect(router.state.location.pathname).toBe("/");
    expect(navLinks()[0]?.getAttribute("href")).toBe("/activity");
  });

  it("sends /overview back to / for a tenant whose home is the Overview", async () => {
    const { router } = renderRoute("/overview");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("shows the tenant's icon after its name in the header", () => {
    renderRoute("/repos", ACTIVITY_HOME);
    const wordmark = screen.getByRole("link", { name: "Necoz" });
    expect(wordmark.querySelector("img")?.getAttribute("src")).toBe("/brand/necoz/icon.png");
  });
});

describe("remembered home", () => {
  it("returns only a page path the app wrote", () => {
    window.localStorage.setItem(HOME_STORAGE_KEY, "/activity");
    expect(rememberedHome()).toBe("/activity");
    window.localStorage.setItem(HOME_STORAGE_KEY, "https://example.com");
    expect(rememberedHome()).toBeUndefined();
    window.localStorage.clear();
  });

  it("round-trips what rememberHome stored", () => {
    rememberHome("/activity");
    expect(rememberedHome()).toBe("/activity");
    window.localStorage.clear();
  });
});
