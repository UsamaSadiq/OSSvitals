import { BadgeSnippet } from "../DetailSections";
import type { AppRecord } from "../schemas";
import { DetailSection, external, KeyValueTable, type KeyValueItem } from "./primitives";

export const ABOUT_SECTION = { id: "about", label: "About" } as const;

function mcpUrl(app: AppRecord, server: string): string {
  return app.url.replace(/[^/]+$/, server);
}

function aboutItems(app: AppRecord): KeyValueItem[] {
  const items: (KeyValueItem | null)[] = [
    { term: "Licence", value: app.licence ?? "Not recorded", note: app.licence_note ?? undefined },
    app.purpose ? { term: "Purpose", value: app.purpose } : null,
    app.what_we_changed ? { term: "Our changes in brief", value: <span className="detail-notes">{app.what_we_changed}</span> } : null,
    app.mcp_server ? { term: "MCP server", value: external(mcpUrl(app, app.mcp_server), app.mcp_server) } : null,
    app.sso ? { term: "Single sign-on", value: app.sso } : null,
    app.e2e ? { term: "End-to-end tests", value: app.e2e } : null,
    app.pin ? { term: "Production pin", value: <code>{app.pin}</code> } : null,
  ];
  return items.filter((item): item is KeyValueItem => item !== null);
}

export function About({ app }: { app: AppRecord }) {
  return (
    <DetailSection id={ABOUT_SECTION.id} title={ABOUT_SECTION.label}>
      <KeyValueTable label="About this app" items={aboutItems(app)} />
      <BadgeSnippet repo={app.repo} />
    </DetailSection>
  );
}
