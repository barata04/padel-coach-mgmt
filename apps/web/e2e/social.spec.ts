// S8b done-when: an Americano and a Mexicano with 8 players and 3 rounds run end to end, with
// live scoring of a points race ("12 – 9 · 21 to play") and a correct leaderboard.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { setup, tap } from "./helpers";

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

const NAMES = "Ana Bea Carla Dina Eva Filipa Gil Hugo".split(" ");

async function addPlayers(page: Page) {
  await page.getByRole("link", { name: "Players" }).filter({ visible: true }).first().click();
  for (const name of NAMES) {
    await page.getByRole("button", { name: "Add player" }).click();
    const dialog = page.getByRole("dialog", { name: "Add player" });
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Save player" }).click();
    await expect(dialog).toBeHidden();
  }
}

async function newSocial(page: Page, name: string, format: "Americano" | "Mexicano") {
  await page.getByRole("link", { name: "Tournaments" }).filter({ visible: true }).first().click();
  await page.getByRole("link", { name: "New tournament" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("combobox", { name: "Format", exact: true }).selectOption({ label: format });
  await page
    .getByRole("combobox", { name: "Points per match", exact: true })
    .selectOption({ label: "16 points" });
  await page.getByRole("spinbutton", { name: "Rounds", exact: true }).fill("3");
  const rows = page.getByTestId("player-row");
  await expect(rows).toHaveCount(8);
  for (let i = 0; i < 8; i++) {
    await rows
      .nth(i)
      .getByRole("combobox")
      .selectOption({ label: NAMES[i] ?? "" });
  }
  await expect(page.getByTestId("draw-preview")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Create tournament" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** Records 9-7 for side A on the first ready fixture. */
async function recordNextRace(page: Page) {
  await page.getByTestId("fixture").filter({ hasText: "Ready" }).first().click();
  const dialog = page.getByRole("dialog");
  const points = dialog.getByRole("spinbutton", { name: /^Points for/ });
  await points.nth(0).fill("9");
  await points.nth(1).fill("7");
  await dialog.getByRole("button", { name: "Save result" }).click();
  await expect(dialog.getByRole("button", { name: "Clear result" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

test("an Americano runs three rounds with a live-scored race", async ({ page }) => {
  test.setTimeout(120_000);
  await setup(page);
  await addPlayers(page);
  await newSocial(page, "Friday Americano", "Americano");
  // 8 players on 2 courts: 2 matches a round, 3 rounds.
  await expect(page.getByTestId("fixture")).toHaveCount(6);

  // Round 1, court 1 is scored live: a race to 16 points.
  await page.getByTestId("fixture").first().click();
  await page.getByRole("button", { name: "Start match" }).click();
  await page.locator('fieldset[aria-labelledby="first-server"] button').first().click();
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.getByTestId("point-A")).toBeVisible();
  for (let i = 0; i < 12; i++) await tap(page, "A");
  for (let i = 0; i < 3; i++) await tap(page, "B");
  await expect(page.getByTestId("race-line")).toContainText("12 – 3 · 16 to play");
  await expect(page.getByTestId("points-A")).toHaveText("12");
  await tap(page, "B");
  // The 16th point ends the race.
  await expect(page.getByTestId("point-A")).toBeHidden();
  await page.goBack();

  for (let i = 0; i < 5; i++) await recordNextRace(page);
  await page.getByRole("button", { name: "Leaderboard", exact: true }).click();
  const board = page.getByTestId("leaderboard");
  await expect(board.getByRole("row")).toHaveCount(9);
  await expect(page.getByTestId("champion")).toContainText("Winner:");
  await expectAccessible(page);
});

test("a Mexicano draws each round from the leaderboard", async ({ page }) => {
  test.setTimeout(120_000);
  await setup(page);
  await addPlayers(page);
  await newSocial(page, "Monday Mexicano", "Mexicano");
  // Only round 1 is drawn at the start.
  await expect(page.getByTestId("fixture")).toHaveCount(2);
  for (const round of [2, 3]) {
    await recordNextRace(page);
    await recordNextRace(page);
    await page.getByRole("button", { name: `Draw round ${round}` }).click();
    await expect(page.getByTestId("fixture")).toHaveCount(round * 2);
  }
  await recordNextRace(page);
  await recordNextRace(page);
  await expect(page.getByRole("button", { name: /^Draw round/ })).toHaveCount(0);
  await expect(page.getByTestId("champion")).toContainText("Winner:");
  await page.getByRole("button", { name: "Leaderboard", exact: true }).click();
  await expect(page.getByTestId("leaderboard").getByRole("row")).toHaveCount(9);
  await expectAccessible(page);
});
