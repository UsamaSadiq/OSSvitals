import { DataTable, type Column } from "../../../components/DataTable";
import { advisoryUrl, checkedText, epssText } from "../exploited";
import { formatDay } from "../rows";
import type { AdvisoryItem, DriftRecord } from "../schemas";
import type { SignalKey } from "../signals";
import { advisoryCounts } from "./advisoryCounts";
import { Collapsed, DetailSection, external, NotChecked, SubSection } from "./primitives";

export const SECURITY_SECTION = { id: "security", label: "Security" } as const;

type Advisories = NonNullable<DriftRecord["advisories"]>;
type Exploitability = NonNullable<DriftRecord["exploitability"]>;
type AdvisoryRow = AdvisoryItem & { position: number };

const BASE_VERDICT = { true: "Applies", false: "Does not apply" } as const;

function baseVerdict(affects: boolean | null | undefined): string {
  return affects == null ? "Undetermined" : BASE_VERDICT[`${affects}`];
}

function advisoryColumns(baseKnown: boolean): Column<AdvisoryRow>[] {
  const columns: (Column<AdvisoryRow> | null)[] = [
    { key: "id", header: "ID", cell: (item) => external(item.url, item.ghsa_id ?? "Advisory") },
    { key: "severity", header: "Severity", cell: (item) => item.severity ?? "unknown" },
    { key: "published", header: "Published", cell: (item) => formatDay(item.published_at) },
    baseKnown ? { key: "base", header: "Applies to base", cell: (item) => baseVerdict(item.affects_fork_release) } : null,
    { key: "after", header: "After our release", cell: (item) => (item.after_our_release ? "Yes" : "No"), priority: "secondary" },
    { key: "summary", header: "Summary", cell: (item) => item.summary ?? "", wrap: true },
  ];
  return columns.filter((column): column is Column<AdvisoryRow> => column !== null);
}

function CountsRow({ advisories, showGap }: { advisories: Advisories; showGap: boolean }) {
  return (
    <div role="group" aria-label="Advisory counts">
      <dl className="app-stats">
        {advisoryCounts(advisories, showGap).map(({ label, value, severe }) => (
          <div key={label} className="app-stat">
            <dt>{label}</dt>
            <dd>
              <span className="app-stat__value">{value.toLocaleString()}</span>
              {severe !== undefined && (
                <>
                  <span className="visually-hidden">, </span>
                  <span className="app-stat__note">{`${severe} severe`}</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const APPLIES_RANK = new Map<boolean | null | undefined, number>([[true, 0], [null, 1], [undefined, 1], [false, 2]]);

/** Views collected before the collector listed applying advisories first are newest first, so the order is read, not assumed. */
function listsApplyingFirst(items: readonly AdvisoryItem[]): boolean {
  const ranks = items.map((item) => APPLIES_RANK.get(item.affects_fork_release) ?? 1);
  return ranks.every((rank, index) => index === 0 || ranks[index - 1]! <= rank);
}

function showingText(items: readonly AdvisoryItem[], advisories: Advisories): string | undefined {
  if (items.length === 0 || items.length >= advisories.published) return undefined;
  const order = advisories.base_release && listsApplyingFirst(items) ? ", those that apply to our base release first" : ", newest first";
  return `Showing ${items.length} of ${advisories.published}${order}.`;
}

function AdvisoryTable({ advisories }: { advisories: Advisories }) {
  const items = advisories.items ?? [];
  const rows = items.map((item, position) => ({ ...item, position }));
  return (
    <DataTable
      caption="Upstream advisories"
      description={showingText(items, advisories)}
      columns={advisoryColumns(Boolean(advisories.base_release))}
      rows={rows}
      rowKey={(row) => String(row.position)}
      emptyMessage={advisories.published === 0 ? "No upstream advisories published on GitHub." : "The advisory list is not available in this run."}
    />
  );
}

function AdvisoryBlock({ advisories }: { advisories: Advisories | null }) {
  if (advisories === null) {
    return (
      <SubSection id="advisories-heading" title="Upstream advisories">
        <NotChecked />
      </SubSection>
    );
  }
  return (
    <>
      <AdvisoryTable advisories={advisories} />
      <Collapsed summary="How advisories are counted">
        <p className="caption">
          Only security advisories published on upstream's GitHub repository are counted. A fork built on an upstream release is judged on the
          advisories whose affected versions include that release; otherwise on those published since the upstream code we ship. Which
          severities count as severe is set in the status rules on the Signals page.
        </p>
      </Collapsed>
    </>
  );
}

function listedText(item: Exploitability["known_exploited"][number]): string {
  const parts = [item.date_added ? `listed ${formatDay(item.date_added)}` : null, item.certain === false ? "may apply" : null].filter(Boolean);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

function KnownExploitedList({ exploitability, upstreamUrl }: { exploitability: Exploitability; upstreamUrl: string | null | undefined }) {
  const known = exploitability.known_exploited;
  return (
    <>
      <p>
        {known.length === 0
          ? "None in CISA's catalog"
          : known.map((item, index) => (
              <span key={`${item.ghsa_id ?? item.cve_id}-${index}`}>
                {index > 0 && ", "}
                {item.ghsa_id && upstreamUrl ? external(advisoryUrl(upstreamUrl, item.ghsa_id), item.cve_id) : item.cve_id}
                {listedText(item)}
              </span>
            ))}
      </p>
      {exploitability.epss && <p>{epssText(exploitability.epss)}</p>}
      <p className="caption">{checkedText(exploitability)}</p>
    </>
  );
}

function KnownExploited({ exploitability, upstreamUrl }: { exploitability: Exploitability | null; upstreamUrl: string | null | undefined }) {
  return (
    <SubSection id="exploited-heading" title="Known exploited">
      {exploitability ? <KnownExploitedList exploitability={exploitability} upstreamUrl={upstreamUrl} /> : <NotChecked />}
    </SubSection>
  );
}

export function hasSecurity(drift: DriftRecord, shown: (key: SignalKey) => boolean): boolean {
  return (shown("advisories") && drift.advisories !== undefined) || (shown("exploitability") && drift.exploitability !== undefined);
}

interface SecurityProps {
  drift: DriftRecord;
  upstreamUrl: string | null | undefined;
  shown: (key: SignalKey) => boolean;
}

export function Security({ drift, upstreamUrl, shown }: SecurityProps) {
  if (!hasSecurity(drift, shown)) return null;
  return (
    <DetailSection id={SECURITY_SECTION.id} title={SECURITY_SECTION.label}>
      {shown("advisories") && drift.advisories && <CountsRow advisories={drift.advisories} showGap={shown("release_gap")} />}
      {shown("exploitability") && drift.exploitability !== undefined && <KnownExploited exploitability={drift.exploitability} upstreamUrl={upstreamUrl} />}
      {shown("advisories") && drift.advisories !== undefined && <AdvisoryBlock advisories={drift.advisories} />}
    </DetailSection>
  );
}

