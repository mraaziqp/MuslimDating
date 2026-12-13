import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { ChangePasswordInput, DeleteAccountInput, ResetPasswordInput } from "../../src/lib/contracts.js";
import { CURRENT_TERMS_VERSION } from "../../src/lib/constants.js";
import {
  auditLogs,
  authTokens,
  chatReads,
  connections,
  linkInvites,
  messages,
  notifications,
  parentChildLinks,
  profilePhotos,
  profileReactions,
  reports,
  safetyCases,
  userBlocks,
  users,
  type User,
} from "../../src/lib/schema.js";
import { recordAudit } from "../audit.js";
import type { Database } from "../db.js";
import { appUrl, emailTemplates, sendEmail } from "../email.js";
import { errors } from "../http.js";
import { enforceRateLimit } from "../rate-limit.js";

const BCRYPT_ROUNDS = 12;
type TokenPurpose = "VERIFY_EMAIL" | "RESET_PASSWORD";
const TOKEN_TTL_SECONDS: Record<TokenPurpose, number> = { VERIFY_EMAIL: 24 * 3600, RESET_PASSWORD: 3600 };

// ─── Tokens ───────────────────────────────────────────────────────────────────

const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

/** Issues a fresh token and voids any earlier unused one for the same purpose. */
async function issueToken(db: Database, userId: string, purpose: TokenPurpose): Promise<string> {
  await db
    .delete(authTokens)
    .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt)));
  const raw = randomBytes(32).toString("base64url");
  await db.insert(authTokens).values({
    userId,
    purpose,
    tokenHash: hashToken(raw),
    expiresAt: new Date(Date.now() + TOKEN_TTL_SECONDS[purpose] * 1000),
  });
  return raw;
}

/** Atomically marks a valid token used; returns its user, or null if invalid, used or expired. */
async function consumeToken(db: Database, raw: string, purpose: TokenPurpose): Promise<string | null> {
  const [row] = await db
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(authTokens.tokenHash, hashToken(raw)),
        eq(authTokens.purpose, purpose),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, sql`now()`),
      ),
    )
    .returning({ userId: authTokens.userId });
  return row?.userId ?? null;
}

const bumpSession = sql`${users.sessionVersion} + 1`;

// ─── Email verification ───────────────────────────────────────────────────────

/** Whether connection requests require a verified email (switch on once email delivery works). */
export function emailVerificationRequired(): boolean {
  return process.env.REQUIRE_EMAIL_VERIFICATION === "true";
}

export async function sendVerificationEmail(db: Database, user: User): Promise<{ sent: boolean }> {
  if (user.emailVerifiedAt) return { sent: false };
  await enforceRateLimit(db, `verify-email:${user.id}`, 3, 3600, "Please wait before requesting another email.");
  const token = await issueToken(db, user.id, "VERIFY_EMAIL");
  const result = await sendEmail({ to: user.email, ...emailTemplates.verifyEmail(`${appUrl()}/verify-email?token=${token}`) });
  return { sent: result.delivered };
}

export async function verifyEmail(db: Database, token: string): Promise<void> {
  const userId = await consumeToken(db, token, "VERIFY_EMAIL");
  if (!userId) {
    throw errors.badRequest("This link is invalid, already used or expired. Request a new one.", "TOKEN_INVALID");
  }
  const [updated] = await db
    .update(users)
    .set({ emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`, updatedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .returning({ id: users.id });
  if (!updated) throw errors.badRequest("This link is no longer valid.", "TOKEN_INVALID");
  await recordAudit(db, { actorId: userId, targetId: userId, action: "EMAIL_VERIFIED" });
}

// ─── Password reset ───────────────────────────────────────────────────────────

/**
 * Always resolves the same way whether or not the address has an account, so the
 * response cannot be used to find out who is a member.
 */
export async function requestPasswordReset(db: Database, rawEmail: string, ip: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  await enforceRateLimit(db, `reset:ip:${ip}`, 10, 3600, "Too many reset requests. Try again later.");
  await enforceRateLimit(db, `reset:email:${email}`, 3, 3600, "Too many reset requests. Try again later.");

  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);
  if (!user || user.accountStatus === "BANNED") return;

  if (!user.passwordHash) {
    await sendEmail({ to: user.email, ...emailTemplates.googleAccountReset() });
    return;
  }
  const token = await issueToken(db, user.id, "RESET_PASSWORD");
  await sendEmail({ to: user.email, ...emailTemplates.resetPassword(`${appUrl()}/reset-password?token=${token}`) });
}

export async function resetPassword(db: Database, input: ResetPasswordInput): Promise<void> {
  const userId = await consumeToken(db, input.token, "RESET_PASSWORD");
  if (!userId) {
    throw errors.badRequest("This reset link is invalid, already used or expired. Request a new one.", "TOKEN_INVALID");
  }
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  // Following the emailed link proves control of the address, so it also verifies it.
  const [updated] = await db
    .update(users)
    .set({
      passwordHash,
      sessionVersion: bumpSession,
      emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
      updatedAt: new Date(),
    })
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .returning();
  if (!updated) throw errors.badRequest("This reset link is no longer valid.", "TOKEN_INVALID");

  await db
    .delete(authTokens)
    .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, "RESET_PASSWORD"), isNull(authTokens.usedAt)));
  await recordAudit(db, { actorId: userId, targetId: userId, action: "PASSWORD_RESET" });
  await sendEmail({ to: updated.email, ...emailTemplates.passwordChanged() });
}

// ─── Signed-in account management ─────────────────────────────────────────────

/** Changes the password and signs out every other device; returns the refreshed account. */
export async function changePassword(db: Database, user: User, input: ChangePasswordInput): Promise<User> {
  await enforceRateLimit(db, `change-password:${user.id}`, 5, 900, "Too many attempts. Try again in 15 minutes.");
  if (!user.passwordHash || !(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
    throw errors.badRequest("Your current password is incorrect.", "INVALID_CREDENTIALS");
  }
  const [updated] = await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS), sessionVersion: bumpSession, updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .returning();
  if (!updated) throw errors.notFound("Account not found.");
  await recordAudit(db, { actorId: user.id, targetId: user.id, action: "PASSWORD_CHANGED" });
  await sendEmail({ to: updated.email, ...emailTemplates.passwordChanged() });
  return updated;
}

/** Revokes every session token issued so far, including the caller's. */
export async function signOutEverywhere(db: Database, user: User): Promise<void> {
  await db.update(users).set({ sessionVersion: bumpSession }).where(eq(users.id, user.id));
  await recordAudit(db, { actorId: user.id, targetId: user.id, action: "SESSIONS_REVOKED" });
}

export async function acceptTerms(db: Database, user: User, version: string): Promise<User> {
  if (version !== CURRENT_TERMS_VERSION) {
    throw errors.badRequest("Please reload the page to see the latest terms.", "TERMS_OUTDATED");
  }
  const [updated] = await db
    .update(users)
    .set({ termsVersion: version, termsAcceptedAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .returning();
  if (!updated) throw errors.notFound("Account not found.");
  await recordAudit(db, { actorId: user.id, targetId: user.id, action: "TERMS_ACCEPTED", metadata: { version } });
  return updated;
}

// ─── Data export (POPIA right of access) ──────────────────────────────────────

/** Everything the platform holds about the member, in a portable JSON document. */
export async function exportAccountData(db: Database, user: User): Promise<Record<string, unknown>> {
  await enforceRateLimit(db, `export:${user.id}`, 5, 86_400, "You can export your data 5 times a day.");

  const [photo] = await db
    .select({ mimeType: profilePhotos.mimeType, updatedAt: profilePhotos.updatedAt })
    .from(profilePhotos)
    .where(eq(profilePhotos.userId, user.id))
    .limit(1);
  const familyLinks = await db
    .select()
    .from(parentChildLinks)
    .where(or(eq(parentChildLinks.parentId, user.id), eq(parentChildLinks.childId, user.id)));
  const myConnections = await db
    .select()
    .from(connections)
    .where(or(eq(connections.senderId, user.id), eq(connections.receiverId, user.id), eq(connections.mahramId, user.id)));
  const sentMessages = await db.select().from(messages).where(eq(messages.senderId, user.id));
  const reactions = await db.select().from(profileReactions).where(eq(profileReactions.userId, user.id));
  const filedReports = await db
    .select({ id: reports.id, reportedId: reports.reportedId, reason: reports.reason, status: reports.status, createdAt: reports.createdAt })
    .from(reports)
    .where(eq(reports.reporterId, user.id));
  const blocks = await db.select().from(userBlocks).where(eq(userBlocks.blockerId, user.id));
  const cases = await db.select().from(safetyCases).where(eq(safetyCases.userId, user.id));
  const yourNotifications = await db.select().from(notifications).where(eq(notifications.userId, user.id));
  const activity = await db
    .select({ action: auditLogs.action, createdAt: auditLogs.createdAt })
    .from(auditLogs)
    .where(eq(auditLogs.actorId, user.id));

  await recordAudit(db, { actorId: user.id, targetId: user.id, action: "DATA_EXPORTED" });

  const { passwordHash: _hash, sessionVersion: _version, ...account } = user;
  return {
    exportedAt: new Date().toISOString(),
    notice:
      "This file contains the personal information NikahPath holds about you. Other members' profiles are referred to by id only.",
    account: { ...account, hasPassword: user.passwordHash !== null },
    photo: photo ? { stored: true, mimeType: photo.mimeType, updatedAt: photo.updatedAt } : { stored: false },
    familyLinks,
    connections: myConnections,
    messagesYouSent: sentMessages,
    savedAndPassedProfiles: reactions,
    reportsYouFiled: filedReports,
    membersYouBlocked: blocks,
    safetyRequestsAndAppeals: cases,
    notifications: yourNotifications,
    yourActivityLog: activity,
  };
}

// ─── Account deletion ─────────────────────────────────────────────────────────

/**
 * Deletes everything personal tied to the account. Safe to run repeatedly: it is
 * also run by the daily maintenance job to finish any deletion that was interrupted.
 *
 * Retained (documented in docs/PRIVACY_ENGINEERING.md): the anonymised account row
 * (id only, needed because the append-only audit log references it), audit entries,
 * and reports filed by or about the member (safety records), all without personal details.
 */
export async function purgeDeletedAccountData(db: Database, userId: string): Promise<void> {
  const live = ["PENDING_MALE_PARENT", "PENDING_FEMALE_PARENT", "APPROVED"] as const;
  await db
    .update(connections)
    .set({
      status: "TERMINATED",
      closedReason: "ACCOUNT_DELETED",
      version: sql`${connections.version} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(connections.status, [...live]),
        or(eq(connections.senderId, userId), eq(connections.receiverId, userId)),
      ),
    );
  await db.delete(messages).where(eq(messages.senderId, userId));
  await db.delete(chatReads).where(eq(chatReads.userId, userId));
  await db.delete(profilePhotos).where(eq(profilePhotos.userId, userId));
  await db.delete(profileReactions).where(or(eq(profileReactions.userId, userId), eq(profileReactions.targetId, userId)));
  await db.delete(parentChildLinks).where(or(eq(parentChildLinks.parentId, userId), eq(parentChildLinks.childId, userId)));
  await db.delete(linkInvites).where(eq(linkInvites.childId, userId));
  await db.delete(authTokens).where(eq(authTokens.userId, userId));
  await db.delete(userBlocks).where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
  await db.delete(notifications).where(eq(notifications.userId, userId));
}

export async function deleteAccount(db: Database, user: User, input: DeleteAccountInput): Promise<void> {
  if (user.role === "ADMIN") {
    throw errors.forbidden("Administrator accounts must be removed by another administrator.", "NOT_ALLOWED");
  }
  await enforceRateLimit(db, `delete-account:${user.id}`, 5, 900, "Too many attempts. Try again in 15 minutes.");
  if (user.passwordHash) {
    if (!input.password || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw errors.badRequest("Your password is incorrect.", "INVALID_CREDENTIALS");
    }
  } else if (input.confirmEmail?.trim().toLowerCase() !== user.email) {
    throw errors.badRequest("Type your account email address exactly to confirm.", "CONFIRMATION_MISMATCH");
  }

  const originalEmail = user.email;
  // First statement: anonymise and revoke access in one step, so even if a later
  // clean-up statement fails the account is already unusable and holds no profile.
  const [deleted] = await db
    .update(users)
    .set({
      deletedAt: new Date(),
      sessionVersion: bumpSession,
      firebaseUid: `deleted:${user.id}`,
      email: `deleted-${user.id}@deleted.invalid`,
      username: null,
      passwordHash: null,
      phone: null,
      displayName: null,
      gender: null,
      age: null,
      location: null,
      profession: null,
      prayerFrequency: null,
      dietaryHabits: null,
      bio: null,
      height: null,
      maritalStatus: null,
      education: null,
      nationality: null,
      languages: [],
      hiddenFields: [],
      completedModules: [],
      readinessCompleted: false,
      onboardingCompleted: false,
      requiresParentalVetting: false,
      emailVerifiedAt: null,
      lastSeenAt: null,
      updatedAt: new Date(),
    })
    .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
    .returning({ id: users.id });
  if (!deleted) throw errors.conflict("This account has already been deleted.", "ALREADY_DELETED");

  await purgeDeletedAccountData(db, user.id);
  await recordAudit(db, { actorId: user.id, targetId: user.id, action: "ACCOUNT_DELETED" });
  await sendEmail({ to: originalEmail, ...emailTemplates.accountDeleted() });
}

// ─── Preferences ──────────────────────────────────────────────────────────────

export async function setEmailNotifications(db: Database, user: User, enabled: boolean): Promise<void> {
  await db.update(users).set({ notifyEmail: enabled, updatedAt: new Date() }).where(eq(users.id, user.id));
}
