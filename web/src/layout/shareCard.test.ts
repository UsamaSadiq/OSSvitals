import { describe, expect, it } from "vitest";
import { applyShareCard, shareCardFor } from "./shareCard";

const PAGE = `<head>
    <meta property="og:title" content="OSSvitals" />
    <meta property="og:image" content="https://ossvitals.org/og-image.png" />
  </head>`;

describe("share card", () => {
  it("needs a share image under /brand", () => {
    expect(shareCardFor({ name: "N" }, "https://n.ossvitals.org")).toBeNull();
    expect(shareCardFor({ share: { image: "https://evil.example/x.png" } }, "https://n.ossvitals.org")).toBeNull();
    expect(shareCardFor({ name: "N", tagline: "T", share: { image: "/brand/n/share.png" } }, "https://n.ossvitals.org")).toEqual({
      title: "N",
      description: "T",
      image: "https://n.ossvitals.org/brand/n/share.png",
      url: "https://n.ossvitals.org/",
    });
  });

  it("replaces the generic tags, adds the missing ones and escapes values", () => {
    const html = applyShareCard(PAGE, { title: 'Cats & "dogs"', description: "d $& d", image: "https://n/i.png", url: "https://n/" });
    expect(html).toContain('<meta property="og:title" content="Cats &amp; &quot;dogs&quot;" />');
    expect(html).toContain('<meta property="og:image" content="https://n/i.png" />');
    expect(html).not.toContain("og-image.png");
    expect(html).toContain('<meta name="description" content="d $&amp; d" />');
    expect(html.indexOf('name="twitter:image"')).toBeLessThan(html.indexOf("</head>"));
  });

  it("leaves the page alone without a card", () => {
    expect(applyShareCard(PAGE, null)).toBe(PAGE);
  });
});
