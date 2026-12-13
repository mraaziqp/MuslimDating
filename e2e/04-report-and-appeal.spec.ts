import { expect, test } from "@playwright/test";
import { apiAs, openAs, seeded, SEED_PASSWORD, watchConsole } from "./helpers";

test("a member reports a message and it reaches the moderation queue with the excerpt", async ({ browser, baseURL }) => {
  const maryam = await openAs(browser, baseURL, seeded("maryam"));
  await maryam.page.goto("/chats");
  await maryam.page.getByText("Yusuf").first().click();
  await maryam.page.getByRole("tab", { name: /Family lounge/ }).click();

  const flag = maryam.page.getByRole("button", { name: /^Report this message from Yusuf/ }).first();
  await flag.click();
  const dialog = maryam.page.getByRole("dialog");
  await expect(dialog.getByText("Reported message", { exact: false }).or(dialog.locator("blockquote"))).toBeVisible();
  const excerpt = ((await dialog.locator("blockquote").first().textContent()) ?? "").trim();
  await dialog.getByLabel("What kind of problem is it?").selectOption({ index: 1 });
  await dialog.getByLabel(/describe|what happened|details/i).fill("End-to-end check: this report is a test.");
  await dialog.getByRole("button", { name: "Submit report" }).click();
  await expect(dialog).toBeHidden();
  maryam.checkConsole();
  await maryam.close();

  const admin = await openAs(browser, baseURL, seeded("admin"));
  await admin.page.goto("/admin?tab=moderation");
  const report = admin.page.locator("article", { hasText: "End-to-end check: this report is a test." });
  await expect(report).toBeVisible();
  await expect(report).toContainText("Reported message");
  if (excerpt) await expect(report).toContainText(excerpt.slice(0, 40));

  await report.getByRole("button", { name: "Resolve" }).click();
  const resolve = admin.page.getByRole("dialog");
  await resolve.getByLabel("Action taken").fill("No action, automated test");
  await resolve.getByLabel("Resolution note").fill("Closed by the end-to-end suite.");
  await resolve.getByRole("button", { name: "Resolve" }).click();
  await expect(report).toBeHidden();
  admin.checkConsole();
  await admin.close();
});

test("a banned member appeals, a moderator overturns it, and the member can sign in again", async ({ browser, baseURL, page }) => {
  // Set-up (not under test here): the admin bans Omar.
  const admin = await openAs(browser, baseURL, seeded("admin"));
  const found = await apiAs<{ items: { id: string; email: string | null }[] }>(
    admin.page,
    admin.token,
    "GET",
    `/api/admin/users?q=${encodeURIComponent(seeded("omar"))}`,
  );
  const omarId = found.items.find((u) => u.email === seeded("omar"))?.id;
  expect(omarId).toBeTruthy();
  await apiAs(admin.page, admin.token, "POST", `/api/admin/users/${omarId}/status`, {
    action: "BAN",
    reason: "End-to-end appeal check",
  });

  // Omar signs in, is told he is banned, and is offered an appeal.
  const checkConsole = watchConsole(page);
  await page.goto("/onboarding");
  await page.locator("#email").fill(seeded("omar"));
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await page.getByRole("link", { name: "Appeal this decision" }).click();
  await expect(page).toHaveURL(/\/appeal$/);
  await expect(page.getByText("Your account is banned")).toBeVisible();
  await page.getByLabel("Why should we look at this again?").fill("I believe this was a mistake, please review it.");
  await page.getByRole("button", { name: "Send appeal" }).click();
  await expect(page.getByText("I believe this was a mistake, please review it.")).toBeVisible();

  // A moderator overturns the ban from the Safety Centre column of the queue.
  await admin.page.goto("/admin?tab=moderation");
  const appeal = admin.page.locator("article, li, div", { hasText: "I believe this was a mistake, please review it." }).last();
  await expect(appeal).toBeVisible();
  await admin.page.getByRole("button", { name: "Decide" }).first().click();
  const decide = admin.page.getByRole("dialog");
  await decide.getByLabel("Decision").selectOption("OVERTURNED");
  await decide.getByLabel("Reply to the member").fill("We reviewed it and lifted the ban. Welcome back.");
  await decide.getByRole("button", { name: "Send" }).click();
  await expect(decide).toBeHidden();
  admin.checkConsole();
  await admin.close();

  // Omar can now sign in normally.
  await page.goto("/onboarding");
  await page.locator("#email").fill(seeded("omar"));
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await expect(page).not.toHaveURL(/\/onboarding/);
  await expect(page.getByText(/banned/i)).toHaveCount(0);
  checkConsole();
});
