import type { ApiClient } from "@setu/shared";
import type { ContentPack } from "@setu/engine";
import { db } from "./db";
import { HttpApiClient } from "./http-api-client";
import { LocalDemoApiClient } from "./local-demo-api-client";
import { getPack } from "./packs";

/** Set `VITE_API_URL` (for example `http://localhost:3000`) to use the API; otherwise demo mode. */
const apiUrl = import.meta.env.VITE_API_URL as string | undefined;

function configuredApiClient(): ApiClient {
  return apiUrl !== undefined && apiUrl !== ""
    ? new HttpApiClient(apiUrl, db)
    : demoApiClient();
}

/** Set in this browser tab while the demo is open, so a page refresh stays in the demo. */
const DEMO_FLAG = "setu:demo";

function demoFlag(): boolean {
  try {
    return sessionStorage.getItem(DEMO_FLAG) === "1";
  } catch {
    return false; // Storage is blocked: the demo still works until the page is refreshed.
  }
}

function setDemoFlag(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(DEMO_FLAG, "1");
    else sessionStorage.removeItem(DEMO_FLAG);
  } catch {
    // Storage is blocked; see `demoFlag`.
  }
}

function demoApiClient(): ApiClient {
  return new LocalDemoApiClient(db, (chapterId) => getPack(db, chapterId));
}

let demoModeActive = demoFlag();
let current = demoModeActive ? demoApiClient() : configuredApiClient();

/** The client every screen uses: `HttpApiClient` when `VITE_API_URL` is set, else demo mode. */
export function apiClient(): ApiClient {
  return current;
}

/** Uses the browser-only seeded demo even when the deployed app is API-backed. */
export function enterDemoMode(
  demoDb = db,
  loadPack?: (chapterId: string) => Promise<ContentPack>,
): void {
  const resolvePack = loadPack ?? ((chapterId: string) => getPack(demoDb, chapterId));
  current = new LocalDemoApiClient(demoDb, resolvePack);
  demoModeActive = true;
  setDemoFlag(true);
}

/** True when requests are answered by the browser-only demo, not by the API. */
export function usesDemoClient(): boolean {
  return current instanceof LocalDemoApiClient;
}

/** Returns to the configured API after leaving the seeded demo. */
export function exitDemoMode(): void {
  if (!demoModeActive) return;
  current = configuredApiClient();
  demoModeActive = false;
  setDemoFlag(false);
}

/** Swaps the client, for example to `HttpApiClient` after a real login (3.10). */
export function setApiClient(next: ApiClient): void {
  current = next;
  demoModeActive = false;
  setDemoFlag(false);
}
