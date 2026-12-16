// S3c D2: a player's profile is created and edited in Players, shows in the list and in New
// match, and reaches a second device through sync.
import { expect, type Page, test } from "@playwright/test";
import { newMatchLink, setup, signInForTest, syncStatus } from "./helpers";

const row = (page: Page, name: string) =>
  page.getByTestId("player-row").filter({ hasText: name }).first();

async function openPlayers(page: Page) {
  await page.getByRole("link", { name: "Players" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /^Players/ })).toBeVisible();
}

test("create a player with every field, edit it, and find it in New match and on a second device", async ({
  page: a,
  browser,
}, testInfo) => {
  // A unique name: signed-in tests share one owner, so players from other tests are pulled too.
  const name = `Rita ${Date.now().toString(36)}`;
  await setup(a, { clock: false });
  await signInForTest(a);
  await a.reload();
  await openPlayers(a);

  await a.getByRole("button", { name: "Add player" }).click();
  const dialog = a.getByRole("dialog", { name: "Add player" });
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByLabel("Full name").fill(`${name} Sousa`);
  await dialog.getByLabel("Level").selectOption("4.5");
  await dialog.getByLabel("Preferred side").selectOption({ label: "Left (revés)" });
  await dialog.getByLabel("Dominant hand").selectOption({ label: "Left" });
  await dialog.getByLabel("Club").fill("Club Norte");
  await dialog.getByRole("button", { name: "Save player" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(a, name)).toContainText("Level 4.5 · Left side · 0 matches");

  // Edit: a new level, and the club cleared.
  // A row opens the player's page (S9b); Edit opens the form.
  await row(a, name).click();
  await expect(a.getByRole("heading", { level: 1, name })).toBeVisible();
  await a.getByRole("button", { name: "Edit" }).click();
  const edit = a.getByRole("dialog", { name: "Edit player" });
  await expect(edit.getByLabel("Club")).toHaveValue("Club Norte");
  await edit.getByLabel("Level").selectOption("5");
  await edit.getByLabel("Club").fill("");
  await edit.getByRole("button", { name: "Save player" }).click();
  await expect(edit).toBeHidden();
  await a.getByRole("button", { name: "Back" }).click();
  await expect(row(a, name)).toContainText("Level 5.0 · Left side");

  // New match shows the level and side of a chosen player.
  await newMatchLink(a).click();
  await a.getByLabel("Pair A, player 1").selectOption({ label: name });
  await expect(a.getByText("Level 5.0 · Left side")).toBeVisible();

  await expect(syncStatus(a)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });

  // A second device pulls the player with its profile.
  const { viewport, hasTouch, isMobile, baseURL } = testInfo.project.use;
  const contextB = await browser.newContext({ viewport, hasTouch, isMobile, baseURL });
  const b = await contextB.newPage();
  try {
    await setup(b, { clock: false });
    await signInForTest(b);
    await b.reload();
    await openPlayers(b);
    await expect(row(b, name)).toContainText("Level 5.0 · Left side", { timeout: 15_000 });
    await row(b, name).click();
    await b.getByRole("button", { name: "Edit" }).click();
    const seen = b.getByRole("dialog", { name: "Edit player" });
    await expect(seen.getByLabel("Full name")).toHaveValue(`${name} Sousa`);
    await expect(seen.getByLabel("Dominant hand")).toHaveValue("left");
    await expect(seen.getByLabel("Club")).toHaveValue("");
  } finally {
    await contextB.close();
  }
});

test("filters guests and members, and searches by name", async ({ page }) => {
  await setup(page);
  await openPlayers(page);
  for (const [name, guest] of [
    ["Member Mia", false],
    ["Guest Gus", true],
  ] as const) {
    await page.getByRole("button", { name: "Add player" }).click();
    const dialog = page.getByRole("dialog", { name: "Add player" });
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    if (guest) await dialog.getByLabel(/^Guest/).check();
    await dialog.getByRole("button", { name: "Save player" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("button", { name: "Guests" }).click();
  await expect(page.getByTestId("player-row")).toHaveCount(1);
  await expect(page.getByTestId("player-row")).toContainText("Guest Gus");
  await page.getByRole("button", { name: "Members" }).click();
  await expect(page.getByTestId("player-row")).toHaveText([/Member Mia/]);
  await page.getByRole("button", { name: "All" }).click();
  await page.getByLabel("Search players").fill("gus");
  await expect(page.getByTestId("player-row")).toHaveText([/Guest Gus/]);
});
