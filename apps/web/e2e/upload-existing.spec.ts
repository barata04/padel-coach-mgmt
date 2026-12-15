// S3 D6: matches scored before sync existed wait for the owner's OK, after signing in.
import { expect, test } from "@playwright/test";
import {
  createMatch,
  localEventIds,
  matchIdFromUrl,
  play,
  setup,
  signInForTest,
  startMatch,
  syncStatus,
} from "./helpers";
import { serverEventIds, serverQuery } from "./server-db";

test("S2 matches upload only after the owner agrees", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  await startMatch(page);
  const matchId = matchIdFromUrl(page);
  await play(page, "AAAA");
  // Make it look like a match from before sync, as the version 2 upgrade does.
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("padel-coach-mgmt");
        open.onsuccess = () => {
          const tx = open.result.transaction("matches", "readwrite");
          const store = tx.objectStore("matches");
          const get = store.get(id);
          get.onsuccess = () => store.put({ ...get.result, localOnly: true });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    matchId,
  );

  await signInForTest(page);
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: /^Upload 1 match/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("upload-list")).toContainText("Ana / Bea vs Carla / Dina");
  expect(await serverQuery("select id from matches where id = $1", [matchId])).toHaveLength(0);

  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog).toBeHidden();
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
  expect(await serverEventIds(matchId)).toEqual(await localEventIds(page, matchId));
});

test("'Not now' keeps them on the device", async ({ page }) => {
  await setup(page);
  await createMatch(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("padel-coach-mgmt");
        open.onsuccess = () => {
          const tx = open.result.transaction("matches", "readwrite");
          const store = tx.objectStore("matches");
          const all = store.getAll();
          all.onsuccess = () => {
            for (const m of all.result) store.put({ ...m, localOnly: true });
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await signInForTest(page);
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: /^Upload 1 match/ });
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toBeHidden();
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced");
  const id = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open("padel-coach-mgmt");
        open.onsuccess = () => {
          const req = open.result.transaction("matches").objectStore("matches").getAll();
          // Matches pulled from other signed-in tests are listed too: find the held one.
          req.onsuccess = () =>
            resolve(req.result.find((m: { localOnly?: boolean }) => m.localOnly).id);
        };
      }),
  );
  expect(await serverQuery("select id from matches where id = $1", [id])).toHaveLength(0);
});
