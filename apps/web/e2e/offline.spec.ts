// S2 §5.3: after the first load the app works offline, and data survives a reload.
import { expect, test } from "@playwright/test";
import { answerPrompts, createMatch, expectGames, play, setup, startMatch } from "./helpers";

test("score a full match offline; the log survives a reload", async ({ page, context }) => {
  test.setTimeout(90_000);
  await setup(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // now controlled by the service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await createMatch(page, "Short sets to 4");
  await startMatch(page);
  await play(page, "AAAA BBBB AAAA");
  await page.reload();
  await expectGames(page, 0, 2, 1);
  await answerPrompts(page); // the last point changed ends, so the prompt shows again
  await play(page, "AAAA AAAA");
  await play(page, "AAAA AAAA AAAA AAAA");
  await expect(page.getByRole("heading", { name: "Match finished" })).toBeVisible();
  await context.setOffline(false);
});
