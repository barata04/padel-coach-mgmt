// S2 §5.5: Wake Lock while a match is in progress, requested again when the tab comes back.
import { expect, test } from "@playwright/test";
import { createMatch, setup, startMatch } from "./helpers";

test.beforeEach(async ({ page }) => {
  // Headless browsers often refuse the real API, so a stub records the requests.
  await page.addInitScript(() => {
    const w = window as unknown as { __wl: number; __vis: DocumentVisibilityState };
    w.__wl = 0;
    w.__vis = "visible";
    Object.defineProperty(document, "visibilityState", { get: () => w.__vis });
    let current: { released: boolean } | null = null;
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async () => {
          w.__wl += 1;
          current = {
            released: false,
            release: async () => {
              if (current) current.released = true;
            },
          } as never;
          return current;
        },
      },
    });
    document.addEventListener("visibilitychange", () => {
      if (w.__vis === "hidden" && current) current.released = true;
    });
  });
});

test("requested during a match and again when the tab is visible again", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  const requests = () => page.evaluate(() => (window as unknown as { __wl: number }).__wl);
  expect(await requests()).toBe(0);
  await startMatch(page);
  await expect.poll(requests).toBe(1);

  for (const vis of ["hidden", "visible"] as const) {
    await page.evaluate((v) => {
      (window as unknown as { __vis: string }).__vis = v;
      document.dispatchEvent(new Event("visibilitychange"));
    }, vis);
  }
  await expect.poll(requests).toBe(2);
});

test("a browser without the API still scores", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "wakeLock", { value: undefined });
  });
  await setup(page);
  await createMatch(page);
  await startMatch(page);
  await expect(page.getByTestId("point-A")).toBeEnabled();
});
