import { DataTable, type Column } from "../../components/DataTable";
import { RepoPillList } from "../../components/RepoPillList";
import { RepoLink } from "../../components/RepoName";
import type { OverviewView } from "../../data/schemas";
import { formatCount } from "../../format";
import { formatScoreChange, moversCaption } from "./overviewText";

type Mover = OverviewView["gainers"][number];

const MOVER_COLUMNS: Column<Mover>[] = [
  { key: "repo", header: "Repository", cell: (row) => <RepoLink name={row.repo_name} /> },
  { key: "delta", header: "Change", cell: (row) => formatScoreChange(row.delta), numeric: true },
];

function MoverTable({ title, rows, emptyMessage }: { title: string; rows: readonly Mover[]; emptyMessage: string }) {
  return (
    <div className="mover-table">
      <DataTable
        caption={title}
        count={formatCount(rows.length, "repository", "repositories")}
        columns={MOVER_COLUMNS}
        rows={rows}
        rowKey={(row) => row.repo_name}
        emptyMessage={emptyMessage}
      />
    </div>
  );
}

function Movers({ overview }: { overview: OverviewView }) {
  if (overview.movers.length === 0) return null;
  return (
    <>
      <div className="two-columns">
        <MoverTable
          title="Biggest gainers"
          rows={overview.gainers}
          emptyMessage="No repositories improved over this window."
        />
        <MoverTable
          title="Biggest losers"
          rows={overview.losers}
          emptyMessage="No repositories declined over this window."
        />
      </div>
      <p className="caption">{moversCaption(overview.movers_from, overview.movers_to)}</p>
    </>
  );
}

type Highlight = OverviewView["highlights"]["top"][number];

/** With few repositories the top and bottom lists share some, so one ranked list of both says each once. */
export function listsOverlap(top: readonly Highlight[], bottom: readonly Highlight[]): boolean {
  const topNames = new Set(top.map((row) => row.repo_name));
  return bottom.some((row) => topNames.has(row.repo_name));
}

/** `bottom` arrives worst first, so its extra rows are reversed to continue `top`'s best-first order. */
export function rankedUnion(top: readonly Highlight[], bottom: readonly Highlight[]): Highlight[] {
  const topNames = new Set(top.map((row) => row.repo_name));
  const lowerRanks = bottom.filter((row) => !topNames.has(row.repo_name)).reverse();
  return [...top, ...lowerRanks];
}

function TopAndBottom({ highlights }: { highlights: OverviewView["highlights"] }) {
  if (listsOverlap(highlights.top, highlights.bottom)) {
    return (
      <div>
        <h3>Ranked by score</h3>
        <RepoPillList rows={rankedUnion(highlights.top, highlights.bottom)} label="Ranked by score" />
      </div>
    );
  }
  return (
    <div className="two-columns">
      <div>
        <h3>Top 5</h3>
        <RepoPillList rows={highlights.top} label="Top 5" />
      </div>
      <div>
        <h3>Bottom 5</h3>
        <RepoPillList rows={highlights.bottom} label="Bottom 5" />
      </div>
    </div>
  );
}

export function Highlights({ overview }: { overview: OverviewView }) {
  return (
    <section className="overview-section" aria-labelledby="highlights-heading">
      <h2 id="highlights-heading">Highlights</h2>
      <TopAndBottom highlights={overview.highlights} />
      <Movers overview={overview} />
    </section>
  );
}
