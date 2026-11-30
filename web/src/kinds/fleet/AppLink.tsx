import { Link, useLocation } from "react-router";
import { appsLinkState } from "./detail/appsBack";
import { appPath } from "./paths";

export function AppLink({ repo }: { repo: string }) {
  const { search } = useLocation();
  return (
    <Link to={appPath(repo)} state={appsLinkState(search)}>
      {repo}
    </Link>
  );
}
