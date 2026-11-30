import { advisoryNotice, daysAgoText, pluralise, releaseGapText, sortedForks, type ForkRow, type Status } from "./rows";
import type { ConflictRecord, HistoryRow, UpgradeRecord } from "./schemas";
import type { SignalKey } from "./signals";
import { exploitedNotice } from "./exploited";
import { upgradeNotices } from "./upgrade";
import { licenceNotice } from "./licence";

export interface StatusChange {
  date: string;
  repo: string;
  from: string;
  to: string;
}

export interface TrendPoint {
  date: string;
  behind: number;
}

const byDate = (a: HistoryRow, b: HistoryRow) => a.date.localeCompare(b.date);

function groupByRepo(rows: readonly HistoryRow[]): Map<string, HistoryRow[]> {
  const groups = new Map<string, HistoryRow[]>();
  for (const row of [...rows].sort(byDate)) groups.set(row.repo, [...(groups.get(row.repo) ?? []), row]);
  return groups;
}

export function statusChanges(history: readonly HistoryRow[], limit: number): StatusChange[] {
  const changes = [...groupByRepo(history).values()].flatMap((rows) =>
    rows.flatMap((row, index) => {
      const previous = rows[index - 1];
      return previous && previous.status !== row.status ? [{ date: row.date, repo: row.repo, from: previous.status, to: row.status }] : [];
    }),
  );
  return changes.sort((a, b) => b.date.localeCompare(a.date) || a.repo.localeCompare(b.repo)).slice(0, limit);
}

export function trendDirection(points: readonly TrendPoint[]): "falling-behind" | "catching-up" | "steady" | "unknown" {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || points.length < 2) return "unknown";
  if (last.behind > first.behind) return "falling-behind";
  if (last.behind < first.behind) return "catching-up";
  return "steady";
}

type ShownFilter = (key: SignalKey) => boolean;

const SHOW_ALL: ShownFilter = () => true;

function distanceReason(row: ForkRow, isShown: ShownFilter): string {
  const { drift } = row;
  const gap = isShown("release_gap") ? drift.release_gap : null;
  return gap ? `Built on ${releaseGapText(gap)}` : `${pluralise(drift.behind_by, "commit")} behind upstream, last synced ${daysAgoText(drift.days_since_upstream_merge)}`;
}

interface Issue {
  text: string;
  /** Whether this issue alone puts a fork that is not stale or critical on Needs attention. */
  actionable: boolean;
}

function issue(text: string | null, actionable: boolean): Issue[] {
  return text === null ? [] : [{ text, actionable }];
}

function issuesOf(row: ForkRow, conflict: ConflictRecord | undefined, isShown: ShownFilter, upgrade?: UpgradeRecord): Issue[] {
  const { drift } = row;
  const conflicts = conflict?.against_upstream_head;
  return [
    ...issue(isShown("advisories") ? advisoryNotice(drift, isShown("release_gap")) : null, false),
    ...issue(isShown("ci") && drift.ci?.state === "failing" ? "Checks are failing on our release branch" : null, true),
    ...issue(isShown("fork_release") && drift.fork_release === null ? "We have not cut a release of our own yet" : null, false),
    ...issue(isShown("conflicts") && conflicts && !conflicts.clean ? `Syncing with upstream would conflict on ${pluralise(conflicts.conflicted_total, "file")}` : null, true),
    ...issue(isShown("upstream_activity") && drift.upstream_activity?.quiet ? "Upstream has gone quiet" : null, false),
    ...issue(isShown("licence_watch") ? licenceNotice(drift.licence_watch) : null, true),
    ...issue(isShown("exploitability") ? exploitedNotice(drift.exploitability) : null, true),
    ...(isShown("upgrade_risk") ? upgradeNotices(upgrade).flatMap((text) => issue(text, false)) : []),
  ];
}

/** Everything wrong with a fork beyond how far behind it is. */
export function issueReasons(row: ForkRow, conflict: ConflictRecord | undefined, isShown: ShownFilter = SHOW_ALL, upgrade?: UpgradeRecord): string[] {
  return issuesOf(row, conflict, isShown, upgrade).map((found) => found.text);
}

export function attentionReasons(row: ForkRow, conflict: ConflictRecord | undefined, isShown: ShownFilter = SHOW_ALL, upgrade?: UpgradeRecord): string[] {
  return [distanceReason(row, isShown), ...issueReasons(row, conflict, isShown, upgrade)];
}

const URGENT_STATUSES: readonly string[] = ["critical", "stale"] satisfies readonly Status[];

export interface AttentionViews {
  conflicts: readonly ConflictRecord[];
  upgrade: readonly UpgradeRecord[];
}

export interface AttentionEntry {
  row: ForkRow;
  reasons: string[];
  issues: string[];
  actionable: boolean;
}

interface WeeklyViews {
  conflicts: { records: readonly ConflictRecord[] } | null;
  upgrade: { records: readonly UpgradeRecord[] } | null;
}

export function attentionViews(views: WeeklyViews): AttentionViews {
  return { conflicts: views.conflicts?.records ?? [], upgrade: views.upgrade?.records ?? [] };
}

function byRepo<T extends { repo: string }>(records: readonly T[]): Map<string, T> {
  return new Map(records.map((record) => [record.repo, record]));
}

function needsAttention(entry: AttentionEntry): boolean {
  return URGENT_STATUSES.includes(entry.row.drift.status) || entry.actionable;
}

/** Stale and critical forks, plus any fork with failing checks, a sync conflict, a licence notice or a known exploited
 * advisory, worst first; the one list behind the page and every count of it. */
export function attentionEntries(forks: readonly ForkRow[], views: AttentionViews, isShown: ShownFilter = SHOW_ALL): AttentionEntry[] {
  const conflicts = byRepo(views.conflicts);
  const upgrades = byRepo(views.upgrade);
  return sortedForks(forks, isShown("release_gap"))
    .map((row) => {
      const found = issuesOf(row, conflicts.get(row.app.repo), isShown, upgrades.get(row.app.repo));
      const issues = found.map((each) => each.text);
      return { row, issues, actionable: found.some((each) => each.actionable), reasons: [distanceReason(row, isShown), ...issues] };
    })
    .filter(needsAttention);
}
