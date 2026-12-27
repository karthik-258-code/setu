import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Loads `api.ts` afresh, as a page refresh does. */
async function loadPage() {
  vi.resetModules();
  return import("./api");
}

describe("demo mode in an app that uses the API", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubEnv("VITE_API_URL", "https://api.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    sessionStorage.clear();
  });

  it("stays in the demo after a refresh", async () => {
    const before = await loadPage();
    expect(before.usesDemoClient()).toBe(false);
    before.enterDemoMode();
    expect((await loadPage()).usesDemoClient()).toBe(true);
  });

  it("goes back to the API after leaving the demo, also when it was refreshed in between", async () => {
    (await loadPage()).enterDemoMode();
    const refreshed = await loadPage();
    refreshed.exitDemoMode();
    expect(refreshed.usesDemoClient()).toBe(false);
    expect((await loadPage()).usesDemoClient()).toBe(false);
  });
});
