import { Badge } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { RepoName } from "../../components/RepoName";
import type { ActivityView } from "../../data/schemas";
import { formatCount } from "../../format";
import { useSiteMeta } from "../../layout/siteMeta";

type Invites = NonNullable<ActivityView["invites"]>;
export type Invite = Invites["issues"][number];

const DAY_MS = 86_400_000;

/** Free issues first, then the newest: a newcomer wants one nobody has picked up yet. */
export function sortInvites(issues: readonly Invite[]): Invite[] {
  return [...issues].sort((a, b) => Number(a.assigned) - Number(b.assigned) || b.opened.localeCompare(a.opened));
}

export function openedText(opened: string, asOf: string | undefined): string {
  if (!asOf) return `opened ${opened}`;
  const days = Math.max(0, Math.floor((Date.parse(asOf) - Date.parse(opened)) / DAY_MS));
  if (days === 0) return "opened today";
  return `opened ${formatCount(days, "day")} ago`;
}

export function labelList(labels: readonly string[]): string {
  return labels.map((label) => `“${label}”`).join(" or ");
}

function InviteItem({ issue, asOf }: { issue: Invite; asOf: string | undefined }) {
  return (
    <li className="first-issue">
      <div className="first-issue__repo">
        <RepoName name={issue.repo} />
      </div>
      <a className="first-issue__title" href={issue.url}>
        <span className="first-issue__number">#{issue.number}</span> {issue.title}
      </a>
      <p className="first-issue__meta">
        <span>{openedText(issue.opened, asOf)}</span>
        {issue.assigned ? <Badge tone="neutral">Taken</Badge> : <Badge tone="good">Free to pick up</Badge>}
        {issue.replied && <span>a maintainer has replied</span>}
        {issue.labels.map((label) => (
          <span key={label} className="first-issue__label">
            {label}
          </span>
        ))}
      </p>
    </li>
  );
}

export function FirstIssues({ view }: { view: ActivityView }) {
  const { voice } = useSiteMeta();
  const invites = view.invites;
  if (!invites || invites.labels.length === 0) return null;
  const issues = sortInvites(invites.issues);
  const free = issues.filter((issue) => !issue.assigned).length;
  return (
    <section className="activity-section" id="first-issues" aria-labelledby="activity-first-issues">
      <h2 id="activity-first-issues">Good first issues</h2>
      <p className="caption">
        Open issues labelled {labelList(invites.labels)}, free ones first, then the newest.{" "}
        {invites.truncated && "Only the newest 100 across the org are read, so older ones may be missing. "}
        {issues.length > 0 && `${formatCount(free, "is", "are")} free to pick up. `}
        Say hello on the issue before you start, so nobody works on the same one twice.
      </p>
      {issues.length === 0 ? (
        <EmptyState kind="info" title="No issues are labelled for newcomers right now." body="Check back soon, or open an issue with an idea of your own." />
      ) : (
        <ul className="first-issues">
          {issues.map((issue) => (
            <InviteItem key={issue.url} issue={issue} asOf={view.until} />
          ))}
        </ul>
      )}
      {voice.invite && (
        <p className="caption">
          <a href={voice.invite.url}>See them all on GitHub</a>
        </p>
      )}
    </section>
  );
}
