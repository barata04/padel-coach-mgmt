// S2 §5.1: create a match with the form, edit it, lock it once started; first server required.
// S3c: the match opens on its detail screen, which holds Start and Edit.
import { expect, test } from "@playwright/test";
import { createMatch, PLAYERS, setup } from "./helpers";

test("create, edit, start (first server required), then the match is locked", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  const header = page.locator("header").first();
  await expect(header).toContainText("Ana / Bea");
  await expect(header).toContainText("Short sets");
  await expect(page.getByText("Choose 1 more player to continue")).toHaveCount(0);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByText("Details").click();
  await page.getByLabel("Court").fill("3");
  await page.getByRole("radio", { name: /^Single set/ }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(header).toContainText("Single set");
  await expect(header).toContainText("3");

  await page.getByRole("link", { name: "Start", exact: true }).click();
  const start = page.getByRole("button", { name: "Start match" });
  await expect(start).toBeDisabled();
  await page.getByRole("button", { name: PLAYERS.B2, exact: true }).click();
  await page.getByRole("button", { name: "Right" }).click();
  await start.click();
  await expect(page.getByRole("rowheader", { name: /Dina \(serving\)/ })).toBeVisible();
  await expect(page.getByTestId("sides")).toHaveText("Ana / Bea: Right");
  const url = new URL(page.url()).pathname;

  await page.goto(`${url}/details`);
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Continue scoring" })).toBeVisible();
  await page.goto(`${url}/edit`);
  await expect(
    page.getByRole("status").and(page.locator(":not([data-testid=sync-status])")),
  ).toHaveText("This match has started, so its details can't be changed.");
});

test("the form says what is missing, and rejects the same player twice", async ({ page }) => {
  await setup(page);
  await page
    .getByRole("link", { name: /^New match/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByText("Choose 4 more players to continue")).toBeVisible();
  await page.goBack();
  await createMatch(page);
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Pair B, player 2").selectOption({ label: PLAYERS.A1 });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("The four players must be different.")).toBeVisible();
});
