// S3b done-when: scoring moves between two browsers by explicit takeover. The old device's
// offline point is refused, never merged, and can be reviewed and discarded; afterwards both
// devices and the server hold the same log and show the same score.
import { expect, type Page, test } from "@playwright/test";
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
import { serverEventIds } from "./server-db";

const panel = (page: Page) => page.getByTestId("scored-elsewhere");

/** Points and games of the first set, as the scoreboard shows them. */
async function score(page: Page) {
  const ids = ["points-A", "points-B", "set-0-A", "set-0-B"];
  return Promise.all(ids.map((id) => page.getByTestId(id).textContent()));
}

test("takeover moves scoring to a second device without merging the old device's points", async ({
  page: a,
  context: contextA,
  browser,
}, testInfo) => {
  const { viewport, hasTouch, isMobile, baseURL } = testInfo.project.use;
  const contextB = await browser.newContext({ viewport, hasTouch, isMobile, baseURL });
  const b = await contextB.newPage();
  try {
    // Device A creates and scores the match, so it holds the lease (ADR-024).
    await setup(a);
    await signInForTest(a);
    await a.reload();
    await createMatch(a);
    await startMatch(a);
    const matchId = matchIdFromUrl(a);
    await play(a, "AAAA B");
    await expect(syncStatus(a)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });

    // Device B follows it read-only.
    await setup(b);
    await signInForTest(b);
    await b.goto(`/matches/${matchId}`);
    await expect(panel(b)).toHaveAttribute("data-state", "elsewhere", { timeout: 15_000 });
    await expect(b.getByTestId("point-A")).toHaveCount(0);
    await expect.poll(() => score(b)).toEqual(await score(a));

    // A scores a point offline, then B takes over.
    await contextA.setOffline(true);
    await play(a, "A");
    await expect(syncStatus(a)).toHaveAttribute("data-state", "pending");
    await b.getByRole("button", { name: "Take over scoring" }).click();
    await b.getByRole("dialog").getByRole("button", { name: "Take over scoring" }).click();
    await expect(panel(b)).toHaveCount(0);
    await play(b, "BB");
    await expect(syncStatus(b)).toHaveAttribute("data-state", "synced", { timeout: 15_000 });
    const afterTakeover = await serverEventIds(matchId);
    expect(afterTakeover).toEqual(await localEventIds(b, matchId));

    // Back online, A's point is refused: A freezes and asks for a review.
    await contextA.setOffline(false);
    await expect(panel(a)).toHaveAttribute("data-state", "review", { timeout: 15_000 });
    await expect(a.getByRole("heading", { name: "Scoring moved to another device" })).toBeVisible();
    expect(await serverEventIds(matchId)).toEqual(afterTakeover); // never merged

    await a.getByRole("link", { name: "Review" }).click();
    await expect(a.getByTestId("rejected-events").getByRole("listitem")).toHaveCount(1);
    const download = a.waitForEvent("download");
    await a.getByRole("button", { name: "Export JSON" }).click();
    expect((await download).suggestedFilename()).toMatch(/refused\.json$/);
    await a.getByRole("button", { name: "Discard" }).click();
    await a.getByRole("dialog").getByRole("button", { name: "Discard" }).click();

    // A catches up with B's points and follows read-only; both show the same score.
    await expect(panel(a)).toHaveAttribute("data-state", "elsewhere", { timeout: 15_000 });
    await expect.poll(() => localEventIds(a, matchId), { timeout: 15_000 }).toEqual(afterTakeover);
    expect(await score(a)).toEqual(await score(b));

    // The home screen says where it's scored.
    await a.goto("/matches");
    const card = a.getByTestId("match-card").filter({
      has: a.locator(`a[href="/matches/${matchId}"]`),
    });
    await expect(card.getByText("Scored on another device")).toBeVisible();
    await expect(card.getByRole("link", { name: /^View / })).toBeVisible();
  } finally {
    await contextB.close();
  }
});
