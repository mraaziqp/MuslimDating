/**
 * In-app notifications, with an optional email for the ones that need action.
 *
 * Rules:
 *  • Never fails the action that triggered it: errors are logged and swallowed.
 *  • Emails are generic (no names, no message text) and respect `users.notify_email`.
 *  • New-message notifications are coalesced per chat: while one is unread, later
 *    messages refresh it instead of adding (or emailing) another.
 *  • Nothing here reveals read state to the sender; there are no read receipts.
 */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NotificationKind } from "../src/lib/constants.js";
import type { NotificationList, NotificationView } from "../src/lib/contracts.js";
import { notifications, users } from "../src/lib/schema.js";
import type { Database } from "./db.js";
import { appUrl, emailTemplates, sendEmail } from "./email.js";

export interface NotifyInput {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string;
  connectionId?: string | null;
}

/** Kinds that also go by email, with the generic wording used there. */
const EMAIL_COPY: Partial<Record<NotificationKind, { subject: string; line: string }>> = {
  REQUEST_RECEIVED: {
    subject: "You have a new request on NikahPath",
    line: "Someone has sent you a request to get to know each other. It is waiting for your answer.",
  },
  WALI_APPROVAL_NEEDED: {
    subject: "A request is waiting for your approval",
    line: "As wali, a request is waiting for your decision before it can go further.",
  },
  CHAT_OPENED: {
    subject: "A conversation has opened on NikahPath",
    line: "A request was approved and a chaperoned conversation is now open.",
  },
  NEW_MESSAGE: {
    subject: "You have a new message on NikahPath",
    line: "You have a new message in one of your conversations.",
  },
  CHAT_CLOSING_SOON: {
    subject: "A conversation on NikahPath closes soon",
    line: "One of your conversations has been quiet and will close automatically unless a message is sent soon.",
  },
  SAFETY_CASE_REPLY: {
    subject: "The NikahPath safety team has replied",
    line: "Our safety team has replied to your request or appeal.",
  },
};

/** Someone who used the app this recently will see the in-app badge; no email for messages. */
const RECENTLY_ACTIVE_MS = 10 * 60 * 1000;

export async function notify(db: Database, items: NotifyInput[]): Promise<void> {
  try {
    await deliver(db, items);
  } catch (err) {
    console.error("[notify] failed", err instanceof Error ? err.message : err);
  }
}

async function deliver(db: Database, items: NotifyInput[]): Promise<void> {
  // One notification per person per call (e.g. a wali who is also the mahram).
  const unique = [...new Map(items.map((i) => [`${i.userId}:${i.kind}`, i])).values()];
  if (unique.length === 0) return;

  const recipients = await db
    .select({
      id: users.id,
      email: users.email,
      notifyEmail: users.notifyEmail,
      deletedAt: users.deletedAt,
      accountStatus: users.accountStatus,
      lastSeenAt: users.lastSeenAt,
    })
    .from(users)
    .where(inArray(users.id, [...new Set(unique.map((i) => i.userId))]));
  const byId = new Map(recipients.map((r) => [r.id, r]));

  for (const item of unique) {
    const recipient = byId.get(item.userId);
    if (!recipient || recipient.deletedAt) continue;

    let created = true;
    let notificationId: string | undefined;
    if (item.kind === "NEW_MESSAGE" && item.connectionId) {
      const [refreshed] = await db
        .update(notifications)
        .set({ title: item.title, body: item.body, createdAt: new Date() })
        .where(
          and(
            eq(notifications.userId, item.userId),
            eq(notifications.kind, "NEW_MESSAGE"),
            eq(notifications.connectionId, item.connectionId),
            isNull(notifications.readAt),
          ),
        )
        .returning({ id: notifications.id });
      if (refreshed) created = false;
    }
    if (created) {
      const [row] = await db
        .insert(notifications)
        .values({
          userId: item.userId,
          kind: item.kind,
          title: item.title.slice(0, 200),
          body: item.body.slice(0, 500),
          link: item.link,
          connectionId: item.connectionId ?? null,
        })
        .returning({ id: notifications.id });
      notificationId = row?.id;
    }

    const copy = EMAIL_COPY[item.kind];
    if (!created || !copy || !notificationId || !recipient.notifyEmail) continue;
    // Restricted members only hear from the safety team.
    if (recipient.accountStatus !== "ACTIVE" && item.kind !== "SAFETY_CASE_REPLY") continue;
    if (
      item.kind === "NEW_MESSAGE" &&
      recipient.lastSeenAt &&
      Date.now() - recipient.lastSeenAt.getTime() < RECENTLY_ACTIVE_MS
    ) {
      continue;
    }

    const result = await sendEmail({
      to: recipient.email,
      ...emailTemplates.activity(copy.subject, copy.line, `${appUrl()}${item.link}`),
    });
    if (result.delivered) {
      await db.update(notifications).set({ emailedAt: new Date() }).where(eq(notifications.id, notificationId));
    }
  }
}

// ─── Reading ─────────────────────────────────────────────────────────────────

export async function listNotifications(db: Database, userId: string, limit = 30): Promise<NotificationList> {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  const items: NotificationView[] = rows.map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    link: n.link,
    read: n.readAt !== null,
    createdAt: n.createdAt.toISOString(),
  }));
  return { items, unread: await countUnreadNotifications(db, userId) };
}

export async function countUnreadNotifications(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

/** Marks the given notifications (or all of them) as read. Only ever touches the caller's own. */
export async function markNotificationsRead(db: Database, userId: string, ids?: string[]): Promise<void> {
  if (ids && ids.length === 0) return;
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        ids ? inArray(notifications.id, ids) : undefined,
      ),
    );
}

/** Opening a chat clears its message notifications (the unread counts already track the rest). */
export async function markChatNotificationsRead(db: Database, userId: string, connectionId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.connectionId, connectionId),
        inArray(notifications.kind, ["NEW_MESSAGE", "CHAT_OPENED", "CHAT_CLOSING_SOON"]),
        isNull(notifications.readAt),
      ),
    );
}
