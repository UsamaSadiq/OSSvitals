import { CodeText } from "../../components/CodeText";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { KpiTile } from "../../components/KpiTile";
import { Loading } from "../../components/Loading";
import { QuerySelect, useQueryValue } from "../../components/QuerySelect";
import type { ComponentsView } from "../../data/schemas";
import { useView } from "../../data/useView";
import { formatNumber, refreshedNote } from "../../format";
import { membershipNote } from "../../layout/catalogCopy";
import { usePageTitle } from "../../layout/pageTitle";
import { useSiteMeta, type CatalogMeta } from "../../layout/siteMeta";
import { SiteFreshnessBanner } from "../../layout/SiteFreshnessBanner";
import { ComponentsTable } from "./ComponentTables";
import { FindingCards } from "./FindingCards";
import { RelationGroups } from "./RelationGroups";
import {
  ALL,
  collectedLabel,
  declaredComponents,
  filterComponents,
  filterOptions,
  relationsSummary,
  RELEASE_OPTIONS,
  type ComponentRow,
  type FindingRow,
  type RelationRow,
  type Summary,
} from "./componentRows";
import "./componentsPage.css";

const EMPTY_SUMMARY: Summary = { repos: 0, with_file: 0, with_problem: 0 };

function CatalogReader({ catalog }: { catalog: CatalogMeta }) {
  if (!catalog.name) return null;
  const reader = catalog.browseUrl ? <a href={catalog.browseUrl}>{catalog.name}</a> : catalog.name;
  return <>: the same files {reader} reads</>;
}

function Intro() {
  const { catalog } = useSiteMeta();
  return (
    <p className="page-lede">
      What each repository declares in its <code>catalog-info.yaml</code>
      <CatalogReader catalog={catalog} />, joined here with health grades, and checked for entries that are missing or
      half-filled.
    </p>
  );
}

function SummaryTiles({ summary }: { summary: Summary }) {
  return (
    <div className="components-summary">
      <KpiTile label="Repositories" value={formatNumber(summary.repos)} />
      <KpiTile
        label="With catalog-info.yaml"
        value={formatNumber(summary.with_file)}
        help={`${summary.repos - summary.with_file} have none.`}
      />
      <KpiTile label="With a problem to fix" value={formatNumber(summary.with_problem)} tone={summary.with_problem > 0 ? "warn" : undefined} />
    </div>
  );
}

function CatalogIssues({ findings }: { findings: readonly FindingRow[] }) {
  const catalogName = useSiteMeta().catalog.name ?? "catalog tools";
  return (
    <section className="components-section" aria-labelledby="catalog-issues-heading">
      <h2 id="catalog-issues-heading">Catalog issues</h2>
      {findings.length === 0 ? (
        <EmptyState kind="good" title="Every repository's catalog entry is complete." />
      ) : (
        <>
          <p className="caption">
            Problems stop {catalogName} or this dashboard from reading the entry correctly; notes are worth a look.
          </p>
          <FindingCards findings={findings} />
        </>
      )}
    </section>
  );
}

function DeclaredComponents({ components }: { components: readonly ComponentRow[] }) {
  const declared = declaredComponents(components);
  const typeOptions = filterOptions(declared.map((row) => row.type));
  const lifecycleOptions = filterOptions(declared.map((row) => row.lifecycle));
  const filters = {
    type: useQueryValue("type", typeOptions, ALL),
    lifecycle: useQueryValue("lifecycle", lifecycleOptions, ALL),
    release: useQueryValue("release", RELEASE_OPTIONS, ALL),
  };
  const shown = filterComponents(declared, filters);
  return (
    <section className="components-section" aria-label="Declared components">
      <h2 id="components-heading">Components</h2>
      <div className="filter-bar components-filters">
        <QuerySelect label="Type" param="type" options={typeOptions} defaultValue={ALL} />
        <QuerySelect label="Lifecycle" param="lifecycle" options={lifecycleOptions} defaultValue={ALL} />
        <QuerySelect label="Release" param="release" options={RELEASE_OPTIONS} defaultValue={ALL} />
      </div>
      <p className="caption">
        {shown.length} of {declared.length} declared components.
      </p>
      <ComponentsTable rows={shown} />
    </section>
  );
}

function DeclaredRelations({ relations }: { relations: readonly RelationRow[] }) {
  if (relations.length === 0) return null;
  return (
    <section className="components-section" aria-labelledby="relations-heading">
      <h2 id="relations-heading">Declared relations</h2>
      <p className="caption">
        <CodeText text="`dependsOn`, `subcomponentOf` and `dependencyOf`, checked against the entity names declared in the org." />
      </p>
      <p className="components-relations-summary">{relationsSummary(relations)}</p>
      <RelationGroups rows={relations} />
    </section>
  );
}

function CatalogSnapshot({ view }: { view: ComponentsView }) {
  const { catalog } = useSiteMeta();
  return (
    <>
      <p className="caption">
        Collected {collectedLabel(view.collected_at)} from each repo's default branch.{refreshedNote(view.collected_at, view.refreshed_at)} {membershipNote(catalog)}
      </p>
      <SummaryTiles summary={view.summary ?? EMPTY_SUMMARY} />
      <CatalogIssues findings={view.findings ?? []} />
      <DeclaredComponents components={view.components ?? []} />
      <DeclaredRelations relations={view.relations ?? []} />
    </>
  );
}

function NoSnapshot() {
  return (
    <EmptyState
      kind="info"
      title="No catalog snapshot yet."
      body="It is published daily by the collect-maintenance workflow; check back after its next run."
    />
  );
}

function ComponentsContent() {
  const components = useView("components");
  if (components.status === "loading") return <Loading label="Loading catalog snapshot…" />;
  if (components.status === "error") {
    return <ErrorState title="The catalog data could not be loaded." detail={components.error.message} />;
  }
  if (!components.data.available) return <NoSnapshot />;
  return (
    <>
      <CatalogSnapshot view={components.data} />
    </>
  );
}

export function Components() {
  usePageTitle("Components");
  return (
    <section className="page" aria-labelledby="page-title">
      <h1 id="page-title">Components</h1>
      <Intro />
      <SiteFreshnessBanner />
      <ComponentsContent />
    </section>
  );
}
