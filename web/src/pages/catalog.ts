import type { NavSection, PageEntry } from "../tenants/types";

export type { NavSection, PageEntry };

export const OVERVIEW: PageEntry = { path: "/", title: "Overview" };

/** Where the Overview lives when a tenant opens on another page, which then owns "/". */
export const OVERVIEW_ALIAS = "/overview";
export const DEFAULT_HOME = "/";

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Health",
    pages: [
      OVERVIEW,
      { path: "/repos", title: "Repositories" },
      { path: "/repo_detail", title: "Repo Detail" },
      { path: "/failing_checks", title: "Failing Checks" },
      { path: "/what_changed", title: "What Changed" },
    ],
  },
  {
    title: "Community",
    pages: [
      { path: "/activity", title: "Activity" },
      { path: "/first_issues", title: "Good First Issues" },
    ],
  },
  {
    title: "Maintenance",
    pages: [
      { path: "/needing_attention", title: "Needing Attention" },
      { path: "/at_risk", title: "At Risk", maintainerOnly: true },
      { path: "/ownership_views", title: "Owners", maintainerOnly: true },
      { path: "/maintenance", title: "Upgrades" },
      { path: "/support_window", title: "Support Window" },
      { path: "/platform", title: "Platform" },
    ],
  },
  {
    title: "Reference",
    pages: [
      { path: "/components", title: "Components" },
      { path: "/glossary", title: "Checks Catalog" },
      { path: "/scoring", title: "How Scoring Works" },
    ],
  },
];

export const ALL_PAGES: PageEntry[] = NAV_SECTIONS.flatMap((section) => section.pages);

export const SUB_PAGES: PageEntry[] = ALL_PAGES.filter((page) => page !== OVERVIEW);

export interface PageVisibility {
  maintainerViews: boolean;
  manifest?: readonly string[];
  home?: string;
}

/** A tenant without a page manifest lists every page. */
export function isListed(path: string, manifest: readonly string[] | undefined): boolean {
  return manifest === undefined || manifest.includes(path);
}

export function isPageVisible(page: PageEntry, { maintainerViews, manifest }: PageVisibility): boolean {
  if (page.maintainerOnly && !maintainerViews) return false;
  return isListed(page.path, manifest);
}

function opensElsewhere(home: string | undefined): home is string {
  return home !== undefined && home !== DEFAULT_HOME;
}

function relocatedOverview(page: PageEntry, home: string | undefined): PageEntry {
  return opensElsewhere(home) && page.path === DEFAULT_HOME ? { ...page, path: OVERVIEW_ALIAS } : page;
}

function homeSectionFirst(sections: NavSection[], home: string | undefined): NavSection[] {
  if (!opensElsewhere(home)) return sections;
  const holdsHome = (section: NavSection) => section.pages.some((page) => page.path === home);
  return [...sections.filter(holdsHome), ...sections.filter((section) => !holdsHome(section))];
}

/** The pages the nav lists; a tenant that opens on another page gets that page's section first and the Overview at its alias. */
export function visibleSections(sections: readonly NavSection[], visibility: PageVisibility): NavSection[] {
  const listed = sections
    .map((section) => ({
      ...section,
      pages: section.pages.filter((page) => isPageVisible(page, visibility)).map((page) => relocatedOverview(page, visibility.home)),
    }))
    .filter((section) => section.pages.length > 0);
  return homeSectionFirst(listed, visibility.home);
}
