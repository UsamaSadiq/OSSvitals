import { existsSync, readFileSync } from "node:fs";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { applyShareCard, shareCardFor } from "./src/layout/shareCard";

/** A build for one tenant (VITE_DEFAULT_ORG) carries its link-preview card, read from the views it ships with. */
function tenantShareCard(env: Record<string, string>): Plugin {
  return {
    name: "tenant-share-card",
    apply: "build",
    transformIndexHtml(html) {
      const org = env.VITE_DEFAULT_ORG;
      const metaPath = org ? `public/data/${org}/views/meta.json` : "";
      if (!org || !existsSync(metaPath)) return html;
      const origin = env.VITE_SITE_ORIGIN || `https://${org}.ossvitals.org`;
      const meta = JSON.parse(readFileSync(metaPath, "utf-8")) as { branding?: Parameters<typeof shareCardFor>[0] };
      return applyShareCard(html, shareCardFor(meta.branding, origin));
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tenantShareCard(loadEnv(mode, process.cwd(), "VITE_"))],
  build: {
    // CSP font-src 'self' blocks data: URIs, so fonts must never be inlined.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
}));
