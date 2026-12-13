import { expect, test } from "@playwright/test";
import { openAs, seeded } from "./helpers";

/** Seeded: Yusuf and Maryam have an approved chat; Khalid is Maryam's mahram. */
test("a direct message notifies the other suitor, and the mahram sees only the family lounge", async ({ browser, baseURL }) => {
  const text = `Direct message ${Date.now()}`;

  const maryam = await openAs(browser, baseURL, seeded("maryam"));
  await maryam.page.goto("/chats");
  await maryam.page.getByText("Yusuf").first().click();
  await expect(maryam.page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatPath = new URL(maryam.page.url()).pathname;
  const chatId = chatPath.split("/").pop()!;

  await maryam.page.getByRole("tab", { name: /Personal Suitor Chat|Direct chat/ }).click();
  await maryam.page.getByLabel("Message", { exact: true }).fill(text);
  await maryam.page.getByLabel("Message", { exact: true }).press("Enter");
  await expect(maryam.page.getByText(text)).toBeVisible();
  maryam.checkConsole();
  await maryam.close();

  // Yusuf gets an in-app notification that names no message text, and it takes him to the chat.
  const yusuf = await openAs(browser, baseURL, seeded("yusuf"));
  await yusuf.page.goto("/chats");
  await expect(yusuf.page.getByRole("link", { name: /^Notifications, \d+ unread$/ })).toBeVisible();
  await yusuf.page.goto("/notifications");
  const notice = yusuf.page.getByRole("link", { name: /New message from .*Maryam/ }).first();
  await expect(notice).toContainText("In your direct chat");
  await expect(notice).not.toContainText(text);
  await notice.click();
  await expect(yusuf.page).toHaveURL(new RegExp(`${chatPath}$`));
  await yusuf.page.getByRole("tab", { name: /Personal Suitor Chat|Direct chat/ }).click();
  await expect(yusuf.page.getByText(text)).toBeVisible();
  // Reading the notifications page clears the badge.
  await expect(yusuf.page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
  yusuf.checkConsole();
  await yusuf.close();

  // Khalid chaperones the family lounge only: no direct room, no direct messages.
  const khalid = await openAs(browser, baseURL, seeded("khalid"));
  await khalid.page.goto(chatPath);
  await expect(khalid.page.getByLabel("Message", { exact: true })).toHaveAttribute("placeholder", /as chaperone in Family Lounge/);
  await expect(khalid.page.getByRole("tablist", { name: "Chat rooms" })).toHaveCount(0);
  await expect(khalid.page.getByText(text)).toHaveCount(0);
  const direct = await khalid.page.request.get(`/api/chats/${chatId}?channel=DIRECT`, {
    headers: { Authorization: `Bearer ${khalid.token}` },
  });
  if (direct.ok()) {
    // If the server answers at all, it must not hand the mahram any direct-room message.
    expect(await direct.text()).not.toContain(text);
  }
  khalid.checkConsole();
  await khalid.close();
});
