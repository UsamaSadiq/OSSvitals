import { PLATFORMS, type Platform } from "./filters";

const WHAT_A_RELEASE_IS: Readonly<Record<Platform, string>> = {
  web: "the source published for that version, not what any particular server is running",
  desktop: "the build people download for that version, not what any particular user has installed",
};

const PLATFORM_PLURALS: Readonly<Record<Platform, string>> = { web: "web apps", desktop: "desktop apps" };

export function releaseNote(platform: Platform): string {
  return `The newest stable tag we cut: ${WHAT_A_RELEASE_IS[platform]}.`;
}

/** One sentence for the platforms on the page, so a web-only tenant never reads about installs. */
export function releaseExplainer(platforms: readonly Platform[]): string {
  const present = PLATFORMS.filter((platform) => platforms.includes(platform));
  const distinct = present.length > 0 ? present : (["web"] as const);
  const only = distinct[0];
  if (distinct.length === 1 && only) return `Release means the newest stable tag we cut: ${WHAT_A_RELEASE_IS[only]}.`;
  const parts = distinct.map((platform) => `for ${PLATFORM_PLURALS[platform]}, ${WHAT_A_RELEASE_IS[platform]}`);
  return `Release means the newest stable tag we cut: ${parts.join("; ")}.`;
}
