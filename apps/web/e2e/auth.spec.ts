// S3 D2: the owner's first passkey comes from the one-time setup token; then sign out and in
// with it. On the phone viewport only, as it resets the owner's passkeys, which other tests
// don't use. Chrome's virtual authenticator stands in for the device's passkey store.
import { expect, test } from "@playwright/test";
import { setup, syncStatus } from "./helpers";

const SETUP_TOKEN = "e2e-setup-token-0123456789abcdef"; // apps/api/src/e2e-server.ts

test("set up a passkey with the token, sign out, and sign in with it", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-portrait", "the setup token can be used only once");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  // Single-use token: start from no passkeys and a fresh token, so retries work too.
  expect((await page.request.post("/api/e2e/reset-owner")).ok()).toBe(true);
  await setup(page, { clock: false });
  await page.goto("/setup");
  await page.getByLabel("Setup token").fill("not-the-token-0123456789");
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("alert")).toContainText("isn't valid");

  await page.getByLabel("Setup token").fill(SETUP_TOKEN);
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("link", { name: "Profile" }).filter({ visible: true }).first().click();
  await expect(page.getByText("Owner · owner@e2e.test")).toBeVisible();
  // The passkey just created is listed (S3c D8).
  await expect(page.getByText(/^Added /)).toHaveCount(1);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Not signed in", { exact: true })).toBeVisible();
  await expect(syncStatus(page)).toHaveAttribute("data-state", "signed-out");

  await syncStatus(page).click();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(syncStatus(page)).toHaveAttribute("data-state", "synced");

  // The token is spent.
  await page.goto("/setup");
  await page.getByLabel("Setup token").fill(SETUP_TOKEN);
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
});
