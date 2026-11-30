import { AppLink } from "./AppLink";
import { exploitedNotice } from "./exploited";
import { platformOf } from "./filters";
import { licenceNotice } from "./licence";
import { PlatformBadge } from "./PlatformBadge";
import { StatusPill } from "./StatusPill";
import { advisoryNotice, daysAgoText, driftHeadline, isStatus, sortedForks, type ForkRow } from "./rows";
import { useSignalVisibility } from "./visibility";

type NoticeTone = "security" | "licence";

function Notice({ text, tone }: { text: string | null; tone: NoticeTone }) {
  if (text === null) return null;
  return <p className={`fork-card__notice fork-card__notice--${tone}`}>{text}</p>;
}

function ForkCard({ row, showPlatform }: { row: ForkRow; showPlatform: boolean }) {
  const { app, drift } = row;
  const { isShown } = useSignalVisibility();
  const headingId = `fork-${app.repo}`;
  const tone = isStatus(drift.status) ? drift.status : "unknown";
  const showGap = isShown("release_gap", "card");
  const headline = driftHeadline(drift, showGap);
  return (
    <article className={`fork-card fork-card--${tone}`} aria-labelledby={headingId}>
      <header className="fork-card__header">
        <h3 id={headingId}>
          <AppLink repo={app.repo} />
        </h3>
        <StatusPill status={drift.status} />
      </header>
      <p className="fork-card__behind">
        <span className="fork-card__number">{headline.count.toLocaleString()}</span> {headline.text}
      </p>
      <p className="fork-card__meta">{`Last upstream sync ${daysAgoText(drift.days_since_upstream_merge)}`}</p>
      {isShown("advisories", "card") && <Notice tone="security" text={advisoryNotice(drift, showGap)} />}
      {isShown("exploitability", "card") && <Notice tone="security" text={exploitedNotice(drift.exploitability)} />}
      {isShown("licence_watch", "card") && <Notice tone="licence" text={licenceNotice(drift.licence_watch)} />}
      <p className="fork-card__licence">
        <span>{app.licence ?? "Licence not recorded"}</span>
        {showPlatform && <PlatformBadge platform={platformOf(row)} />}
      </p>
    </article>
  );
}

export function ForkCards({ rows, showPlatform }: { rows: readonly ForkRow[]; showPlatform: boolean }) {
  const { isShown } = useSignalVisibility();
  return (
    <ul className="fork-cards">
      {sortedForks(rows, isShown("release_gap", "card")).map((row) => (
        <li key={row.app.repo}>
          <ForkCard row={row} showPlatform={showPlatform} />
        </li>
      ))}
    </ul>
  );
}
