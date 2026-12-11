import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { BlockedMember } from "../../src/lib/contracts.js";
import { connections, profileReactions, userBlocks, users, type User } from "../../src/lib/schema.js";
import type { Database } from "../db.js";
import { errors } from "../http.js";
import { enforceRateLimit } from "../rate-limit.js";

/**
 * Blocking is private: the other member is not told, and it is not written to the audit
 * trail (like saves and passes). It removes both members from each other's discovery,
 * prevents new requests either way and closes any live connection between them.
 */
export async function blockMember(db: Database, blocker: User, blockedId: string): Promise<void> {
  if (blockedId === blocker.id) throw errors.badRequest("You cannot block yourself.");
  await enforceRateLimit(db, `block:${blocker.id}`, 30, 86_400, "You have blocked many members today. Try again tomorrow.");

  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, blockedId)).limit(1);
  if (!target) throw errors.notFound("Member not found.");
  if (target.role === "ADMIN") throw errors.badRequest("Administrators cannot be blocked.");

  await db.insert(userBlocks).values({ blockerId: blocker.id, blockedId }).onConflictDoNothing();

  await db
    .update(connections)
    .set({
      status: "TERMINATED",
      closedBy: blocker.id,
      closedReason: "BLOCKED",
      version: sql`${connections.version} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(connections.status, ["PENDING_MALE_PARENT", "PENDING_FEMALE_PARENT", "APPROVED"]),
        or(
          and(eq(connections.senderId, blocker.id), eq(connections.receiverId, blockedId)),
          and(eq(connections.senderId, blockedId), eq(connections.receiverId, blocker.id)),
        ),
      ),
    );

  await db
    .delete(profileReactions)
    .where(
      or(
        and(eq(profileReactions.userId, blocker.id), eq(profileReactions.targetId, blockedId)),
        and(eq(profileReactions.userId, blockedId), eq(profileReactions.targetId, blocker.id)),
      ),
    );
}

export async function unblockMember(db: Database, blocker: User, blockedId: string): Promise<void> {
  await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, blocker.id), eq(userBlocks.blockedId, blockedId)));
}

export async function listBlockedMembers(db: Database, blocker: User): Promise<BlockedMember[]> {
  const rows = await db
    .select({ id: users.id, displayName: users.displayName, blockedAt: userBlocks.createdAt })
    .from(userBlocks)
    .innerJoin(users, eq(users.id, userBlocks.blockedId))
    .where(eq(userBlocks.blockerId, blocker.id))
    .orderBy(desc(userBlocks.createdAt));
  return rows.map((r) => ({
    id: r.id,
    displayName: r.displayName ?? "Former member",
    blockedAt: r.blockedAt.toISOString(),
  }));
}

/** True when either member has blocked the other. */
export async function isBlockedBetween(db: Database, a: string, b: string): Promise<boolean> {
  const [row] = await db
    .select({ x: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)),
        and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a)),
      ),
    )
    .limit(1);
  return row !== undefined;
}
