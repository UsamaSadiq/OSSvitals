import { publicTenants } from "../src/tenants.ts";

describe("publicTenants", () => {
  it("drops private and draft tenants, whose data never reaches the public data host", () => {
    const all = {
      openedx: { kind: "health", site: "https://openedx.ossvitals.org" },
      moneta: { kind: "fleet", site: "https://moneta.ossvitals.org", visibility: "public" },
      globex: { kind: "fleet", site: "https://globex.ossvitals.org", visibility: "private" },
      acme: { kind: "health", site: "https://acme.ossvitals.org", visibility: "draft" },
    } as const;
    expect(Object.keys(publicTenants(all))).toEqual(["openedx", "moneta"]);
  });
});
