// S10a done-when: a match TV and a tournament court board follow live play on a 1920×1080
// screen through the second API instance, within 2 s, with the live pair stats; "Show on TV"
// gives the links; axe on both views.
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { secondURL } from "../playwright.config";
import { createMatch, play, setup, signInForTest, startMatch, syncStatus, tap } from "./helpers";

const LIVE_MS = 2_000;

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

/** A TV: a full-HD screen with no touch and no account, on the second instance (S5 D12). */
async function tv(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    baseURL: secondURL,
  });
  return { context, page: await context.newPage() };
}

/** The TV link from a share dialog's "Show on TV", as a path and query. */
async function tvLink(page: Page, dialogName: string): Promise<string> {
  const section = page.getByRole("dialog", { name: dialogName }).getByTestId("show-on-tv");
  await expect(section.getByRole("img", { name: "QR code of the TV link" })).toBeVisible();
  const url = new URL(await section.getByRole("textbox", { name: "TV link" }).inputValue());
  return `${url.pathname}${url.search}`;
}

const ONE_PROJECT = "the TV has its own screen; one project is enough";

test("a match TV follows the score and shows the pair stats", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "laptop", ONE_PROJECT);
  const screen = await tv(browser);
  try {
    await setup(page);
    await signInForTest(page);
    await page.reload();
    await createMatch(page);
    await startMatch(page);
    await play(page, "A");
    await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });

    await page.getByRole("button", { name: "Match menu" }).click();
    await page.getByRole("menuitem", { name: "Share live" }).click();
    const dialog = page.getByRole("dialog", { name: "Share live" });
    await dialog.getByRole("switch", { name: "Share this match" }).click();
    await dialog.getByLabel("Show match stats").check();
    const path = await tvLink(page, "Share live");
    expect(path).toMatch(/^\/tv\/[\w-]{16,}\?lang=en&stats=1$/);
    await page.keyboard.press("Escape");

    await screen.page.goto(path);
    await expect(screen.page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(screen.page.getByTestId("tv-points-A")).toHaveText("15");
    await expect(screen.page.getByTestId("stats-strip")).toContainText("Points won");

    // A point reaches the TV within 2 s, with its stats.
    await play(page, "B");
    await expect(screen.page.getByTestId("tv-points-B")).toHaveText("15", { timeout: LIVE_MS });
    await expect(
      screen.page.getByTestId("stats-strip").getByRole("row", { name: /^Points won \d/ }),
    ).toHaveText(/1\s*1/);
    await expectAccessible(screen.page);

    // After the first game the players change ends: the stats fill the screen until the next point.
    await play(page, "AAA");
    await expect(screen.page.getByTestId("stats-panel")).toBeVisible({ timeout: LIVE_MS });
    await expect(screen.page.getByTestId("stats-panel")).toContainText("Change of ends");
    await expectAccessible(screen.page);
    await play(page, "A");
    await expect(screen.page.getByTestId("stats-panel")).toBeHidden({ timeout: LIVE_MS });

    // Offline emulation doesn't cut an open stream, so "Reconnecting" is covered by unit tests,
    // as the overlay's (S5 B9).
    await play(page, "A");
    await expect(screen.page.getByTestId("tv-points-A")).toHaveText("30", { timeout: LIVE_MS });
  } finally {
    await screen.context.close();
  }
});

const NAMES = "Ana Bea Carla Dina Eva Filipa Gil Hugo".split(" ");

test("a court board follows a tournament's live courts and what's next", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "laptop", ONE_PROJECT);
  test.setTimeout(120_000);
  const screen = await tv(browser);
  try {
    await setup(page);
    await signInForTest(page);
    await page.reload();
    await page.getByRole("link", { name: "Players" }).filter({ visible: true }).first().click();
    for (const name of NAMES) {
      await page.getByRole("button", { name: "Add player" }).click();
      const add = page.getByRole("dialog", { name: "Add player" });
      await add.getByLabel("Name", { exact: true }).fill(name);
      await add.getByRole("button", { name: "Save player" }).click();
      await expect(add).toBeHidden();
    }
    await page.getByRole("link", { name: "Tournaments" }).filter({ visible: true }).first().click();
    await page.getByRole("link", { name: "New tournament" }).click();
    await page.getByLabel("Name", { exact: true }).fill("TV Open");
    await page
      .getByRole("combobox", { name: "Format", exact: true })
      .selectOption({ label: "Knockout" });
    const rows = page.getByTestId("pair-row");
    while ((await rows.count()) < 4) await page.getByRole("button", { name: "Add pair" }).click();
    for (let i = 0; i < 4; i++) {
      await rows
        .nth(i)
        .getByLabel("Player 1")
        .selectOption({ label: NAMES[2 * i] ?? "" });
      await rows
        .nth(i)
        .getByLabel("Player 2")
        .selectOption({ label: NAMES[2 * i + 1] ?? "" });
    }
    await page.getByRole("button", { name: "Create tournament" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "TV Open" })).toBeVisible();
    await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });

    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog", { name: "Share tournament" });
    await dialog.getByRole("switch", { name: "Share this tournament" }).click();
    await dialog.getByLabel("Courts per screen").selectOption("1");
    const path = await tvLink(page, "Share tournament");
    expect(path).toMatch(/^\/tv\/t\/[\w-]{16,}\?lang=en&courts=1$/);
    await page.keyboard.press("Escape");

    // Before play: nothing on court, both semi-finals up next.
    await screen.page.goto(path);
    await expect(screen.page.getByRole("heading", { level: 1, name: "TV Open" })).toBeVisible();
    await expect(screen.page.getByText("No matches on court right now")).toBeVisible();
    await expect(screen.page.getByTestId("tv-next").getByRole("listitem")).toHaveCount(2);
    await expectAccessible(screen.page);

    // Two semi-finals on court: one per screen, paged.
    for (const [i, team] of [
      [0, "A"],
      [1, "B"],
    ] as const) {
      await page.getByTestId("fixture").nth(i).click();
      await page.getByRole("button", { name: "Start match" }).click();
      await page
        .getByRole("button", { name: new RegExp(`^(${NAMES.join("|")})$`) })
        .first()
        .click();
      await page.getByRole("button", { name: "Start match" }).click();
      await tap(page, team);
      await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
      await page.goBack();
      await expect(page.getByRole("heading", { level: 1, name: "TV Open" })).toBeVisible();
    }
    await expect(screen.page.getByTestId("tv-court")).toHaveCount(1, { timeout: 15_000 });
    await expect(screen.page.getByTestId("tv-page")).toHaveText(/^[12] of 2$/, {
      timeout: 15_000,
    });
    await expect(screen.page.getByTestId("tv-court")).toContainText(/15/);
    await expect(screen.page.getByTestId("tv-next")).toHaveCount(0);
    await expectAccessible(screen.page);
  } finally {
    await screen.context.close();
  }
});
