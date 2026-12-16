// S2 §5.1: a full match with a tiebreak, a golden point with the receiver picker, change-of-ends
// prompts and the required server choices at games 1 and 2 of every set and the super tiebreak.
import { expect, test } from "@playwright/test";
import {
  answerPrompts,
  changeEnds,
  createMatch,
  expectGames,
  expectPoints,
  play,
  serverChoice,
  setup,
  startMatch,
  tap,
} from "./helpers";

test("a full match, short sets to 4 with a super tiebreak", async ({ page }) => {
  test.setTimeout(120_000); // about 90 points, each saved and checked
  await setup(page);
  await createMatch(page, "Short sets");
  await startMatch(page);

  // Set 1, game 1 (Ana serves). After it: change ends, then pair B's server is required.
  for (let i = 0; i < 4; i++) await tap(page, "A");
  await expect(changeEnds(page)).toBeVisible();
  await expect(page.getByTestId("point-A")).toBeDisabled();
  await changeEnds(page).getByRole("button", { name: /OK/ }).click();
  await expect(serverChoice(page)).toHaveAccessibleName("Who serves for Carla / Dina?");
  await serverChoice(page).getByRole("button", { name: /Dina/ }).click();
  await expect(page.getByRole("rowheader", { name: /Dina \(serving\)/ })).toBeVisible();

  // Game 2 (B), then game 3 goes to a golden point; the receiving pair picks the receiver.
  let prompts = await play(page, "BBBB AAABBB");
  expect(prompts.choices).toBe(0);
  await expectPoints(page, "40", "40");
  await expect(page.getByTestId("pressure").first()).toHaveText("Golden point");
  const picker = page.getByRole("group", { name: "Who receives?" });
  await picker.getByRole("button", { name: /Carla/ }).click();
  await expect(picker.getByRole("button", { name: /Carla/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  prompts = await play(page, "A");
  await expectGames(page, 0, 2, 1);
  await expect(picker).toBeHidden();

  // Up to 4-4, then the tiebreak (no server choice inside it), won 7-0 by A.
  await play(page, "BBBB AAAA BBBB AAAA BBBB");
  await expectGames(page, 0, 4, 4);
  await expect(page.getByText("Tiebreak", { exact: true })).toBeVisible();
  for (let i = 0; i < 6; i++) await tap(page, "A");
  await expect(changeEnds(page)).toBeVisible(); // every 6 points of a tiebreak
  await changeEnds(page).getByRole("button", { name: /OK/ }).click();
  await expect(serverChoice(page)).toBeHidden();
  await tap(page, "A");
  await expectGames(page, 0, 5, 4);

  // Set 2 (after 9 games: change ends): the server is required at game 1 and at game 2.
  await changeEnds(page).getByRole("button", { name: /OK/ }).click();
  await expect(serverChoice(page)).toBeVisible();
  prompts = await answerPrompts(page);
  expect(prompts.choices).toBe(1);
  prompts = await play(page, "BBBB");
  expect(prompts.choices).toBe(1);
  await play(page, "BBBB BBBB BBB");
  await tap(page, "B");
  await expectGames(page, 1, 0, 4);

  // Super tiebreak: the server is required before point 1 and before point 2.
  await expect(page.getByText("Super tiebreak")).toBeVisible();
  await expect(serverChoice(page)).toBeVisible();
  await answerPrompts(page);
  await tap(page, "A");
  await expect(serverChoice(page)).toBeVisible();
  await answerPrompts(page);
  prompts = await play(page, "AAAAAAAAA");
  expect(prompts.choices).toBe(0);

  await expect(page.getByRole("heading", { name: "Match finished" })).toBeVisible();
  await page.getByRole("link", { name: "Match details" }).click();
  await expect(page.getByTestId("final-score")).toHaveText("5-4 (7-0)  0-4  [10-0]");
  await expect(page.getByTestId("match-description")).toHaveText(
    "Ana / Bea won in a super tiebreak.",
  );
  await page.getByRole("tab", { name: "Points" }).click();
  await expect(page.getByTestId("point-row").first()).toContainText("Match point");
});
