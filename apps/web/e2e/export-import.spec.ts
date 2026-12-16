// S2 §5.1 / D7: export a match and import it again (as a copy, since the id exists).
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createMatch, expectPoints, play, setup, startMatch } from "./helpers";

test("export then re-import as a copy", async ({ page }, testInfo) => {
  await setup(page);
  await createMatch(page);
  await startMatch(page);
  await play(page, "AB");

  await page.getByRole("button", { name: "Match menu" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export match (JSON)" }).click();
  const download = await downloading;
  const file = testInfo.outputPath("match.json");
  await download.saveAs(file);
  const data = JSON.parse(await readFile(file, "utf8"));
  expect(data).toMatchObject({ kind: "padel-coach-mgmt.match", version: 1 });
  expect(data.events).toHaveLength(3);

  await page.keyboard.press("Escape");
  await page.goto("/profile");
  await page.getByTestId("import-input").setInputFiles(file);
  await expect(
    page.getByRole("status").and(page.locator(":not([data-testid=sync-status])")),
  ).toHaveText("This match already exists here, so it was imported as a copy.");
  await page.goto("/matches");
  const cards = page.getByTestId("match-card");
  await expect(cards).toHaveCount(2);
  await cards
    .nth(1)
    .getByRole("link", { name: /^Score / })
    .click();
  await expectPoints(page, "15", "15");
});

test("a broken file is refused", async ({ page }, testInfo) => {
  await setup(page);
  await page.goto("/profile");
  const file = testInfo.outputPath("broken.json");
  await import("node:fs/promises").then((fs) => fs.writeFile(file, '{"kind":"nope"}'));
  await page.getByTestId("import-input").setInputFiles(file);
  await expect(
    page.getByRole("status").and(page.locator(":not([data-testid=sync-status])")),
  ).toHaveText("This file isn't a valid match export.");
});
