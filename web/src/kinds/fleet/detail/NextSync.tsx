import { CarriedPatches, Conflicts, hasConflictForecast, UpgradeRisk } from "../DetailSections";
import type { CarriedRecord, ConflictRecord, UpgradeRecord } from "../schemas";
import type { SignalKey } from "../signals";
import { DetailSection } from "./primitives";

export const NEXT_SYNC_SECTION = { id: "next-sync", label: "Next sync" } as const;

export interface WeeklyRecords {
  conflict: ConflictRecord | undefined;
  carried: CarriedRecord | undefined;
  upgrade: UpgradeRecord | undefined;
}

function shownRecords({ conflict, carried, upgrade }: WeeklyRecords, shown: (key: SignalKey) => boolean): WeeklyRecords {
  return {
    conflict: shown("conflicts") && hasConflictForecast(conflict) ? conflict : undefined,
    carried: shown("carried_patches") ? carried : undefined,
    upgrade: shown("upgrade_risk") ? upgrade : undefined,
  };
}

export function hasNextSync(records: WeeklyRecords, shown: (key: SignalKey) => boolean): boolean {
  return Object.values(shownRecords(records, shown)).some((record) => record !== undefined);
}

interface NextSyncProps {
  records: WeeklyRecords;
  repoUrl: string;
  shown: (key: SignalKey) => boolean;
}

export function NextSync({ records, repoUrl, shown }: NextSyncProps) {
  if (!hasNextSync(records, shown)) return null;
  const { conflict, carried, upgrade } = shownRecords(records, shown);
  return (
    <DetailSection id={NEXT_SYNC_SECTION.id} title={NEXT_SYNC_SECTION.label}>
      <Conflicts record={conflict} />
      <UpgradeRisk record={upgrade} />
      <CarriedPatches record={carried} repoUrl={repoUrl} />
    </DetailSection>
  );
}
