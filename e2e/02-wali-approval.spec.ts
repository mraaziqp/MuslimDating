import { expect, test } from "@playwright/test";
import { openAs, seeded } from "./helpers";

/**
 * Seeded: Zaid (a seeker whose wali, Ibrahim, vets his requests) has asked to connect
 * with Amina (whose wali is Abdullah). The chat opens only after both walis approve,
 * Amina accepts, and a mahram is assigned.
 */
test("a request passes both walis and the recipient before the chaperoned chat opens", async ({ browser, baseURL }) => {
  // 1. Zaid's wali approves the outgoing request.
  const ibrahim = await openAs(browser, baseURL, seeded("ibrahim"));
  await ibrahim.page.goto("/parent-dashboard");
  await expect(ibrahim.page.getByRole("heading", { name: "Wali dashboard" })).toBeVisible();
  const forZaid = ibrahim.page.locator("article", { hasText: "Amina" });
  await expect(forZaid).toContainText("For Zaid");
  await forZaid.getByRole("button", { name: "Approve" }).click();
  await expect(ibrahim.page.getByRole("tab", { name: /In progress \(1\)/ })).toBeVisible();
  ibrahim.checkConsole();
  await ibrahim.close();

  // The chat is not open yet: Zaid has nothing to talk in.
  const zaid = await openAs(browser, baseURL, seeded("zaid"));
  await zaid.page.goto("/chats");
  await expect(zaid.page.getByText("Amina")).toHaveCount(0);

  // 2. Amina accepts. Her own wali still has to approve.
  const amina = await openAs(browser, baseURL, seeded("amina"));
  await amina.page.goto("/requests");
  const fromZaid = amina.page.locator("article", { hasText: "Zaid" });
  await fromZaid.getByRole("button", { name: "Accept" }).click();
  await expect(fromZaid.getByRole("button", { name: "Accept" })).toHaveCount(0);
  amina.checkConsole();

  // 3. Abdullah approves and must name the mahram who will chaperone.
  const abdullah = await openAs(browser, baseURL, seeded("abdullah"));
  await abdullah.page.goto("/parent-dashboard");
  const forAmina = abdullah.page.locator("article", { hasText: "Zaid" });
  await expect(forAmina).toContainText("For Amina");
  const mahram = forAmina.getByLabel("Mahram who will chaperone the chat");
  await expect(mahram).toBeVisible();
  await mahram.selectOption({ index: 0 });
  const mahramName = (await mahram.locator("option:checked").textContent())?.trim() ?? "";
  expect(mahramName).not.toBe("");
  await forAmina.getByRole("button", { name: "Approve" }).click();
  await expect(abdullah.page.getByRole("tab", { name: /Active \(1\)/ })).toBeVisible();
  abdullah.checkConsole();
  await abdullah.close();

  // 4. The chat is open for Zaid, chaperoned, with the 3-day rule shown.
  await zaid.page.goto("/chats");
  await zaid.page.getByText("Amina").first().click();
  await expect(zaid.page).toHaveURL(/\/chat\//);
  await expect(zaid.page.getByRole("tab", { name: /Family lounge/ })).toBeVisible();
  await expect(zaid.page.getByText("3-day response rule:")).toBeVisible();
  await expect(zaid.page.getByText(/days? left to reply|Closes today if no replies/)).toBeVisible();

  await zaid.page.getByRole("tab", { name: /Family lounge/ }).click();
  await zaid.page.getByLabel("Message", { exact: true }).fill("Assalamu alaikum, thank you for approving.");
  await zaid.page.getByLabel("Message", { exact: true }).press("Enter");
  await expect(zaid.page.getByText("Assalamu alaikum, thank you for approving.")).toBeVisible();
  zaid.checkConsole();
  await zaid.close();

  // Amina sees it in the family lounge.
  await amina.page.goto("/chats");
  await amina.page.getByText("Zaid").first().click();
  await amina.page.getByRole("tab", { name: /Family lounge/ }).click();
  await expect(amina.page.getByText("Assalamu alaikum, thank you for approving.")).toBeVisible();
  amina.checkConsole();
  await amina.close();
});
