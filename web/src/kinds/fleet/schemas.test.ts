import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { driftSchema, fleetMetaSchema } from "./schemas";

const VIEWS = resolve(__dirname, "../../../../tests/fixtures/moneta/views");

function fixture(file: string) {
  return JSON.parse(readFileSync(resolve(VIEWS, file), "utf8"));
}

describe("fleet view schemas", () => {
  it("reads the status thresholds from meta.json", () => {
    const statuses = fleetMetaSchema.parse(fixture("meta.json")).fleet?.statuses ?? [];
    const lagging = statuses.find((status) => status.key === "lagging");
    const critical = statuses.find((status) => status.key === "critical");
    expect(lagging).toMatchObject({ min_version_gap: "minor", min_releases_behind: 3, min_behind: 50 });
    expect(critical?.on_severe_advisory).toBe(true);
  });

  it("accepts a status without thresholds, as older manifests publish", () => {
    const meta = { fleet: { signals: {}, statuses: [{ key: "in-sync", label: "In sync" }] } };
    expect(fleetMetaSchema.safeParse(meta).success).toBe(true);
  });

  it("accepts the moneta drift fixture", () => {
    expect(driftSchema.safeParse(fixture("drift.json")).success).toBe(true);
  });
});
