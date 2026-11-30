import type { DriftRecord } from "./schemas";

export const SURFACES = ["card", "table", "detail", "attention", "overview_tile", "csv", "filter"] as const;
export type Surface = (typeof SURFACES)[number];

export const SURFACE_LABELS: Record<Surface, string> = {
  card: "fork cards",
  table: "apps table",
  detail: "app pages",
  attention: "needs attention",
  overview_tile: "overview",
  csv: "CSV download",
  filter: "filters",
};

export const SIGNAL_GROUPS = ["releases", "security", "fork", "upstream", "sync"] as const;
export type SignalGroup = (typeof SIGNAL_GROUPS)[number];

export const SIGNAL_GROUP_LABELS: Record<SignalGroup, string> = {
  releases: "Releases",
  security: "Security",
  fork: "Our fork",
  upstream: "Upstream",
  sync: "Next sync",
};

export interface SignalInfo {
  key: string;
  group: SignalGroup;
  label: string;
  description: string;
  /** The record field whose `null` means collecting this signal failed for that fork; absent when `null` is a normal value. */
  failureField?: keyof DriftRecord;
  /** Settings outside the signal's own entry that turning it on also needs. */
  requires?: string;
}

export const SIGNAL_CATALOGUE = [
  { key: "fork_release", group: "releases", label: "Our releases", description: "The newest stable tag we cut from the production branch, and a pending release candidate." },
  { key: "upstream_release", group: "releases", label: "Upstream releases", description: "Upstream's latest release, how far our branch is from it, and how many releases came out since our last sync." },
  { key: "release_gap", group: "releases", label: "Release gap", description: "Which upstream release we are built on and how many releases, and how big a version jump, we lack. Forks with no upstream release in their history are judged on commits instead." },
  { key: "promotion", group: "releases", label: "Promotion", description: "Commits on the staging branch not yet released to production. Apps that release from their own branch have none.", requires: "branches.staging, the name of the staging branch" },
  { key: "advisories", group: "security", label: "Security advisories", description: "Upstream GitHub security advisories published after our release, and those affecting the version we are built on.", failureField: "advisories" },
  {
    key: "exploitability",
    group: "security",
    label: "Known exploited",
    description: "Upstream advisories that apply to our code and appear in CISA's catalog of known exploited vulnerabilities. Collected daily from CISA.",
    failureField: "exploitability",
  },
  { key: "ci", group: "fork", label: "Checks", description: "Whether the checks on our release branch pass.", failureField: "ci" },
  { key: "pull_requests", group: "fork", label: "Pull requests", description: "Open pull requests against our release branch, and whether an upstream sync is open.", failureField: "pull_requests" },
  { key: "maintainers", group: "fork", label: "Maintainers", description: "Everyone who has merged a pull request into our release branch.", failureField: "maintainers" },
  { key: "upstream_activity", group: "upstream", label: "Upstream activity", description: "When upstream last pushed, and whether it has gone quiet.", failureField: "upstream_activity" },
  {
    key: "licence_watch",
    group: "upstream",
    label: "Licence watch",
    description: "Upstream's licence file on the branch we track: whether it changed recently, and whether it matches the licence we list.",
    failureField: "licence_watch",
  },
  {
    key: "upstream_health",
    group: "upstream",
    label: "Upstream health",
    description: "How many people do most of upstream's work and how often it releases. Shown for context, never scored.",
    failureField: "upstream_health",
  },
  { key: "conflicts", group: "sync", label: "Sync forecast", description: "The files a sync with upstream's head and latest release would conflict on. Collected weekly." },
  {
    key: "carried_patches",
    group: "sync",
    label: "Carried patches",
    description: "Our own commits on the production branch, and which of them upstream already has, so they drop at the next sync. Collected weekly.",
  },
  {
    key: "upgrade_risk",
    group: "sync",
    label: "Upgrade risk",
    description: "Database migrations both we and upstream added since our last sync, and upstream release notes since then that flag breaking changes or required steps. Collected weekly.",
  },
] as const satisfies readonly SignalInfo[];

export type SignalEntry = (typeof SIGNAL_CATALOGUE)[number];
export type SignalKey = SignalEntry["key"];
