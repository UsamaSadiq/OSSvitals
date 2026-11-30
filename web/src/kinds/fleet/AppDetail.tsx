import { useEffect } from "react";
import { useLocation, useParams } from "react-router";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { usePageTitle } from "../../layout/pageTitle";
import { useSiteMeta } from "../../layout/siteMeta";
import { NotFound } from "../../pages/NotFound";
import { About, ABOUT_SECTION } from "./detail/About";
import { AppHeader, BackToApps, DetailNav, type PageSection } from "./detail/AppHeader";
import { ForkAndUpstream, FORK_UPSTREAM_SECTION, hasForkAndUpstream } from "./detail/ForkAndUpstream";
import { HeadlineKpis } from "./detail/HeadlineKpis";
import { hasNextSync, NextSync, NEXT_SYNC_SECTION, type WeeklyRecords } from "./detail/NextSync";
import { NOT_CHECKED_TEXT } from "./detail/primitives";
import { hasSecurity, Security, SECURITY_SECTION } from "./detail/Security";
import { WhereWeAre, WHERE_SECTION } from "./detail/WhereWeAre";
import { StatusExplanation } from "./StatusExplanation";
import { dataDates, dataDatesText, type DataDate } from "./dataDates";
import { hasSeveralPlatforms } from "./filters";
import { repoFullName } from "./paths";
import { forkRows, type ForkRow } from "./rows";
import type { AppRecord, FailedRecord, HistoryRow } from "./schemas";
import type { SignalKey } from "./signals";
import { useFleetViews, type FleetViews } from "./useFleetViews";
import { useSignalVisibility } from "./visibility";
import "./fleet.css";

type Shown = (key: SignalKey) => boolean;

interface DetailProps {
  row: ForkRow;
  fullName: string | undefined;
  history: readonly HistoryRow[];
  records: WeeklyRecords;
  dates: readonly DataDate[];
  showPlatform: boolean;
}

function pageSections(props: DetailProps, shown: Shown): PageSection[] {
  const { row, fullName, records } = props;
  const sections: [PageSection, boolean][] = [
    [WHERE_SECTION, true],
    [SECURITY_SECTION, hasSecurity(row.drift, shown)],
    [NEXT_SYNC_SECTION, hasNextSync(records, shown)],
    [FORK_UPSTREAM_SECTION, hasForkAndUpstream(row, fullName, shown)],
    [ABOUT_SECTION, true],
  ];
  return sections.flatMap(([section, present]) => (present ? [section] : []));
}

/** Sections render only once the views load, so a link to one (/apps/x#security) is followed after that. */
function useScrollToHash() {
  const { hash } = useLocation();
  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    target?.scrollIntoView?.({ block: "start" });
  }, [hash]);
}

function Detail(props: DetailProps) {
  const { row, fullName, history, records, dates, showPlatform } = props;
  const { app, drift } = row;
  const { isShown } = useSignalVisibility();
  const shown: Shown = (key) => isShown(key, "detail");
  usePageTitle(app.repo);
  useScrollToHash();
  return (
    <section className="page app-detail" aria-labelledby="page-title">
      <AppHeader row={row} fullName={fullName} shown={shown} showPlatform={showPlatform} />
      <DetailNav sections={pageSections(props, shown)} />
      <StatusExplanation row={row} conflict={records.conflict} upgrade={records.upgrade} dates={dates} />
      <HeadlineKpis row={row} conflict={records.conflict} shown={shown} />
      <WhereWeAre row={row} history={history} shown={shown} />
      <Security drift={drift} upstreamUrl={app.upstream_url} shown={shown} />
      <NextSync records={records} repoUrl={app.url} shown={shown} />
      <ForkAndUpstream row={row} fullName={fullName} shown={shown} />
      <About app={app} />
    </section>
  );
}

function FailedDetail({ app, failed, dates }: { app: AppRecord; failed: FailedRecord; dates: readonly DataDate[] }) {
  usePageTitle(app.repo);
  return (
    <section className="page app-detail" aria-labelledby="page-title">
      <BackToApps />
      <h1 id="page-title">{failed.repo}</h1>
      {app.description && <p className="caption">{app.description}</p>}
      <p>{NOT_CHECKED_TEXT}</p>
      <p className="caption">{dataDatesText(dates.slice(0, 1))}</p>
    </section>
  );
}

function Resolved({ repo, views, githubOrg }: { repo: string; views: FleetViews; githubOrg: string | undefined }) {
  const { isShown } = useSignalVisibility();
  const app = views.apps.records.find((record) => record.repo === repo && record.class === "fork");
  const drift = views.drift.records.find((record) => record.repo === repo);
  const dates = dataDates(views, repo, (key) => isShown(key, "detail"));
  const failed = views.drift.failed.find((record) => record.repo === repo);
  if (app && !drift && failed) return <FailedDetail app={app} failed={failed} dates={dates} />;
  if (!app || !drift) return <NotFound />;
  const records: WeeklyRecords = {
    conflict: views.conflicts?.records.find((record) => record.repo === repo),
    carried: views.carried?.records.find((record) => record.repo === repo),
    upgrade: views.upgrade?.records.find((record) => record.repo === repo),
  };
  return (
    <Detail
      row={{ app, drift }}
      fullName={repoFullName(app, githubOrg)}
      history={views.history?.records ?? []}
      records={records}
      dates={dates}
      showPlatform={hasSeveralPlatforms(forkRows(views.apps.records, views.drift.records))}
    />
  );
}

export function AppDetail() {
  const { repo = "" } = useParams();
  const { githubOrg } = useSiteMeta();
  const state = useFleetViews();
  if (state.status === "loading") return <Loading label="Loading fork details…" />;
  if (state.status === "error") return <ErrorState title="The fork status data could not be loaded." detail={state.message} />;
  return <Resolved repo={repo} views={state} githubOrg={githubOrg} />;
}
