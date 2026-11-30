import { describe, expect, it } from "vitest";
import { dataDates, dataDatesText } from "./dataDates";

const view = (generated_at: string) => ({ metadata: { org: "moneta", generated_at }, records: [] });
const views = {
  drift: { ...view("2026-10-12T00:00:00Z"), failed: [] },
  conflicts: view("2026-10-10T00:00:00Z"),
  carried: null,
  upgrade: view("2026-10-08T00:00:00Z"),
};

describe("dataDates", () => {
  it("dates the daily status and each weekly view that loaded", () => {
    expect(dataDatesText(dataDates(views, () => true))).toBe("Data as of daily status 2026-10-12, weekly sync forecast 2026-10-10, weekly upgrade risk 2026-10-08.");
  });

  it("leaves out a weekly view whose signal is not shown", () => {
    expect(dataDates(views, (key) => key !== "upgrade_risk").map(({ label }) => label)).toEqual(["daily status", "weekly sync forecast"]);
  });
});
