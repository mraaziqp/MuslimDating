import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { connections, notifications, users, type User } from "../src/lib/schema.js";
import { captureEmails, type OutgoingEmail } from "../server/email.js";
import type { DatabaseHandle } from "../server/db.js";
import { getChat, sendMessage } from "../server/actions/chat.js";
import { cleanupStaleConnections } from "../server/actions/cron.js";
import { createConnection, decideConnection, getActivitySummary } from "../server/actions/matchmaking.js";
import { listNotifications, markNotificationsRead } from "../server/notifications.js";
import { linkFamily, makeUser, setupDatabase } from "./helpers.js";

let handle: DatabaseHandle;
const db = () => handle.db;
let outbox: OutgoingEmail[];

beforeAll(async () => {
  handle = await setupDatabase();
});
afterAll(async () => {
  await handle.close();
});
beforeEach(() => {
  outbox = captureEmails();
});

async function kindsFor(user: User) {
  return (await listNotifications(db(), user.id)).items.map((n) => n.kind);
}

async function courtship() {
  const brother = await makeUser(db(), { displayName: "Brother Harun" });
  const sister = await makeUser(db(), { gender: "female", displayName: "Sister Zaynab" });
  const mahram = await makeUser(db(), { role: "MAHRAM", displayName: "Uncle Farhan" });
  await linkFamily(db(), mahram, sister, "MAHRAM");
  const conn = await createConnection(db(), brother, sister.id);
  await decideConnection(db(), sister, conn.id, { decision: "APPROVE" });
  outbox.length = 0;
  return { brother, sister, mahram, connectionId: conn.id };
}

describe("request notifications", () => {
  it("tells the recipient about a new request, by email without names", async () => {
    const brother = await makeUser(db(), { displayName: "Brother Idris" });
    const sister = await makeUser(db(), { gender: "female", displayName: "Sister Huda" });
    await createConnection(db(), brother, sister.id);

    expect(await kindsFor(sister)).toEqual(["REQUEST_RECEIVED"]);
    expect(await kindsFor(brother)).toEqual([]);
    const mail = outbox.find((m) => m.to === sister.email);
    expect(mail?.subject).toBe("You have a new request on NikahPath");
    expect(mail?.text).not.toContain("Idris");
    expect(mail?.text).toContain("/requests");
  });

  it("asks the sender's wali first, then the recipient once forwarded", async () => {
    const father = await makeUser(db(), { role: "PARENT", displayName: "Father" });
    const son = await makeUser(db(), { role: "DEPENDENT", displayName: "Son" });
    await linkFamily(db(), father, son, "WALI");
    const sister = await makeUser(db(), { gender: "female" });

    const conn = await createConnection(db(), son, sister.id);
    expect(await kindsFor(father)).toEqual(["WALI_APPROVAL_NEEDED"]);
    expect(await kindsFor(sister)).toEqual([]); // she cannot see it yet

    await decideConnection(db(), father, conn.id, { decision: "APPROVE" });
    expect(await kindsFor(sister)).toEqual(["REQUEST_RECEIVED"]);
  });

  it("lets the sender know when a request is declined", async () => {
    const brother = await makeUser(db());
    const sister = await makeUser(db(), { gender: "female" });
    const conn = await createConnection(db(), brother, sister.id);
    await decideConnection(db(), sister, conn.id, { decision: "REJECT" });
    expect(await kindsFor(brother)).toEqual(["REQUEST_DECLINED"]);
    expect(await kindsFor(sister)).toEqual(["REQUEST_RECEIVED"]); // not told about her own decision
  });

  it("opens the chat for everyone except the person who approved", async () => {
    const { brother, sister, mahram } = await courtship();
    expect(await kindsFor(brother)).toEqual(["CHAT_OPENED"]);
    expect(await kindsFor(mahram)).toEqual(["CHAT_OPENED"]);
    expect(await kindsFor(sister)).toEqual(["REQUEST_RECEIVED"]);
  });
});

describe("message notifications", () => {
  it("reach the family lounge members, but only the other member for direct messages", async () => {
    const { brother, sister, mahram, connectionId } = await courtship();
    await sendMessage(db(), brother, connectionId, "Assalamu alaikum to the family.", "FAMILY");
    await sendMessage(db(), brother, connectionId, "A direct question.", "DIRECT");

    const sisterMessages = (await listNotifications(db(), sister.id)).items.filter((n) => n.kind === "NEW_MESSAGE");
    const mahramMessages = (await listNotifications(db(), mahram.id)).items.filter((n) => n.kind === "NEW_MESSAGE");
    // Coalesced: one unread notification per chat, refreshed by later messages.
    expect(sisterMessages).toHaveLength(1);
    expect(sisterMessages[0]?.body).toBe("In your private room");
    expect(mahramMessages).toHaveLength(1);
    expect(mahramMessages[0]?.body).toBe("In the family lounge");
    expect(JSON.stringify(sisterMessages)).not.toContain("direct question");

    // One email for the first message only.
    expect(outbox.filter((m) => m.to === sister.email && m.subject.includes("new message"))).toHaveLength(1);
  });

  it("clears message notifications when the chat is opened", async () => {
    const { brother, sister, connectionId } = await courtship();
    await sendMessage(db(), brother, connectionId, "Hello there.", "FAMILY");
    expect((await getActivitySummary(db(), sister)).unreadNotifications).toBeGreaterThan(0);

    await getChat(db(), sister, connectionId);
    const unreadMessages = (await listNotifications(db(), sister.id)).items.filter((n) => n.kind === "NEW_MESSAGE" && !n.read);
    expect(unreadMessages).toHaveLength(0);
  });

  it("skips email for members who turned it off", async () => {
    const { brother, sister, connectionId } = await courtship();
    await db().update(users).set({ notifyEmail: false }).where(eq(users.id, sister.id));
    await sendMessage(db(), brother, connectionId, "Hello there.", "FAMILY");
    expect(await kindsFor(sister)).toContain("NEW_MESSAGE");
    expect(outbox.some((m) => m.to === sister.email)).toBe(false);
  });

  it("skips email for someone active in the app in the last few minutes", async () => {
    const { brother, sister, connectionId } = await courtship();
    await db().update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, sister.id));
    await sendMessage(db(), brother, connectionId, "Hello there.", "FAMILY");
    expect(outbox.some((m) => m.to === sister.email)).toBe(false);
  });
});

describe("closing warnings", () => {
  it("warns both members once, then announces the close", async () => {
    const { brother, sister, mahram, connectionId } = await courtship();
    const setQuiet = (hours: number) =>
      db()
        .update(connections)
        .set({ lastActivityAt: sql`now() - make_interval(hours => ${hours})` })
        .where(eq(connections.id, connectionId));

    await setQuiet(30);
    const first = await cleanupStaleConnections(db());
    expect(first.warnedConnectionIds).toContain(connectionId);
    expect(await kindsFor(brother)).toContain("CHAT_CLOSING_SOON");
    expect(await kindsFor(sister)).toContain("CHAT_CLOSING_SOON");
    expect(await kindsFor(mahram)).not.toContain("CHAT_CLOSING_SOON");

    const second = await cleanupStaleConnections(db());
    expect(second.warnedConnectionIds).not.toContain(connectionId);

    await setQuiet(80);
    const third = await cleanupStaleConnections(db());
    expect(third.terminatedConnectionIds).toContain(connectionId);
    for (const person of [brother, sister, mahram]) expect(await kindsFor(person)).toContain("CHAT_CLOSED");
  });
});

describe("reading", () => {
  it("only ever marks the caller's own notifications", async () => {
    const brother = await makeUser(db());
    const sister = await makeUser(db(), { gender: "female" });
    await createConnection(db(), brother, sister.id);
    const [mine] = (await listNotifications(db(), sister.id)).items;
    expect(mine).toBeDefined();

    await markNotificationsRead(db(), brother.id, [mine!.id]);
    expect((await listNotifications(db(), sister.id)).unread).toBe(1);

    await markNotificationsRead(db(), sister.id);
    expect((await listNotifications(db(), sister.id)).unread).toBe(0);
    const [row] = await db()
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, sister.id), eq(notifications.id, mine!.id)));
    expect(row?.readAt).not.toBeNull();
  });
});
