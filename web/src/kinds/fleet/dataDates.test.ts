import { describe, expect, it } from "vitest";
import { dataDates, dataDatesText } from "./dataDates";

const view = (generated_at: string, repos: string[] = ["alpha"]) => ({ metadata: { org: "moneta", generated_at }, records: repos.map((repo) => ({ repo })) });
const views = {
  drift: { ...view("2026-10-12T00:00:00Z"), failed: [] },
  conflicts: view("2026-10-10T00:00:00Z"),
  carried: null,
  upgrade: view("2026-10-08T00:00:00Z"),
};

describe("dataDates", () => {
  it("dates the daily status and each weekly view that loaded", () => {
    expect(dataDatesText(dataDates(views, "alpha", () => true))).toBe("Data as of daily status 2026-10-12, weekly sync forecast 2026-10-10, weekly upgrade risk 2026-10-08.");
  });

  it("leaves out a weekly view whose signal is not shown", () => {
    expect(dataDates(views, "alpha", (key) => key !== "upgrade_risk").map(({ label }) => label)).toEqual(["daily status", "weekly sync forecast"]);
  });

  it("leaves out a weekly view that has no record for this fork", () => {
    expect(dataDates({ ...views, conflicts: view("2026-10-10T00:00:00Z", ["beta"]) }, "alpha", () => true).map(({ label }) => label)).toEqual(["daily status", "weekly upgrade risk"]);
  });
});
