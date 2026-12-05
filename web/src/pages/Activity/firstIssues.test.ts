import { describe, expect, it } from "vitest";
import { activitySchema } from "../../data/schemas";
import { labelList, openedText, sortInvites, type Invite } from "./FirstIssues";

function invite(number: number, opened: string, assigned = false): Invite {
  return { repo: "o/a", number, title: "t", url: `https://github.com/o/a/issues/${number}`, labels: [], opened, assigned, replied: false };
}

describe("first issues", () => {
  it("puts free issues first, newest first within each group", () => {
    const sorted = sortInvites([invite(1, "2026-12-01", true), invite(2, "2026-11-01"), invite(3, "2026-12-02")]);
    expect(sorted.map((item) => item.number)).toEqual([3, 2, 1]);
  });

  it("words the age against the collection day", () => {
    expect(openedText("2026-12-06", "2026-12-06")).toBe("opened today");
    expect(openedText("2026-12-05", "2026-12-06")).toBe("opened 1 day ago");
    expect(openedText("2026-11-06", "2026-12-06")).toBe("opened 30 days ago");
    expect(openedText("2026-11-06", undefined)).toBe("opened 2026-11-06");
  });

  it("joins the labels with or", () => {
    expect(labelList(["good first issue", "help wanted"])).toBe("“good first issue” or “help wanted”");
  });

  it("drops a malformed list instead of failing the page", () => {
    const base = { metadata: { schema_version: 1, org: "o", generated_at: "2026-12-06T00:00:00Z", snapshot_timestamp: null, source: "x" }, available: true };
    const bad = activitySchema.safeParse({ ...base, invites: { labels: [], issues: [{ ...invite(1, "2026-12-01"), url: "javascript:alert(1)" }] } });
    expect(bad.success && bad.data.invites).toBeNull();
  });
});
