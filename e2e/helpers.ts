import { expect, type Browser, type Page } from "@playwright/test";

/** Password of every account scripts/seed.ts creates. */
export const SEED_PASSWORD = "Bismillah-2026";

export const seeded = (name: string) => `${name}@nikahpath.test`;

const tokens = new Map<string, string>();

/**
 * Signs in through the API and hands the session to the page, the same way the app
 * stores it after the sign-in form. The sign-in form itself is covered by the sign-up
 * journey; doing it here for every step would trip the per-network login limit.
 */
export async function signInAs(page: Page, email: string, password = SEED_PASSWORD): Promise<string> {
  let token = tokens.get(email);
  if (!token) {
    const res = await page.request.post("/api/auth/login", { data: { identifier: email, password } });
    expect(res.status(), `sign in as ${email}`).toBe(200);
    token = ((await res.json()) as { token: string }).token;
    tokens.set(email, token);
  }
  await page.context().addInitScript((value) => {
    localStorage.setItem("nikahpath_session", value);
    // The Discover introduction is a modal; members see it once.
    localStorage.setItem("nikahpath_discover_intro_seen", "1");
  }, token);
  return token;
}

/** Forgets a cached session, e.g. after the account was signed out everywhere or deleted. */
export function forgetSession(email: string) {
  tokens.delete(email);
}

/** Calls the API with a member's session, for set-up steps that are not under test. */
export async function apiAs<T>(page: Page, token: string, method: "GET" | "POST" | "PUT", url: string, data?: unknown) {
  const res = await page.request.fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(res.ok(), `${method} ${url} → ${res.status()} ${await res.text()}`).toBeTruthy();
  return (await res.json()) as T;
}

/** Fails the test on any uncaught page error or console error. */
export function watchConsole(page: Page): () => void {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // Expected 4xx responses (e.g. a refused sign-in) are logged by the browser itself.
    if (/Failed to load resource: the server responded with a status of 4\d\d/.test(text)) return;
    problems.push(`console: ${text}`);
  });
  return () => expect(problems, "browser errors").toEqual([]);
}

/**
 * A separate browser context per person, so several members can act in one journey
 * (suitor, wali, mahram) without sharing storage.
 */
export async function openAs(browser: Browser, baseURL: string | undefined, email: string, password = SEED_PASSWORD) {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  const page = await context.newPage();
  const token = await signInAs(page, email, password);
  const checkConsole = watchConsole(page);
  return { page, token, checkConsole, close: () => context.close() };
}
