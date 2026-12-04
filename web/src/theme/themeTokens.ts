/** The colour tokens a tenant may override; sizes, fonts, shadows and the grade colours stay shared. */
export const THEME_TOKENS = [
  "primary",
  "primary-dark",
  "accent",
  "success",
  "warn",
  "fail",
  "text",
  "muted",
  "page",
  "surface",
  "surface-alt",
  "border",
  "border-strong",
  "table-head-bg",
  "table-head-text",
  "chart-bar",
  "on-primary",
  "sidebar-from",
  "sidebar-to",
  "sidebar-input-bg",
  "code-text",
  "delta-text",
  "cat-1",
  "cat-2",
  "cat-3",
  "cat-4",
  "cat-5",
  "cat-6",
  "cat-7",
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];
export type TokenValues = Partial<Record<ThemeToken, string>>;
export const THEME_NAMES = ["dark", "light"] as const;
export type TenantTheme = Partial<Record<(typeof THEME_NAMES)[number], TokenValues>>;

export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

/** Fonts bundled with the site that a tenant may pick; tokens.css names each one's stack as --font-<name>. */
export const TENANT_FONTS = ["source-sans-3"] as const;
export type TenantFont = (typeof TENANT_FONTS)[number];

export const REPO_SHORT_NAME = /^[A-Za-z0-9._-]+$/;
export const BRAND_IMAGE_PATH = /^\/brand\/[a-z0-9-]+\/([a-z0-9-]+\/)?[a-z0-9_-]+\.(png|svg|webp)$/;
