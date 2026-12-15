// S3a done-when 1–3: a match scored offline syncs exactly once after reconnecting, and a
// session that expires mid-queue loses nothing.
import { expect, test } from "@playwright/test";
import {
  createMatch,
  localEventIds,
  matchIdFromUrl,
  play,
  serviceWorkerReady,
  setup,
  signInForTest,
  startMatch,
  syncStatus,
} from "./helpers";
import { serverEventIds, serverQuery } from "./server-db";

test("a match scored offline syncs exactly once when the device is back online", async ({
  page,
  context,
}) => {
  await setup(page);
  await signInForTest(page);
  await serviceWorkerReady(page);
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced");

  await context.setOffline(true);
  await createMatch(page);
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await play(page, "AAAA BBBB");
  await expect(syncStatus(page)).toHaveAttribute("data-state", "pending");
  expect(await serverQuery("select id from matches where id = $1", [matchId])).toHaveLength(0);

  await context.setOffline(false);
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
  const local = await localEventIds(page, matchId);
  expect(await serverEventIds(matchId)).toEqual(local);

  // Another pass (here: a reload) sends nothing twice.
  await page.reload();
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced");
  expect(await serverEventIds(matchId)).toEqual(local);
});

test("an expired session pauses sync without losing queued events", async ({ page, context }) => {
  await setup(page);
  await signInForTest(page);
  await page.reload();
  await createMatch(page);
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });

  const before = await serverEventIds(matchId);

  await context.clearCookies(); // the session is gone
  await play(page, "AAAA");
  await page.clock.runFor(2000); // past the debounce after new events
  await expect(syncStatus(page)).toHaveAttribute("data-state", "signed-out");
  expect(await serverEventIds(matchId)).toEqual(before);
  expect((await localEventIds(page, matchId)).length).toBeGreaterThan(before.length);

  await signInForTest(page);
  await page.reload();
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
  expect(await serverEventIds(matchId)).toEqual(await localEventIds(page, matchId));
});
