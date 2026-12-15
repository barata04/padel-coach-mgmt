// S2 §5.1 / D3: undo and redo, several undos in a row, undo of a server choice, the tap guard.
import { expect, test } from "@playwright/test";
import {
  changeEnds,
  createMatch,
  expectPoints,
  pastGuard,
  play,
  serverChoice,
  setup,
  startMatch,
  tap,
} from "./helpers";

test.beforeEach(async ({ page }) => {
  await setup(page);
  await createMatch(page);
  await startMatch(page);
});

test("undo, redo, several undos in a row, and the Redo bar timing out", async ({ page }) => {
  await play(page, "AAB");
  await expectPoints(page, "30", "15");
  const undo = page.getByRole("button", { name: "Undo" });
  const redo = page.getByRole("button", { name: "Redo" });

  await undo.click();
  await expectPoints(page, "30", "0");
  await expect(page.getByText("Point undone")).toBeVisible();
  await redo.click();
  await expectPoints(page, "30", "15");

  await undo.click();
  await undo.click();
  await undo.click();
  await expectPoints(page, "0", "0");
  await redo.click(); // the latest undone point first
  await expectPoints(page, "15", "0");
  await redo.click();
  await expectPoints(page, "30", "0");

  await undo.click();
  await expectPoints(page, "15", "0");
  await expect(redo).toBeVisible();
  await page.clock.runFor(5100);
  await expect(redo).toBeHidden();
  await expectPoints(page, "15", "0");
});

test("taps within 600 ms count once, on either button", async ({ page }) => {
  // Three taps in the same instant (Playwright clicks are slower than a double tap).
  await page.evaluate(() => {
    for (const id of ["point-A", "point-B", "point-A"]) {
      document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)?.click();
    }
  });
  await expectPoints(page, "15", "0");
  await pastGuard(page);
  await tap(page, "B");
  await expectPoints(page, "15", "15");
});

test("undo cancels a server choice, which is then asked again", async ({ page }) => {
  for (let i = 0; i < 4; i++) await tap(page, "A");
  await changeEnds(page).getByRole("button", { name: /OK/ }).click();
  await serverChoice(page).getByRole("button", { name: /Dina/ }).click();
  await expect(serverChoice(page)).toBeHidden();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(serverChoice(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo" })).toBeHidden();

  // Undo again: game 1's last point; back to 40-0 with no prompt.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(serverChoice(page)).toBeHidden();
  await expectPoints(page, "40", "0");
});
