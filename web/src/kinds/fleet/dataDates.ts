import { formatDay } from "./rows";
import type { SignalKey } from "./signals";

export interface DataDate {
  label: string;
  day: string;
}

type WeeklyView = "conflicts" | "carried" | "upgrade";

interface DatedView {
  metadata: { generated_at: string };
  records: readonly { repo: string }[];
}

type DatedViews = { drift: DatedView } & Record<WeeklyView, DatedView | null | undefined>;

const WEEKLY_VIEWS: readonly { view: WeeklyView; signal: SignalKey; label: string }[] = [
  { view: "conflicts", signal: "conflicts", label: "weekly sync forecast" },
  { view: "carried", signal: "carried_patches", label: "weekly carried patches" },
  { view: "upgrade", signal: "upgrade_risk", label: "weekly upgrade risk" },
];

/** The daily status date, and the date of each weekly view that holds a record for this fork. */
export function dataDates(views: DatedViews, repo: string, isShown: (key: SignalKey) => boolean): DataDate[] {
  const weekly = WEEKLY_VIEWS.flatMap(({ view, signal, label }) => {
    const loaded = views[view];
    const hasRecord = loaded?.records.some((record) => record.repo === repo);
    return loaded && hasRecord && isShown(signal) ? [{ label, day: formatDay(loaded.metadata.generated_at) }] : [];
  });
  return [{ label: "daily status", day: formatDay(views.drift.metadata.generated_at) }, ...weekly];
}

export function dataDatesText(dates: readonly DataDate[]): string {
  return `Data as of ${dates.map(({ label, day }) => `${label} ${day}`).join(", ")}.`;
}
