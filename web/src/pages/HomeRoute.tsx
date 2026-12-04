import { useEffect } from "react";
import { Navigate } from "react-router";
import { loadView } from "../data/load";
import { useSiteMeta } from "../layout/siteMeta";
import { useTenantOrg } from "../tenants/context";
import { DEFAULT_HOME, OVERVIEW } from "./catalog";
import { ListedPage } from "./ListedPage";
import { Overview } from "./Overview/Overview";

const OVERVIEW_VIEWS = ["overview", "history", "scoring"] as const;

function opensOnOverview(home: string): boolean {
  return home === DEFAULT_HOME;
}

function ignore(): void {}

/** While the home page is unknown, fetch what the Overview needs alongside meta.json, as if it were mounted. */
function usePrefetchedOverview(waiting: boolean): void {
  const org = useTenantOrg();
  useEffect(() => {
    if (waiting) OVERVIEW_VIEWS.forEach((name) => loadView(name, org).catch(ignore));
  }, [waiting, org]);
}

/** "/" is the tenant's home page. Until meta.json confirms which one, nothing is drawn: a remembered home only orders
 * the nav, so a tenant that changed its home never sends "/" somewhere stale. */
export function HomeRoute() {
  const { home, homeConfirmed, loadError } = useSiteMeta();
  const waiting = !homeConfirmed && !loadError;
  usePrefetchedOverview(waiting && (home === undefined || opensOnOverview(home)));
  if (waiting) return null;
  if (home === undefined || opensOnOverview(home)) return <Overview />;
  return <Navigate to={home} replace />;
}

/** The Overview at its alias, for a tenant whose home is another page; anyone else is sent back to "/". */
export function OverviewAliasRoute() {
  const { home, homeConfirmed, loadError } = useSiteMeta();
  if (!homeConfirmed && !loadError) return null;
  if (home !== undefined && opensOnOverview(home)) return <Navigate to={DEFAULT_HOME} replace />;
  return (
    <ListedPage page={OVERVIEW}>
      <Overview />
    </ListedPage>
  );
}
