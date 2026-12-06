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

const SAMPLE_COLORS: Record<string, string> = { a: "#4c1", b: "#97ca00", c: "#dfb317", d: "#fe7d37", f: "#e05d44", unknown: "#9f9f9f" };
const LABEL_WIDTH = 104;
const VALUE_WIDTH = 64;

/** Drawn as an image, like the badge GitHub shows: its colours are shields.io's, not the site's. */
function BadgeSample({ grade }: { grade: string }) {
  const known = isGrade(grade);
  const message = known ? `grade ${grade}` : "not graded";
  const width = LABEL_WIDTH + VALUE_WIDTH;
  return (
    <svg className="readme-badge__sample" width={width} height={20} viewBox={`0 0 ${width} 20`} role="img" aria-label={`Sample badge: ${BADGE_ALT}, ${message}`}>
      <rect width={LABEL_WIDTH} height={20} fill="#555" />
      <rect x={LABEL_WIDTH} width={VALUE_WIDTH} height={20} fill={SAMPLE_COLORS[known ? grade.toLowerCase() : "unknown"]} />
      <g fill="#fff" fontFamily="Verdana, 'DejaVu Sans', sans-serif" fontSize={11} textAnchor="middle">
        <text x={LABEL_WIDTH / 2} y={14}>
          {BADGE_ALT}
        </text>
        <text x={LABEL_WIDTH + VALUE_WIDTH / 2} y={14}>
          {message}
        </text>
      </g>
    </svg>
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
