import type { BadgeTone } from "../../components/Badge";
import type { Chart } from "../../components/charts";
import { tipMark } from "../../components/charts";
import type { ActivityMonth, FirstPrOutcome, RepoActivityStatus } from "../../data/schemas";
import { formatNumber, formatPercent } from "../../format";
import { monthLabel } from "../Platform/platformRows";

export interface Series {
  key: string;
  label: string;
  fill: string;
  /** Drawn as a line, so the legend shows a line rather than a square. */
  line?: boolean;
  /** A second cue besides colour, for lines that share a chart. */
  dashed?: boolean;
}

export const OPENED: Series = { key: "opened", label: "Opened", fill: "var(--chart-bar)", line: true };
export const MERGED: Series = { key: "merged", label: "Merged", fill: "var(--cat-2)", line: true, dashed: true };
export const NEW_AUTHORS: Series = { key: "new", label: "First pull request", fill: "var(--cat-2)" };
export const RETURNING_AUTHORS: Series = { key: "returning", label: "Returning", fill: "var(--cat-7)" };

interface Point {
  month: string;
  label: string;
  value: number;
  fill: string;
  tip: string;
}

const HOURS_PER_DAY = 24;

export function formatHours(hours: number | null | undefined): string {
  if (hours == null) return "–";
  if (hours < 1) return "under 1h";
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${formatNumber(hours / HOURS_PER_DAY, 1)} days`;
}

export function shortMonth(month: string): string {
  const [name, year] = monthLabel(month).split(" ");
  return `${name} ${(year ?? "").slice(2)}`;
}

const MAX_MONTH_TICKS = 5;

/** Few enough ticks to fit a phone, always ending on the latest month. */
export function monthTicks(months: readonly string[]): string[] {
  const step = Math.max(1, Math.ceil(months.length / MAX_MONTH_TICKS));
  return months.filter((_, index) => (months.length - 1 - index) % step === 0).map(shortMonth);
}

function point(month: string, series: Series, value: number, noun: string): Point {
  const label = shortMonth(month);
  return { month, label, value, fill: series.fill, tip: `${monthLabel(month)}: ${formatNumber(value)} ${noun}` };
}

function axisOptions(months: readonly ActivityMonth[], yLabel: string, ymax: number) {
  const names = months.map((row) => row.month);
  return {
    height: 260,
    marginLeft: 48,
    marginTop: 20,
    marginBottom: 36,
    x: { type: "point" as const, label: null, domain: names.map(shortMonth), ticks: monthTicks(names), padding: 0.4 },
    y: { label: yLabel, domain: [0, ymax * 1.15 || 1], grid: true },
    color: { type: "identity" as const },
  };
}

export function flowChart(months: readonly ActivityMonth[]): Chart | null {
  if (months.length === 0) return null;
  const opened = months.map((row) => point(row.month, OPENED, row.opened, "opened"));
  const merged = months.map((row) => point(row.month, MERGED, row.merged, "merged"));
  const ymax = Math.max(...opened.map((p) => p.value), ...merged.map((p) => p.value));
  const line = (data: Point[], series: Series) => [
    {
      type: "lineY" as const,
      data,
      options: { x: "label", y: "value", stroke: series.fill, strokeWidth: 2, ...(series.dashed ? { strokeDasharray: "6 4" } : {}) },
    },
    { type: "dot" as const, data, options: { x: "label", y: "value", fill: series.fill, r: 2.5 } },
  ];
  return {
    ariaLabel: `Pull requests opened and merged by month. ${opened.map((p, i) => `${p.tip}, ${merged[i]?.value ?? 0} merged`).join("; ")}`,
    summary: null,
    spec: {
      options: axisOptions(months, "Pull requests", ymax),
      marks: [
        ...line(opened, OPENED),
        ...line(merged, MERGED),
        tipMark([...opened, ...merged], "x", { x: "label", y: "value", title: "tip" }),
      ],
    },
  };
}

export function contributorsChart(months: readonly ActivityMonth[]): Chart | null {
  if (months.length === 0) return null;
  const bars = months.flatMap((row) => [
    point(row.month, RETURNING_AUTHORS, row.returning_authors, "returning contributors"),
    point(row.month, NEW_AUTHORS, row.new_authors, "contributors with a first pull request"),
  ]);
  const ymax = Math.max(...months.map((row) => row.new_authors + row.returning_authors));
  const options = axisOptions(months, "Contributors", ymax);
  return {
    ariaLabel: `Contributors by month. ${months
      .map((row) => `${monthLabel(row.month)}: ${row.new_authors} new, ${row.returning_authors} returning`)
      .join("; ")}`,
    summary: null,
    spec: {
      options: { ...options, x: { ...options.x, type: "band" as const, padding: 0.25 } },
      marks: [
        { type: "barY", data: bars, options: { x: "label", y: "value", fill: "fill", stroke: "var(--surface)", strokeWidth: 2 } },
        tipMark(bars, "x", { x: "label", y: "value", title: "tip" }),
      ],
    },
  };
}

export function responseChart(months: readonly ActivityMonth[]): Chart | null {
  const measured = months.flatMap((row) =>
    row.median_first_response_hours === null
      ? []
      : [{ ...point(row.month, OPENED, row.median_first_response_hours, ""), tip: `${monthLabel(row.month)}: ${formatHours(row.median_first_response_hours)} to a first reply, ${shareText(row.answered_share)} answered` }],
  );
  if (measured.length === 0) return null;
  const ymax = Math.max(...measured.map((p) => p.value));
  return {
    ariaLabel: `Median time to a first reply by month. ${measured.map((p) => p.tip).join("; ")}`,
    summary: null,
    spec: {
      options: axisOptions(months, "Hours to first reply", ymax),
      marks: [
        { type: "lineY", data: measured, options: { x: "label", y: "value", stroke: OPENED.fill, strokeWidth: 2 } },
        { type: "dot", data: measured, options: { x: "label", y: "value", fill: OPENED.fill, r: 2.5 } },
        tipMark(measured, "x", { x: "label", y: "value", title: "tip" }),
      ],
    },
  };
}

export const FUNNEL_LABELS: Record<string, string> = {
  opened: "Opened a pull request",
  got_response: "Got a reply or merge from a maintainer",
  had_merged: "Had one merged",
  came_back: "Opened another after that merge",
};

export const FIRST_PR_LABELS: Record<FirstPrOutcome, string> = {
  merged: "Merged",
  closed: "Closed without merging",
  open_answered: "Open, answered",
  open_recent: "Open, a draft or not waiting long yet",
  waiting: "Open, waiting for a first reply",
};

export const STATUS: Record<RepoActivityStatus, { label: string; tone: BadgeTone; help: string }> = {
  active: { label: "Active", tone: "good", help: "Maintainers merged or replied lately." },
  quiet: { label: "Quiet", tone: "neutral", help: "No merge or reply lately, and nobody is waiting: what a finished, stable project looks like." },
  stalled: { label: "Waiting on a reply", tone: "warn", help: "A contributor's pull request has waited a while without a first reply." },
};

export function shareText(share: number | null | undefined): string {
  return share == null ? "–" : formatPercent(share);
}

export function answeredNote(share: number | null | undefined): string {
  return share == null ? "" : ` ${shareText(share)} of them have had a reply so far; the median counts those.`;
}
