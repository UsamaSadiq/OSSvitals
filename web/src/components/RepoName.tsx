import { Link } from "react-router";
import { useSiteMeta } from "../layout/siteMeta";
import { githubUrl } from "./githubUrl";
import { repoDetailPath } from "./repoDetailPath";

export function splitRepoName(name: string): { org: string; short: string } {
  const slash = name.indexOf("/");
  if (slash <= 0) return { org: "", short: name };
  return { org: name.slice(0, slash + 1), short: name.slice(slash + 1) };
}

export function RepoName({ name }: { name: string }) {
  const { org, short } = splitRepoName(name);
  const icon = useSiteMeta().repoIcons?.[name];
  return (
    <span className="repo-name">
      {icon && <img className="repo-name__icon" src={icon} alt="" width={16} height={16} />}
      {org && <span className="repo-name__org">{org}</span>}
      <span className="repo-name__short">{short}</span>
    </span>
  );
}

export function RepoLink({ name }: { name: string }) {
  return (
    <Link to={repoDetailPath(name)}>
      <RepoName name={name} />
    </Link>
  );
}

export function RepoGitHubLink({ name }: { name: string }) {
  return (
    <a href={githubUrl(name)}>
      <RepoName name={name} />
    </a>
  );
}
