// S4 §3.6: the owner signs in by magic link on a device without a passkey, and Profile then
// suggests adding one. The e2e API keeps the last link it "sent" (apps/api/src/e2e-server.ts).
// Phone viewport only: links are limited to 3 per 15 minutes for the owner's address.
import { expect, test } from "@playwright/test";
import { setup, syncStatus } from "./helpers";

test("sign in with an emailed link, then get a passkey suggestion", async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== "phone-portrait", "links are rate-limited per address");
  // Sign-up is closed: make sure the owner exists, from another cookie jar than the page's.
  expect((await request.post("/api/e2e/sign-in")).ok()).toBe(true);
  await setup(page, { clock: false });
  await page.goto("/sign-in");

  const last = async () =>
    (await (await page.request.get("/api/e2e/last-magic-link")).json()) as {
      count: number;
      url: string | null;
    };

  // Another address gets the same answer, and no email.
  const before = (await last()).count;
  await page.getByLabel("Email").fill("someone@e2e.test");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  expect((await last()).count).toBe(before);

  await page.reload();
  await page.getByLabel("Email").fill("owner@e2e.test");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  await expect.poll(async () => (await last()).count).toBe(before + 1);

  const { url } = await last();
  expect(url).toContain("/api/auth/magic-link/verify?token=");
  await page.goto(url ?? "");
  await expect(page).toHaveURL(/\/profile\?suggestPasskey=/);
  await expect(page.getByText("Owner · owner@e2e.test")).toBeVisible();
  await expect(page.getByText("You signed in with an email link")).toBeVisible();
  await expect(syncStatus(page)).not.toHaveAttribute("data-state", "signed-out");
});
