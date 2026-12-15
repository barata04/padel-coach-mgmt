// S2 §5.1: create a match with the form, edit it, lock it once started; first server required.
import { expect, test } from "@playwright/test";
import { createMatch, PLAYERS, setup } from "./helpers";

test("create, edit, start (first server required), then the match is locked", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  const card = page.getByTestId("match-card");
  await expect(card).toContainText("Ana / Bea");
  await expect(card).toContainText("Short sets to 4");

  await card.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Court").fill("3");
  await page.getByLabel("Preset").selectOption({ label: "Single set" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(card).toContainText("Single set");

  await card.getByRole("link", { name: "Start" }).click();
  const start = page.getByRole("button", { name: "Start match" });
  await expect(start).toBeDisabled();
  await page.getByRole("button", { name: PLAYERS.B2, exact: true }).click();
  await page.getByRole("button", { name: "Right" }).click();
  await start.click();
  await expect(page.getByRole("rowheader", { name: /Dina \(serving\)/ })).toBeVisible();
  await expect(page.getByTestId("sides")).toHaveText("Ana / Bea: Right");

  await page.goto("/");
  await expect(card.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Continue scoring" })).toBeVisible();
  const url = await card.getByRole("link", { name: "Continue scoring" }).getAttribute("href");
  await page.goto(`${url}/edit`);
  await expect(
    page.getByRole("status").and(page.locator(":not([data-testid=sync-status])")),
  ).toHaveText("This match has started, so its details can't be changed.");
});

test("the form rejects the same player twice", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  await page.getByTestId("match-card").getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Pair B, player 2").selectOption({ label: PLAYERS.A1 });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("The four players must be different.")).toBeVisible();
});
