import { expect, test } from "@playwright/test";

test("landing page and auth pages render on this viewport", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Accomplish what you set your mind to." })).toBeVisible();
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
});

test("protected routes redirect to login", async ({ page }) => {
  for (const path of ["/today", "/goals", "/assistant", "/timeline", "/approvals", "/settings", "/onboarding"]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}`));
  }
});

test("security headers are set", async ({ request }) => {
  const res = await request.get("/login");
  expect(res.headers()["x-frame-options"]).toBe("DENY");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
});
