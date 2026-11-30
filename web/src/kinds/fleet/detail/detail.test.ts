import { describe, expect, it } from "vitest";
import { renderPlot } from "../../../components/renderPlot";
import type { DriftRecord, HistoryRow } from "../schemas";
import { advisoryCounts } from "./advisoryCounts";
import { appsBackPath, appsQuery } from "./appsBack";
import { driftChart, driftRows, driftSummary, statusMarks } from "./driftChart";
import { nextSyncTile } from "./HeadlineKpis";

function day(date: string, status: string, behind: number, repo = "a"): HistoryRow {
  return { date, repo, status, behind_by: behind, ahead_by: 1 };
}

const HISTORY = [day("2026-08-02", "stale", 120), day("2026-08-01", "lagging", 100), day("2026-08-03", "critical", 130), day("2026-08-01", "in-sync", 1, "b")];

describe("drift chart", () => {
  it("keeps one fork's days in date order and marks each status change", () => {
    const rows = driftRows(HISTORY, "a");
    expect(rows.map((row) => row.date)).toEqual(["2026-08-01", "2026-08-02", "2026-08-03"]);
    expect(statusMarks(rows).map((row) => row.status)).toEqual(["stale", "critical"]);
  });

  it("describes the trend and the status changes in words", () => {
    expect(driftSummary(driftRows(HISTORY, "a"))).toBe(
      "Commits behind upstream from 100 on 2026-08-01 to 130 on 2026-08-03: falling behind. Status changed to Stale on 2026-08-02, Critical on 2026-08-03.",
    );
  });

  it("names only the latest status changes when there are many", () => {
    const flapping = ["lagging", "stale", "lagging", "stale", "critical"].map((status, index) => day(`2026-08-0${index + 1}`, status, 10));
    expect(driftSummary(flapping)).toContain("Status changed 4 times, most recently to Lagging on 2026-08-03, Stale on 2026-08-04, Critical on 2026-08-05.");
  });

  it("starts the axis at zero and draws one dot mark per status that changed", () => {
    const chart = driftChart(driftRows(HISTORY, "a"));
    expect(chart?.spec.options.y).toMatchObject({ domain: [0, 130] });
    const dots = chart?.spec.marks.filter((mark) => mark.type === "dot") ?? [];
    expect(dots.map((mark) => (mark.type === "dot" ? mark.options.fill : null))).toEqual(["var(--grade-d)", "var(--grade-f)"]);
  });

  it("draws with the shared chart renderer, a line and a dot per status change", () => {
    const chart = driftChart(driftRows(HISTORY, "a"));
    if (!chart) throw new Error("expected a chart");
    const svg = renderPlot(chart.spec, 640, chart.ariaLabel);
    expect(svg.getAttribute("aria-label")).toBe(chart.ariaLabel);
    expect(svg.querySelectorAll("path").length).toBeGreaterThan(0);
    expect(svg.querySelectorAll("circle")).toHaveLength(2);
  });

  it("draws nothing with fewer than two days", () => {
    expect(driftChart(driftRows(HISTORY, "b"))).toBeNull();
    expect(driftChart([])).toBeNull();
  });
});

describe("advisory counts", () => {
  const advisories: NonNullable<DriftRecord["advisories"]> = {
    published: 9,
    since_fork_release: 3,
    severe_since_fork_release: 1,
    affecting_fork_release: 2,
    undetermined_fork_release: 1,
    base_release: "v1.5.0",
    source: "github-published-advisories",
  };

  it("leads with what affects our base and names it only when the release gap is shown", () => {
    expect(advisoryCounts(advisories, true)).toEqual([
      { label: "Affecting v1.5.0, our base", value: 2 },
      { label: "Undetermined for our base", value: 1 },
      { label: "After our latest release", value: 3, severe: 1 },
      { label: "Published in total", value: 9 },
    ]);
    expect(advisoryCounts(advisories, false)[0]?.label).toBe("Affecting the upstream release we are built on");
  });

  it("counts by date when there is no base release", () => {
    const byDate = { ...advisories, base_release: null, since_our_code: 4 };
    expect(advisoryCounts(byDate, true).map((count) => count.label)).toEqual(["After our latest release", "Since the upstream code we ship", "Published in total"]);
  });
});

describe("next sync tile", () => {
  it("says a failed forecast could not be checked instead of calling it clean", () => {
    expect(nextSyncTile({ repo: "a", error: "boom" })).toEqual({ value: "Could not be checked in the last run" });
    expect(nextSyncTile({ repo: "a" })).toBeNull();
    expect(nextSyncTile(undefined)).toBeNull();
  });

  it("counts conflicting files", () => {
    expect(nextSyncTile({ repo: "a", against_upstream_head: { clean: false, conflicted_files: [], conflicted_total: 2 } })).toEqual({ value: "2 files conflict", tone: "warn" });
    expect(nextSyncTile({ repo: "a", against_upstream_head: { clean: true, conflicted_files: [], conflicted_total: 0 } })?.value).toBe("No conflicts");
  });
});

describe("back link to the apps page", () => {
  it("keeps only the apps filters and view from the app's URL", () => {
    expect(appsBackPath("?status=critical&platform=desktop&view=table&utm=x")).toBe("/apps?status=critical&platform=desktop&view=table");
    expect(appsBackPath("")).toBe("/apps");
    expect(appsBackPath("?status=")).toBe("/apps");
  });

  it("carries nothing onto an app link when the apps page has no filters", () => {
    expect(appsQuery("")).toBe("");
    expect(appsQuery("?app=calm")).toBe("?app=calm");
  });
});
