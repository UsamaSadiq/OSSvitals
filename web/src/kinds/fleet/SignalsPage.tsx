import { Link } from "react-router";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { newIssueUrl } from "../../feedback/issueUrl";
import { usePageTitle } from "../../layout/pageTitle";
import { useSiteMeta } from "../../layout/siteMeta";
import { useTenant } from "../../tenants/context";
import type { FleetManifest } from "./schemas";
import { NOT_CHECKED_TEXT } from "./detail/primitives";
import { appPath } from "./paths";
import { SIGNAL_CATALOGUE, SIGNAL_GROUPS, SIGNAL_GROUP_LABELS, type SignalEntry, type SignalGroup } from "./signals";
import { STATE_LABELS, createConfigUrl, editConfigUrl, failedRepos, proposalYaml, settingsText, signalState, statusesUsing, surfacesText } from "./signalsPanel";
import { useFleetViews, type FleetViews } from "./useFleetViews";
import { useSignalVisibility } from "./visibility";
import "./fleet.css";

function Proposal({ info, collect }: { info: SignalEntry; collect: boolean }) {
  const { org } = useTenant();
  const sourceUrl = useSiteMeta().footer.sourceUrl;
  const yaml = proposalYaml(info.key, collect);
  if (!sourceUrl) return null;
  const action = `${collect ? "off" : "on"}`;
  const title = `Turn ${info.label.toLowerCase()} ${action} for ${org}`;
  const needs = !collect && "requires" in info ? info.requires : null;
  return (
    <details className="signal-row__proposal">
      <summary>{`Propose turning ${info.label.toLowerCase()} ${action} for everyone`}</summary>
      <p className="caption">
        {`Merge these lines under the existing signals: key in dashboard/config/${org}/fleet.yaml, next to any signals already there; a second signals: key would replace the first. The change applies after the next daily collection.`}
      </p>
      <pre className="detail-code">
        <code>{yaml}</code>
      </pre>
      {needs && <p className="caption">{`Turning it on also needs ${needs} in the same file.`}</p>}
      <p>
        <a href={editConfigUrl(sourceUrl, org)} target="_blank" rel="noreferrer">
          Edit fleet.yaml on GitHub
        </a>
        {" · "}
        <a href={createConfigUrl(sourceUrl, org)} target="_blank" rel="noreferrer">
          Create it if this dashboard has none
        </a>
        {" · "}
        <a href={newIssueUrl(sourceUrl, "question", { tenant: org, title, details: yaml })} target="_blank" rel="noreferrer">
          Ask the maintainers instead
        </a>
      </p>
    </details>
  );
}

function FailedForks({ repos }: { repos: readonly string[] }) {
  return (
    <>
      {`${NOT_CHECKED_TEXT} for ${repos.length} ${repos.length === 1 ? "fork" : "forks"}: `}
      {repos.map((repo, index) => (
        <span key={repo}>
          {index > 0 && ", "}
          <Link to={appPath(repo)}>{repo}</Link>
        </span>
      ))}
    </>
  );
}

function SignalRow({ info, manifest, views }: { info: SignalEntry; manifest: FleetManifest; views: FleetViews }) {
  const { hiddenByViewer, setHiddenByViewer } = useSignalVisibility();
  const { key } = info;
  const signal = manifest.signals[key];
  const state = signalState(manifest, hiddenByViewer, key);
  const weekly = { conflicts: views.conflicts, carried_patches: views.carried, upgrade_risk: views.upgrade };
  const failed = signal?.collect ? failedRepos(info, views.drift.records, weekly) : [];
  const settings = settingsText(signal?.settings ?? {});
  const statuses = statusesUsing(manifest.statuses, signal?.thresholds ?? []);
  const headingId = `signal-${key}`;
  const toggleable = state === "shown" || state === "hidden_by_viewer";
  return (
    <li className="signal-row" aria-labelledby={headingId}>
      <div className="signal-row__header">
        <h3 id={headingId}>{info.label}</h3>
        <span className={`signal-row__state signal-row__state--${state}`}>{STATE_LABELS[state]}</span>
      </div>
      <p>{info.description}</p>
      <dl className="signal-row__facts">
        {signal?.collect && (
          <>
            <dt>Shown on</dt>
            <dd>{signal.show.length > 0 ? surfacesText(signal.show) : "Nowhere; collected for statuses and the MCP server"}</dd>
          </>
        )}
        <dt>Collected</dt>
        <dd>{signal?.collect ? `${signal.cadence === "weekly" ? "Weekly" : "Daily"}` : "No"}</dd>
        {settings.length > 0 && (
          <>
            <dt>Settings</dt>
            <dd>{settings.join("; ")}</dd>
          </>
        )}
        {statuses.length > 0 && (
          <>
            <dt>Can decide status</dt>
            <dd>{statuses.join(", ")}</dd>
          </>
        )}
        {failed.length > 0 && (
          <>
            <dt>Latest run</dt>
            <dd>
              <FailedForks repos={failed} />
            </dd>
          </>
        )}
      </dl>
      {toggleable && (
        <label className="signal-row__toggle">
          <input type="checkbox" role="switch" checked={state === "shown"} onChange={(event) => setHiddenByViewer(key, !event.target.checked)} />
          {`Show ${info.label.toLowerCase()} in my view`}
        </label>
      )}
      <Proposal info={info} collect={Boolean(signal?.collect)} />
    </li>
  );
}

function SignalGroupSection({ group, manifest, views }: { group: SignalGroup; manifest: FleetManifest; views: FleetViews }) {
  const headingId = `signal-group-${group}`;
  return (
    <section className="overview-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{SIGNAL_GROUP_LABELS[group]}</h2>
      <ul className="signal-list" aria-labelledby={headingId}>
        {SIGNAL_CATALOGUE.filter((info) => info.group === group).map((info) => (
          <SignalRow key={info.key} info={info} manifest={manifest} views={views} />
        ))}
      </ul>
    </section>
  );
}

function Panel({ manifest, views }: { manifest: FleetManifest; views: FleetViews }) {
  const { hiddenByViewer, resetViewer } = useSignalVisibility();
  return (
    <>
      {hiddenByViewer.size > 0 && (
        <p>
          <button type="button" className="fork-filters__clear" onClick={resetViewer}>
            Show everything again
          </button>
        </p>
      )}
      {SIGNAL_GROUPS.map((group) => (
        <SignalGroupSection key={group} group={group} manifest={manifest} views={views} />
      ))}
    </>
  );
}

function Content() {
  const state = useFleetViews();
  if (state.status === "loading") return <Loading label="Loading signals…" />;
  if (state.status === "error") return <ErrorState title="The fork status data could not be loaded." detail={state.message} />;
  const manifest = state.meta?.fleet;
  if (!manifest) return <EmptyState kind="info" title="This dashboard's data was published before signals were listed." body="Every signal is shown, including any you hid here before. The list appears after the next daily collection." />;
  return <Panel manifest={manifest} views={state} />;
}

export function FleetSignals() {
  usePageTitle("Signals");
  return (
    <section className="page overview" aria-labelledby="page-title">
      <h1 id="page-title">Signals</h1>
      <p>
        Every signal this dashboard can track, whether it is collected, and where it shows. The switch on each signal hides it in this browser
        only and never changes a fork's status. To change what everyone sees, propose a change to this dashboard's settings.
      </p>
      <Content />
    </section>
  );
}
