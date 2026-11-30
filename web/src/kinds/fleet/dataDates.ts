import { formatDay } from "./rows";
import type { SignalKey } from "./signals";
import type { FleetViews } from "./useFleetViews";

export interface DataDate {
  label: string;
  day: string;
}

type WeeklyView = "conflicts" | "carried" | "upgrade";

const WEEKLY_VIEWS: readonly { view: WeeklyView; signal: SignalKey; label: string }[] = [
  { view: "conflicts", signal: "conflicts", label: "weekly sync forecast" },
  { view: "carried", signal: "carried_patches", label: "weekly carried patches" },
  { view: "upgrade", signal: "upgrade_risk", label: "weekly upgrade risk" },
];

export function dataDates(views: Pick<FleetViews, "drift" | WeeklyView>, isShown: (key: SignalKey) => boolean): DataDate[] {
  const weekly = WEEKLY_VIEWS.flatMap(({ view, signal, label }) => {
    const loaded = views[view];
    return loaded && isShown(signal) ? [{ label, day: formatDay(loaded.metadata.generated_at) }] : [];
  });
  return [{ label: "daily status", day: formatDay(views.drift.metadata.generated_at) }, ...weekly];
}

export function dataDatesText(dates: readonly DataDate[]): string {
  return `Data as of ${dates.map(({ label, day }) => `${label} ${day}`).join(", ")}.`;
}
