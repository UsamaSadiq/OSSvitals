import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { fetchDataJson } from "../../data/load";
import { clearFleetViews, useFleetViews } from "./useFleetViews";

const sourceListeners = vi.hoisted(() => new Set<(org: string) => void>());

vi.mock("../../data/load", () => ({
  fetchDataJson: vi.fn(),
  onDataSourceChange: vi.fn((listener: (org: string) => void) => {
    sourceListeners.add(listener);
    return () => sourceListeners.delete(listener);
  }),
}));
vi.mock("../../tenants/context", () => ({ useTenant: () => ({ org: "moneta" }) }));
vi.mock("./schemas", () => {
  const view = (file: string, required: boolean) => ({ file, required, schema: { parse: (raw: unknown) => raw } });
  return {
    FLEET_VIEWS: {
      apps: view("apps.json", true),
      drift: view("drift.json", true),
      history: view("drift_history.json", false),
      updates: view("updates.json", false),
      conflicts: view("conflicts.json", false),
      carried: view("carried.json", false),
      upgrade: view("upgrade.json", false),
      pins: view("pins.json", false),
      meta: view("meta.json", false),
    },
  };
});

const fetchMock = vi.mocked(fetchDataJson);

function serving(source: string): void {
  fetchMock.mockImplementation(async (_org, file) => ({ source, file }));
}

beforeEach(() => {
  clearFleetViews();
  fetchMock.mockReset();
});

it("reloads every view from the new source when its org switches data source", async () => {
  serving("bundled");
  const { result } = renderHook(() => useFleetViews());
  await waitFor(() => expect(result.current).toMatchObject({ status: "ready", apps: { source: "bundled" } }));

  serving("live");
  act(() => sourceListeners.forEach((listener) => listener("moneta")));

  await waitFor(() => expect(result.current).toMatchObject({ status: "ready", apps: { source: "live" } }));
});
