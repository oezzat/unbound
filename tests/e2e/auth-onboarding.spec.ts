import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { firstLink, waitForEmail } from "./mailpit";

const password = "Unbound-test-1";

async function signUpAndConfirm(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Name").fill("Test Runner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email for a confirmation link")).toBeVisible();

  const html = await waitForEmail(email, "Confirm your UNBOUND account");
  await page.goto(firstLink(html, "/auth/confirm"));
  await expect(page).toHaveURL(/\/onboarding$/);
}

async function completeOnboarding(page: Page) {
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await page.getByLabel("Time zone").selectOption("America/New_York");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByText("Step 2 of 4")).toBeVisible();
  await page.getByText("Sat", { exact: true }).click(); // add Saturday to the Mon–Fri default
  await page.getByLabel("Day starts").fill("08:30");
  await page.getByLabel("Day ends").fill("18:00");
  await page.getByLabel("Hours per week for your goals").fill("7.5");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByText("Step 3 of 4")).toBeVisible();
  await page.getByText("Encouraging", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByText("Step 4 of 4")).toBeVisible();
  await page.getByLabel("Objective 1", { exact: true }).fill("Run my first 10K by March");
  await page.getByRole("button", { name: "Add another" }).click();
  await page.getByLabel("Objective 2", { exact: true }).fill("Launch my side project");
  await page.getByRole("button", { name: "Finish setup" }).click();

  await expect(page).toHaveURL(/\/today\?welcome=1/);
}

test("sign up, confirm email, onboard, sign out, sign in", async ({ page }) => {
  const email = `e2e-${randomUUID()}@test.unbound.local`;
  await signUpAndConfirm(page, email);
  await completeOnboarding(page);

  await expect(page.getByRole("heading", { level: 1 })).toContainText("Test Runner");
  await expect(page.getByText("Run my first 10K by March")).toBeVisible();
  await expect(page.getByText("Launch my side project")).toBeVisible();

  // Preferences were persisted
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("America/New_York")).toBeVisible();
  await expect(page.getByText("Mon, Tue, Wed, Thu, Fri, Sat")).toBeVisible();
  await expect(page.getByText("08:30–18:00")).toBeVisible();
  await expect(page.getByText("7.5 hours")).toBeVisible();
  await expect(page.getByText("encouraging")).toBeVisible();

  // Onboarding is not shown again
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/today$/);

  // Logout
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?signed_out=1/);
  await page.goto("/today");
  await expect(page).toHaveURL(/\/login\?next=%2Ftoday/);

  // Login returns to the requested page
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today$/);
});

test("new users are sent to onboarding before the app", async ({ page }) => {
  const email = `e2e-${randomUUID()}@test.unbound.local`;
  await signUpAndConfirm(page, email);
  await page.goto("/today");
  await expect(page).toHaveURL(/\/onboarding$/);
});

test("onboarding shows validation errors on the right step", async ({ page }) => {
  const email = `e2e-${randomUUID()}@test.unbound.local`;
  await signUpAndConfirm(page, email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Hours per week for your goals").fill("90"); // more than 40h of working time
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Objective 1", { exact: true }).fill("Write a book");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByText("Step 2 of 4")).toBeVisible();
  await expect(page.getByText("Your working hours allow at most 40 hours a week.")).toBeVisible();
  // The user's input survives the failed submit
  await expect(page.getByLabel("Hours per week for your goals")).toHaveValue("90");
  await page.getByLabel("Hours per week for your goals").fill("10");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Objective 1", { exact: true })).toHaveValue("Write a book");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/today\?welcome=1/);
});

test("wrong password and unconfirmed email are rejected", async ({ page }) => {
  const email = `e2e-${randomUUID()}@test.unbound.local`;
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Confirm your email first")).toBeVisible();

  await page.getByLabel("Password").fill("Wrong-password-9");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("account recovery resets the password", async ({ page }) => {
  const email = `e2e-${randomUUID()}@test.unbound.local`;
  await signUpAndConfirm(page, email);
  await completeOnboarding(page);
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page).toHaveURL(/\/login\?signed_out=1/);
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("If an account exists for that email")).toBeVisible();

  const html = await waitForEmail(email, "Reset your UNBOUND password");
  await page.goto(firstLink(html, "/auth/confirm"));
  await expect(page).toHaveURL(/\/auth\/reset-password$/);

  const newPassword = "Brand-new-pass-2";
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm new password").fill(newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page).toHaveURL(/\/today\?password_updated=1/);
  await expect(page.getByText("Your password was updated.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?signed_out=1/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(newPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today$/);
});

test("expired or tampered email links are rejected", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=not-a-real-token&type=email&next=/onboarding");
  await expect(page).toHaveURL(/\/login\?error=link_invalid/);
  await expect(page.getByText("That link is invalid or has expired")).toBeVisible();
});
