import { FILTER_PARAMS } from "../filters";
import { appsPath } from "../paths";

export interface AppsLinkState {
  appsSearch: string;
}

export function appsLinkState(search: string): AppsLinkState {
  return { appsSearch: search };
}

function isAppsLinkState(state: unknown): state is AppsLinkState {
  return typeof state === "object" && state !== null && typeof (state as Partial<AppsLinkState>).appsSearch === "string";
}

export function appsBackPath(state: unknown): string {
  if (!isAppsLinkState(state)) return appsPath();
  const params = new URLSearchParams(state.appsSearch);
  const kept = FILTER_PARAMS.flatMap((key) => {
    const value = params.get(key);
    return value ? [[key, value] as const] : [];
  });
  return appsPath(Object.fromEntries(kept));
}
