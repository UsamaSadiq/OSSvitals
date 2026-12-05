export const FALLBACK_ORG = "openedx";

const ROOT_DOMAIN = "ossvitals.org";
const ORG_ALIASES: Record<string, string> = { next: "openedx" };

/** `<org>-preview.ossvitals.org` serves a draft tenant for its maintainers to review before it is public. */
export const PREVIEW_SUFFIX = "-preview";

function previewedOrg(subdomain: string): string | null {
  return subdomain.endsWith(PREVIEW_SUFFIX) ? subdomain.slice(0, -PREVIEW_SUFFIX.length) : null;
}

function subdomainOf(hostname: string): string | null {
  const host = hostname.toLowerCase();
  const suffix = `.${ROOT_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  return label && !label.includes(".") ? label : null;
}

export function resolveOrg(hostname: string, defaultOrg: string = FALLBACK_ORG): string {
  const subdomain = subdomainOf(hostname);
  if (!subdomain) return defaultOrg;
  return ORG_ALIASES[subdomain] ?? previewedOrg(subdomain) ?? subdomain;
}

export function currentOrg(): string {
  return resolveOrg(window.location.hostname, import.meta.env.VITE_DEFAULT_ORG || FALLBACK_ORG);
}

/** The public `data` branch: badges stay off R2, which every sync rewrites in full. */
const BADGE_HOST = "https://raw.githubusercontent.com/UsamaSadiq/OSSvitals/data";

/** Where a tenant lives once public; a README badge must never point at a preview host. */
export function publicSiteOrigin(org: string): string {
  return `https://${org}.${ROOT_DOMAIN}`;
}

export function publicBadgeDataUrl(org: string, repo: string): string {
  return `${BADGE_HOST}/${org}/views/badges/${repo.split("/").map(encodeURIComponent).join("/")}.json`;
}

export function isPreviewHost(hostname: string): boolean {
  const subdomain = subdomainOf(hostname);
  return subdomain !== null && previewedOrg(subdomain) !== null;
}
