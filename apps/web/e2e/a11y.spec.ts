// S2 §5.7: touch targets ≥ 64 px in every layout; WCAG AA (including contrast) in both themes.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { changeEnds, createMatch, newMatchLink, setup, tap } from "./helpers";

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

async function expectTarget(page: Page, name: string | RegExp) {
  const box = await page.getByRole("button", { name }).first().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(64);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(64);
}

for (const theme of ["light", "dark"] as const) {
  test(`screens pass WCAG AA in the ${theme} theme, with ≥ 64 px scoring targets`, async ({
    page,
  }) => {
    await setup(page, { theme });
    await expectNoViolations(page);
    await createMatch(page);
    await expectNoViolations(page); // the match detail
    for (const path of ["/matches", "/players", "/profile"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoViolations(page);
    }
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await page.getByRole("link", { name: "Start", exact: true }).click();
    await expectNoViolations(page);
    await page.getByRole("button", { name: "Ana", exact: true }).click();
    await page.getByRole("button", { name: "Start match" }).click();
    await expect(page.getByTestId("point-A")).toBeVisible();
    await expectNoViolations(page);
    await expectTarget(page, /^Point for Ana/);
    await expectTarget(page, /^Point for Carla/);
    await expectTarget(page, "Undo");

    for (let i = 0; i < 4; i++) await tap(page, "A");
    await expect(changeEnds(page)).toBeVisible();
    await expectNoViolations(page);
    await expectTarget(page, /OK/);
  });
}

test("the form passes WCAG AA", async ({ page }) => {
  await setup(page);
  await newMatchLink(page).click();
  await expectNoViolations(page);
});
