import { ChartFigure } from "../../../components/ChartFigure";
import { formatDay, GAP_TEXT, pluralise, type ForkRow } from "../rows";
import type { HistoryRow, ReleaseGap } from "../schemas";
import type { SignalKey } from "../signals";
import { driftChart, driftRows, statusLegend } from "./driftChart";
import { DetailSection, SubSection, SwatchLegend } from "./primitives";

export const WHERE_SECTION = { id: "where", label: "Where we are" } as const;

function Stop({ label, tag, latest = false }: { label: string; tag: string; latest?: boolean }) {
  return (
    <li className={latest ? "version-track__stop version-track__stop--latest" : "version-track__stop"}>
      <span className="version-track__label">{label}</span>
      <strong>{tag}</strong>
    </li>
  );
}

function Track({ gap }: { gap: ReleaseGap }) {
  if (gap.releases_behind === 0) {
    return (
      <ol className="version-track" aria-label="Version track">
        <Stop label="Our base, upstream's latest" tag={gap.base} latest />
      </ol>
    );
  }
  return (
    <>
      <ol className="version-track" aria-label="Version track">
        <Stop label="Our base" tag={gap.base} />
        <li className="version-track__gap">{`${pluralise(gap.releases_behind, "release")} behind, ${GAP_TEXT[gap.level]}`}</li>
        <Stop label="Upstream latest" tag={gap.latest} latest />
      </ol>
      <p className="caption">{`The oldest upstream release we lack came out ${pluralise(gap.days_behind, "day")} ago.`}</p>
    </>
  );
}

function VersionTrack({ gap }: { gap: ReleaseGap | null }) {
  return (
    <SubSection id="track-heading" title="Built on upstream">
      {gap ? <Track gap={gap} /> : <p>No upstream release found in our history</p>}
    </SubSection>
  );
}

function commitCounts(row: ForkRow, shown: (key: SignalKey) => boolean): string[] {
  const { app, drift } = row;
  const branch = app.upstream_branch ? ` ${app.upstream_branch}` : "";
  const release = shown("upstream_release") && drift.behind_release != null && drift.upstream_release ? `${pluralise(drift.behind_release, "commit")} behind ${drift.upstream_release.tag}` : null;
  return [
    `${pluralise(drift.behind_by, "commit")} behind upstream${branch}`,
    release,
    `${pluralise(drift.ahead_by, "commit")} of our own`,
    `Last synced ${formatDay(drift.last_upstream_merge)}`,
  ].filter((text): text is string => text !== null);
}

function DriftTrend({ rows }: { rows: readonly HistoryRow[] }) {
  const chart = driftChart(rows);
  return (
    <SubSection id="drift-heading" title="Drift over time">
      {rows.length === 0 && <p className="caption">No history yet.</p>}
      {rows.length === 1 && <p className="caption">The trend appears once there are two days of history.</p>}
      {chart && <ChartFigure chart={chart} className="chart app-drift-chart" />}
      {chart && <SwatchLegend label="Status change markers" items={statusLegend(rows)} />}
    </SubSection>
  );
}

interface WhereWeAreProps {
  row: ForkRow;
  history: readonly HistoryRow[];
  shown: (key: SignalKey) => boolean;
}

export function WhereWeAre({ row, history, shown }: WhereWeAreProps) {
  const gap = row.drift.release_gap;
  return (
    <DetailSection id={WHERE_SECTION.id} title={WHERE_SECTION.label}>
      {shown("release_gap") && gap !== undefined && <VersionTrack gap={gap} />}
      <ul className="app-counts" aria-label="Commit counts">
        {commitCounts(row, shown).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      <DriftTrend rows={driftRows(history, row.app.repo)} />
    </DetailSection>
  );
}
