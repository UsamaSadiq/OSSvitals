import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { metadata } from "../../data/fixtures";
import type { ActivityMonth, ActivityView, ViewName } from "../../data/schemas";
import type { ViewState } from "../../data/useView";
import { renderRoute } from "../../test/renderRoute";

const views = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("../../data/useView", () => ({
  useView: (name: string) => views.current[name] ?? { status: "loading", data: undefined, error: undefined },
}));

function ready<Name extends ViewName>(data: unknown): ViewState<Name> {
  return { status: "ready", data, error: undefined } as ViewState<Name>;
}

function month(name: string, overrides: Partial<ActivityMonth> = {}): ActivityMonth {
  return {
    month: name,
    opened: 10,
    merged: 8,
    closed_unmerged: 1,
    open_at_end: 2,
    median_first_response_hours: 5,
    answered_share: 0.8,
    median_merge_hours: 12,
    active_authors: 4,
    new_authors: 3,
    returning_authors: 1,
    outside_merged_share: 0.5,
    ...overrides,
  };
}

function report(overrides: Partial<ActivityView> = {}): ActivityView {
  return {
    metadata: metadata("Pull requests, comments and reviews from the GitHub API"),
    available: true,
    collected_at: "2026-12-04T09:00:00+00:00",
    refreshed_at: null,
    since: "2025-12-04",
    until: "2026-12-04",
    note: "Pull requests only.",
    thresholds: { quiet_days: 30, waiting_days: 14, recent_days: 90 },
    totals: {
      prs: 40,
      merged: 30,
      authors: 12,
      outside_authors: 10,
      authors_recent: 9,
      new_authors_recent: 6,
      median_first_response_hours_recent: 8.2,
      answered_share_recent: 0.75,
      median_merge_hours_recent: 72,
    },
    months: [month("2026-10"), month("2026-11", { opened: 20 }), month("2026-12", { median_first_response_hours: null })],
    funnel: {
      steps: [
        { step: "opened", accounts: 10, share: 1 },
        { step: "got_response", accounts: 9, share: 0.9 },
        { step: "had_merged", accounts: 8, share: 0.8 },
        { step: "came_back", accounts: 3, share: 0.3 },
      ],
    },
    first_prs: { total: 10, outcomes: { merged: 7, closed: 1, open_answered: 1, open_recent: 0, waiting: 1 }, median_first_response_hours: 0.5, answered_share: 0.9 },
    repos: [
      { repo_name: "acme/busy", status: "active", prs_recent: 30, merged_recent: 25, authors_recent: 8, open_prs: 2, waiting_prs: 0, median_first_response_hours_recent: 3, last_merge: "2026-12-03" },
      { repo_name: "acme/done", status: "quiet", prs_recent: 0, merged_recent: 0, authors_recent: 0, open_prs: 0, waiting_prs: 0, median_first_response_hours_recent: null, last_merge: "2025-06-01" },
      { repo_name: "acme/stuck", status: "stalled", prs_recent: 1, merged_recent: 0, authors_recent: 1, open_prs: 1, waiting_prs: 1, median_first_response_hours_recent: null, last_merge: null },
    ],
    ...overrides,
  };
}

function setView(view: ActivityView) {
  views.current = { activity: ready(view) };
}

function setFirstIssues(fields: Record<string, unknown>) {
  const view = { metadata: metadata("Open issues"), available: true, collected_at: "2026-12-04T09:00:00+00:00", ...fields };
  views.current = { ...views.current, first_issues: ready(view) };
}

beforeEach(() => setView(report()));

describe("Activity", () => {
  it("says when nothing has been collected yet", async () => {
    setView({ metadata: metadata("x"), available: false });
    renderRoute("/activity");
    expect(await screen.findByText("No activity collected yet.")).toBeInTheDocument();
  });

  it("shows the headline numbers for the recent window", async () => {
    renderRoute("/activity");
    expect(await screen.findByText("Pull requests, last 90 days")).toBeInTheDocument();
    expect(screen.getByText("31")).toBeInTheDocument();
    expect(screen.getByText("8h")).toBeInTheDocument();
    expect(screen.getByText("3.0 days")).toBeInTheDocument();
    expect(screen.getByText(/6 opened their first pull request/)).toBeInTheDocument();
  });

  it("draws the three monthly charts", async () => {
    renderRoute("/activity");
    expect(await screen.findByRole("heading", { name: "Pull requests" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Contributors" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Responsiveness" })).toBeInTheDocument();
    expect(screen.getByText("First pull request")).toBeInTheDocument();
  });

  it("explains an empty chart instead of drawing one", async () => {
    setView(report({ months: [month("2026-12", { median_first_response_hours: null })] }));
    renderRoute("/activity");
    expect(await screen.findByText("Not enough pull requests to chart yet.")).toBeInTheDocument();
  });

  it("walks the newcomer funnel and first pull request outcomes", async () => {
    renderRoute("/activity");
    const funnel = await screen.findByRole("table", { name: "Contributor funnel" });
    expect(within(funnel).getByText("Opened another after that merge")).toBeInTheDocument();
    expect(within(funnel).getByText("30%")).toBeInTheDocument();
    expect(screen.getByText("Open, waiting for a first reply")).toBeInTheDocument();
    expect(screen.getByText(/first pull request: under 1h/)).toBeInTheDocument();
    expect(screen.getByText(/90% of them have had a reply so far/)).toBeInTheDocument();
  });

  it("tells quiet repos from ones waiting on a reply", async () => {
    renderRoute("/activity");
    expect(await screen.findByText("Quiet")).toBeInTheDocument();
    expect(screen.getByText("Waiting on a reply")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
  });

  it("lists good first issues, free ones first, and links each to GitHub", async () => {
    const invite = (number: number, opened: string, assigned: boolean) => ({
      repo: "acme/busy",
      number,
      title: `Fix thing ${number}`,
      url: `https://github.com/acme/busy/issues/${number}`,
      labels: ["good first issue"],
      opened,
      assigned,
      replied: number === 2,
    });
    setFirstIssues({ labels: ["good first issue", "help wanted"], issues: [invite(1, "2026-12-01", true), invite(2, "2026-11-20", false)] });
    renderRoute("/activity");
    const section = (await screen.findByRole("heading", { name: "Good first issues" })).closest("section")!;
    const links = within(section).getAllByRole("link").filter((link) => link.getAttribute("href")?.includes("/issues/"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://github.com/acme/busy/issues/2", "https://github.com/acme/busy/issues/1"]);
    expect(within(section).getByText(/1 is free to pick up/)).toBeInTheDocument();
    expect(within(section).getByText("opened 14 days ago")).toBeInTheDocument();
    expect(within(section).getByText("Taken")).toBeInTheDocument();
    expect(within(section).getByText("a maintainer has replied")).toBeInTheDocument();
  });

  it("says so when no issue is labelled for newcomers", async () => {
    setFirstIssues({ labels: ["good first issue"], issues: [] });
    renderRoute("/activity");
    expect(await screen.findByText("No issues are labelled for newcomers right now.")).toBeInTheDocument();
  });

  it("leaves the section out when the list is missing or broken", async () => {
    views.current = { ...views.current, first_issues: { status: "error", data: undefined, error: new Error("bad") } };
    renderRoute("/activity");
    await screen.findByRole("heading", { name: "Pull requests" });
    expect(screen.queryByRole("heading", { name: "Good first issues" })).not.toBeInTheDocument();
  });
});
