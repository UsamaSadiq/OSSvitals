import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { metadata } from "../../data/fixtures";
import { renderRoute } from "../../test/renderRoute";

const views = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("../../data/useView", () => ({
  useView: (name: string) => views.current[name] ?? { status: "loading", data: undefined, error: undefined },
}));

function ready(data: unknown) {
  return { status: "ready", data, error: undefined };
}

describe("Good First Issues page", () => {
  it("lists the issues under its own title", async () => {
    const issue = { repo: "acme/busy", number: 7, title: "Fix it", url: "https://github.com/acme/busy/issues/7", labels: ["help wanted"], opened: "2026-12-01", assigned: false, replied: false };
    views.current = { first_issues: ready({ metadata: metadata("x"), available: true, collected_at: "2026-12-04T00:00:00Z", labels: ["help wanted"], truncated: true, issues: [issue] }) };
    renderRoute("/first_issues");
    expect(await screen.findByRole("heading", { level: 1, name: "Good First Issues" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#7 Fix it/ })).toHaveAttribute("href", issue.url);
    expect(screen.getByText(/Only the newest 1,000/)).toBeInTheDocument();
  });

  it("says when nothing has been collected yet", async () => {
    views.current = { first_issues: ready({ metadata: metadata("x"), available: false }) };
    renderRoute("/first_issues");
    expect(await screen.findByText("No issues collected yet.")).toBeInTheDocument();
  });
});
