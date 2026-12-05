import { PREVIEW_SUFFIX } from "../data/org";
export function shouldNoindex(hostname: string): boolean {
  return hostname.startsWith("next.") || hostname.split(".")[0]?.endsWith(PREVIEW_SUFFIX) === true;
}

export function NoindexMeta({ hostname = window.location.hostname }: { hostname?: string }) {
  return shouldNoindex(hostname) ? <meta name="robots" content="noindex" /> : null;
}
