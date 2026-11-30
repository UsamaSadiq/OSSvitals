import type { ReactNode } from "react";
import { useTenant } from "../../tenants/context";
import { isPrivateTenant } from "../../tenants/visibility";
import { migrationsNotice, releaseNotesNotice, upgradeNotices } from "./upgrade";
import { badgeMarkdown } from "./paths";
import { formatDay, pluralise } from "./rows";
import type { AdvisoryItem, CarriedRecord, ConflictRecord, DriftRecord, UpgradeRecord } from "./schemas";

type PatchItem = NonNullable<CarriedRecord["carried_items"]>[number];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="overview-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

export const NOT_CHECKED_TEXT = "Could not be checked in the last run";

function NotChecked({ id, title }: { id: string; title: string }) {
  return (
    <Section id={id} title={title}>
      <p>{NOT_CHECKED_TEXT}</p>
    </Section>
  );
}

function baseVerdict(affects: boolean | null | undefined): string {
  if (affects == null) return "undetermined for our base version";
  return affects ? "affects our base version" : "does not affect our base version";
}

function AdvisoryRow({ item, baseKnown }: { item: AdvisoryItem; baseKnown: boolean }) {
  const label = item.ghsa_id ?? item.summary ?? "Advisory";
  return (
    <li className="detail-row">
      {item.url ? (
        <a href={item.url} target="_blank" rel="noreferrer">
          {label}
        </a>
      ) : (
        label
      )}
      <span>{item.severity ?? "unknown severity"}</span>
      <span>{formatDay(item.published_at)}</span>
      <span>{item.after_our_release ? "after our latest release" : "before our latest release"}</span>
      {baseKnown && <span>{baseVerdict(item.affects_fork_release)}</span>}
      {item.summary && <span className="detail-row__wide">{item.summary}</span>}
    </li>
  );
}

export function Advisories({ drift }: { drift: DriftRecord }) {
  const items = drift.advisories?.items ?? [];
  if (items.length === 0) return null;
  return (
    <Section id="advisories-heading" title="Upstream advisories">
      <p className="caption">
        Only advisories published on GitHub are counted. Showing {items.length} of {drift.advisories?.published ?? items.length}, those that apply to
        our base release first.
      </p>
      <ul className="detail-list">
        {items.map((item) => (
          <AdvisoryRow key={`${item.ghsa_id}-${item.published_at}`} item={item} baseKnown={Boolean(drift.advisories?.base_release)} />
        ))}
      </ul>
    </Section>
  );
}

function ForecastLine({ label, clean, total }: { label: string; clean: boolean; total: number }) {
  return (
    <p>
      <strong>{label}:</strong> {clean ? "no conflicts expected" : `${pluralise(total, "file")} would conflict`}
    </p>
  );
}

export function Conflicts({ record }: { record: ConflictRecord | undefined }) {
  if (!record) return null;
  if (record.error) return <NotChecked id="conflicts-heading" title="Sync forecast" />;
  if (!record.against_upstream_head) return null;
  const head = record.against_upstream_head;
  const release = record.against_upstream_release;
  return (
    <Section id="conflicts-heading" title="Sync forecast">
      <p className="caption">Checked weekly by merging upstream into our branch in memory. Nothing is changed.</p>
      <ForecastLine label="Upstream latest commit" clean={head.clean} total={head.conflicted_total} />
      {release && <ForecastLine label={`Upstream ${release.tag}`} clean={release.clean} total={release.conflicted_total} />}
      {head.conflicted_files.length > 0 && (
        <ul className="chip-list" aria-label="Files that would conflict">
          {head.conflicted_files.map((file) => (
            <li key={file}>
              <code>{file}</code>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function PatchList({ label, items, commitUrl }: { label: string; items: readonly PatchItem[]; commitUrl: (sha: string) => string }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3 className="detail-subheading">{label}</h3>
      <ul className="detail-list" aria-label={label}>
      {items.map((item) => (
        <li key={item.sha}>
          <a href={commitUrl(item.sha)} target="_blank" rel="noreferrer">
            {item.subject}
          </a>
          {item.date && <span className="caption">{` ${formatDay(item.date)}`}</span>}
        </li>
      ))}
      </ul>
    </>
  );
}

function carriedSummary(record: CarriedRecord): string {
  const commits = pluralise(record.commits ?? 0, "commit");
  if (!record.compared) return `${commits} of our own. Too many file changes to compare with upstream this week.`;
  const already = record.already_upstream ?? 0;
  const drop = already > 0 ? `, ${already} already in upstream, which drop at the next sync` : ", none of them in upstream yet";
  return `${commits} of our own: ${record.carried ?? 0} carried${drop}.`;
}

export function CarriedPatches({ record, repoUrl }: { record: CarriedRecord | undefined; repoUrl: string }) {
  if (!record) return null;
  if (record.error) return <NotChecked id="carried-heading" title="Carried patches" />;
  const commitUrl = (sha: string) => `${repoUrl}/commit/${sha}`;
  return (
    <Section id="carried-heading" title="Carried patches">
      <p className="caption">Checked weekly by comparing each of our commits with upstream's changes since our last sync. Newest first, up to 20 each.</p>
      <p>{carriedSummary(record)}</p>
      <PatchList label="Already in upstream" items={record.already_upstream_items ?? []} commitUrl={commitUrl} />
      <PatchList label={record.compared ? "Carried" : "Our commits"} items={record.carried_items ?? []} commitUrl={commitUrl} />
    </Section>
  );
}

export function UpgradeRisk({ record }: { record: UpgradeRecord | undefined }) {
  if (!record) return null;
  if (record.error) return <NotChecked id="upgrade-heading" title="Upgrade risk" />;
  const { migrations, release_notes: notes } = record;
  const notices = upgradeNotices(record);
  return (
    <Section id="upgrade-heading" title="Upgrade risk">
      <p className="caption">
        Checked weekly: the migrations we carry against those upstream added since our last sync, and notes of upstream releases above the one
        our release branch is built on.
      </p>
      {notices.length === 0 && <p>Nothing flagged for the next sync.</p>}
      {migrations && (
        <p>{`We carry ${pluralise(migrations.ours, "migration")}; upstream added ${migrations.upstream} since our last sync${migrations.shared_dirs.length > 0 ? `, both in ${migrations.shared_dirs.join(", ")}` : ""}.`}</p>
      )}
      {migrationsNotice(migrations ?? undefined) && <p className="detail-notes">{`${migrationsNotice(migrations ?? undefined)}: renumber or add a merge migration when syncing.`}</p>}
      {migrations?.same_prefix.map((clash) => (
        <p key={`${clash.dir}-${clash.prefix}`} className="detail-notes">
          {`${clash.dir}: number ${clash.prefix} is used by ${[...clash.ours, ...clash.upstream].join(" and ")}`}
        </p>
      ))}
      {notes && notes.flagged.length > 0 && (
        <>
          <h3 className="detail-subheading">{releaseNotesNotice(notes)}</h3>
          <ul className="detail-list">
            {notes.flagged.map((release) => (
              <li key={release.tag}>
                {release.url ? (
                  <a href={release.url} target="_blank" rel="noreferrer">
                    {release.tag}
                  </a>
                ) : (
                  release.tag
                )}
                {release.lines.map((line, index) => (
                  <span key={`${release.tag}-${index}`} className="caption">{` ${line}`}</span>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

export function BadgeSnippet({ repo }: { repo: string }) {
  const { org } = useTenant();
  if (isPrivateTenant(org)) return null;
  return (
    <Section id="badge-heading" title="README badge">
      <p className="caption">Paste into a README to show this fork's live upstream status.</p>
      <pre className="detail-code">
        <code>{badgeMarkdown(org, repo)}</code>
      </pre>
    </Section>
  );
}
