import { useId } from "react";
import { Link } from "react-router";
import { CheckIcon } from "../../components/icons";
import { formatNumber } from "../../format";
import type { FreshnessBannerProps } from "../../layout/FreshnessBanner";
import { countText, FAILING_JOBS, REPOSITORIES, type CountNoun } from "../../layout/navCounts";
import { PageIcon } from "../../layout/navIcons";
import { CATALOG_PATH, usePageListed, useSiteMeta } from "../../layout/siteMeta";
import {
  useAtRiskCount,
  useAttentionCount,
  useCatalogProblemCount,
  useFailingUpgradeCount,
} from "../../layout/usePageCounts";

type FreshnessLevel = FreshnessBannerProps["level"];

export interface TriageItem {
  path: string;
  title: string;
  description: string;
  noun: CountNoun;
}

export const TRIAGE_ITEMS = {
  attention: {
    path: "/needing_attention",
    title: "Needing attention",
    description: "Repositories the attention rules flag for action.",
    noun: REPOSITORIES,
  },
  atRisk: {
    path: "/at_risk",
    title: "At risk",
    description: "Production or release repositories with ownership or activity risk.",
    noun: REPOSITORIES,
  },
  upgrades: {
    path: "/maintenance",
    title: "Upgrade jobs failing",
    description: "Requirements upgrade workflows whose latest runs fail.",
    noun: FAILING_JOBS,
  },
  catalog: {
    path: CATALOG_PATH,
    title: "Catalog problems",
    description: "Repositories whose catalog-info.yaml has a problem to fix.",
    noun: REPOSITORIES,
  },
} satisfies Record<string, TriageItem>;

export function triageLabel(item: TriageItem, count: number): string {
  return `${item.title}: ${countText(count, item.noun)}`;
}

export const DEFAULT_ALL_CLEAR = "Nothing to act on right now.";

/** A zero is good news only when the data behind it is current; a stale zero may just be a missed run. */
export function isAllClear(count: number, freshness: FreshnessLevel | undefined): boolean {
  return count === 0 && freshness !== "stale" && freshness !== "critical";
}

function TriageCard({ item, count }: { item: TriageItem; count: number | null }) {
  const descriptionId = useId();
  const { freshness, voice } = useSiteMeta();
  if (count === null) return null;
  const clear = isAllClear(count, freshness?.level);
  return (
    <li>
      <Link
        className={clear ? "triage-card triage-card--clear" : "triage-card"}
        to={item.path}
        aria-label={triageLabel(item, count)}
        aria-describedby={descriptionId}
      >
        <span className="triage-card__head">
          {clear ? <CheckIcon className="triage-card__icon" /> : <PageIcon path={item.path} className="triage-card__icon" />}
          <span className="triage-card__title">{item.title}</span>
        </span>
        <span className="triage-card__count">{formatNumber(count)}</span>
        <span className="triage-card__description" id={descriptionId}>
          {clear ? (voice.allClear ?? DEFAULT_ALL_CLEAR) : item.description}
        </span>
      </Link>
    </li>
  );
}

function AttentionCard() {
  return <TriageCard item={TRIAGE_ITEMS.attention} count={useAttentionCount()} />;
}

function AtRiskCard() {
  return <TriageCard item={TRIAGE_ITEMS.atRisk} count={useAtRiskCount()} />;
}

function UpgradesCard() {
  return <TriageCard item={TRIAGE_ITEMS.upgrades} count={useFailingUpgradeCount()} />;
}

function CatalogCard() {
  return <TriageCard item={TRIAGE_ITEMS.catalog} count={useCatalogProblemCount()} />;
}

export function TriageCards() {
  const { featureFlags } = useSiteMeta();
  const attentionListed = usePageListed(TRIAGE_ITEMS.attention.path);
  const atRiskListed = usePageListed(TRIAGE_ITEMS.atRisk.path) && featureFlags.enableMaintainerViews;
  const upgradesListed = usePageListed(TRIAGE_ITEMS.upgrades.path);
  const catalogListed = usePageListed(TRIAGE_ITEMS.catalog.path);
  return (
    <section className="overview-section triage" aria-label="Triage">
      <ul className="triage-grid">
        {attentionListed && <AttentionCard />}
        {atRiskListed && <AtRiskCard />}
        {upgradesListed && <UpgradesCard />}
        {catalogListed && <CatalogCard />}
      </ul>
    </section>
  );
}
