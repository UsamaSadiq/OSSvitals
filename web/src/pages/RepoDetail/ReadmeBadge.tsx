import { useState } from "react";
import { isGrade } from "../../components/GradePill";
import { currentOrg, isPreviewHost, publicBadgeDataUrl, publicSiteOrigin } from "../../data/org";
import { repoDetailPath } from "../../components/repoDetailPath";
import type { CopyState } from "../../components/ShareLink";

export const BADGE_ALT = "OSSvitals health";

export function badgeMarkdown(org: string, repo: string): string {
  const image = `https://img.shields.io/endpoint?url=${encodeURIComponent(publicBadgeDataUrl(org, repo))}`;
  return `[![${BADGE_ALT}](${image})](${publicSiteOrigin(org)}${repoDetailPath(repo)})`;
}

const COPY_STATUS: Record<CopyState, string> = {
  idle: "",
  copied: "Badge markdown copied.",
  failed: "Copy failed. Select the text above and copy it.",
};

function BadgeSample({ grade }: { grade: string }) {
  const known = isGrade(grade);
  const modifier = known ? grade.toLowerCase() : "unknown";
  return (
    <span className="readme-badge__sample" aria-hidden="true">
      <span className="readme-badge__sample-label">{BADGE_ALT}</span>
      <span className={`readme-badge__sample-grade readme-badge__sample-grade--${modifier}`}>{known ? `grade ${grade}` : "not graded"}</span>
    </span>
  );
}

export function ReadmeBadge({ repo, grade }: { repo: string; grade: string }) {
  const markdown = badgeMarkdown(currentOrg(), repo);
  const [state, setState] = useState<CopyState>("idle");
  const copy = () => navigator.clipboard.writeText(markdown).then(() => setState("copied"), () => setState("failed"));
  return (
    <section className="readme-badge" aria-labelledby="readme-badge-title">
      <h2 id="readme-badge-title">Badge for your README</h2>
      <p className="caption">
        Shows this repository's grade and links back here. It updates with every daily run.
        {isPreviewHost(window.location.hostname) && " It starts working once this dashboard is public."}
      </p>
      <BadgeSample grade={grade} />
      <textarea className="readme-badge__code" readOnly rows={3} value={markdown} aria-label="Badge markdown" onFocus={(event) => event.currentTarget.select()} />
      <div className="share-link">
        <button type="button" className="button-link" onClick={copy}>
          Copy badge markdown
        </button>
        <span className="caption" role="status">
          {COPY_STATUS[state]}
        </span>
      </div>
    </section>
  );
}
