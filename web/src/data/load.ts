import { parseView, ViewDataError } from "./parse";
import { viewFileName, type View, type ViewName } from "./schemas";

type Fetch = typeof fetch;

const cache = new Map<string, Promise<unknown>>();
const LOCAL_DATA_BASE = "/data";

export function dataBase(): string {
  return import.meta.env.VITE_DATA_BASE || LOCAL_DATA_BASE;
}

function viewPath(org: string, name: ViewName): string {
  return `${encodeURIComponent(org)}/views/${viewFileName(name)}`;
}

export function viewUrl(org: string, name: ViewName): string {
  return `${dataBase()}/${viewPath(org, name)}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSpaFallbackPage(response: Response): boolean {
  const contentType = response.headers.get("Content-Type");
  return contentType !== null && !contentType.toLowerCase().includes("json");
}

async function fetchJson(url: string, file: string, fetchImpl: Fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await (signal ? fetchImpl(url, { signal }) : fetchImpl(url));
  } catch (error) {
    throw new ViewDataError(file, "network", `could not be downloaded (${messageOf(error)})`);
  }
  if (!response.ok) throw new ViewDataError(file, "http", `HTTP ${response.status} from ${url}`);
  if (isSpaFallbackPage(response)) {
    throw new ViewDataError(file, "http", `not found at ${url} (got ${response.headers.get("Content-Type")})`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new ViewDataError(file, "json", `is not valid JSON (${messageOf(error)})`);
  }
}

const PRIMARY_TIMEOUT_MS = 5000;
const RECOVERY_DELAYS_MS = [30_000, 60_000, 120_000, 300_000];
const baseByOrg = new Map<string, Promise<string>>();
const recoveryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const sourceListeners = new Set<(org: string) => void>();
let generation = 0;

interface HostFailure {
  message: string;
  retryable: boolean;
}

function isRetryable(error: unknown): boolean {
  return !(error instanceof ViewDataError) || !["schema", "schema_version"].includes(error.kind);
}

async function hostFailure(base: string, org: string, fetchImpl: Fetch): Promise<HostFailure | null> {
  const url = `${base}/${viewPath(org, "meta")}`;
  try {
    parseView("meta", await fetchJson(url, viewFileName("meta"), fetchImpl, AbortSignal.timeout(PRIMARY_TIMEOUT_MS)));
    return null;
  } catch (error) {
    return { message: messageOf(error), retryable: isRetryable(error) };
  }
}

export function onDataSourceChange(listener: (org: string) => void): () => void {
  sourceListeners.add(listener);
  return () => sourceListeners.delete(listener);
}

function forgetViewsOf(org: string): void {
  const prefix = `${encodeURIComponent(org)}/views/`;
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
}

function switchToPrimary(primary: string, org: string): void {
  baseByOrg.set(org, Promise.resolve(primary));
  forgetViewsOf(org);
  for (const listener of sourceListeners) listener(org);
}

function recoveryDelay(attempt: number): number {
  return RECOVERY_DELAYS_MS[Math.min(attempt, RECOVERY_DELAYS_MS.length - 1)] as number;
}

// The bundled copy is as old as the last deploy, so a host blip must not pin a tab to it. A schema mismatch
// only a new build can cure, so it is not retried.
function scheduleRecovery(primary: string, org: string, fetchImpl: Fetch, attempt = 0): void {
  const scheduledIn = generation;
  const timer = setTimeout(async () => {
    recoveryTimers.delete(org);
    const failure = await hostFailure(primary, org, fetchImpl);
    if (scheduledIn !== generation) return;
    if (failure === null) switchToPrimary(primary, org);
    else if (failure.retryable) scheduleRecovery(primary, org, fetchImpl, attempt + 1);
  }, recoveryDelay(attempt));
  recoveryTimers.set(org, timer);
}

async function chooseBase(primary: string, org: string, fetchImpl: Fetch): Promise<string> {
  const startedIn = generation;
  const failure = await hostFailure(primary, org, fetchImpl);
  if (failure === null) return primary;
  console.warn(`Data host ${primary} failed for ${org}; using the copy bundled with the site. ${failure.message}`);
  if (failure.retryable && startedIn === generation) scheduleRecovery(primary, org, fetchImpl);
  return LOCAL_DATA_BASE;
}

// One source per org at a time, so every view and the freshness banner (from meta.json) describe the same
// snapshot. When the host recovers, every view of that org is dropped and onDataSourceChange listeners reload;
// until each reload lands, a page may briefly show bundled and live views side by side.
export function dataBaseFor(org: string, fetchImpl: Fetch = fetch): Promise<string> {
  const primary = dataBase();
  if (primary === LOCAL_DATA_BASE) return Promise.resolve(primary);
  const cached = baseByOrg.get(org);
  if (cached) return cached;
  const pending = chooseBase(primary, org, fetchImpl);
  baseByOrg.set(org, pending);
  return pending;
}

export async function fetchDataJson(org: string, file: string, fetchImpl: Fetch = fetch): Promise<unknown> {
  const base = await dataBaseFor(org, fetchImpl);
  return fetchJson(`${base}/${encodeURIComponent(org)}/views/${file}`, file, fetchImpl);
}

async function fetchView<Name extends ViewName>(name: Name, org: string, fetchImpl: Fetch): Promise<View<Name>> {
  return parseView(name, await fetchDataJson(org, viewFileName(name), fetchImpl));
}

export function loadView<Name extends ViewName>(
  name: Name,
  org: string,
  fetchImpl: Fetch = fetch,
): Promise<View<Name>> {
  const key = viewPath(org, name);
  const cached = cache.get(key);
  if (cached) return cached as Promise<View<Name>>;
  const pending = fetchView(name, org, fetchImpl);
  cache.set(key, pending);
  pending.catch(() => {
    if (cache.get(key) === pending) cache.delete(key);
  });
  return pending;
}

export function clearViewCache(): void {
  cache.clear();
  baseByOrg.clear();
  for (const timer of recoveryTimers.values()) clearTimeout(timer);
  recoveryTimers.clear();
  generation += 1;
}
