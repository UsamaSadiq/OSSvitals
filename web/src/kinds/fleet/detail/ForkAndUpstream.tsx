import type { ReactNode } from "react";
import { contributorsText, healthNotes } from "../health";
import { licenceHistoryUrl, licenceNotice } from "../licence";
import { platformOf } from "../filters";
import { releaseUrl } from "../paths";
import { releaseNote } from "../releaseWording";
import { formatDay, pluralise, type ForkRow } from "../rows";
import type { DriftRecord } from "../schemas";
import type { SignalKey } from "../signals";
import { DetailSection, external, KeyValueTable, NOT_CHECKED_TEXT, SubSection, type KeyValueItem } from "./primitives";

export const FORK_UPSTREAM_SECTION = { id: "fork-upstream", label: "Our fork and upstream" } as const;

const CI_TEXT = { passing: "Passing", failing: "Failing", pending: "Running", none: "No checks" } as const;

type Shown = (key: SignalKey) => boolean;
type Health = NonNullable<DriftRecord["upstream_health"]>;

function present<Value>(shown: Shown, key: SignalKey, value: Value | undefined): value is Value {
  return shown(key) && value !== undefined;
}

function releaseText(release: DriftRecord["fork_release"]): string {
  return release ? `${release.tag}${release.date ? ` (${formatDay(release.date)})` : ""}` : "none yet";
}

function ourRelease(release: DriftRecord["fork_release"], fullName: string | undefined): ReactNode {
  return release && fullName ? external(releaseUrl(fullName, release.tag), releaseText(release)) : releaseText(release);
}

function maintainersText(maintainers: NonNullable<DriftRecord["maintainers"]>): string {
  if (maintainers.length === 0) return "No pull requests merged in our fork yet";
  return maintainers.map(({ login, merged }) => `${login} (${merged})`).join(", ");
}

function pullsValue(pulls: NonNullable<DriftRecord["pull_requests"]>): ReactNode {
  return (
    <>
      {pulls.open}
      {pulls.sync_pull && <> · {external(pulls.sync_pull.url, `upstream sync open (#${pulls.sync_pull.number})`)}</>}
    </>
  );
}

function ourForkItems(row: ForkRow, fullName: string | undefined, shown: Shown): KeyValueItem[] {
  const { drift } = row;
  const items: (KeyValueItem | null)[] = [
    present(shown, "fork_release", drift.fork_release) ? { term: "Our latest release", value: ourRelease(drift.fork_release, fullName), note: releaseNote(platformOf(row)) } : null,
    shown("fork_release") && drift.release_candidate ? { term: "Release candidate pending", value: drift.release_candidate.tag } : null,
    shown("promotion") && drift.promotion ? { term: "Not yet promoted", value: `${pluralise(drift.promotion.unpromoted_commits, "commit")} on staging not yet released` } : null,
    present(shown, "ci", drift.ci) ? { term: "Checks on our release branch", value: drift.ci ? CI_TEXT[drift.ci.state] : NOT_CHECKED_TEXT } : null,
    present(shown, "pull_requests", drift.pull_requests) ? { term: "Open pull requests", value: drift.pull_requests ? pullsValue(drift.pull_requests) : NOT_CHECKED_TEXT } : null,
    present(shown, "maintainers", drift.maintainers)
      ? {
          term: "Maintainers",
          value: drift.maintainers ? maintainersText(drift.maintainers) : NOT_CHECKED_TEXT,
          note: "Everyone who has merged a pull request into our release branch, with how many. Upstream maintainers are not included.",
        }
      : null,
  ];
  return items.filter((item): item is KeyValueItem => item !== null);
}

function upstreamReleaseItems(row: ForkRow): KeyValueItem[] {
  const { app, drift } = row;
  const latest = drift.upstream_release && app.upstream_url ? external(`${app.upstream_url}/releases`, releaseText(drift.upstream_release)) : "–";
  const lag = drift.release_lag;
  const newer = lag?.upstream_ahead_of_our_release_days != null ? `Upstream's newest is ${pluralise(lag.upstream_ahead_of_our_release_days, "day")} newer than ours.` : undefined;
  return [
    { term: "Upstream latest release", value: latest },
    ...(lag ? [{ term: "Upstream releases since our last sync", value: lag.upstream_releases_since_sync.toLocaleString(), note: newer }] : []),
  ];
}

function HealthStats({ health }: { health: Health }) {
  const contributors = health.contributors;
  const stats = [
    contributors ? { value: contributors.people, label: contributors.people === 1 ? "person committed" : "people committed" } : null,
    contributors?.half_of_commits_by ? { value: contributors.half_of_commits_by, label: "made half the commits" } : null,
    { value: health.releases.last_year, label: health.releases.last_year === 1 ? "release last year" : "releases last year" },
  ].filter((stat): stat is { value: number; label: string } => stat !== null);
  return (
    <ul className="mini-stats">
      {stats.map(({ value, label }) => (
        <li key={label}>
          <strong>{value.toLocaleString()}</strong> {label}
        </li>
      ))}
    </ul>
  );
}

function healthItem(row: ForkRow): KeyValueItem {
  const health = row.drift.upstream_health;
  if (!health) return { term: "Upstream health", value: NOT_CHECKED_TEXT };
  const notes = [contributorsText(health.contributors), ...healthNotes(health, row.app.upstream_branch)];
  return {
    term: "Upstream health",
    value: <HealthStats health={health} />,
    note: notes.map((note) => (
      <span key={note} className="kv-row__line">
        {note}
      </span>
    )),
  };
}

function licenceItem(row: ForkRow): KeyValueItem {
  const { app, drift } = row;
  const watch = drift.licence_watch;
  if (!watch) return { term: "Upstream licence", value: NOT_CHECKED_TEXT };
  const branch = app.upstream_branch ?? "";
  const file = watch.path && app.upstream_url ? external(licenceHistoryUrl(app.upstream_url, branch, watch.path), `${watch.path} on ${branch}`) : null;
  const value = watch.present ? (
    <>
      {watch.spdx ?? "Not recognised by GitHub"}
      {file && <> ({file})</>}
    </>
  ) : (
    `No licence file on ${branch}`
  );
  return { term: "Upstream licence", value, note: licenceNotice(watch) ?? undefined };
}

function activityItem(activity: DriftRecord["upstream_activity"]): KeyValueItem {
  if (!activity) return { term: "Upstream activity", value: NOT_CHECKED_TEXT };
  return { term: "Upstream activity", value: `Last push ${formatDay(activity.pushed_at)}${activity.quiet ? " (quiet)" : ""}` };
}

function upstreamItems(row: ForkRow, shown: Shown): KeyValueItem[] {
  const { drift } = row;
  return [
    ...(present(shown, "upstream_release", drift.upstream_release) ? upstreamReleaseItems(row) : []),
    ...(present(shown, "upstream_activity", drift.upstream_activity) ? [activityItem(drift.upstream_activity)] : []),
    ...(present(shown, "upstream_health", drift.upstream_health) ? [healthItem(row)] : []),
    ...(present(shown, "licence_watch", drift.licence_watch) ? [licenceItem(row)] : []),
  ];
}

function Column({ id, title, items }: { id: string; title: string; items: readonly KeyValueItem[] }) {
  if (items.length === 0) return null;
  return (
    <SubSection id={id} title={title}>
      <KeyValueTable label={title} items={items} />
    </SubSection>
  );
}

export function hasForkAndUpstream(row: ForkRow, fullName: string | undefined, shown: Shown): boolean {
  return ourForkItems(row, fullName, shown).length + upstreamItems(row, shown).length > 0;
}

export function ForkAndUpstream({ row, fullName, shown }: { row: ForkRow; fullName: string | undefined; shown: Shown }) {
  if (!hasForkAndUpstream(row, fullName, shown)) return null;
  return (
    <DetailSection id={FORK_UPSTREAM_SECTION.id} title={FORK_UPSTREAM_SECTION.label}>
      <div className="app-columns">
        <Column id="fork-heading" title="Our fork" items={ourForkItems(row, fullName, shown)} />
        <Column id="upstream-heading" title="Upstream" items={upstreamItems(row, shown)} />
      </div>
    </DetailSection>
  );
}
