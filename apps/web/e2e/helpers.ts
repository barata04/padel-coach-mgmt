import { expect, type Page } from "@playwright/test";

export const PLAYERS = { A1: "Ana", A2: "Bea", B1: "Carla", B2: "Dina" } as const;

/** English UI, clean database; the clock is faked so the 600 ms tap guard can be skipped. */
export async function setup(page: Page, opts: { clock?: boolean; theme?: "light" | "dark" } = {}) {
  await page.addInitScript((theme) => {
    if (!localStorage.getItem("padel-coach-mgmt.settings")) {
      localStorage.setItem(
        "padel-coach-mgmt.settings",
        JSON.stringify({
          state: { language: "en", theme, sound: false, vibration: false },
          version: 0,
        }),
      );
    }
  }, opts.theme ?? "light");
  if (opts.clock !== false) await page.clock.install();
  await page.goto("/");
  await expect(newMatchLink(page)).toBeVisible();
}

/** The visible "+ New match" link: the header's on phones and tablets, the sidebar's on laptops. */
export const newMatchLink = (page: Page) =>
  page
    .getByRole("link", { name: /^New match/ })
    .filter({ visible: true })
    .first();

/** Creates a scheduled match with four guests through the form; ends on its detail screen. */
export async function createMatch(page: Page, preset = "Short sets") {
  // From a screen without the link (a match's detail), go straight to the form.
  if (await newMatchLink(page).isVisible()) await newMatchLink(page).click();
  else await page.goto("/matches/new");
  await page.getByRole("radio", { name: new RegExp(`^${preset}`) }).click();
  for (const name of Object.values(PLAYERS)) {
    await page.getByLabel("Add a guest by name").fill(name);
    await page.getByRole("button", { name: "Add guest" }).click();
    await expect(page.getByLabel("Add a guest by name")).toHaveValue("");
  }
  await page.getByRole("button", { name: "Create match" }).click();
  await expect(page.getByRole("link", { name: "Start", exact: true })).toBeVisible();
}

/**
 * This device's newest match card. Signed-in tests share one owner, so matches pulled from other
 * tests' devices can be listed too; those are scored elsewhere.
 */
export const ownMatchCard = (page: Page) =>
  page
    .getByTestId("match-card")
    .filter({ hasNot: page.getByText("Scored on another device") })
    .first();

/** Starts the match whose detail screen is open. */
export async function startMatch(page: Page, firstServer: string = PLAYERS.A1) {
  await page.getByRole("link", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: firstServer, exact: true }).click();
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByTestId("point-A")).toBeVisible();
}

/** Lets the 600 ms tap guard pass (faked clock). */
export async function pastGuard(page: Page) {
  await page.clock.runFor(700);
}

/** Runs `action` and waits until the scoring screen shows one more stored event. */
export async function andSaved(page: Page, action: () => Promise<void>) {
  const screen = page.getByTestId("scoring");
  const before = await screen.getAttribute("data-events");
  await action();
  await expect(screen).not.toHaveAttribute("data-events", before ?? "");
}

export async function tap(page: Page, team: "A" | "B") {
  await andSaved(page, () => page.getByTestId(`point-${team}`).click());
  await pastGuard(page);
}

export const changeEnds = (page: Page) => page.getByRole("dialog", { name: "Change ends" });
export const serverChoice = (page: Page) => page.getByRole("dialog", { name: /^Who serves for/ });

/** Answers any prompt shown: change of ends (OK), then the server choice (first player). */
export async function answerPrompts(page: Page): Promise<{ ends: number; choices: number }> {
  const count = { ends: 0, choices: 0 };
  for (;;) {
    if (await changeEnds(page).isVisible()) {
      await changeEnds(page).getByRole("button", { name: /OK/ }).click();
      await expect(changeEnds(page)).toBeHidden();
      count.ends += 1;
    } else if (await serverChoice(page).isVisible()) {
      await andSaved(page, () => serverChoice(page).getByRole("button").first().click());
      count.choices += 1;
    } else {
      return count;
    }
  }
}

/** Plays points ("AAB…"), answering prompts after each; returns the prompts answered. */
export async function play(page: Page, seq: string) {
  const total = { ends: 0, choices: 0 };
  for (const ch of seq.replace(/\s/g, "")) {
    await tap(page, ch as "A" | "B");
    const c = await answerPrompts(page);
    total.ends += c.ends;
    total.choices += c.choices;
  }
  return total;
}

/** The current game's points, e.g. expectPoints(page, "30", "15"). */
export async function expectPoints(page: Page, a: string, b: string) {
  await expect(page.getByTestId("points-A")).toHaveText(a);
  await expect(page.getByTestId("points-B")).toHaveText(b);
}

/** Games of set `i` (0-based), e.g. expectGames(page, 0, 2, 1). */
export async function expectGames(page: Page, i: number, a: number, b: number) {
  await expect(page.getByTestId(`set-${i}-A`)).toHaveText(String(a));
  await expect(page.getByTestId(`set-${i}-B`)).toHaveText(String(b));
}

/** Waits until the service worker controls the page, so the app also loads offline. */
export async function serviceWorkerReady(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

/** Signs in as the owner through the e2e-only route (see apps/api/src/e2e-server.ts). */
export async function signInForTest(page: Page) {
  const res = await page.request.post("/api/e2e/sign-in");
  expect(res.ok()).toBe(true);
}

export const syncStatus = (page: Page) =>
  page.getByTestId("sync-status").filter({ visible: true }).first();

/** The current match's id, from the scoring screen's URL. */
export function matchIdFromUrl(page: Page): string {
  const id = new URL(page.url()).pathname.split("/")[2];
  if (!id) throw new Error(`no match id in ${page.url()}`);
  return id;
}

/** The ids of a match's events on this device, in local order. */
export function localEventIds(page: Page, matchId: string): Promise<string[]> {
  return page.evaluate(
    (id) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("padel-coach-mgmt");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("events", "readonly");
          const req = tx.objectStore("events").index("matchId").getAll(id);
          req.onsuccess = () => {
            const rows = req.result as { seq: number; event: { id: string } }[];
            resolve(rows.sort((a, b) => a.seq - b.seq).map((r) => r.event.id));
            open.result.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
    matchId,
  );
}
