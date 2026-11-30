import { Link, useLocation } from "react-router";
import { appsQuery } from "./detail/appsBack";
import { appPath } from "./paths";

export function AppLink({ repo }: { repo: string }) {
  const { search } = useLocation();
  return <Link to={`${appPath(repo)}${appsQuery(search)}`}>{repo}</Link>;
}
