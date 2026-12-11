import { sql } from "drizzle-orm";
import { PASS_COOLDOWN_DAYS, STALE_CONNECTION_DAYS } from "../../src/lib/contracts.js";
import type { Database } from "../db.js";
import { asString, rowsOf } from "../rows.js";
import { purgeDeletedAccountData } from "./account.js";

export interface CleanupResult {
  terminatedConnectionIds: string[];
  liftedSuspensionUserIds: string[];
  purgedRateLimitRows: number;
  purgedExpiredPasses: number;
  purgedAuthTokens: number;
  /** Deleted accounts that still had personal data attached (an interrupted deletion) and were finished. */
  completedDeletions: number;
  ranAt: string;
}

/**
 * Ghosting cleaner. Each step is a single data-modifying CTE, so the status
 * change and its audit record commit atomically.
 */
export async function cleanupStaleConnections(db: Database): Promise<CleanupResult> {
  const terminated = rowsOf(
    await db.execute(sql`
      WITH stale AS (
        UPDATE connections
           SET status = 'TERMINATED',
               closed_reason = 'INACTIVITY',
               updated_at = now(),
               version = version + 1
         WHERE status = 'APPROVED'
           AND last_activity_at < now() - make_interval(days => ${STALE_CONNECTION_DAYS}::int)
        RETURNING id, sender_id, receiver_id, mahram_id, last_activity_at
      ), logged AS (
        INSERT INTO audit_logs (actor_id, target_id, action, metadata)
        SELECT NULL, s.sender_id, 'CONNECTION_TERMINATED_INACTIVITY',
               jsonb_build_object(
                 'connectionId', s.id,
                 'receiverId', s.receiver_id,
                 'mahramId', s.mahram_id,
                 'lastActivityAt', s.last_activity_at,
                 'thresholdDays', ${STALE_CONNECTION_DAYS}::int,
                 'reason', 'No messages from either member within the inactivity window')
          FROM stale s
        RETURNING 1
      )
      SELECT id FROM stale`),
  ).map((r) => asString(r.id));

  const lifted = rowsOf(
    await db.execute(sql`
      WITH lifted AS (
        UPDATE users
           SET account_status = 'ACTIVE', suspended_until = NULL, updated_at = now()
         WHERE account_status = 'SUSPENDED' AND suspended_until IS NOT NULL AND suspended_until <= now()
        RETURNING id
      ), logged AS (
        INSERT INTO audit_logs (actor_id, target_id, action, metadata)
        SELECT NULL, l.id, 'ACCOUNT_SUSPENSION_EXPIRED', '{}'::jsonb FROM lifted l
        RETURNING 1
      )
      SELECT id FROM lifted`),
  ).map((r) => asString(r.id));

  const purged = rowsOf(
    await db.execute(sql`DELETE FROM rate_limits WHERE window_start < now() - interval '2 days' RETURNING key`),
  ).length;

  // Passes only hide a profile for the cooling-off period; older rows are dead weight.
  const expiredPasses = rowsOf(
    await db.execute(sql`
      DELETE FROM profile_reactions
       WHERE kind = 'PASSED' AND created_at < now() - make_interval(days => ${PASS_COOLDOWN_DAYS}::int)
      RETURNING target_id`),
  ).length;

  const purgedTokens = rowsOf(
    await db.execute(sql`
      DELETE FROM auth_tokens
       WHERE expires_at < now() - interval '1 day' OR used_at < now() - interval '1 day'
      RETURNING id`),
  ).length;

  const unfinished = rowsOf(
    await db.execute(sql`
      SELECT u.id FROM users u
       WHERE u.deleted_at IS NOT NULL
         AND (EXISTS (SELECT 1 FROM messages m WHERE m.sender_id = u.id)
           OR EXISTS (SELECT 1 FROM profile_photos p WHERE p.user_id = u.id)
           OR EXISTS (SELECT 1 FROM parent_child_links l WHERE l.parent_id = u.id OR l.child_id = u.id)
           OR EXISTS (SELECT 1 FROM profile_reactions r WHERE r.user_id = u.id OR r.target_id = u.id)
           OR EXISTS (SELECT 1 FROM connections c
                       WHERE (c.sender_id = u.id OR c.receiver_id = u.id) AND c.status <> 'TERMINATED' AND c.status <> 'REJECTED'))
       LIMIT 100`),
  ).map((r) => asString(r.id));
  for (const id of unfinished) await purgeDeletedAccountData(db, id);

  return {
    terminatedConnectionIds: terminated,
    liftedSuspensionUserIds: lifted,
    purgedRateLimitRows: purged,
    purgedExpiredPasses: expiredPasses,
    purgedAuthTokens: purgedTokens,
    completedDeletions: unfinished.length,
    ranAt: new Date().toISOString(),
  };
}
