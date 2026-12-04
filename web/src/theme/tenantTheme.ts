import { HEX_COLOUR, TENANT_FONTS, THEME_TOKENS, type TenantFont, type TenantTheme, type TokenValues } from "./themeTokens";

export { HEX_COLOUR, THEME_TOKENS, type TenantTheme, type ThemeToken, type TokenValues } from "./themeTokens";

export interface TenantLook {
  theme?: TenantTheme;
  font?: TenantFont;
}

export const TENANT_THEME_STORAGE_KEY = "ossvitals-tenant-theme";
const STYLE_ID = "tenant-theme";
const TOKENS: ReadonlySet<string> = new Set(THEME_TOKENS);

function declarations(values: TokenValues | undefined): string {
  return Object.entries(values ?? {})
    .filter(([token, value]) => TOKENS.has(token) && typeof value === "string" && HEX_COLOUR.test(value))
    .map(([token, value]) => `--${token}: ${value};`)
    .join(" ");
}

const FONTS: ReadonlySet<string> = new Set(TENANT_FONTS);

function fontRule(font: string | undefined): string[] {
  return font && FONTS.has(font) ? [`:root:root:root { --font-sans: var(--font-${font}); }`] : [];
}

/** Each rule outranks tokens.css, whose theme blocks are (0,2,0), whatever order the sheets load in. */
export function themeCss({ theme, font }: TenantLook = {}): string {
  const colours = (["dark", "light"] as const)
    .map((name) => [name, declarations(theme?.[name])] as const)
    .filter(([, body]) => body)
    .map(([name, body]) => `:root:root[data-theme="${name}"] { ${body} }`);
  return [...colours, ...fontRule(font)].join("\n");
}

function remember(css: string): void {
  try {
    if (css) window.localStorage.setItem(TENANT_THEME_STORAGE_KEY, css);
    else window.localStorage.removeItem(TENANT_THEME_STORAGE_KEY);
  } catch {
    // Without storage the theme still applies; the next visit only paints the shared colours first.
  }
}

/** Applies the tenant's colours and font and remembers them, so public/theme-init.js paints them before the app loads. */
export function applyTenantTheme(look: TenantLook, doc: Document = document): void {
  const css = themeCss(look);
  const existing = doc.getElementById(STYLE_ID);
  if (!css) existing?.remove();
  else {
    const style = existing ?? doc.head.appendChild(Object.assign(doc.createElement("style"), { id: STYLE_ID }));
    style.textContent = css;
  }
  remember(css);
}
