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
