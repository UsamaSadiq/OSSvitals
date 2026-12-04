import { createContext, useContext, type ReactNode } from "react";
import { isListed } from "../pages/catalog";
import type { FreshnessBannerProps } from "./FreshnessBanner";

export interface FooterMeta {
  sourceUrl?: string;
  privacyUrl?: string;
  notice?: string;
}

export interface ProvenanceMeta {
  checksName?: string;
  checksRepoLabel?: string;
  checksRepoUrl?: string;
  dataRepoLabel?: string;
  dataRepoUrl?: string;
  governanceBody?: string;
}

export interface CatalogMeta {
  name?: string;
  browseUrl?: string;
  membershipScope?: string;
  specName?: string;
  specUrl?: string;
}

export interface BrandImage {
  src: string;
  alt: string;
}

export interface Voice {
  allClear?: string;
  notFoundTitle?: string;
  notFoundBody?: string;
  responsiveness?: string;
  invite?: { label: string; url: string };
  playful?: boolean;
}

export interface SiteMeta {
  name: string;
  shortName: string;
  tagline: string;
  title: string;
  pages?: readonly string[];
  /** The page "/" opens on; undefined until meta loads. */
  home?: string;
  /** False while home is only remembered from the last visit, before meta.json says it. */
  homeConfirmed?: boolean;
  logo?: { src: string };
  artwork?: BrandImage;
  /** Icon paths by full repository name (org/repo). */
  repoIcons?: Readonly<Record<string, string>>;
  voice: Voice;
  githubOrg?: string;
  unmaintainedGroup?: string;
  scoresFileUrl?: string;
  provenance: ProvenanceMeta;
  catalog: CatalogMeta;
  footer: FooterMeta;
  featureFlags: {
    enableMaintainerViews: boolean;
    enableWeeklyBulletinExport: boolean;
    enableMyReposFilter: boolean;
    enablePrTemplateGenerator: boolean;
  };
  freshness?: FreshnessBannerProps;
  snapshotDate?: string;
  loadError?: string;
}

export const DEFAULT_SITE_META: SiteMeta = {
  name: "Repository Health Dashboard",
  shortName: "Repository Health",
  tagline: "Health insights for open-source repositories",
  title: "Repo Health",
  provenance: {},
  catalog: {},
  voice: {},
  footer: {
    sourceUrl: "https://github.com/UsamaSadiq/OSSvitals",
    privacyUrl: "https://github.com/UsamaSadiq/OSSvitals/blob/main/docs/PRIVACY.md",
  },
  featureFlags: {
    enableMaintainerViews: true,
    enableWeeklyBulletinExport: true,
    enableMyReposFilter: true,
    enablePrTemplateGenerator: true,
  },
};

const SiteMetaContext = createContext<SiteMeta>(DEFAULT_SITE_META);

export function SiteMetaProvider({ value, children }: { value: SiteMeta; children: ReactNode }) {
  return <SiteMetaContext value={value}>{children}</SiteMetaContext>;
}

export function useSiteMeta(): SiteMeta {
  return useContext(SiteMetaContext);
}

export const CATALOG_PATH = "/components";

export function usePageListed(path: string): boolean {
  return isListed(path, useSiteMeta().pages);
}

export function useGovernanceBody(): string {
  return useSiteMeta().provenance.governanceBody ?? "the maintainers";
}

export function useCatalogName(): string {
  return useSiteMeta().catalog.name ?? "Catalog";
}
