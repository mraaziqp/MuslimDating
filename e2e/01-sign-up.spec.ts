import { expect, test } from "@playwright/test";
import { watchConsole } from "./helpers";

test("a new member signs up with consent, completes a profile and meets the readiness gate", async ({ page }) => {
  const checkConsole = watchConsole(page);
  const email = `e2e-signup-${Date.now()}@example.test`;

  await page.goto("/onboarding");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("Sabr-and-Shukr-2026");

  // Consent is not optional: without the 18+ / terms box the account is not created.
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Please accept the Terms of Use and Privacy Notice to create an account.")).toBeVisible();

  await page.locator("#signup-terms").check();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Complete your profile")).toBeVisible();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  await page.locator("#displayName").fill("Test Seeker");
  await page.locator("#age").fill("29");
  await page.locator("#gender").selectOption("male");
  await page.locator("#location").fill("Cape Town, South Africa");
  await page.getByText("Independent Seeker").click();
  await page.getByRole("button", { name: "Complete setup" }).click();

  // A new seeker starts at the Readiness Hub before anything else.
  await expect(page).toHaveURL(/\/readiness$/);
  await expect(page.getByRole("heading", { name: "Marriage Readiness Hub" })).toBeVisible();

  // The gate is enforced by the server, not just hidden in the interface.
  const token = await page.evaluate(() => localStorage.getItem("nikahpath_session"));
  expect(token).toBeTruthy();
  const res = await page.request.post("/api/connections", {
    headers: { Authorization: `Bearer ${token}` },
    data: { receiverId: "00000000-0000-4000-8000-000000000000" },
  });
  expect(res.status()).toBe(403);
  expect((await res.json()).code).toBe("READINESS_REQUIRED");

  checkConsole();
});

test("the server refuses a profile for anyone under 18", async ({ request }) => {
  const register = await request.post("/api/auth/register", {
    data: { email: `e2e-minor-${Date.now()}@example.test`, password: "Sabr-and-Shukr-2026", acceptTerms: true },
  });
  expect(register.status()).toBe(200);
  const { token } = (await register.json()) as { token: string };

  const res = await request.post("/api/me/onboarding", {
    headers: { Authorization: `Bearer ${token}` },
    data: { displayName: "Too Young", gender: "female", age: 17, role: "SOLO", requiresParentalVetting: false },
  });
  expect(res.status()).toBe(400);
});
