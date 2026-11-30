import type { DriftRecord } from "../schemas";

type Advisories = NonNullable<DriftRecord["advisories"]>;

export interface AdvisoryCount {
  label: string;
  value: number;
  severe?: number;
}

function withSevere(label: string, value: number, severe: number | undefined): AdvisoryCount {
  return severe ? { label, value, severe } : { label, value };
}

function baseCounts(advisories: Advisories, showGap: boolean): AdvisoryCount[] {
  if (!advisories.base_release) return [];
  const label = showGap ? `Affecting ${advisories.base_release}, our base` : "Affecting the upstream release we are built on";
  const undetermined = advisories.undetermined_fork_release ?? 0;
  return [
    withSevere(label, advisories.affecting_fork_release ?? 0, advisories.severe_affecting_fork_release),
    ...(undetermined > 0 ? [{ label: "Undetermined for our base", value: undetermined }] : []),
  ];
}

export function advisoryCounts(advisories: Advisories, showGap: boolean): AdvisoryCount[] {
  const sinceCode = advisories.since_our_code;
  return [
    ...baseCounts(advisories, showGap),
    withSevere("After our latest release", advisories.since_fork_release, advisories.severe_since_fork_release),
    ...(sinceCode === undefined ? [] : [withSevere("Since the upstream code we ship", sinceCode, advisories.severe_since_our_code)]),
    { label: "Published in total", value: advisories.published },
  ];
}
