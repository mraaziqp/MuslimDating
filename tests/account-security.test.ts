import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq, sql } from "drizzle-orm";
import { connections, messages, profilePhotos, users } from "../src/lib/schema.js";
import { captureEmails, type OutgoingEmail } from "../server/email.js";
import { getDb } from "../server/db.js";
import { createConnection, decideConnection } from "../server/actions/matchmaking.js";
import { getFeed } from "../server/actions/discovery.js";
import { blockMember, listBlockedMembers, unblockMember } from "../server/actions/safety.js";
import { cleanupStaleConnections } from "../server/actions/cron.js";
import { dbErrorMessage, errorCode, linkFamily, makeUser, reload } from "./helpers.js";

let server: Server;
let base = "";
let outbox: OutgoingEmail[];

beforeAll(async () => {
  process.env.DATABASE_URL = "memory://";
  delete process.env.CRON_SECRET;
  outbox = captureEmails();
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
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {}, headers: res.headers };
}

const PASSWORD = "correct-horse-battery";

async function register(email: string): Promise<string> {
  const res = await call("/api/auth/register", { method: "POST", json: { email, password: PASSWORD, acceptTerms: true } });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

function lastLinkTokenFor(email: string, path: string): string {
  const mail = [...outbox].reverse().find((m) => m.to === email && m.text.includes(path));
  if (!mail) throw new Error(`no ${path} email for ${email}`);
  const match = mail.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`));
  if (!match?.[1]) throw new Error("no token in email");
  return match[1];
}

describe("email verification", () => {
  it("sends a single-use link on sign-up and records verification", async () => {
    const email = "verify-me@test.local";
    const session = await register(email);
    const me = await call("/api/me", { token: session });
    expect(me.body.emailVerified).toBe(false);
    expect(me.body.termsVersion).toBeTruthy();

    const token = lastLinkTokenFor(email, "/verify-email");
    expect((await call("/api/auth/verify-email", { method: "POST", json: { token } })).status).toBe(200);
    expect((await call("/api/me", { token: session })).body.emailVerified).toBe(true);

    const reuse = await call("/api/auth/verify-email", { method: "POST", json: { token } });
    expect(reuse.status).toBe(400);
    expect(reuse.body.code).toBe("TOKEN_INVALID");
  });

  it("rejects made-up tokens", async () => {
    const res = await call("/api/auth/verify-email", { method: "POST", json: { token: "x".repeat(43) } });
    expect(res.body.code).toBe("TOKEN_INVALID");
  });
});

describe("password reset", () => {
  it("answers identically whether or not the account exists", async () => {
    await register("known@test.local");
    const before = outbox.length;
    const unknown = await call("/api/auth/forgot-password", { method: "POST", json: { email: "nobody@test.local" } });
    const known = await call("/api/auth/forgot-password", { method: "POST", json: { email: "known@test.local" } });
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    // Only the real member receives anything.
    expect(outbox.slice(before).map((m) => m.to)).toEqual(["known@test.local"]);
  });

  it("resets the password once, revokes old sessions and keeps the link single-use", async () => {
    const email = "forgetful@test.local";
    const oldSession = await register(email);
    await call("/api/auth/forgot-password", { method: "POST", json: { email } });
    const token = lastLinkTokenFor(email, "/reset-password");

    const newPassword = "a-brand-new-passphrase";
    expect((await call("/api/auth/reset-password", { method: "POST", json: { token, password: newPassword } })).status).toBe(200);
    expect((await call("/api/me", { token: oldSession })).status).toBe(401);

    const oldLogin = await call("/api/auth/login", { method: "POST", json: { identifier: email, password: PASSWORD } });
    expect(oldLogin.status).toBe(401);
    const newLogin = await call("/api/auth/login", { method: "POST", json: { identifier: email, password: newPassword } });
    expect(newLogin.status).toBe(200);

    const replay = await call("/api/auth/reset-password", { method: "POST", json: { token, password: "another-passphrase" } });
    expect(replay.body.code).toBe("TOKEN_INVALID");
  });

  it("issuing a new link voids the previous one", async () => {
    const email = "twice@test.local";
    await register(email);
    await call("/api/auth/forgot-password", { method: "POST", json: { email } });
    const first = lastLinkTokenFor(email, "/reset-password");
    await call("/api/auth/forgot-password", { method: "POST", json: { email } });
    const res = await call("/api/auth/reset-password", { method: "POST", json: { token: first, password: "whatever-passphrase" } });
    expect(res.body.code).toBe("TOKEN_INVALID");
  });
});

describe("sessions", () => {
  it("changing the password signs out other sessions but returns a fresh one", async () => {
    const session = await register("changer@test.local");
    const wrong = await call("/api/me/password", {
      method: "POST",
      token: session,
      json: { currentPassword: "not-it", newPassword: "next-passphrase-1" },
    });
    expect(wrong.status).toBe(400);

    const ok = await call("/api/me/password", {
      method: "POST",
      token: session,
      json: { currentPassword: PASSWORD, newPassword: "next-passphrase-1" },
    });
    expect(ok.status).toBe(200);
    expect((await call("/api/me", { token: session })).status).toBe(401);
    expect((await call("/api/me", { token: ok.body.token as string })).status).toBe(200);
  });

  it("sign out everywhere revokes the current token", async () => {
    const session = await register("everywhere@test.local");
    expect((await call("/api/me/sessions/revoke", { method: "POST", token: session })).status).toBe(200);
    expect((await call("/api/me", { token: session })).status).toBe(401);
  });

  it("only reveals configuration in health to the cron secret holder", async () => {
    expect((await call("/api/health")).body).toEqual({ ok: true });
  });
});

describe("data export and account deletion", () => {
  it("exports the member's data without secrets", async () => {
    const session = await register("exporter@test.local");
    const res = await call("/api/me/export", { token: session });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const account = res.body.account as Record<string, unknown>;
    expect(account.email).toBe("exporter@test.local");
    expect(account).not.toHaveProperty("passwordHash");
    expect(account).not.toHaveProperty("sessionVersion");
  });

  it("requires the password, then anonymises the account and ends access", async () => {
    const email = "leaver@test.local";
    const session = await register(email);
    const me = await call("/api/me", { token: session });
    const id = me.body.id as string;

    expect((await call("/api/me/delete", { method: "POST", token: session, json: { password: "wrong" } })).status).toBe(400);
    expect((await call("/api/me/delete", { method: "POST", token: session, json: { password: PASSWORD } })).status).toBe(200);

    expect((await call("/api/me", { token: session })).status).toBe(401);
    expect((await call("/api/auth/login", { method: "POST", json: { identifier: email, password: PASSWORD } })).status).toBe(401);

    const db = await getDb();
    const [row] = await db.select().from(users).where(eq(users.id, id));
    expect(row?.deletedAt).not.toBeNull();
    expect(row?.email).not.toContain("leaver");
    expect(row?.passwordHash).toBeNull();
    expect(row?.displayName).toBeNull();

    // The address is free to be used again.
    await register(email);
  });

  it("removes messages and photos, closes live connections, and the daily job finishes interrupted deletions", async () => {
    const db = await getDb();
    const brother = await makeUser(db);
    const sister = await makeUser(db, { gender: "female" });
    const mahram = await makeUser(db, { role: "MAHRAM" });
    await linkFamily(db, mahram, sister, "MAHRAM");
    const view = await createConnection(db, brother, sister.id);
    await decideConnection(db, sister, view.id, { decision: "APPROVE", mahramId: mahram.id });
    await db.insert(messages).values({ connectionId: view.id, senderId: brother.id, channel: "DIRECT", text: "Salam" });
    await db.insert(profilePhotos).values({ userId: brother.id, mimeType: "image/jpeg", fullData: "AA==", blurData: "AA==" });

    const session = (await call("/api/auth/login", { method: "POST", json: { identifier: brother.email, password: "x" } })).status;
    expect(session).toBe(401); // makeUser accounts have no password; delete via the action instead.

    const { deleteAccount } = await import("../server/actions/account.js");
    await deleteAccount(db, await reload(db, brother), { confirmEmail: brother.email });

    expect(await db.select().from(messages).where(eq(messages.senderId, brother.id))).toHaveLength(0);
    expect(await db.select().from(profilePhotos).where(eq(profilePhotos.userId, brother.id))).toHaveLength(0);
    const [conn] = await db.select().from(connections).where(eq(connections.id, view.id));
    expect(conn?.status).toBe("TERMINATED");
    expect(conn?.closedReason).toBe("ACCOUNT_DELETED");

    // Simulate an interrupted deletion: data left behind on a deleted account.
    await db.insert(profilePhotos).values({ userId: brother.id, mimeType: "image/jpeg", fullData: "AA==", blurData: "AA==" });
    const result = await cleanupStaleConnections(db);
    expect(result.completedDeletions).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(profilePhotos).where(eq(profilePhotos.userId, brother.id))).toHaveLength(0);
  });

  it("Google accounts confirm deletion by typing their email", async () => {
    const db = await getDb();
    const member = await makeUser(db, { firebaseUid: "google-uid-123" });
    const { deleteAccount } = await import("../server/actions/account.js");
    expect(await errorCode(deleteAccount(db, member, { confirmEmail: "someone-else@test.local" }))).toBe(
      "CONFIRMATION_MISMATCH",
    );
    await deleteAccount(db, member, { confirmEmail: member.email.toUpperCase() });
    expect((await reload(db, member)).deletedAt).not.toBeNull();
  });

  it("administrators cannot delete themselves", async () => {
    const db = await getDb();
    const admin = await makeUser(db, { role: "ADMIN" });
    const { deleteAccount } = await import("../server/actions/account.js");
    expect(await errorCode(deleteAccount(db, admin, { confirmEmail: admin.email }))).toBe("NOT_ALLOWED");
  });
});

describe("blocking", () => {
  it("hides both members from each other, prevents requests and closes live connections", async () => {
    const db = await getDb();
    const brother = await makeUser(db);
    const sister = await makeUser(db, { gender: "female" });
    const view = await createConnection(db, brother, sister.id);

    await blockMember(db, sister, brother.id);
    const [conn] = await db.select().from(connections).where(eq(connections.id, view.id));
    expect(conn?.status).toBe("TERMINATED");
    expect(conn?.closedReason).toBe("BLOCKED");

    const feedIds = (await getFeed(db, brother)).profiles.map((p) => p.id);
    expect(feedIds).not.toContain(sister.id);
    expect(await errorCode(createConnection(db, brother, sister.id))).toBe("RECIPIENT_UNAVAILABLE");
    expect(await errorCode(createConnection(db, sister, brother.id))).toBe("RECIPIENT_UNAVAILABLE");

    expect((await listBlockedMembers(db, sister)).map((b) => b.id)).toEqual([brother.id]);
    // The blocked member cannot see who blocked them.
    expect(await listBlockedMembers(db, brother)).toEqual([]);

    await unblockMember(db, sister, brother.id);
    expect(await listBlockedMembers(db, sister)).toEqual([]);
  });

  it("blocks over HTTP require a member session", async () => {
    const res = await call(`/api/blocks/${crypto.randomUUID()}`, { method: "PUT", json: { blocked: true } });
    expect(res.status).toBe(401);
  });
});

describe("pending request cap (database trigger)", () => {
  it("rejects a sixth pending request even if the service check is bypassed", async () => {
    const db = await getDb();
    const sender = await makeUser(db);
    const recipients = await Promise.all(Array.from({ length: 6 }, () => makeUser(db, { gender: "female" })));
    for (const r of recipients.slice(0, 5)) await createConnection(db, sender, r.id);
    const message = await dbErrorMessage(
      db.execute(sql`INSERT INTO connections (sender_id, receiver_id, status)
                     VALUES (${sender.id}::uuid, ${recipients[5]!.id}::uuid, 'PENDING_FEMALE_PARENT')`),
    );
    expect(message).toContain("PENDING_LIMIT");
  });
});
