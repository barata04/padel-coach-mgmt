// S6 §6: L2 capture, the set summary card, the Stats tab and tagging a point afterwards, at every
// viewport; the keyboard path on the laptop.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import {
  andSaved,
  answerPrompts,
  createMatch,
  matchIdFromUrl,
  pastGuard,
  play,
  setup,
  startMatch,
  tap,
} from "./helpers";

async function expectNoViolations(page: Page, include: string) {
  const { violations } = await new AxeBuilder({ page })
    .include(include)
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

const strip = (page: Page) => page.getByTestId("l2-strip");

/** A started match with L2 capture switched on from the scorer menu. */
async function l2Match(page: Page) {
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  await page.getByRole("button", { name: "Match menu" }).click();
  await page.getByRole("menuitem", { name: "Record how points end (L2)" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await pastGuard(page); // the shortcuts come back on the next tick of the faked clock
}

async function openTab(page: Page, matchId: string, name: string) {
  await page.goto(`/matches/${matchId}/details`);
  await page.getByRole("tab", { name }).click();
}

test("L2: 3 taps for a winner, 2 for an ace, skipped by the next point", async ({ page }) => {
  await l2Match(page);
  const matchId = matchIdFromUrl(page);

  await tap(page, "A");
  await expect(strip(page)).toBeVisible();
  await expect(page.getByTestId("point-A")).toBeInViewport();
  await expectNoViolations(page, "[data-testid=l2-strip]");
  await strip(page).getByRole("button", { name: "Winner" }).click();
  await andSaved(page, () => strip(page).getByRole("button", { name: /^Bea/ }).click());
  await expect(strip(page)).toBeHidden();

  await tap(page, "A");
  await andSaved(page, () => strip(page).getByRole("button", { name: /^Ace/ }).click());
  await expect(strip(page)).toBeHidden();

  // Not tagged: the next point closes the strip and opens one for itself.
  await tap(page, "B");
  await expect(strip(page).getByRole("button", { name: /^Double fault/ })).toBeVisible();
  await tap(page, "A");
  await expect(strip(page).getByRole("button", { name: /^Ace/ })).toBeVisible();

  await openTab(page, matchId, "Points");
  const rows = page.getByTestId("point-row");
  await expect(rows).toHaveCount(4);
  // Newest first.
  await expect(rows.nth(3)).toContainText("Winner · Bea");
  await expect(rows.nth(2)).toContainText("Ace · Ana");
  await expect(rows.nth(1)).not.toContainText("·");
});

test("the set card shows offline at a set end, never over the point buttons", async ({
  page,
  context,
}) => {
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await context.setOffline(true);

  await play(page, "AAAA AAAA AAAA AAA");
  await tap(page, "A");
  const card = page.getByTestId("set-card");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Set 1 · 4–0");
  await expect(card).toContainText("Points won");
  const c = await card.boundingBox();
  for (const team of ["A", "B"] as const) {
    const b = await page.getByTestId(`point-${team}`).boundingBox();
    expect(c && b && c.y + c.height <= b.y).toBe(true);
  }
  await expectNoViolations(page, "[data-testid=set-card]");

  await page.clock.runFor(20_000);
  await expect(card).toBeHidden();
  await answerPrompts(page);
  await play(page, "B");
  await expect(card).toBeHidden();

  await openTab(page, matchId, "Stats");
  const stats = page.getByTestId("match-stats");
  await expect(stats).toBeVisible();
  await expect(stats.getByRole("heading", { name: "Momentum" })).toBeVisible();
  await stats.getByRole("button", { name: "Set 1" }).click();
  await expect(stats.getByRole("table").first()).toContainText("16");
  await expect(stats.locator(".recharts-surface")).toBeVisible();
  await expectNoViolations(page, "[data-testid=match-stats]");
});

test("a point can be tagged afterwards in the Points tab", async ({ page }) => {
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await tap(page, "A");

  await openTab(page, matchId, "Points");
  await page.getByRole("button", { name: "Tag point 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Tag this point" });
  await dialog.getByRole("button", { name: "Unforced error" }).click();
  await dialog.getByRole("button", { name: "Carla" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("point-row").first()).toContainText("Unforced error · Carla");

  await page.getByRole("tab", { name: "Stats" }).click();
  await expect(page.getByTestId("match-stats")).toContainText("How points ended, by player");
});

test("the keyboard tags a point on the laptop", async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 1400, "laptop viewport only");
  await l2Match(page);
  const matchId = matchIdFromUrl(page);

  await andSaved(page, () => page.keyboard.press("ArrowLeft"));
  await pastGuard(page);
  await expect(strip(page)).toBeVisible();
  await page.keyboard.press("KeyW");
  await andSaved(page, () => page.keyboard.press("KeyK"));
  await expect(strip(page)).toBeHidden();

  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toContainText("J / K");
  await page.keyboard.press("Escape");

  await openTab(page, matchId, "Points");
  await expect(page.getByTestId("point-row").first()).toContainText("Winner · Bea");
});
