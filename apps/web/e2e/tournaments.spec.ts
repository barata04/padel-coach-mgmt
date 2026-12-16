// S8a done-when: a club tournament with 8 pairs runs end to end, groups then a knockout, with
// result-only and live-scored fixtures, correct standings and bracket, and a champion; its
// public page follows it live, and turning sharing off ends access.
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, type TestInfo, test } from "@playwright/test";
import { secondURL } from "../playwright.config";
import { setup, signInForTest, syncStatus, tap } from "./helpers";

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

const NAMES =
  "Ana Bea Carla Dina Eva Filipa Gil Hugo Ines Joana Kika Luis Marta Nuno Olga Pedro".split(" ");

async function addPlayers(page: Page, names: readonly string[]) {
  await page.getByRole("link", { name: "Players" }).filter({ visible: true }).first().click();
  for (const name of names) {
    await page.getByRole("button", { name: "Add player" }).click();
    const dialog = page.getByRole("dialog", { name: "Add player" });
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Save player" }).click();
    await expect(dialog).toBeHidden();
  }
}

async function newTournament(
  page: Page,
  opts: { name: string; pairs: number; format?: "Knockout" | "Groups and knockout" },
) {
  await page.getByRole("link", { name: "Tournaments" }).filter({ visible: true }).first().click();
  await page.getByRole("link", { name: "New tournament" }).click();
  await page.getByLabel("Name", { exact: true }).fill(opts.name);
  if (opts.format)
    await page
      .getByRole("combobox", { name: "Format", exact: true })
      .selectOption({ label: opts.format });
  const rows = page.getByTestId("pair-row");
  while ((await rows.count()) < opts.pairs)
    await page.getByRole("button", { name: "Add pair" }).click();
  while ((await rows.count()) > opts.pairs) {
    await page.getByRole("button", { name: `Remove pair ${await rows.count()}` }).click();
  }
  for (let i = 0; i < opts.pairs; i++) {
    await rows
      .nth(i)
      .getByLabel("Player 1")
      .selectOption({ label: NAMES[2 * i] ?? "" });
    await rows
      .nth(i)
      .getByLabel("Player 2")
      .selectOption({ label: NAMES[2 * i + 1] ?? "" });
  }
  await expect(page.getByTestId("draw-preview")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Create tournament" }).click();
  await expect(page.getByRole("heading", { level: 1, name: opts.name })).toBeVisible();
}

/** Records 6-2 6-3 for side A on the first ready fixture outside the final. */
async function recordNextResult(page: Page) {
  const ready = page
    .getByTestId("fixture")
    .filter({ hasText: "Ready" })
    .filter({ hasNot: page.getByText("Final") });
  const row = ready.first();
  await row.click();
  const dialog = page.getByRole("dialog");
  const set = (n: number) =>
    dialog.getByRole("spinbutton", { name: new RegExp(`^Set ${n}, games for`) });
  await set(1).nth(0).fill("6");
  await set(1).nth(1).fill("2");
  await set(2).nth(0).fill("6");
  await set(2).nth(1).fill("3");
  await dialog.getByRole("button", { name: "Save result" }).click();
  await expect(dialog.getByRole("button", { name: "Clear result" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

test("a club tournament runs from the draw to a champion", async ({ page }) => {
  test.setTimeout(120_000);
  await setup(page);
  await addPlayers(page, NAMES);
  {
    await newTournament(page, { name: "Club cup", pairs: 8 });
    // 2 groups of 4: 12 group fixtures, then semi-finals and a final.
    await expect(page.getByTestId("fixture")).toHaveCount(15);
    for (let i = 0; i < 14; i++) await recordNextResult(page);

    await page.getByRole("button", { name: "Groups", exact: true }).click();
    const groupA = page.getByTestId("standings-A");
    await expect(groupA.getByRole("row")).toHaveCount(5);
    await expect(groupA.getByText("Through")).toHaveCount(2);
    await expectAccessible(page);
    await page.getByRole("button", { name: "Bracket", exact: true }).click();
    await expect(page.getByTestId("bracket")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Fixtures", exact: true }).click();

    // The final is scored live, then ended by a retirement.
    const final = page.getByTestId("fixture").filter({ hasText: "Ready" });
    await expect(final).toHaveCount(1);
    await final.click();
    await page.getByRole("button", { name: "Start match" }).click();
    await page.locator('fieldset[aria-labelledby="first-server"] button').first().click();
    await page.getByRole("button", { name: "Start match" }).click();
    await expect(page.getByTestId("point-A")).toBeVisible();
    await tap(page, "A");
    await page.getByRole("button", { name: "Match menu" }).click();
    await page.getByRole("menuitem", { name: "End match…" }).click();
    const end = page.getByRole("dialog", { name: "End match" });
    await end.getByLabel("Winner").selectOption({ index: 1 });
    await end.getByRole("button", { name: "End match" }).click();

    await page.goBack();
    await expect(page.getByTestId("champion")).toContainText("Champions:");
    // A semi-final can't change now that the final was played.
    await page.getByTestId("fixture").filter({ hasText: "Result only" }).last().click();
    await expect(page.getByRole("dialog").getByText("The next round has started")).toBeVisible();
  }
});

async function newDevice(browser: Browser, testInfo: TestInfo) {
  const { viewport, hasTouch, isMobile } = testInfo.project.use;
  const context = await browser.newContext({ viewport, hasTouch, isMobile, baseURL: secondURL });
  return { context, page: await context.newPage() };
}

test("a shared tournament is followed live, then sharing ends", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "laptop", "one viewport is enough for the stream");
  test.setTimeout(90_000);
  const viewer = await newDevice(browser, testInfo);
  try {
    await setup(page);
    await signInForTest(page);
    await page.reload();
    await addPlayers(page, NAMES.slice(0, 4));
    await newTournament(page, { name: "Open day", pairs: 2, format: "Knockout" });
    await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });

    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog", { name: "Share tournament" });
    await dialog.getByRole("switch", { name: "Share this tournament" }).click();
    const link = dialog.getByRole("textbox", { name: "Public link" });
    await expect(link).toHaveValue(/\/t\/[\w-]{16,}$/);
    const path = new URL(await link.inputValue()).pathname;
    await page.keyboard.press("Escape");

    await viewer.page.goto(path);
    await expect(viewer.page.getByRole("heading", { level: 1, name: "Open day" })).toBeVisible();
    await expect(viewer.page.getByText("Ana / Bea")).toBeVisible();
    await expectAccessible(viewer.page);

    // Starting and scoring the fixture reaches the public page.
    await page.getByTestId("fixture").click();
    await page.getByRole("button", { name: "Start match" }).click();
    await page.getByRole("button", { name: "Ana", exact: true }).click();
    await page.getByRole("button", { name: "Start match" }).click();
    await tap(page, "A");
    await expect(viewer.page.getByTestId("fixture-score")).toContainText("15-0", {
      timeout: 15_000,
    });
    await expect(viewer.page.getByRole("link", { name: /Ana \/ Bea/ })).toHaveAttribute(
      "href",
      /\/live\//,
    );

    await page.goBack();
    await page.getByRole("button", { name: "Share" }).click();
    await dialog.getByRole("switch", { name: "Share this tournament" }).click();
    await expect(viewer.page.getByText("This tournament is no longer shared.")).toBeVisible({
      timeout: 10_000,
    });
  } finally {
    await viewer.context.close();
  }
});
