import { useSearchParams } from "react-router";
import { DataTable, type Column } from "../../components/DataTable";
import { DownloadButton } from "../../components/DownloadButton";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { useParamUpdater } from "../../components/queryParams";
import { Tabs, type TabItem } from "../../components/Tabs";
import { usePageTitle } from "../../layout/pageTitle";
import { useTenant } from "../../tenants/context";
import { AppLink } from "./AppLink";
import { CollectionFailures } from "./CollectionFailures";
import { FilterBar } from "./FilterBar";
import { ForkCards } from "./ForkCards";
import { PlatformBadge } from "./PlatformBadge";
import { StatusPill } from "./StatusPill";
import { parseView, viewParam, VIEW_PARAM } from "./appsView";
import { forksCsv } from "./csv";
import { applyFilters, hasSeveralPlatforms, parseFilters, platformOf, withoutHiddenFilters, withoutUnofferedPlatform, type Platform } from "./filters";
import { releaseExplainer } from "./releaseWording";
import { applyingAdvisories, byDrift, daysAgoText, forkRows, formatDay, releasesBehindText, severity, sortedForks, type ForkRow } from "./rows";
import type { AppRecord } from "./schemas";
import type { SignalKey } from "./signals";
import { useFleetViews } from "./useFleetViews";
import { useSignalVisibility, type SignalVisibility } from "./visibility";
import "./fleet.css";

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

const FORK_COLUMNS: Column<ForkRow>[] = [
  {
    key: "app",
    header: "App",
    cell: ({ app }) => <AppLink repo={app.repo} />,
    sortValue: ({ app }) => app.repo.toLowerCase(),
  },
  {
    key: "status",
    header: "Status",
    cell: ({ drift }) => <StatusPill status={drift.status} />,
    sortValue: ({ drift }) => severity(drift.status),
    numeric: true,
  },
  {
    key: "base",
    header: "Base release",
    cell: ({ drift }) => drift.release_gap?.base ?? "No upstream release found",
    sortValue: ({ drift }) => drift.release_gap?.base ?? "",
  },
  {
    key: "latest",
    header: "Latest release",
    cell: ({ drift }) => drift.release_gap?.latest ?? "–",
    sortValue: ({ drift }) => drift.release_gap?.latest ?? "",
  },
  {
    key: "releases-behind",
    header: "Releases behind",
    cell: ({ drift }) => (drift.release_gap ? releasesBehindText(drift.release_gap) : "–"),
    sortValue: ({ drift }) => drift.release_gap?.releases_behind ?? -1,
    numeric: true,
  },
  {
    key: "behind",
    header: "Commits behind",
    cell: ({ drift }) => `${drift.behind_by.toLocaleString()} commits`,
    sortValue: ({ drift }) => drift.behind_by,
    numeric: true,
  },
  {
    key: "ahead",
    header: "Our patches",
    cell: ({ drift }) => `${drift.ahead_by.toLocaleString()} commits`,
    sortValue: ({ drift }) => drift.ahead_by,
    numeric: true,
  },
  {
    key: "synced",
    header: "Last sync",
    cell: ({ drift }) => `${formatDay(drift.last_upstream_merge)} (${daysAgoText(drift.days_since_upstream_merge)})`,
    sortValue: ({ drift }) => drift.days_since_upstream_merge,
    numeric: true,
  },
  {
    key: "release",
    header: "Our release",
    cell: ({ drift }) => (drift.fork_release ? `${drift.fork_release.tag} (${formatDay(drift.fork_release.date)})` : "none yet"),
    sortValue: ({ drift }) => drift.fork_release?.date ?? "",
  },
  {
    key: "upstream",
    header: "Upstream release",
    cell: ({ app, drift }) =>
      drift.upstream_release && app.upstream_url ? (
        <ExternalLink href={`${app.upstream_url}/releases`}>{drift.upstream_release.tag}</ExternalLink>
      ) : (
        "–"
      ),
  },
  {
    key: "advisories",
    header: "Advisories that apply",
    cell: ({ drift }) => applyingAdvisories(drift) ?? "–",
    sortValue: ({ drift }) => applyingAdvisories(drift) ?? -1,
    numeric: true,
  },
  {
    key: "licence",
    header: "Licence",
    cell: ({ app }) => app.licence ?? "–",
    sortValue: ({ app }) => app.licence ?? "",
  },
];

const PLATFORM_COLUMN: Column<ForkRow> = {
  key: "platform",
  header: "Type",
  cell: (row) => <PlatformBadge platform={platformOf(row)} />,
  sortValue: platformOf,
};

const SIGNAL_OF_COLUMN: Readonly<Record<string, SignalKey>> = {
  base: "release_gap",
  latest: "release_gap",
  "releases-behind": "release_gap",
  release: "fork_release",
  upstream: "upstream_release",
  advisories: "advisories",
};

function forkColumns(isShown: SignalVisibility["isShown"], showPlatform: boolean): Column<ForkRow>[] {
  const [first, ...rest] = FORK_COLUMNS.filter((column) => {
    const signal = SIGNAL_OF_COLUMN[column.key];
    return !signal || isShown(signal, "table");
  });
  if (!first) return [];
  return showPlatform ? [first, PLATFORM_COLUMN, ...rest] : [first, ...rest];
}

const ORIGINAL_COLUMNS: Column<AppRecord>[] = [
  { key: "app", header: "App", cell: (app) => <ExternalLink href={app.url}>{app.repo}</ExternalLink>, sortValue: (app) => app.repo.toLowerCase() },
  { key: "description", header: "What it does", cell: (app) => app.description ?? "–" },
  { key: "pushed", header: "Last push", cell: (app) => formatDay(app.pushed_at), sortValue: (app) => app.pushed_at, numeric: true },
  { key: "release", header: "Latest release", cell: (app) => app.latest_tag ?? "none yet", sortValue: (app) => app.latest_tag ?? "" },
  { key: "open", header: "Open pull requests", cell: (app) => app.open_pull_requests ?? "–", sortValue: (app) => app.open_pull_requests ?? 0, numeric: true },
  { key: "licence", header: "Licence", cell: (app) => app.licence ?? "–", sortValue: (app) => app.licence ?? "" },
];

function Explainer({ platforms }: { platforms: readonly Platform[] }) {
  return (
    <details className="app-collapsed fork-explainer">
      <summary>How status is judged</summary>
      <p className="caption">
        Each fork is judged by the upstream release it is built on: the highest upstream release in the history of our latest release (or of the
        branch we release from, before our first release). Status follows how many upstream releases we lack, how big the version jump is, and
        whether a high or critical advisory affects that base. When no upstream release is found in our history, the commit drift against the
        upstream branch decides instead. {releaseExplainer(platforms)} Advisories that apply are upstream advisories affecting our base release on
        the release basis, or, on the commits basis, those published after the upstream code we ship (the earlier of our last upstream merge and
        our latest release).
      </p>
    </details>
  );
}

interface ForkTabsProps {
  forks: readonly ForkRow[];
  org: string;
  isShown: SignalVisibility["isShown"];
  showPlatform: boolean;
}

function forkTabs({ forks, org, isShown, showPlatform }: ForkTabsProps): TabItem[] {
  return [
    { id: "cards", label: "Cards", content: () => <ForkCards rows={forks} showPlatform={showPlatform} /> },
    {
      id: "table",
      label: "Table",
      content: () => (
        <>
          <p className="fork-export">
            <DownloadButton label="Download CSV" filename={`${org}-forks.csv`} mimeType="text/csv" content={() => forksCsv(sortedForks(forks, isShown("release_gap", "csv")), (key) => isShown(key, "csv"))} />
          </p>
          <DataTable
            caption="Forks and how far each has drifted from its upstream"
            captionHidden
            columns={forkColumns(isShown, showPlatform)}
            rows={sortedForks(forks, isShown("release_gap", "table"))}
            rowKey={({ app }) => app.repo}
            initialSort={{ key: "status", direction: "descending" }}
            tieBreak={(a, b) => byDrift(a, b, isShown("release_gap", "table"))}
          />
        </>
      ),
    },
  ];
}

function Forks({ forks }: { forks: readonly ForkRow[] }) {
  const { org } = useTenant();
  const { isShown } = useSignalVisibility();
  const [params] = useSearchParams();
  const update = useParamUpdater();
  const filters = withoutUnofferedPlatform(withoutHiddenFilters(parseFilters(params), (key) => isShown(key, "filter")), forks);
  const shown = applyFilters(forks, filters);
  const tabs = forkTabs({ forks: shown, org, isShown, showPlatform: hasSeveralPlatforms(forks) });
  return (
    <>
      <FilterBar rows={forks} shown={shown.length} />
      {shown.length === 0 ? (
        <EmptyState kind="info" title="No forks match these filters." />
      ) : (
        <Tabs label="Fork view" tabs={tabs} selectedId={parseView(params)} onSelect={(view) => update({ [VIEW_PARAM]: viewParam(view) })} />
      )}
    </>
  );
}

function Content() {
  const state = useFleetViews();
  if (state.status === "loading") return <Loading label="Loading fork status…" />;
  if (state.status === "error") return <ErrorState title="The fork status data could not be loaded." detail={state.message} />;
  const forks = forkRows(state.apps.records, state.drift.records);
  const originals = state.apps.records.filter((app) => app.class === "original");
  return (
    <>
      <Explainer platforms={forks.map(platformOf)} />
      <section className="overview-section" aria-labelledby="forks-heading">
        <h2 id="forks-heading">Forks tracked against upstream</h2>
        <CollectionFailures failed={state.drift.failed} />
        <Forks forks={forks} />
      </section>
      <section className="overview-section" id="originals" aria-labelledby="originals-heading">
        <h2 id="originals-heading">Projects we build ourselves</h2>
        <DataTable
          caption="Original projects maintained in the organisation"
          captionHidden
          columns={ORIGINAL_COLUMNS}
          rows={originals}
          rowKey={(app) => app.repo}
          initialSort={{ key: "app", direction: "ascending" }}
        />
      </section>
    </>
  );
}

export function FleetApps() {
  usePageTitle("Apps");
  return (
    <section className="page overview" aria-labelledby="page-title">
      <h1 id="page-title">Apps</h1>
      <Content />
    </section>
  );
}
