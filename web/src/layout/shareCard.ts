/** Link-preview tags for a single-tenant build. Crawlers do not run scripts, so these go into index.html at build time. */
export interface ShareCard {
  title: string;
  description: string;
  image: string;
  url: string;
}

interface BrandingForShare {
  name?: unknown;
  tagline?: unknown;
  share?: { image?: unknown; description?: unknown } | null;
}

const SHARE_IMAGE = /^\/brand\/[a-z0-9-]+\/[a-z0-9_-]+\.(png|jpg)$/;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function shareCardFor(branding: BrandingForShare | undefined, origin: string): ShareCard | null {
  const image = text(branding?.share?.image);
  if (!SHARE_IMAGE.test(image)) return null;
  return {
    title: text(branding?.name),
    description: text(branding?.share?.description) || text(branding?.tagline),
    image: `${origin}${image}`,
    url: `${origin}/`,
  };
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function withMeta(html: string, attribute: "property" | "name", key: string, value: string): string {
  const tag = `<meta ${attribute}="${key}" content="${escapeAttribute(value)}" />`;
  const existing = new RegExp(`<meta ${attribute}="${key}" content="[^"]*" />`);
  return existing.test(html) ? html.replace(existing, () => tag) : html.replace("</head>", () => `    ${tag}\n  </head>`);
}

export function applyShareCard(html: string, card: ShareCard | null): string {
  if (!card) return html;
  const tags: [attribute: "property" | "name", key: string, value: string][] = [
    ["property", "og:title", card.title],
    ["property", "og:description", card.description],
    ["property", "og:image", card.image],
    ["property", "og:url", card.url],
    ["name", "twitter:image", card.image],
    ["name", "description", card.description],
  ];
  return tags.reduce((page, [attribute, key, value]) => withMeta(page, attribute, key, value), html);
}
