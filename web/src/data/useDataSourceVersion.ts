import { useEffect, useState } from "react";
import { onDataSourceChange } from "./load";

export function useDataSourceVersion(org: string): number {
  const [version, setVersion] = useState(0);
  useEffect(
    () =>
      onDataSourceChange((changed) => {
        if (changed === org) setVersion((current) => current + 1);
      }),
    [org],
  );
  return version;
}
