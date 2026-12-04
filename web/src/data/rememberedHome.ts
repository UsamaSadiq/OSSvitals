import { HOME_PATH } from "./homePath";

export const HOME_STORAGE_KEY = "ossvitals-home";

/** The page "/" opened on last visit, so a returning visitor's nav and landing page are right before meta.json loads. */
export function rememberedHome(storage: Storage | undefined = globalThis.localStorage): string | undefined {
  try {
    const stored = storage?.getItem(HOME_STORAGE_KEY);
    return stored && HOME_PATH.test(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

export function rememberHome(home: string, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(HOME_STORAGE_KEY, home);
  } catch {
    // Without storage the next visit only waits for meta.json to learn the home page.
  }
}
