import { attentionReasons } from "./insights";
import { dataDatesText, type DataDate } from "./dataDates";
import { isStatus, STATUS_LABELS, type ForkRow } from "./rows";
import type { ConflictRecord, UpgradeRecord } from "./schemas";
import { useSignalVisibility } from "./visibility";

const STATUS_BASIS_NOTE = {
  release: "Status is judged on upstream releases and advisories affecting this base.",
  commits: "Status is judged on commits behind the upstream branch, since no upstream release was found in our history.",
} as const;

function statusLabel(status: string): string {
  return isStatus(status) ? STATUS_LABELS[status] : status;
}

interface StatusExplanationProps {
  row: ForkRow;
  conflict: ConflictRecord | undefined;
  upgrade: UpgradeRecord | undefined;
  dates: readonly DataDate[];
}

export function StatusExplanation({ row, conflict, upgrade, dates }: StatusExplanationProps) {
  const { isShown } = useSignalVisibility();
  const reasons = attentionReasons(row, conflict, (key) => isShown(key, "detail"), upgrade);
  return (
    <section className="overview-section" aria-labelledby="why-heading">
      <h2 id="why-heading">{`Why ${statusLabel(row.drift.status)}`}</h2>
      <ul className="detail-list">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <p className="caption">{STATUS_BASIS_NOTE[row.drift.status_basis ?? (row.drift.release_gap ? "release" : "commits")]}</p>
      <p className="caption">{dataDatesText(dates)}</p>
    </section>
  );
}
