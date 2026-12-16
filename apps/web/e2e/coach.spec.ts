// S9a done-when: an L3 point in about 5 taps at every viewport, positions giving return stats,
// the Court heatmap and serve and return numbers, and tag mode with the keyboard on the laptop.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import {
  andSaved,
  createMatch,
  matchIdFromUrl,
  pastGuard,
  play,
  setup,
  startMatch,
} from "./helpers";

async function expectNoViolations(page: Page, include: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(include)
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

const strip = (page: Page) => page.getByTestId("l2-strip");

async function menuItem(page: Page, name: string) {
  await page.getByRole("button", { name: "Match menu" }).click();
  await page.getByRole("menuitem", { name }).click();
  await expect(page.getByRole("menu")).toBeHidden();
}

test("L3: a point's outcome, player, shot and zone in 5 taps, then coach stats", async ({
  page,
}) => {
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await menuItem(page, "Also record the shot and zone (L3)");

  // Positions at the set's start: Bea plays drive for A, Carla for B.
  await menuItem(page, "Positions (drive and revés)…");
  const dialog = page.getByRole("dialog", { name: "Positions" });
  await dialog.getByRole("button", { name: "Bea" }).click();
  await dialog.getByRole("button", { name: "Carla" }).click();
  await expectNoViolations(page, "[role=dialog]");
  await andSaved(page, () => dialog.getByRole("button", { name: "Save positions" }).click());
  await expect(dialog).toBeHidden();
  await pastGuard(page);

  await andSaved(page, () => page.getByTestId("point-A").click());
  await pastGuard(page);
  await strip(page)
    .getByRole("button", { name: /^Winner/ })
    .click();
  await strip(page).getByRole("button", { name: /^Bea/ }).click();
  await strip(page)
    .getByRole("button", { name: /^Overhead/ })
    .click();
  await strip(page)
    .getByRole("button", { name: /^Víbora/ })
    .click();
  await expectNoViolations(page, "[data-testid=l2-strip]");
  await andSaved(page, () =>
    strip(page).getByRole("button", { name: "Transition, revés side" }).click(),
  );
  await expect(strip(page)).toBeHidden();
  await play(page, "B");

  await page.goto(`/matches/${matchId}/details`);
  await page.getByRole("tab", { name: "Points" }).click();
  await expect(page.getByTestId("point-row").last()).toContainText("Winner · Bea · Víbora · T-R");

  await page.getByRole("tab", { name: "Stats" }).click();
  const coach = page.getByTestId("coach-stats");
  await expect(coach.getByRole("img", { name: /^Bea, Points won by zone: .*T-R 1/ })).toBeVisible();
  await expect(coach.getByRole("row", { name: /Bea · Víbora/ })).toContainText("1");
  // Positions are known: return points show instead of "Not enough data".
  await expect(coach.getByText("Not enough data")).toHaveCount(0);
  await expectNoViolations(page, "[data-testid=coach-stats]");
});

test("tag mode tags a finished match point by point with the keyboard", async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) < 1400, "laptop viewport only");
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await play(page, "AB");

  await page.goto(`/matches/${matchId}/details`);
  await page.getByRole("tab", { name: "Points" }).click();
  await page.getByRole("button", { name: "Tag mode" }).click();
  const mode = page.getByTestId("tag-mode");
  await expect(mode.getByRole("heading", { name: "Point 1 of 2" })).toBeVisible();
  await expectNoViolations(page, "[data-testid=tag-mode]");
  // Winner by Ana, a ground shot (5), a lob (4), from the back on the drive side (5).
  for (const key of ["KeyW", "KeyJ", "Digit5", "Digit4", "Digit5"]) await page.keyboard.press(key);
  await expect(mode.getByRole("heading", { name: "Point 2 of 2" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("point-row").last()).toContainText(
    "Winner · Ana · Lob (globo) · B-D",
  );
});
