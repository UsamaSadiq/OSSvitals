import { Link } from "react-router";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { usePageTitle } from "../../layout/pageTitle";
import { StatusPill } from "./StatusPill";
import { attentionEntries, attentionViews, type AttentionEntry } from "./insights";
import { appPath } from "./paths";
import { STATUS_LABELS, STATUS_ORDER, forkRows, isStatus } from "./rows";
import { useFleetViews } from "./useFleetViews";
import { useSignalVisibility } from "./visibility";
import "./fleet.css";

const OTHER_GROUP = "other";
const GROUPS = [...[...STATUS_ORDER].reverse(), OTHER_GROUP] as const;
type Group = (typeof GROUPS)[number];

const GROUP_LABELS: Record<Group, string> = { ...STATUS_LABELS, [OTHER_GROUP]: "Other status" };

function groupOf(entry: AttentionEntry): Group {
  const { status } = entry.row.drift;
  return isStatus(status) ? status : OTHER_GROUP;
}

function AttentionCard({ entry }: { entry: AttentionEntry }) {
  const { app, drift } = entry.row;
  const headingId = `attention-${app.repo}`;
  return (
    <article className={`fork-card fork-card--${drift.status}`} aria-labelledby={headingId}>
      <header className="fork-card__header">
        <h3 id={headingId}>
          <Link to={appPath(app.repo)}>{app.repo}</Link>
        </h3>
        <StatusPill status={drift.status} />
      </header>
      <ul className="attention-reasons">
        {entry.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </article>
  );
}

function GroupSection({ group, entries }: { group: Group; entries: readonly AttentionEntry[] }) {
  const headingId = `attention-group-${group}`;
  return (
    <section className="overview-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{`${GROUP_LABELS[group]} (${entries.length})`}</h2>
      <ul className="fork-cards">
        {entries.map((entry) => (
          <li key={entry.row.app.repo}>
            <AttentionCard entry={entry} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Content() {
  const state = useFleetViews();
  const { isShown } = useSignalVisibility();
  if (state.status === "loading") return <Loading label="Loading fork status…" />;
  if (state.status === "error") return <ErrorState title="The fork status data could not be loaded." detail={state.message} />;
  const forks = forkRows(state.apps.records, state.drift.records);
  const entries = attentionEntries(forks, attentionViews(state), (key) => isShown(key, "attention"));
  if (entries.length === 0) return <EmptyState kind="good" title="No fork needs attention." />;
  return (
    <>
      <p className="caption">{`${entries.length} of ${forks.length} forks need attention: stale or critical, or with failing checks, a sync conflict, a licence notice or a known exploited advisory. Each card says why. Open one for the full picture.`}</p>
      {GROUPS.map((group) => {
        const members = entries.filter((entry) => groupOf(entry) === group);
        return members.length > 0 ? <GroupSection key={group} group={group} entries={members} /> : null;
      })}
    </>
  );
}

export function FleetAttention() {
  usePageTitle("Needs attention");
  return (
    <section className="page overview" aria-labelledby="page-title">
      <h1 id="page-title">Needs attention</h1>
      <Content />
    </section>
  );
}
