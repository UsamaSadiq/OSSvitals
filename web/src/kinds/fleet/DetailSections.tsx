import { useTenant } from "../../tenants/context";
import { isPrivateTenant } from "../../tenants/visibility";
import { Collapsed, NotChecked, SubSection, SwatchLegend } from "./detail/primitives";
import { migrationsNotice, releaseNotesNotice, upgradeNotices } from "./upgrade";
import { badgeMarkdown } from "./paths";
import { formatDay, pluralise } from "./rows";
import type { CarriedRecord, ConflictRecord, UpgradeRecord } from "./schemas";

type PatchItem = NonNullable<CarriedRecord["carried_items"]>[number];
type Forecast = NonNullable<ConflictRecord["against_upstream_head"]>;

export function hasConflictForecast(record: ConflictRecord | undefined): boolean {
  return Boolean(record && (record.error || record.against_upstream_head));
}

export function forecastText({ clean, conflicted_total: total }: Forecast): string {
  return clean ? "no conflicts expected" : `${pluralise(total, "file")} would conflict`;
}

function ForecastRow({ label, forecast }: { label: string; forecast: Forecast }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{forecastText(forecast)}</td>
    </tr>
  );
}

function FileList({ label, files }: { label: string; files: readonly string[] }) {
  if (files.length === 0) return null;
  return (
    <Collapsed summary={`${label} (${files.length})`}>
      <ul className="chip-list" aria-label={label}>
        {files.map((file) => (
          <li key={file}>
            <code>{file}</code>
          </li>
        ))}
      </ul>
    </Collapsed>
  );
}

export function Conflicts({ record }: { record: ConflictRecord | undefined }) {
  if (!record || !hasConflictForecast(record)) return null;
  const head = record.against_upstream_head;
  const release = record.against_upstream_release;
  return (
    <SubSection id="conflicts-heading" title="Sync forecast">
      {record.error || !head ? (
        <NotChecked />
      ) : (
        <>
          <p className="caption">Checked weekly by merging upstream into our branch in memory. Nothing is changed.</p>
          <table className="app-forecast">
            <caption className="visually-hidden">Sync forecast</caption>
            <thead>
              <tr>
                <th scope="col">Merging</th>
                <th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              <ForecastRow label="Upstream latest commit" forecast={head} />
              {release && <ForecastRow label={`Upstream ${release.tag}`} forecast={release} />}
            </tbody>
          </table>
          <FileList label="Files that would conflict with upstream's latest commit" files={head.conflicted_files} />
          {release && <FileList label={`Files that would conflict with ${release.tag}`} files={release.conflicted_files} />}
        </>
      )}
    </SubSection>
  );
}

function PatchList({ label, items, commitUrl }: { label: string; items: readonly PatchItem[]; commitUrl: (sha: string) => string }) {
  if (items.length === 0) return null;
  return (
    <Collapsed summary={`${label} (${items.length})`}>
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
    </Collapsed>
  );
}

function carriedSummary(record: CarriedRecord): string {
  const commits = pluralise(record.commits ?? 0, "commit");
  if (!record.compared) return `${commits} of our own. Too many file changes to compare with upstream this week.`;
  const already = record.already_upstream ?? 0;
  const drop = already > 0 ? `, ${already} already in upstream, which drop at the next sync` : ", none of them in upstream yet";
  return `${commits} of our own: ${record.carried ?? 0} carried${drop}.`;
}

const CARRIED_FILL = "var(--chart-bar)";
const ALREADY_FILL = "var(--border)";

function SplitBar({ carried, already }: { carried: number; already: number }) {
  if (carried + already === 0) return null;
  return (
    <>
      <div className="split-bar" role="img" aria-label={`${carried} carried, ${already} already in upstream`}>
        <span className="split-bar__part" style={{ flexGrow: carried, background: CARRIED_FILL }} />
        <span className="split-bar__part" style={{ flexGrow: already, background: ALREADY_FILL }} />
      </div>
      <SwatchLegend
        items={[
          { label: "Carried", color: CARRIED_FILL },
          { label: "Already in upstream", color: ALREADY_FILL },
        ]}
      />
    </>
  );
}

export function CarriedPatches({ record, repoUrl }: { record: CarriedRecord | undefined; repoUrl: string }) {
  if (!record) return null;
  const commitUrl = (sha: string) => `${repoUrl}/commit/${sha}`;
  return (
    <SubSection id="carried-heading" title="Carried patches">
      {record.error ? (
        <NotChecked />
      ) : (
        <>
          <p className="caption">Checked weekly by comparing each of our commits with upstream's changes since our last sync. Newest first, up to 20 each.</p>
          <p>{carriedSummary(record)}</p>
          {record.compared && <SplitBar carried={record.carried ?? 0} already={record.already_upstream ?? 0} />}
          <PatchList label="Already in upstream" items={record.already_upstream_items ?? []} commitUrl={commitUrl} />
          <PatchList label={record.compared ? "Carried" : "Our commits"} items={record.carried_items ?? []} commitUrl={commitUrl} />
        </>
      )}
    </SubSection>
  );
}

function migrationsText(migrations: NonNullable<UpgradeRecord["migrations"]>): string {
  const shared = migrations.shared_dirs.length > 0 ? `, both in ${migrations.shared_dirs.join(", ")}` : "";
  return `We carry ${pluralise(migrations.ours, "migration")}; upstream added ${migrations.upstream} since our last sync${shared}.`;
}

function UpgradeDetails({ record }: { record: UpgradeRecord }) {
  const { migrations, release_notes: notes } = record;
  const numbering = migrationsNotice(migrations ?? undefined);
  return (
    <>
      <p className="caption">
        Checked weekly: the migrations we carry against those upstream added since our last sync, and notes of upstream releases above the one
        our release branch is built on.
      </p>
      {upgradeNotices(record).length === 0 && <p>Nothing flagged for the next sync.</p>}
      {migrations && <p>{migrationsText(migrations)}</p>}
      {numbering && <p className="detail-notes">{`${numbering}: renumber or add a merge migration when syncing.`}</p>}
      {migrations?.same_prefix.map((clash) => (
        <p key={`${clash.dir}-${clash.prefix}`} className="detail-notes">
          {`${clash.dir}: number ${clash.prefix} is used by ${[...clash.ours, ...clash.upstream].join(" and ")}`}
        </p>
      ))}
      {notes && notes.flagged.length > 0 && (
        <>
          <h4 className="detail-subheading">{releaseNotesNotice(notes)}</h4>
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
    </>
  );
}

export function UpgradeRisk({ record }: { record: UpgradeRecord | undefined }) {
  if (!record) return null;
  return (
    <SubSection id="upgrade-heading" title="Upgrade risk">
      {record.error ? <NotChecked /> : <UpgradeDetails record={record} />}
    </SubSection>
  );
}

export function BadgeSnippet({ repo }: { repo: string }) {
  const { org } = useTenant();
  if (isPrivateTenant(org)) return null;
  return (
    <Collapsed summary="README badge">
      <p className="caption">Paste into a README to show this fork's live upstream status.</p>
      <pre className="detail-code">
        <code>{badgeMarkdown(org, repo)}</code>
      </pre>
    </Collapsed>
  );
}
