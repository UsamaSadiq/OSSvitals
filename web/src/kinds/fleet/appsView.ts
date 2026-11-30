export const VIEW_PARAM = "view";

export const APPS_VIEWS = ["cards", "table"] as const;
export type AppsView = (typeof APPS_VIEWS)[number];

function isAppsView(value: string | null): value is AppsView {
  return APPS_VIEWS.some((view) => view === value);
}

export function parseView(params: URLSearchParams): AppsView {
  const value = params.get(VIEW_PARAM);
  return isAppsView(value) ? value : "cards";
}

/** Cards is the default, so it stays out of the URL. */
export function viewParam(view: string): string | null {
  return isAppsView(view) && view !== "cards" ? view : null;
}
