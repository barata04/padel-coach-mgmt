// S5 done-when: a shared match is followed live, with no account, through a second API instance
// (D12): points, undo and an offline gap reach the public page and the OBS overlay within 2 s;
// turning sharing off ends them; a takeover reaches the old scorer within 2 s.
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, type TestInfo, test } from "@playwright/test";
import { secondURL } from "../playwright.config";
import {
  createMatch,
  matchIdFromUrl,
  play,
  setup,
  signInForTest,
  startMatch,
  syncStatus,
} from "./helpers";

const LIVE_MS = 2_000;

async function newDevice(browser: Browser, testInfo: TestInfo, baseURL = secondURL) {
  const { viewport, hasTouch, isMobile } = testInfo.project.use;
  const context = await browser.newContext({ viewport, hasTouch, isMobile, baseURL });
  return { context, page: await context.newPage() };
}

/** Opens Share live from the scorer's menu, turns sharing on, and returns the public path. */
async function shareFromScorer(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Match menu" }).click();
  await page.getByRole("menuitem", { name: "Share live" }).click();
  const dialog = page.getByRole("dialog", { name: "Share live" });
  await dialog.getByRole("switch", { name: "Share this match" }).click();
  const link = dialog.getByRole("textbox", { name: "Public link" });
  await expect(link).toHaveValue(/\/live\/[\w-]{16,}$/);
  const path = new URL(await link.inputValue()).pathname;
  await expect(dialog.getByRole("textbox", { name: "Overlay link" })).toHaveValue(
    /\/overlay\/[\w-]{16,}\?layout=bug/,
  );
  await page.keyboard.press("Escape");
  return path;
}

const livePoints = (page: Page) =>
  Promise.all(["A", "B"].map((t) => page.getByTestId(`points-${t}`).first().textContent()));

test("a shared match is followed live on another instance, then sharing ends", async ({
  page: scorer,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "phone-portrait", "one viewport is enough for the stream");
  const viewer = await newDevice(browser, testInfo);
  const obs = await newDevice(browser, testInfo);
  try {
    await setup(scorer);
    await signInForTest(scorer);
    await scorer.reload();
    await createMatch(scorer);
    await startMatch(scorer);
    await play(scorer, "A");
    await expect(syncStatus(scorer)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
    const path = await shareFromScorer(scorer);
    const shareId = path.split("/")[2] ?? "";

    // No account on the viewer's side: the page and the overlay come from the second instance.
    await viewer.page.goto(path);
    await expect(viewer.page.getByTestId("pair-A")).toContainText("Ana / Bea");
    await expect(viewer.page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    expect(await livePoints(viewer.page)).toEqual(["15", "0"]);
    await obs.page.goto(`/overlay/${shareId}?layout=bar&lang=en`);
    await expect(obs.page.getByTestId("points-A")).toHaveText("15");

    // A point and an undo arrive within 2 s.
    await play(scorer, "B");
    await expect.poll(() => livePoints(viewer.page), { timeout: LIVE_MS }).toEqual(["15", "15"]);
    await expect(obs.page.getByTestId("points-B")).toHaveText("15", { timeout: LIVE_MS });
    await scorer.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => livePoints(viewer.page), { timeout: LIVE_MS }).toEqual(["15", "0"]);

    // Points scored offline arrive, in order, once the scorer is back.
    await scorer.context().setOffline(true);
    await play(scorer, "AAA");
    await expect(syncStatus(scorer)).toHaveAttribute("data-state", "pending");
    expect(await livePoints(viewer.page)).toEqual(["15", "0"]);
    await scorer.context().setOffline(false);
    await expect.poll(() => livePoints(viewer.page), { timeout: 15_000 }).toEqual(["0", "0"]);
    await expect(viewer.page.getByTestId("games-A")).toHaveText("1");

    const { violations } = await new AxeBuilder({ page: viewer.page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(violations).toEqual([]);

    // Turning sharing off ends both, and the link stops working.
    await scorer.getByRole("button", { name: "Match menu" }).click();
    await scorer.getByRole("menuitem", { name: "Share live" }).click();
    const dialog = scorer.getByRole("dialog", { name: "Share live" });
    await dialog.getByRole("switch", { name: "Share this match" }).click();
    await dialog.getByRole("button", { name: "Stop sharing" }).click();
    await expect(dialog.getByRole("switch", { name: "Share this match" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(viewer.page.getByText("This live link was turned off")).toBeVisible({
      timeout: LIVE_MS,
    });
    await expect(obs.page.locator("#overlay")).toBeHidden({ timeout: LIVE_MS });
    await viewer.page.reload();
    await expect(viewer.page.getByText("This live link doesn't exist")).toBeVisible();
  } finally {
    await viewer.context.close();
    await obs.context.close();
  }
});

test("a takeover on another instance reaches the old scorer within 2 s", async ({
  page: a,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "laptop", "one viewport is enough for the stream");
  const b = await newDevice(browser, testInfo);
  try {
    await setup(a);
    await signInForTest(a);
    await a.reload();
    await createMatch(a);
    await startMatch(a);
    await play(a, "A");
    await expect(syncStatus(a)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
    const matchId = matchIdFromUrl(a);

    await setup(b.page);
    await signInForTest(b.page);
    await b.page.goto(`/matches/${matchId}`);
    const panelB = b.page.getByTestId("scored-elsewhere");
    await expect(panelB).toHaveAttribute("data-state", "elsewhere", { timeout: 15_000 });
    await b.page.getByRole("button", { name: "Take over scoring" }).click();
    await b.page.getByRole("dialog").getByRole("button", { name: "Take over scoring" }).click();
    await expect(panelB).toHaveCount(0);

    // Well inside the 30 s lease check: only the owner's stream can tell A this fast.
    await expect(a.getByTestId("scored-elsewhere")).toHaveAttribute("data-state", "elsewhere", {
      timeout: LIVE_MS,
    });

    // And a point B scores reaches A, which now follows read-only, through the stream.
    await play(b.page, "B");
    await expect(a.getByTestId("points-B")).toHaveText("15", { timeout: LIVE_MS });
  } finally {
    await b.context.close();
  }
});
