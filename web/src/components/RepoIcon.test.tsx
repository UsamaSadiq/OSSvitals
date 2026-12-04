import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_META, SiteMetaProvider } from "../layout/siteMeta";
import { RepoName } from "./RepoName";

function renderName(name: string) {
  return render(
    <SiteMetaProvider value={{ ...DEFAULT_SITE_META, repoIcons: { "necoz-oss/is-kit": "/brand/necoz/repos/is-kit.png" } }}>
      <RepoName name={name} />
    </SiteMetaProvider>,
  );
}

describe("RepoName icons", () => {
  it("puts a repository's own icon before its name", () => {
    const { container } = renderName("necoz-oss/is-kit");
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/brand/necoz/repos/is-kit.png");
    expect(container.textContent).toBe("necoz-oss/is-kit");
  });

  it("shows no icon for a repository without one", () => {
    expect(renderName("necoz-oss/safe-paste").container.querySelector("img")).toBeNull();
  });
});
