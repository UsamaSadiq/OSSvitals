import { HEX_COLOUR, THEME_TOKENS, type TenantTheme, type TokenValues } from "./themeTokens";

export { HEX_COLOUR, THEME_TOKENS, type TenantTheme, type ThemeToken, type TokenValues } from "./themeTokens";

export const TENANT_THEME_STORAGE_KEY = "ossvitals-tenant-theme";
const STYLE_ID = "tenant-theme";
const TOKENS: ReadonlySet<string> = new Set(THEME_TOKENS);

function declarations(values: TokenValues | undefined): string {
  return Object.entries(values ?? {})
    .filter(([token, value]) => TOKENS.has(token) && typeof value === "string" && HEX_COLOUR.test(value))
    .map(([token, value]) => `--${token}: ${value};`)
    .join(" ");
}

/** One rule per theme, doubled up on :root so it outranks tokens.css whatever order the sheets load in. */
export function themeCss(theme: TenantTheme | undefined): string {
  return (["dark", "light"] as const)
    .map((name) => [name, declarations(theme?.[name])] as const)
    .filter(([, body]) => body)
    .map(([name, body]) => `:root:root[data-theme="${name}"] { ${body} }`)
    .join("\n");
}

function remember(css: string): void {
  try {
    if (css) window.localStorage.setItem(TENANT_THEME_STORAGE_KEY, css);
    else window.localStorage.removeItem(TENANT_THEME_STORAGE_KEY);
  } catch {
    // Without storage the theme still applies; the next visit only paints the shared colours first.
  }
}

/** Applies the tenant's colours and remembers them, so public/theme-init.js paints them before the app loads. */
export function applyTenantTheme(theme: TenantTheme | undefined, doc: Document = document): void {
  const css = themeCss(theme);
  const existing = doc.getElementById(STYLE_ID);
  if (!css) existing?.remove();
  else {
    const style = existing ?? doc.head.appendChild(Object.assign(doc.createElement("style"), { id: STYLE_ID }));
    style.textContent = css;
  }
  remember(css);
}
