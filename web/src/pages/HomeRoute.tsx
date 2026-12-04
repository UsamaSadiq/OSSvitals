import { Navigate } from "react-router";
import { useSiteMeta } from "../layout/siteMeta";
import { DEFAULT_HOME, OVERVIEW } from "./catalog";
import { ListedPage } from "./ListedPage";
import { Overview } from "./Overview/Overview";

function opensOnOverview(home: string): boolean {
  return home === DEFAULT_HOME;
}

/** "/" is the tenant's home page; until meta says which one, nothing is drawn so the Overview never flashes first. */
export function HomeRoute() {
  const { home, loadError } = useSiteMeta();
  if (home === undefined && !loadError) return null;
  if (home === undefined || opensOnOverview(home)) return <Overview />;
  return <Navigate to={home} replace />;
}

/** The Overview at its alias, for a tenant whose home is another page; anyone else is sent back to "/". */
export function OverviewAliasRoute() {
  const { home } = useSiteMeta();
  if (home !== undefined && opensOnOverview(home)) return <Navigate to={DEFAULT_HOME} replace />;
  return (
    <ListedPage page={OVERVIEW}>
      <Overview />
    </ListedPage>
  );
}
