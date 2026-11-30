import { KpiTile, type KpiTone } from "../../../components/KpiTile";
import { applyingAdvisories, daysAgoText, driftHeadline, pluralise, type ForkRow } from "../rows";
import type { ConflictRecord, DriftRecord } from "../schemas";
import type { SignalKey } from "../signals";
import { NOT_CHECKED_TEXT } from "./primitives";

interface TextTile {
  value: string;
  tone?: KpiTone;
}

export function nextSyncTile(conflict: ConflictRecord | undefined): TextTile | null {
  if (!conflict) return null;
  if (conflict.error) return { value: NOT_CHECKED_TEXT };
  const head = conflict.against_upstream_head;
  if (!head) return null;
  return head.clean ? { value: "No conflicts", tone: "good" } : { value: `${pluralise(head.conflicted_total, "file")} conflict`, tone: "warn" };
}

export function advisoriesTile(drift: DriftRecord): TextTile | null {
  if (drift.advisories === undefined) return null;
  if (drift.advisories === null) return { value: NOT_CHECKED_TEXT };
  const applying = applyingAdvisories(drift) ?? 0;
  return { value: applying.toLocaleString(), tone: applying > 0 ? "fail" : undefined };
}

function TileText({ tile }: { tile: TextTile }) {
  return tile.value === NOT_CHECKED_TEXT ? <span className="app-kpis__text">{tile.value}</span> : <>{tile.value}</>;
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
  const advisories = shown("advisories") ? advisoriesTile(drift) : null;
  const nextSync = shown("conflicts") ? nextSyncTile(conflict) : null;
  return (
    <div className="app-kpis">
      <KpiTile label={byReleases ? "Releases behind" : "Commits behind"} value={headline.count.toLocaleString()} help={`${headline.count.toLocaleString()} ${headline.text}.`} />
      {advisories && <KpiTile label="Advisories that apply" value={<TileText tile={advisories} />} tone={advisories.tone} />}
      <KpiTile label="Last upstream sync" value={daysAgoText(drift.days_since_upstream_merge)} />
      <KpiTile label="Our patches" value={drift.ahead_by.toLocaleString()} help="Commits on our release branch that upstream does not have." />
      {nextSync && <KpiTile label="Next sync" value={<TileText tile={nextSync} />} tone={nextSync.tone} />}
    </div>
  );
}
