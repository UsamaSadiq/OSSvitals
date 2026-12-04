import { describe, expect, it } from "vitest";
import { contributorsChart, flowChart, formatHours, monthTicks, responseChart, shortMonth } from "./activityRows";
import type { ActivityMonth } from "../../data/schemas";

function month(name: string, hours: number | null = 4): ActivityMonth {
  return {
    month: name,
    opened: 5,
    merged: 4,
    closed_unmerged: 0,
    open_at_end: 1,
    median_first_response_hours: hours,
    answered_share: 0.5,
    median_merge_hours: 6,
    active_authors: 3,
    new_authors: 2,
    returning_authors: 1,
    outside_merged_share: null,
  };
}

describe("activity rows", () => {
  it("formats hours as hours, then days", () => {
    expect(formatHours(null)).toBe("–");
    expect(formatHours(0.4)).toBe("under 1h");
    expect(formatHours(30.4)).toBe("30h");
    expect(formatHours(72)).toBe("3.0 days");
  });

  it("thins month ticks but keeps the latest month", () => {
    const months = Array.from({ length: 24 }, (_, index) => `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`);
    const ticks = monthTicks(months);
    expect(ticks.length).toBeLessThanOrEqual(5);
    expect(ticks.at(-1)).toBe(shortMonth("2026-12"));
  });

  it("returns no chart without months", () => {
    expect(flowChart([])).toBeNull();
    expect(contributorsChart([])).toBeNull();
    expect(responseChart([month("2026-01", null)])).toBeNull();
  });

  it("stacks new and returning contributors per month", () => {
    const chart = contributorsChart([month("2026-01"), month("2026-02")]);
    expect(chart?.ariaLabel).toContain("Jan 2026: 2 new, 1 returning");
  });

  it("charts only the months with a measured reply time", () => {
    const chart = responseChart([month("2026-01", 3), month("2026-02", null)]);
    expect(chart?.ariaLabel).toContain("Jan 2026: 3h to a first reply, 50% answered");
    expect(chart?.ariaLabel).not.toContain("Feb 2026");
  });
});
