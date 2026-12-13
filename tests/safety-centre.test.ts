import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { reports, users, type User } from "../src/lib/schema.js";
import { captureEmails } from "../server/email.js";
import { getDb } from "../server/db.js";
import { signSessionToken } from "../server/auth.js";
import { sendMessage } from "../server/actions/chat.js";
import { createConnection, decideConnection } from "../server/actions/matchmaking.js";
import { linkFamily, makeUser, reload } from "./helpers.js";

let server: Server;
let base = "";

beforeAll(async () => {
  process.env.DATABASE_URL = "memory://";
  captureEmails();
  const { createApp } = await import("../server/app.js");
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function call(path: string, init: RequestInit & { token?: string; json?: unknown } = {}) {
  const headers = new Headers(init.headers);
  const body = init.json !== undefined ? JSON.stringify(init.json) : init.body;
  if (body) headers.set("Content-Type", "application/json");
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  const res = await fetch(`${base}${path}`, { ...init, body, headers });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

const token = (user: User) => signSessionToken(user);

async function courtship() {
  const db = await getDb();
  const brother = await makeUser(db, { displayName: "Brother Harun" });
  const sister = await makeUser(db, { gender: "female", displayName: "Sister Zaynab" });
  const mahram = await makeUser(db, { role: "MAHRAM", displayName: "Uncle Farhan" });
  await linkFamily(db, mahram, sister, "MAHRAM");
  const conn = await createConnection(db, brother, sister.id);
  await decideConnection(db, sister, conn.id, { decision: "APPROVE" });
  return { db, brother, sister, mahram, connectionId: conn.id };
}

describe("reports with categories and message evidence", () => {
  it("stores the category, derived severity and a copy of the reported message", async () => {
    const { db, brother, sister, connectionId } = await courtship();
    const msg = await sendMessage(db, brother, connectionId, "Please send me your bank details", "DIRECT");

    const res = await call("/api/reports", {
      method: "POST",
      token: await token(sister),
      json: { reportedId: brother.id, category: "SCAM", reason: "Asked me for my bank details.", messageId: msg.id },
    });
    expect(res.status).toBe(200);

    const [row] = await db.select().from(reports).where(eq(reports.id, res.body.id as string));
    expect(row?.category).toBe("SCAM");
    expect(row?.severity).toBe("HIGH");
    expect(row?.messageExcerpt).toBe("Please send me your bank details");
  });

  it("defaults to OTHER when no category is given", async () => {
    const { db, brother, sister } = await courtship();
    const res = await call("/api/reports", {
      method: "POST",
      token: await token(brother),
      json: { reportedId: sister.id, reason: "Something felt wrong here." },
    });
    expect(res.status).toBe(200);
    const [row] = await db.select().from(reports).where(eq(reports.id, res.body.id as string));
    expect(row?.category).toBe("OTHER");
    expect(row?.severity).toBe("MEDIUM");
  });

  it("refuses messages the reporter cannot see or that someone else sent", async () => {
    const { db, brother, sister, mahram, connectionId } = await courtship();
    const direct = await sendMessage(db, brother, connectionId, "A private direct message", "DIRECT");

    // The mahram cannot see the Direct room, so cannot cite it.
    const hidden = await call("/api/reports", {
      method: "POST",
      token: await token(mahram),
      json: { reportedId: brother.id, category: "HARASSMENT", reason: "Inappropriate behaviour.", messageId: direct.id },
    });
    expect(hidden.status).toBe(404);

    // A message must have been sent by the member being reported (here: the reporter's own).
    const mismatch = await call("/api/reports", {
      method: "POST",
      token: await token(brother),
      json: { reportedId: sister.id, category: "SPAM", reason: "Some reason here.", messageId: direct.id },
    });
    expect(mismatch.status).toBe(404);

    // An outsider cannot cite a message from someone else's chat.
    const outsider = await makeUser(db, { displayName: "Outsider" });
    const res = await call("/api/reports", {
      method: "POST",
      token: await token(outsider),
      json: { reportedId: brother.id, category: "SPAM", reason: "Some reason here.", messageId: direct.id },
    });
    expect(res.status).toBe(404);
  });

  it("lets the mahram report a family-lounge message", async () => {
    const { db, brother, mahram, connectionId } = await courtship();
    const msg = await sendMessage(db, brother, connectionId, "Family lounge message", "FAMILY");
    const res = await call("/api/reports", {
      method: "POST",
      token: await token(mahram),
      json: { reportedId: brother.id, category: "INAPPROPRIATE_CONTENT", reason: "Not appropriate.", messageId: msg.id },
    });
    expect(res.status).toBe(200);
  });

  it("shows reporters only the status of their own reports", async () => {
    const { brother, sister } = await courtship();
    await call("/api/reports", {
      method: "POST",
      token: await token(sister),
      json: { reportedId: brother.id, category: "HARASSMENT", reason: "Kept messaging after I said no." },
    });
    const overview = await call("/api/safety", { token: await token(sister) });
    expect(overview.status).toBe(200);
    const mine = overview.body.reports as Array<Record<string, unknown>>;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ reportedName: "Brother Harun", category: "HARASSMENT", status: "PENDING" });
    expect(Object.keys(mine[0] ?? {})).not.toContain("resolutionNote");
    expect(Object.keys(mine[0] ?? {})).not.toContain("actionTaken");
  });
});

describe("safety cases", () => {
  it("opens help requests and checks the subject matches the kind", async () => {
    const db = await getDb();
    const member = await makeUser(db);
    const t = await token(member);

    const ok = await call("/api/safety/cases", {
      method: "POST",
      token: t,
      json: { kind: "HELP", subject: "SAFETY_CONCERN", message: "Someone outside the app contacted me." },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("OPEN");

    const wrong = await call("/api/safety/cases", {
      method: "POST",
      token: t,
      json: { kind: "HELP", subject: "ACCOUNT_BANNED", message: "This should not be accepted." },
    });
    expect(wrong.status).toBe(400);
  });

  it("allows only one open appeal at a time", async () => {
    const db = await getDb();
    const member = await makeUser(db);
    const t = await token(member);
    const appeal = { kind: "APPEAL", subject: "PHOTO_REMOVED", message: "My photo followed the guidelines." };
    expect((await call("/api/safety/cases", { method: "POST", token: t, json: appeal })).status).toBe(200);
    const second = await call("/api/safety/cases", { method: "POST", token: t, json: appeal });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("APPEAL_OPEN");
  });
});

describe("appeals from restricted accounts", () => {
  const PASSWORD = "correct-horse-battery";

  it("issues an appeal-only token at sign-in and reinstates when an admin overturns", async () => {
    const email = "appeal-me@test.local";
    const reg = await call("/api/auth/register", { method: "POST", json: { email, password: PASSWORD, acceptTerms: true } });
    expect(reg.status).toBe(200);
    const db = await getDb();
    await db.update(users).set({ accountStatus: "BANNED" }).where(eq(users.email, email));

    const login = await call("/api/auth/login", { method: "POST", json: { identifier: email, password: PASSWORD } });
    expect(login.status).toBe(403);
    expect(login.body.code).toBe("ACCOUNT_BANNED");
    const appealToken = (login.body.details as Record<string, string[]>).appealToken?.[0];
    expect(appealToken).toBeTruthy();

    // A wrong password gets no appeal token.
    const wrong = await call("/api/auth/login", { method: "POST", json: { identifier: email, password: "not-the-password" } });
    expect(wrong.status).toBe(401);
    expect(wrong.body.details).toBeUndefined();

    // The appeal token is not a session.
    expect((await call("/api/me", { token: appealToken })).status).toBe(401);

    const status = await call("/api/appeals/restricted", { token: appealToken });
    expect(status.status).toBe(200);
    expect(status.body.accountStatus).toBe("BANNED");

    const filed = await call("/api/appeals/restricted", {
      method: "POST",
      token: appealToken,
      json: { message: "I believe this ban was a mistake, please review." },
    });
    expect(filed.status).toBe(200);
    expect(filed.body.subject).toBe("ACCOUNT_BANNED");

    // Members cannot resolve cases.
    const member = await makeUser(db);
    const forbidden = await call(`/api/admin/safety-cases/${filed.body.id as string}/resolve`, {
      method: "POST",
      token: await token(member),
      json: { outcome: "OVERTURNED", response: "Not allowed." },
    });
    expect(forbidden.status).toBe(403);

    const adminUser = await makeUser(db, { role: "ADMIN", displayName: "Moderator" });
    const adminToken = await token(adminUser);
    const queue = await call("/api/admin/moderation", { token: adminToken });
    expect((queue.body.cases as Array<{ id: string }>).some((c) => c.id === filed.body.id)).toBe(true);

    // Appeals are upheld or overturned, not "answered".
    const badOutcome = await call(`/api/admin/safety-cases/${filed.body.id as string}/resolve`, {
      method: "POST",
      token: adminToken,
      json: { outcome: "ANSWERED", response: "Thanks for writing." },
    });
    expect(badOutcome.status).toBe(400);

    const resolved = await call(`/api/admin/safety-cases/${filed.body.id as string}/resolve`, {
      method: "POST",
      token: adminToken,
      json: { outcome: "OVERTURNED", response: "We reviewed this and lifted the ban." },
    });
    expect(resolved.status).toBe(200);

    const [after] = await db.select().from(users).where(eq(users.email, email));
    expect(after?.accountStatus).toBe("ACTIVE");
    const relogin = await call("/api/auth/login", { method: "POST", json: { identifier: email, password: PASSWORD } });
    expect(relogin.status).toBe(200);

    // Cannot be resolved twice.
    const again = await call(`/api/admin/safety-cases/${filed.body.id as string}/resolve`, {
      method: "POST",
      token: adminToken,
      json: { outcome: "UPHELD", response: "Second decision." },
    });
    expect(again.status).toBe(409);
  });

  it("accepts the member's existing session token after they are suspended", async () => {
    const db = await getDb();
    const member = await makeUser(db);
    const t = await token(member);
    await db
      .update(users)
      .set({ accountStatus: "SUSPENDED", suspendedUntil: new Date(Date.now() + 86_400_000) })
      .where(eq(users.id, member.id));

    expect((await call("/api/me", { token: t })).status).toBe(403);
    const filed = await call("/api/appeals/restricted", {
      method: "POST",
      token: t,
      json: { message: "Please look at my suspension again." },
    });
    expect(filed.status).toBe(200);
    expect(filed.body.subject).toBe("ACCOUNT_SUSPENDED");
  });

  it("refuses active accounts and revoked sessions", async () => {
    const db = await getDb();
    const member = await makeUser(db);
    const t = await token(member);
    const active = await call("/api/appeals/restricted", { token: t });
    expect(active.status).toBe(409);

    await db.update(users).set({ accountStatus: "BANNED", sessionVersion: 1 }).where(eq(users.id, member.id));
    expect((await reload(db, member)).sessionVersion).toBe(1);
    const revoked = await call("/api/appeals/restricted", { token: t });
    expect(revoked.status).toBe(401);
  });
});
