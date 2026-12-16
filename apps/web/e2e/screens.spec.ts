// S3c §3.2–3.3: the tabs or sidebar, the live-score bar, the Matches filters and day strip,
// Home's month counts and Profile's preferences.
import { expect, type Page, test } from "@playwright/test";
import { createMatch, play, setup, startMatch } from "./helpers";

const nav = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).filter({ visible: true }).first();

test("the tabs or the sidebar reach every overview screen", async ({ page }, testInfo) => {
  await setup(page);
  const sidebar = testInfo.project.name === "laptop";
  await expect(
    page.getByRole(sidebar ? "complementary" : "navigation").filter({ visible: true }),
  ).toBeVisible();
  for (const [tab, heading] of [
    ["Matches", "Matches"],
    ["Players", /^Players/],
    ["Profile", "Profile"],
    ["Home", "Dashboard"],
  ] as const) {
    await nav(page, tab).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(nav(page, tab)).toHaveAttribute("aria-current", "page");
  }
});

test("a live match shows on Home and in the live bar, which opens the scorer", async ({
  page,
}, testInfo) => {
  await setup(page);
  await createMatch(page);
  await startMatch(page);
  await play(page, "AB");
  await page.goto("/");
  await expect(page.getByTestId("live-card")).toContainText("Ana / Bea");
  await expect(page.getByTestId("live-card")).toContainText("15");
  // Home: this month counts the match, its two points and its four players.
  await expect(page.getByTestId("count-matches")).toContainText(/Matches\s*1/);
  await expect(page.getByTestId("count-points")).toContainText(/Points tracked\s*2/);
  await expect(page.getByTestId("count-players")).toContainText(/Players\s*4/);

  await nav(page, "Matches").click();
  if (testInfo.project.name === "laptop") {
    // Laptops show the live match in the sidebar instead of the bar.
    await expect(page.getByTestId("live-bar")).toBeHidden();
    await page.getByRole("complementary").getByRole("link", { name: /Live/ }).click();
  } else {
    await expect(page.getByTestId("live-bar")).toContainText("15–15");
    await page.getByTestId("live-bar").click();
  }
  await expect(page.getByTestId("point-A")).toBeVisible();
});

test("Matches filters by status, day and player", async ({ page }) => {
  await setup(page);
  await createMatch(page); // scheduled, today
  await createMatch(page);
  await startMatch(page);
  await play(page, "A");
  await page.goto("/matches");
  const rows = page.getByTestId("match-card");
  await expect(rows).toHaveCount(2);

  await page.getByRole("radio", { name: "Live" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("LIVE");
  await expect(page).toHaveURL(/filter=live/);
  await page.getByRole("radio", { name: "Upcoming" }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("radio", { name: "Results" }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("No matches match these filters.")).toBeVisible();
  await page.getByRole("radio", { name: "All" }).click();

  await page.getByRole("button", { name: "Tomorrow" }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Today" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Today" }).click();

  await page.getByLabel("Search by player").fill("dina");
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Search by player").fill("nobody");
  await expect(rows).toHaveCount(0);
});

test("Profile changes the language and the theme at once", async ({ page }) => {
  await setup(page);
  await nav(page, "Profile").click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("radio", { name: "Auto" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  await page.getByLabel("Language").selectOption("pt");
  await expect(page.getByRole("heading", { level: 1, name: "Perfil" })).toBeVisible();
  await expect(nav(page, "Jogos")).toBeVisible();
});
