import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { metaFixture } from "../data/fixtures";
import { VIEW_SCHEMAS } from "../data/schemas";
import { setFavicon } from "./favicon";
import { applyTenantTheme, TENANT_THEME_STORAGE_KEY, themeCss } from "./tenantTheme";

const BOOT_SCRIPT = readFileSync(resolve(__dirname, "../../public/theme-init.js"), "utf8");

function runBootScript() {
  new Function(BOOT_SCRIPT)();
}

afterEach(() => {
  document.getElementById("tenant-theme")?.remove();
  window.localStorage.clear();
});

describe("tenant theme", () => {
  it("writes one rule per theme from allowed tokens and hex colours only", () => {
    const css = themeCss({
      theme: { dark: { page: "#171917", primary: "#7caa4a" }, light: { primary: "#4c5b35" } },
    });
    expect(css).toBe(
      ':root:root[data-theme="dark"] { --page: #171917; --primary: #7caa4a; }\n:root:root[data-theme="light"] { --primary: #4c5b35; }',
    );
  });

  it("drops unknown tokens and anything that is not a six-digit hex colour", () => {
    const hostile = { dark: { page: "red; } body { display: none", "font-sans": "#000000", primary: "#7caa4a" } } as never;
    expect(themeCss({ theme: hostile })).toBe(':root:root[data-theme="dark"] { --primary: #7caa4a; }');
    expect(themeCss()).toBe("");
  });

  it("applies the theme as a style element and remembers it", () => {
    applyTenantTheme({ theme: { dark: { page: "#171917" } } });
    expect(document.getElementById("tenant-theme")?.textContent).toContain("--page: #171917;");
    expect(window.localStorage.getItem(TENANT_THEME_STORAGE_KEY)).toContain("#171917");
  });

  it("removes the style and the remembered colours for a tenant without a theme", () => {
    applyTenantTheme({ theme: { dark: { page: "#171917" } } });
    applyTenantTheme({});
    expect(document.getElementById("tenant-theme")).toBeNull();
    expect(window.localStorage.getItem(TENANT_THEME_STORAGE_KEY)).toBeNull();
  });

  it("is painted by the boot script before the app loads, as the app saved it", () => {
    applyTenantTheme({ theme: { dark: { page: "#171917", "cat-2": "#d8f860" }, light: { page: "#f3f5ee" } }, font: "source-sans-3" });
    const saved = document.getElementById("tenant-theme")?.textContent;
    document.getElementById("tenant-theme")?.remove();
    runBootScript();
    expect(document.getElementById("tenant-theme")?.textContent).toBe(saved);
  });

  it("sets the font through its named stack and ignores fonts the site does not bundle", () => {
    expect(themeCss({ font: "source-sans-3" })).toBe(":root:root:root { --font-sans: var(--font-source-sans-3); }");
    expect(themeCss({ font: "comic-sans" as never })).toBe("");
  });

  it("does not paint anything else found in storage", () => {
    window.localStorage.setItem(TENANT_THEME_STORAGE_KEY, 'body { background: url("https://example.com/x") }');
    runBootScript();
    expect(document.getElementById("tenant-theme")).toBeNull();
  });
});

describe("tenant theme in meta.json", () => {
  function withTheme(theme: unknown) {
    const meta = metaFixture();
    return VIEW_SCHEMAS.meta.safeParse({ ...meta, branding: { ...meta.branding, theme } });
  }

  it("drops entries the app cannot use instead of failing the meta view", () => {
    const parsed = withTheme({ dark: { page: "#171917", focus: "#000000", text: "#fff" } });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.branding.theme).toEqual({ dark: { page: "#171917" } });
  });

  it("keeps a valid mode when the other one is malformed", () => {
    const parsed = withTheme({ dark: { page: "#171917" }, light: "green" });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.branding.theme).toEqual({ dark: { page: "#171917" } });
  });

  it("ignores a theme that is not an object at all", () => {
    const parsed = withTheme("green");
    expect(parsed.success).toBe(true);
    expect(parsed.data?.branding.theme).toBeUndefined();
  });
});

describe("brand images and font in meta.json", () => {
  function withBranding(extra: Record<string, unknown>) {
    const meta = metaFixture();
    return VIEW_SCHEMAS.meta.parse({ ...meta, branding: { ...meta.branding, ...extra } }).branding;
  }

  it("keeps images the site serves itself and a bundled font", () => {
    const branding = withBranding({ logo: { src: "/brand/necoz/icon.png", alt: "cat" }, font: "source-sans-3" });
    expect(branding.logo).toEqual({ src: "/brand/necoz/icon.png", alt: "cat" });
    expect(branding.font).toBe("source-sans-3");
  });

  it("keeps repo icons the site serves and drops the rest", () => {
    const branding = withBranding({
      repo_icons: { "is-kit": "/brand/necoz/repos/is-kit.png", evil: "https://example.com/x.png", "a/b": "/brand/necoz/x.png" },
    });
    expect(branding.repo_icons).toEqual({ "is-kit": "/brand/necoz/repos/is-kit.png" });
  });

  it("drops images from anywhere else and fonts the site does not bundle", () => {
    const branding = withBranding({
      logo: { src: "https://example.com/x.png", alt: "x" },
      artwork: { src: "/brand/../../x.png", alt: "x" },
      font: "comic-sans",
    });
    expect(branding.logo).toBeUndefined();
    expect(branding.artwork).toBeUndefined();
    expect(branding.font).toBeUndefined();
  });
});

describe("setFavicon", () => {
  it("points the tab icon at the tenant's image", () => {
    setFavicon("/brand/necoz/icon.png");
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    expect(link?.getAttribute("href")).toBe("/brand/necoz/icon.png");
    expect(link?.type).toBe("image/png");
  });
});
