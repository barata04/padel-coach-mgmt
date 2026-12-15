import { expect, test } from "@playwright/test";

test("home page loads and is installable", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Padel Coach Mgmt" })).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const manifest = await page.request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  expect((await manifest.json()).name).toBe("Padel Coach Mgmt");
});
