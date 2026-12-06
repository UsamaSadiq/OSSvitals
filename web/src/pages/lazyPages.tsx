import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import { Loading } from "../components/Loading";

type PageComponent = LazyExoticComponent<ComponentType>;

function lazyPage<Module>(load: () => Promise<Module>, pick: (module: Module) => ComponentType): PageComponent {
  return lazy(() => load().then((module) => ({ default: pick(module) })));
}

export const PORTED_PAGES: Record<string, PageComponent> = {
  "/repos": lazyPage(() => import("./Repos/Repos"), (m) => m.Repos),
  "/needing_attention": lazyPage(() => import("./NeedingAttention/NeedingAttention"), (m) => m.NeedingAttention),
  "/what_changed": lazyPage(() => import("./WhatChanged/WhatChanged"), (m) => m.WhatChanged),
  "/at_risk": lazyPage(() => import("./AtRisk/AtRisk"), (m) => m.AtRisk),
  "/scoring": lazyPage(() => import("./Scoring/Scoring"), (m) => m.Scoring),
  "/failing_checks": lazyPage(() => import("./FailingChecks/FailingChecks"), (m) => m.FailingChecks),
  "/glossary": lazyPage(() => import("./ChecksCatalog/ChecksCatalog"), (m) => m.ChecksCatalog),
  "/components": lazyPage(() => import("./Components/Components"), (m) => m.Components),
  "/maintenance": lazyPage(() => import("./Upgrades/Upgrades"), (m) => m.Upgrades),
  "/support_window": lazyPage(() => import("./SupportWindow/SupportWindow"), (m) => m.SupportWindow),
  "/platform": lazyPage(() => import("./Platform/Platform"), (m) => m.Platform),
  "/ownership_views": lazyPage(() => import("./Owners/Owners"), (m) => m.Owners),
  "/activity": lazyPage(() => import("./Activity/Activity"), (m) => m.Activity),
  "/first_issues": lazyPage(() => import("./FirstIssues/FirstIssues"), (m) => m.FirstIssues),
  "/repo_detail": lazyPage(() => import("./RepoDetail/RepoDetail"), (m) => m.RepoDetail),
};

export function PageLoader({ page: Page }: { page: PageComponent }) {
  return (
    <Suspense fallback={<Loading label="Loading page…" />}>
      <Page />
    </Suspense>
  );
}
