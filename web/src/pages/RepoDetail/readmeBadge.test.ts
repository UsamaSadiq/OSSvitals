import { describe, expect, it } from "vitest";
import { isPreviewHost, publicBadgeDataUrl } from "../../data/org";
import { badgeMarkdown } from "./ReadmeBadge";

describe("README badge", () => {
  it("points at the public data host and site, never a preview", () => {
    expect(publicBadgeDataUrl("necoz", "necoz-oss/is-kit")).toBe("https://data.ossvitals.org/necoz/views/badges/necoz-oss/is-kit.json");
    expect(badgeMarkdown("necoz", "necoz-oss/is-kit")).toBe(
      "[![OSSvitals health](https://img.shields.io/endpoint?url=https%3A%2F%2Fdata.ossvitals.org%2Fnecoz%2Fviews%2Fbadges%2Fnecoz-oss%2Fis-kit.json)](https://necoz.ossvitals.org/repo_detail?repo=necoz-oss%2Fis-kit)",
    );
  });

  it("knows a preview host", () => {
    expect(isPreviewHost("necoz-preview.ossvitals.org")).toBe(true);
    expect(isPreviewHost("necoz.ossvitals.org")).toBe(false);
    expect(isPreviewHost("localhost")).toBe(false);
  });
});
