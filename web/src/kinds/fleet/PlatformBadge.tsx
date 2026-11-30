import { Badge } from "../../components/Badge";
import type { Platform } from "./filters";

export const PLATFORM_NAMES: Readonly<Record<Platform, string>> = { web: "Web app", desktop: "Desktop app" };

export function PlatformBadge({ platform }: { platform: Platform }) {
  return <Badge tone="info">{PLATFORM_NAMES[platform]}</Badge>;
}
