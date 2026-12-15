// S2 §5.2 / D8: a keyboard-only match on the laptop viewport; shortcuts don't fire while typing.
import { expect, type Page, test } from "@playwright/test";
import {
  andSaved,
  changeEnds,
  createMatch,
  expectGames,
  expectPoints,
  pastGuard,
  serverChoice,
  setup,
  startMatch,
} from "./helpers";

test.skip(({ viewport }) => (viewport?.width ?? 0) < 1400, "laptop viewport only");

/** Presses a key that stores an event, and waits until it is stored. */
async function key(page: Page, k: string) {
  await andSaved(page, () => page.keyboard.press(k));
  await pastGuard(page);
}

test("a full match scored with the keyboard only", async ({ page }) => {
  await setup(page);
  await createMatch(page, "Short sets to 4");
  await startMatch(page);

  for (let game = 0; game < 8; game++) {
    for (let i = 0; i < 4; i++) await key(page, "ArrowLeft");
    for (;;) {
      if (await changeEnds(page).isVisible()) {
        await page.keyboard.press("Enter");
        await expect(changeEnds(page)).toBeHidden();
      } else if (await serverChoice(page).isVisible()) {
        await key(page, "Digit2");
      } else break;
    }
  }
  await expect(page.getByRole("heading", { name: "Match finished" })).toBeVisible();

  // Undo reopens the match; Y redoes the match point.
  await key(page, "KeyZ");
  await expectPoints(page, "40", "0");
  await key(page, "KeyY");
  await expect(page.getByRole("heading", { name: "Match finished" })).toBeVisible();
  await expectGames(page, 1, 4, 0);
});

test("help overlay, menu, and arrow keys while typing", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  await startMatch(page);
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeHidden();
  await expect(page.getByRole("menu")).toBeHidden();
  await page.clock.runFor(50); // shortcuts come back on the next tick after a dialog closes
  await key(page, "ArrowRight");
  await expectPoints(page, "0", "15");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/matches/new");
  await page.getByLabel("Add a guest by name").fill("Eva");
  await page.getByLabel("Add a guest by name").press("ArrowLeft");
  await expect(page.getByLabel("Add a guest by name")).toHaveValue("Eva");
});
