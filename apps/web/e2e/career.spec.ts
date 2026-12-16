// S9 §6 (S9b): a player's page, a pair's page and head to head between pairs, merging a guest
// into a player and unmerging, with axe on every new screen, at every viewport.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { createMatch, play, setup, startMatch } from "./helpers";

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .include("main")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

const rows = (page: Page, name: string) =>
  page.getByTestId("player-row").filter({ has: page.getByText(name, { exact: true }) });

async function openPlayers(page: Page) {
  await page.goto("/players");
  await expect(page.getByRole("heading", { level: 1, name: /^Players/ })).toBeVisible();
}

test("a player's record, partners and opponents; the pair's page; head to head", async ({
  page,
}) => {
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  await play(page, "AAAA ".repeat(8)); // Ana and Bea win 4-0 4-0
  await expect(page.getByRole("heading", { name: "Match finished" })).toBeVisible();

  await openPlayers(page);
  await rows(page, "Ana").click();
  await expect(page.getByRole("heading", { level: 1, name: "Ana" })).toBeVisible();
  const record = page.getByTestId("record");
  await expect(record).toContainText("Matches1");
  await expect(record).toContainText("Wins1");
  await expect(record).toContainText("Win rate100%");
  await expect(page.getByTestId("trends")).toContainText("3 matches or more");
  await expect(page.getByTestId("partners")).toContainText("Bea");
  await expect(page.getByTestId("opponents")).toContainText("Carla");
  await expect(page.getByTestId("opponents")).toContainText("Dina");
  await expectNoViolations(page);

  // A filter with no matches empties the record.
  await page.getByLabel("Context").selectOption({ label: "League" });
  await expect(record).toContainText("Matches0");
  await page.getByLabel("Context").selectOption({ label: "All" });
  await expect(record).toContainText("Matches1");

  // The partner leads to the pair's page, and its opponents to head to head.
  await page.getByTestId("partners").getByRole("link", { name: /Bea/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Ana|Bea/ })).toBeVisible();
  await expect(page.getByTestId("record")).toContainText("Wins1");
  await expectNoViolations(page);
  await page.getByTestId("team-opponents").getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Head to head" })).toBeVisible();
  const h2h = page.getByTestId("h2h");
  await expect(h2h.getByRole("row", { name: /^Wins/ })).toHaveText(/Wins\s*1\s*0/);
  await expect(h2h.getByRole("row", { name: /^Points won/ })).toHaveText(/32\s*0/);
  await expectNoViolations(page);

  // Teams lists both pairs.
  await page.goto("/teams");
  await expect(page.getByTestId("team-row")).toHaveCount(2);
  await expectNoViolations(page);
});

test("merge a guest into a player, then unmerge", async ({ page }) => {
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  await play(page, "AAAA ".repeat(8));
  await expect(page.getByRole("heading", { name: "Match finished" })).toBeVisible();
  // A second match with new guests of the same names: a second "Ana".
  await createMatch(page, "Short sets");
  await startMatch(page);
  await play(page, "BBBB");

  await openPlayers(page);
  await expect(rows(page, "Ana")).toHaveCount(2);
  // The guest from the second match: no finished match yet.
  await rows(page, "Ana").filter({ hasText: "0 matches" }).click();
  await expect(page.getByTestId("record")).toContainText("Wins0");
  await page.getByLabel("Player to merge into").selectOption({ label: "Ana" });
  await page.getByRole("button", { name: "Merge" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Merge" }).click();
  await expect(page.getByRole("status")).toContainText("Merged into Ana");
  await expectNoViolations(page);

  await openPlayers(page);
  await expect(rows(page, "Ana")).toHaveCount(1);
  await rows(page, "Ana").click();
  await expect(page.getByTestId("record")).toContainText("Matches2");
  await expect(page.getByTestId("partners")).toContainText("Bea");

  // Unmerge from the guest's page: two players again, with their own matches.
  await page.goBack();
  await page.goBack();
  await page.getByRole("button", { name: "Unmerge" }).click();
  await expect(page.getByLabel("Player to merge into")).toBeVisible();
  await openPlayers(page);
  await expect(rows(page, "Ana")).toHaveCount(2);
});
