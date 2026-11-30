import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { driftSchema, fleetMetaSchema } from "./schemas";

const VIEWS = resolve(__dirname, "../../../../tests/fixtures/moneta/views");

function fixture(file: string) {
  return JSON.parse(readFileSync(resolve(VIEWS, file), "utf8"));
}

describe("fleet view schemas", () => {
  it("accepts the moneta meta fixture, status thresholds included", () => {
    expect(fleetMetaSchema.safeParse(fixture("meta.json")).success).toBe(true);
  });

  it("accepts a status without thresholds, as older manifests publish", () => {
    const meta = { fleet: { signals: {}, statuses: [{ key: "in-sync", label: "In sync" }] } };
    expect(fleetMetaSchema.safeParse(meta).success).toBe(true);
  });

  it("accepts the moneta drift fixture", () => {
    expect(driftSchema.safeParse(fixture("drift.json")).success).toBe(true);
  });
});
