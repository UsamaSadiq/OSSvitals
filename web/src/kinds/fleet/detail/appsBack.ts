import { VIEW_PARAM } from "../appsView";
import { FILTER_PARAMS } from "../filters";
import { APPS_PATH } from "../paths";

const KEPT_PARAMS = [...FILTER_PARAMS, VIEW_PARAM];

/** The apps page's filters and view as a query string, so an app's URL can lead back to the same list. */
export function appsQuery(search: string): string {
  const params = new URLSearchParams(search);
  const kept = KEPT_PARAMS.flatMap((key) => {
    const value = params.get(key);
    return value ? [[key, value]] : [];
  });
  const query = new URLSearchParams(kept).toString();
  return query ? `?${query}` : "";
}

export function appsBackPath(search: string): string {
  return `${APPS_PATH}${appsQuery(search)}`;
}
