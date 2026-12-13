import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { forgetSession, signInAs, watchConsole } from "./helpers";

test("a member downloads their data and then deletes the account", async ({ page }) => {
  const email = `e2e-data-${Date.now()}@example.test`;
  const password = "Sabr-and-Shukr-2026";

  const register = await page.request.post("/api/auth/register", { data: { email, password, acceptTerms: true } });
  expect(register.status()).toBe(200);
  const { token } = (await register.json()) as { token: string };
  const setup = await page.request.post("/api/me/onboarding", {
    headers: { Authorization: `Bearer ${token}` },
    data: { displayName: "Data Rights", gender: "female", age: 31, role: "SOLO", requiresParentalVetting: false },
  });
  expect(setup.status()).toBe(200);

  const checkConsole = watchConsole(page);
  await signInAs(page, email, password);
  await page.goto("/settings");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download my data" }).click(),
  ]);
  const exported = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(JSON.stringify(exported)).toContain(email);
  expect(JSON.stringify(exported)).toContain("Data Rights");
  // The export never carries the password hash.
  expect(JSON.stringify(exported)).not.toMatch(/\$2[aby]\$/);

  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Enter your password").fill(password);
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByText("Your account has been deleted.")).toBeVisible();
  forgetSession(email);

  const again = await page.request.post("/api/auth/login", { data: { identifier: email, password } });
  expect(again.status()).toBe(401);
  checkConsole();
});
