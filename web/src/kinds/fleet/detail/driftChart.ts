import { tipMark, type Chart } from "../../../components/charts";
import type { MarkSpec } from "../../../components/chartSpec";
import { trendDirection } from "../insights";
import { isStatus, pluralise, STATUS_LABELS, STATUS_ORDER, type Status } from "../rows";
import type { HistoryRow } from "../schemas";
import type { SwatchItem } from "./primitives";

const STATUS_FILL: Readonly<Record<Status, string>> = {
  "in-sync": "var(--grade-a)",
  lagging: "var(--grade-c)",
  stale: "var(--grade-d)",
  critical: "var(--grade-f)",
};

const DIRECTION_TEXT = {
  "falling-behind": "falling behind",
  "catching-up": "catching up",
  steady: "holding steady",
  unknown: "not enough history yet",
} as const;

function statusName(status: string): string {
  return isStatus(status) ? STATUS_LABELS[status] : status;
}

export function driftRows(history: readonly HistoryRow[], repo: string): HistoryRow[] {
  return history.filter((row) => row.repo === repo).sort((a, b) => a.date.localeCompare(b.date));
}

export function statusMarks(rows: readonly HistoryRow[]): HistoryRow[] {
  return rows.filter((row, index) => {
    const previous = rows[index - 1];
    return previous !== undefined && previous.status !== row.status;
  });
}

export function driftSummary(rows: readonly HistoryRow[]): string {
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return "No history yet.";
  const direction = trendDirection(rows.map((row) => ({ date: row.date, behind: row.behind_by })));
  const trend = `Commits behind upstream from ${first.behind_by.toLocaleString()} on ${first.date} to ${last.behind_by.toLocaleString()} on ${last.date}: ${DIRECTION_TEXT[direction]}.`;
  return `${trend}${changesText(statusMarks(rows))}`;
}

const NAMED_CHANGES = 3;

function changesText(marks: readonly HistoryRow[]): string {
  const named = marks.slice(-NAMED_CHANGES).map((row) => `${statusName(row.status)} on ${row.date}`).join(", ");
  if (marks.length === 0) return "";
  if (marks.length <= NAMED_CHANGES) return ` Status changed to ${named}.`;
  return ` Status changed ${marks.length} times, most recently to ${named}.`;
}

export function statusLegend(rows: readonly HistoryRow[]): SwatchItem[] {
  const changedTo = new Set(statusMarks(rows).map((row) => row.status));
  return STATUS_ORDER.filter((status) => changedTo.has(status)).map((status) => ({ label: `Changed to ${STATUS_LABELS[status]}`, color: STATUS_FILL[status] }));
}

function chartPoint(row: HistoryRow) {
  return { date: new Date(row.date), behind: row.behind_by, tip: `${row.date}\n${pluralise(row.behind_by, "commit")} behind, ${statusName(row.status)}` };
}

function statusDots(rows: readonly HistoryRow[]): MarkSpec[] {
  const marks = statusMarks(rows);
  return STATUS_ORDER.flatMap((status) => {
    const data = marks.filter((row) => row.status === status).map(chartPoint);
    return data.length > 0 ? [{ type: "dot" as const, data, options: { x: "date", y: "behind", r: 5, fill: STATUS_FILL[status], stroke: "var(--surface)", strokeWidth: 2 } }] : [];
  });
}

export function driftChart(rows: readonly HistoryRow[]): Chart | null {
  if (rows.length < 2) return null;
  const points = rows.map(chartPoint);
  const top = Math.max(1, ...rows.map((row) => row.behind_by));
  const summary = driftSummary(rows);
  return {
    ariaLabel: summary,
    summary,
    spec: {
      options: {
        height: 180,
        marginLeft: 48,
        x: { label: null },
        y: { domain: [0, top], nice: true, grid: true, label: "Commits behind" },
      },
      marks: [
        { type: "ruleY", data: [0], options: {} },
        { type: "lineY", data: points, options: { x: "date", y: "behind", stroke: "var(--chart-bar)", strokeWidth: 2 } },
        ...statusDots(rows),
        tipMark(points, "x", { x: "date", y: "behind", title: "tip" }),
      ],
    },
  };
}
