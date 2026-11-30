import { KpiTile, type KpiTone } from "../../../components/KpiTile";
import { applyingAdvisories, driftHeadline, pluralise, type ForkRow } from "../rows";
import type { ConflictRecord } from "../schemas";
import type { SignalKey } from "../signals";
import { NOT_CHECKED_TEXT } from "./primitives";

interface NextSyncTile {
  value: string;
  tone?: KpiTone;
}

export function nextSyncTile(conflict: ConflictRecord | undefined): NextSyncTile | null {
  if (!conflict) return null;
  if (conflict.error) return { value: NOT_CHECKED_TEXT };
  const head = conflict.against_upstream_head;
  if (!head) return null;
  return head.clean ? { value: "No conflicts", tone: "good" } : { value: `${pluralise(head.conflicted_total, "file")} conflict`, tone: "warn" };
}

function daysAgoText(days: number): string {
  return days === 0 ? "today" : `${pluralise(days, "day")} ago`;
}

interface HeadlineKpisProps {
  row: ForkRow;
  conflict: ConflictRecord | undefined;
  shown: (key: SignalKey) => boolean;
}

export function HeadlineKpis({ row, conflict, shown }: HeadlineKpisProps) {
  const { drift } = row;
  const byReleases = shown("release_gap") && Boolean(drift.release_gap);
  const headline = driftHeadline(drift, shown("release_gap"));
  const applying = shown("advisories") ? applyingAdvisories(drift) : null;
  const nextSync = shown("conflicts") ? nextSyncTile(conflict) : null;
  return (
    <div className="app-kpis">
      <KpiTile label={byReleases ? "Releases behind" : "Commits behind"} value={headline.count.toLocaleString()} help={`${headline.count.toLocaleString()} ${headline.text}.`} />
      {applying !== null && <KpiTile label="Advisories that apply" value={applying.toLocaleString()} tone={applying > 0 ? "fail" : undefined} />}
      <KpiTile label="Last upstream sync" value={daysAgoText(drift.days_since_upstream_merge)} />
      <KpiTile label="Our patches" value={drift.ahead_by.toLocaleString()} help="Commits on our release branch that upstream does not have." />
      {nextSync && <KpiTile label="Next sync" value={<span className={nextSync.tone ? undefined : "app-kpis__text"}>{nextSync.value}</span>} tone={nextSync.tone} />}
    </div>
  );
}
