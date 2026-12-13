/**
 * Who hears about what as a connection moves through its states. Recipients and wording
 * only; delivery (coalescing, email, opt-out) lives in ../notifications.ts.
 */
import { and, eq, inArray } from "drizzle-orm";
import { STALE_CONNECTION_DAYS } from "../../src/lib/contracts.js";
import { parentChildLinks, users, type Connection, type User } from "../../src/lib/schema.js";
import type { Database } from "../db.js";
import { notify, type NotifyInput } from "../notifications.js";
import { requiresGuardian } from "../presenters.js";

export type ConnectionEvent =
  /** A request now awaits a decision (new, or forwarded by the sender's wali). */
  | "AWAITING_DECISION"
  | "APPROVED"
  | "DECLINED"
  | "ENDED"
  | "CLOSED_INACTIVE"
  | "CLOSING_SOON";

async function walisOf(db: Database, childId: string): Promise<string[]> {
  const rows = await db
    .select({ parentId: parentChildLinks.parentId })
    .from(parentChildLinks)
    .where(and(eq(parentChildLinks.childId, childId), eq(parentChildLinks.kind, "WALI")));
  return rows.map((r) => r.parentId);
}

const nameOf = (u: User | undefined) => u?.displayName ?? "A member";

/** `previousStatus` is the status before the change, where it matters (declines). */
export async function notifyConnectionEvent(
  db: Database,
  conn: Connection,
  event: ConnectionEvent,
  actorId: string | null,
  previousStatus: Connection["status"] = conn.status,
): Promise<void> {
  const ids = [conn.senderId, conn.receiverId, ...(conn.mahramId ? [conn.mahramId] : []), ...(actorId ? [actorId] : [])];
  const people = new Map((await db.select().from(users).where(inArray(users.id, ids))).map((u) => [u.id, u]));
  const sender = people.get(conn.senderId);
  const receiver = people.get(conn.receiverId);
  const chatLink = `/chat/${conn.id}`;
  const items: NotifyInput[] = [];
  const add = (userId: string | null | undefined, item: Omit<NotifyInput, "userId" | "connectionId">) => {
    if (userId && userId !== actorId) items.push({ ...item, userId, connectionId: conn.id });
  };

  switch (event) {
    case "AWAITING_DECISION": {
      if (conn.status === "PENDING_MALE_PARENT") {
        for (const wali of await walisOf(db, conn.senderId)) {
          add(wali, {
            kind: "WALI_APPROVAL_NEEDED",
            title: `${nameOf(sender)} wants to send a request`,
            body: `${nameOf(sender)} would like to connect with ${nameOf(receiver)}. It needs your approval first.`,
            link: "/parent-dashboard",
          });
        }
      } else if (conn.status === "PENDING_FEMALE_PARENT") {
        add(conn.receiverId, {
          kind: "REQUEST_RECEIVED",
          title: `New request from ${nameOf(sender)}`,
          body: "Look at their profile and accept or decline when you are ready.",
          link: "/requests",
        });
        if (receiver && requiresGuardian(receiver)) {
          for (const wali of await walisOf(db, conn.receiverId)) {
            add(wali, {
              kind: "WALI_APPROVAL_NEEDED",
              title: `A request for ${nameOf(receiver)}`,
              body: `${nameOf(sender)} would like to connect with ${nameOf(receiver)}. It needs your approval.`,
              link: "/parent-dashboard",
            });
          }
        }
      }
      break;
    }
    case "APPROVED": {
      add(conn.senderId, {
        kind: "CHAT_OPENED",
        title: `Your chat with ${nameOf(receiver)} is open`,
        body: "Begin in the family lounge, where your mahram is present.",
        link: chatLink,
      });
      add(conn.receiverId, {
        kind: "CHAT_OPENED",
        title: `Your chat with ${nameOf(sender)} is open`,
        body: "Begin in the family lounge, where your mahram is present.",
        link: chatLink,
      });
      add(conn.mahramId, {
        kind: "CHAT_OPENED",
        title: "You are chaperoning a new chat",
        body: `${nameOf(sender)} and ${nameOf(receiver)} can now talk in the family lounge.`,
        link: chatLink,
      });
      break;
    }
    case "DECLINED": {
      add(conn.senderId, {
        kind: "REQUEST_DECLINED",
        title: "A request was not taken forward",
        body: `Your request to ${nameOf(receiver)} has closed. You can send another request when you are ready.`,
        link: "/requests",
      });
      // The recipient only knew about requests that had reached her stage.
      if (previousStatus === "PENDING_FEMALE_PARENT") {
        add(conn.receiverId, {
          kind: "REQUEST_DECLINED",
          title: "A request was declined",
          body: `The request from ${nameOf(sender)} was declined by ${nameOf(actorId ? people.get(actorId) : undefined)}.`,
          link: "/requests",
        });
      }
      break;
    }
    case "ENDED":
    case "CLOSED_INACTIVE": {
      const why = event === "CLOSED_INACTIVE" ? `after ${STALE_CONNECTION_DAYS} quiet days` : "";
      add(conn.senderId, {
        kind: "CHAT_CLOSED",
        title: `Your chat with ${nameOf(receiver)} has ended`,
        body: event === "CLOSED_INACTIVE" ? `It closed automatically ${why}.` : "The conversation was concluded.",
        link: chatLink,
      });
      add(conn.receiverId, {
        kind: "CHAT_CLOSED",
        title: `Your chat with ${nameOf(sender)} has ended`,
        body: event === "CLOSED_INACTIVE" ? `It closed automatically ${why}.` : "The conversation was concluded.",
        link: chatLink,
      });
      add(conn.mahramId, {
        kind: "CHAT_CLOSED",
        title: "A chat you chaperoned has ended",
        body: `The chat between ${nameOf(sender)} and ${nameOf(receiver)} is closed.`,
        link: "/chats",
      });
      break;
    }
    case "CLOSING_SOON": {
      const body = "Neither of you has written for a while. Send a message soon to keep the conversation open.";
      add(conn.senderId, { kind: "CHAT_CLOSING_SOON", title: `Your chat with ${nameOf(receiver)} closes soon`, body, link: chatLink });
      add(conn.receiverId, { kind: "CHAT_CLOSING_SOON", title: `Your chat with ${nameOf(sender)} closes soon`, body, link: chatLink });
      break;
    }
  }

  await notify(db, items);
}
