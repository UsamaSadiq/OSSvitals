import { Badge } from "../../components/Badge";
import { ChartFigure } from "../../components/ChartFigure";
import type { Chart } from "../../components/charts";
import { DataTable, type Column } from "../../components/DataTable";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { KpiTile } from "../../components/KpiTile";
import { Loading } from "../../components/Loading";
import { RepoName } from "../../components/RepoName";
import { FIRST_PR_OUTCOMES, type ActivityRepo, type ActivityView } from "../../data/schemas";
import { useView } from "../../data/useView";
import { formatNumber, formatUtcDate, refreshedNote } from "../../format";
import { usePageTitle } from "../../layout/pageTitle";
import { useSiteMeta, type BrandImage, type Voice } from "../../layout/siteMeta";
import { SiteFreshnessBanner } from "../../layout/SiteFreshnessBanner";
import {
  contributorsChart,
  FIRST_PR_LABELS,
  flowChart,
  formatHours,
  FUNNEL_LABELS,
  MERGED,
  NEW_AUTHORS,
  OPENED,
  responseChart,
  RETURNING_AUTHORS,
  answeredNote,
  shareText,
  STATUS,
  type Series,
} from "./activityRows";
import { FirstIssuesSection } from "../FirstIssues/FirstIssues";
import "./activity.css";

function swatchClass(series: Series): string {
  if (!series.line) return "activity-legend__swatch";
  return `activity-legend__swatch activity-legend__swatch--${series.dashed ? "dashed" : "line"}`;
}

function Legend({ series }: { series: readonly Series[] }) {
  return (
    <ul className="activity-legend">
      {series.map((item) => (
        <li key={item.key}>
          <span className={swatchClass(item)} style={item.line ? { borderColor: item.fill } : { background: item.fill }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

interface ChartSectionProps {
  id: string;
  title: string;
  caption: string;
  chart: Chart | null;
  legend?: readonly Series[];
  motto?: string;
}

function ChartSection({ id, title, caption, chart, legend, motto }: ChartSectionProps) {
  return (
    <section className="activity-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {motto && <p className="activity-motto">{motto}</p>}
      <p className="caption">{caption}</p>
      {chart ? (
        <ChartFigure chart={chart}>{legend && <Legend series={legend} />}</ChartFigure>
      ) : (
        <EmptyState kind="info" title="Not enough pull requests to chart yet." />
      )}
    </section>
  );
}

function Headline({ view }: { view: ActivityView }) {
  const totals = view.totals;
  const days = view.thresholds?.recent_days ?? 90;
  const recentPrs = (view.repos ?? []).reduce((sum, repo) => sum + repo.prs_recent, 0);
  if (!totals) return null;
  return (
    <div className="activity-kpis">
      <KpiTile label={`Pull requests, last ${days} days`} value={formatNumber(recentPrs)} />
      <KpiTile
        label={`Contributors, last ${days} days`}
        value={formatNumber(totals.authors_recent)}
        help={`${formatNumber(totals.new_authors_recent)} opened their first pull request here in that time.`}
      />
      <KpiTile
        label="Median time to a first reply"
        value={formatHours(totals.median_first_response_hours_recent)}
        help={`Pull requests contributors outside the maintainers opened in the last ${days} days, until a maintainer comments, reviews or merges.${answeredNote(totals.answered_share_recent)}`}
      />
      <KpiTile label="Median time to merge" value={formatHours(totals.median_merge_hours_recent)} help={`Merged pull requests opened in the last ${days} days.`} />
    </div>
  );
}

function Newcomers({ view }: { view: ActivityView }) {
  const steps = view.funnel?.steps ?? [];
  const firsts = view.first_prs;
  return (
    <section className="activity-section" aria-labelledby="activity-newcomers">
      <h2 id="activity-newcomers">Newcomers</h2>
      <p className="caption">
        Contributors from outside the maintainers who opened their first pull request here in this window, and how far they got. Coming back means a new pull request after their first merge.
      </p>
      <div className="activity-columns">
        <table className="activity-funnel">
          <caption className="visually-hidden">Contributor funnel</caption>
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col" className="numeric">Contributors</th>
              <th scope="col" className="numeric">Share</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((step) => (
              <tr key={step.step}>
                <th scope="row">{FUNNEL_LABELS[step.step] ?? step.step}</th>
                <td className="numeric">{formatNumber(step.accounts)}</td>
                <td className="numeric">{shareText(step.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {firsts && (
          <div>
            <h3>What happened to each first pull request</h3>
            <dl className="activity-outcomes">
              {FIRST_PR_OUTCOMES.map((outcome) => (
                <div key={outcome}>
                  <dt>{FIRST_PR_LABELS[outcome]}</dt>
                  <dd>{formatNumber(firsts.outcomes[outcome] ?? 0)}</dd>
                </div>
              ))}
            </dl>
            <p className="caption">Median time to a first reply on a first pull request: {formatHours(firsts.median_first_response_hours)}.{answeredNote(firsts.answered_share)}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function repoColumns(days: number): Column<ActivityRepo>[] {
  return [
    { key: "repo", header: "Repository", cell: (row) => <RepoName name={row.repo_name} />, sortValue: (row) => row.repo_name },
    {
      key: "status",
      header: "Status",
      cell: (row) => <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>,
      sortValue: (row) => row.status,
    },
    { key: "prs", header: `PRs (${days}d)`, cell: (row) => formatNumber(row.prs_recent), sortValue: (row) => row.prs_recent, numeric: true },
    { key: "merged", header: `Merged (${days}d)`, cell: (row) => formatNumber(row.merged_recent), sortValue: (row) => row.merged_recent, numeric: true, priority: "secondary" },
    { key: "authors", header: `Contributors (${days}d)`, cell: (row) => formatNumber(row.authors_recent), sortValue: (row) => row.authors_recent, numeric: true },
    { key: "reply", header: "Median first reply", cell: (row) => formatHours(row.median_first_response_hours_recent), sortValue: (row) => row.median_first_response_hours_recent ?? Number.POSITIVE_INFINITY, numeric: true, priority: "secondary" },
    { key: "open", header: "Open PRs", cell: (row) => formatNumber(row.open_prs), sortValue: (row) => row.open_prs, numeric: true, priority: "secondary" },
    { key: "waiting", header: "Waiting for a reply", cell: (row) => formatNumber(row.waiting_prs), sortValue: (row) => row.waiting_prs, numeric: true },
    { key: "last_merge", header: "Last merge", cell: (row) => (row.last_merge ? formatUtcDate(row.last_merge) : "–"), sortValue: (row) => row.last_merge ?? "", priority: "secondary" },
  ];
}

function statusDescription(thresholds: ActivityView["thresholds"]): string {
  if (!thresholds) return Object.values(STATUS).map((status) => `${status.label}: ${status.help}`).join(" ");
  return `Waiting on a reply: a contributor's ready pull request has had no maintainer reply for over ${thresholds.waiting_days} days. Active: a person merged or a maintainer replied in the last ${thresholds.quiet_days} days. Quiet: neither, which is what a finished, stable project looks like.`;
}

function Repositories({ view }: { view: ActivityView }) {
  const thresholds = view.thresholds;
  const days = thresholds?.recent_days ?? 90;
  const repos = view.repos ?? [];
  return (
    <section className="activity-section">
      <DataTable
        caption="Repositories"
        headingLevel={2}
        count={repos.length}
        description={statusDescription(thresholds)}
        columns={repoColumns(days)}
        rows={repos}
        rowKey={(row) => row.repo_name}
        initialSort={{ key: "prs", direction: "descending" }}
      />
    </section>
  );
}

function Report({ view }: { view: ActivityView }) {
  const months = view.months ?? [];
  const { voice } = useSiteMeta();
  return (
    <>
      <p className="caption">
        Pull requests since {view.since ? formatUtcDate(view.since) : "the start"}, collected {view.collected_at ? formatUtcDate(view.collected_at) : "recently"}.
        {refreshedNote(view.collected_at ?? null, view.refreshed_at ?? null)} {view.note}
        {view.skipped_repos?.length ? ` Left out, too many pull requests to read: ${view.skipped_repos.join(", ")}.` : ""}
      </p>
      <Headline view={view} />
      <ChartSection id="activity-flow" title="Pull requests" caption="Opened and merged each month, bots included. The last month is still running." chart={flowChart(months)} legend={[OPENED, MERGED]} />
      <ChartSection
        id="activity-contributors"
        title="Contributors"
        caption="People who opened a pull request each month: those opening their first one here, and those who had opened one before. Bots are left out, and the last month is still running."
        chart={contributorsChart(months)}
        legend={[NEW_AUTHORS, RETURNING_AUTHORS]}
      />
      <ChartSection
        id="activity-response"
        title="Responsiveness"
        caption="Median hours from an outside contributor opening a pull request to the first maintainer comment or review, or a merge, by the month it opened. Unanswered pull requests are left out of the median; hover a point for the share answered."
        chart={responseChart(months)}
        motto={voice.responsiveness}
      />
      <FirstIssuesSection />
      <Newcomers view={view} />
      <Repositories view={view} />
    </>
  );
}

function ActivityContent() {
  const activity = useView("activity");
  if (activity.status === "loading") return <Loading label="Loading activity…" />;
  if (activity.status === "error") return <ErrorState title="The activity data could not be loaded." detail={activity.error.message} />;
  if (!activity.data.available) {
    return <EmptyState kind="info" title="No activity collected yet." body="It is published daily by the collect-maintenance workflow; check back after its next run." />;
  }
  return <Report view={activity.data} />;
}

function ArtImage({ artwork, alt }: { artwork: BrandImage; alt: string }) {
  return <img className="activity-intro__art" src={artwork.src} alt={alt} width={160} height={160} />;
}

function Artwork({ artwork, invite }: { artwork: BrandImage; invite: Voice["invite"] }) {
  if (!invite) return <ArtImage artwork={artwork} alt={artwork.alt} />;
  return (
    <a className="activity-intro__invite" href={invite.url}>
      <ArtImage artwork={artwork} alt="" />
      <span className="activity-intro__invite-label">{invite.label}</span>
    </a>
  );
}

function Intro() {
  const { artwork, voice } = useSiteMeta();
  return (
    <div className={artwork ? "activity-intro activity-intro--art" : "activity-intro"}>
      <div>
        <h1 id="page-title">Activity</h1>
        <p className="page-lede">
          How pull requests move through the org over time, how many people open them, and how quickly they get a reply.
        </p>
      </div>
      {artwork && <Artwork artwork={artwork} invite={voice.invite} />}
    </div>
  );
}

export function Activity() {
  usePageTitle("Activity");
  return (
    <section className="page" aria-labelledby="page-title">
      <Intro />
      <SiteFreshnessBanner />
      <ActivityContent />
    </section>
  );
}
