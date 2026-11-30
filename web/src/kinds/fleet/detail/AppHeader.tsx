import { Link, useLocation } from "react-router";
import { Badge } from "../../../components/Badge";
import { PlatformBadge } from "../PlatformBadge";
import { StatusPill } from "../StatusPill";
import { platformOf } from "../filters";
import { compareUrl } from "../paths";
import type { ForkRow } from "../rows";
import type { SignalKey } from "../signals";
import { appsBackPath } from "./appsBack";
import { external } from "./primitives";

interface ActionLink {
  text: string;
  href: string;
}

function actionLinks(row: ForkRow, fullName: string | undefined, shown: (key: SignalKey) => boolean): ActionLink[] {
  const { app, drift } = row;
  const canCompare = fullName && app.upstream && app.upstream_branch && app.production_branch;
  const syncPull = shown("pull_requests") ? drift.pull_requests?.sync_pull : null;
  const links: (ActionLink | null)[] = [
    { text: "Our repository", href: app.url },
    app.upstream_url ? { text: "Upstream repository", href: app.upstream_url } : null,
    canCompare ? { text: "Compare our branch with upstream", href: compareUrl(fullName, app.upstream ?? "", app.upstream_branch ?? "", app.production_branch ?? "") } : null,
    app.runbook_url ? { text: "Sync runbook", href: app.runbook_url } : null,
    syncPull?.url ? { text: `Upstream sync PR #${syncPull.number}`, href: syncPull.url } : null,
  ];
  return links.filter((link): link is ActionLink => link !== null);
}

export function BackToApps() {
  const { search } = useLocation();
  return (
    <p>
      <Link to={appsBackPath(search)}>← All apps</Link>
    </p>
  );
}

interface AppHeaderProps {
  row: ForkRow;
  fullName: string | undefined;
  shown: (key: SignalKey) => boolean;
  showPlatform: boolean;
}

export function AppHeader({ row, fullName, shown, showPlatform }: AppHeaderProps) {
  const { app, drift } = row;
  return (
    <header className="app-header">
      <BackToApps />
      <div className="app-header__title">
        <h1 id="page-title">{app.repo}</h1>
        <StatusPill status={drift.status} />
        {showPlatform && <PlatformBadge platform={platformOf(row)} />}
        {app.licence && <Badge>{app.licence}</Badge>}
      </div>
      {app.description && <p className="caption">{app.description}</p>}
      <ul className="app-actions" aria-label="Links">
        {actionLinks(row, fullName, shown).map(({ text, href }) => (
          <li key={text}>{external(href, text)}</li>
        ))}
      </ul>
    </header>
  );
}

export interface PageSection {
  id: string;
  label: string;
}

export function DetailNav({ sections }: { sections: readonly PageSection[] }) {
  return (
    <nav className="app-nav" aria-label="On this page">
      <ul>
        {sections.map(({ id, label }) => (
          <li key={id}>
            <a href={`#${id}`}>{label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
