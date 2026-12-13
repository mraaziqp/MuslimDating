import express, { type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  acceptTermsSchema,
  accountActionSchema,
  blockSchema,
  changePasswordSchema,
  markNotificationsReadSchema,
  notificationPrefsSchema,
  createSafetyCaseSchema,
  resolveSafetyCaseSchema,
  restrictedAppealSchema,
  deleteAccountSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  tokenSchema,
  type SessionTokenResponse,
  adminConnectionsQuerySchema,
  assignRoleSchema,
  auditQuerySchema,
  connectionDecisionSchema,
  createConnectionSchema,
  createInviteSchema,
  loginSchema,
  onboardingSchema,
  photoConsentSchema,
  photoUploadSchema,
  profileUpdateSchema,
  reactionSchema,
  readinessSubmissionSchema,
  redeemInviteSchema,
  registerSchema,
  removePhotoSchema,
  reportSchema,
  reportUpdateSchema,
  savedNoteSchema,
  seekerSearchQuerySchema,
  sendMessageSchema,
  terminateConnectionSchema,
  userDirectoryQuerySchema,
  type AuthResponse,
} from "../src/lib/contracts.js";
import {
  acceptTerms,
  changePassword,
  deleteAccount,
  emailVerificationRequired,
  exportAccountData,
  requestPasswordReset,
  resetPassword,
  sendVerificationEmail,
  setEmailNotifications,
  signOutEverywhere,
  verifyEmail,
} from "./actions/account.js";
import * as admin from "./actions/admin.js";
import { getConversationTranscript, getUserDetail, listAllConnections } from "./actions/admin-oversight.js";
import { getChat, sendMessage } from "./actions/chat.js";
import { cleanupStaleConnections } from "./actions/cron.js";
import {
  clearReaction,
  getFeed,
  listSavedProfiles,
  resetPasses,
  searchSeekers,
  setReaction,
  setSavedNote,
} from "./actions/discovery.js";
import { createInvite, getFamilyOverview, redeemInvite, removeLink, revokeInvite } from "./actions/family.js";
import {
  createConnection,
  decideConnection,
  getActivitySummary,
  listConnections,
  setPhotoConsent,
  terminateConnection,
  withdrawConnection,
} from "./actions/matchmaking.js";
import { deletePhoto, readPhoto, uploadPhoto } from "./actions/photos.js";
import { submitReadinessModule } from "./actions/readiness.js";
import { createReport } from "./actions/reports.js";
import { blockMember, listBlockedMembers, unblockMember } from "./actions/safety.js";
import {
  getRestrictedStatus,
  getSafetyOverview,
  listOpenSafetyCases,
  openRestrictedAppeal,
  openSafetyCase,
  resolveSafetyCase,
} from "./actions/safety-centre.js";
import {
  completeOnboarding,
  getSelf,
  loginWithPassword,
  provisionFirebaseUser,
  registerWithPassword,
  updateProfile,
} from "./actions/users.js";
import { actor, authenticateRestricted, bearerFrom, requireAuth, requireOnboarded, requireRole, signSessionToken, verifyBearerToken } from "./auth.js";
import { getDatabase, getDb } from "./db.js";
import { AppError, errorMiddleware, errors, parseInput, route, uuidParam } from "./http.js";
import { emailConfigured } from "./email.js";
import { pendingMigrations } from "./migrations.js";
import { listNotifications, markNotificationsRead } from "./notifications.js";
import { enforceRateLimit } from "./rate-limit.js";

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const chatQuerySchema = z.object({
  after: z.iso.datetime().optional(),
  channel: z.enum(["FAMILY", "DIRECT"]).optional(),
});
const photoVariantSchema = z.enum(["full", "blur"]);

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use("/api", (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  // Vercel hands over an already-parsed body (api/index.ts flags it); parsing again would
  // wait on a request stream that has been drained. Older body-parser versions honoured
  // this flag themselves; doing it here keeps the behaviour the same on every version.
  const parseJson = express.json({ limit: "3mb" });
  app.use((req: Request & { _body?: boolean }, res, next) => {
    if (req._body) next();
    else parseJson(req, res, next);
  });

  const authed = [requireAuth];
  const member = [requireAuth, requireOnboarded];
  const adminOnly = [requireAuth, requireRole("ADMIN")];

  // ── Health ────────────────────────────────────────────────────────────────
  /**
   * Public liveness check. Configuration details (database driver, pending migrations,
   * which secrets are set) are only returned to a caller presenting CRON_SECRET.
   */
  app.get(
    "/api/health",
    route(async (req) => {
      const handle = await getDatabase();
      const pending = await pendingMigrations(handle.db);
      const ok = pending.length === 0;
      const secret = process.env.CRON_SECRET;
      const provided = bearerFrom(req);
      if (!secret || !provided || !secretsMatch(provided, secret)) return { ok };
      return {
        ok,
        database: handle.kind,
        pendingMigrations: pending,
        jwtSecretConfigured: (process.env.JWT_SECRET?.length ?? 0) >= 32,
        cronSecretConfigured: true,
        emailConfigured: emailConfigured(),
        emailVerificationRequired: emailVerificationRequired(),
      };
    }),
  );

  // ── Authentication ────────────────────────────────────────────────────────
  app.post(
    "/api/auth/register",
    route(async (req): Promise<AuthResponse> => {
      const db = await getDb();
      const user = await registerWithPassword(db, parseInput(registerSchema, req.body), clientIp(req));
      // Best effort: a delivery problem must not fail the sign-up; the member can resend.
      await sendVerificationEmail(db, user).catch((err) => console.error("[auth] verification email failed", err));
      return { token: await signSessionToken(user), user: await getSelf(db, user.id) };
    }),
  );

  app.post(
    "/api/auth/login",
    route(async (req): Promise<AuthResponse> => {
      const db = await getDb();
      const user = await loginWithPassword(db, parseInput(loginSchema, req.body), clientIp(req));
      return { token: await signSessionToken(user), user: await getSelf(db, user.id) };
    }),
  );

  /** Exchanges a verified Firebase ID token for an account (creating it on first sign-in). */
  app.post(
    "/api/auth/firebase",
    route(async (req) => {
      const token = bearerFrom(req);
      if (!token) throw errors.unauthorized();
      const verified = await verifyBearerToken(token);
      if (verified.kind !== "firebase") throw errors.badRequest("Expected a Firebase ID token.", "INVALID_TOKEN");
      const db = await getDb();
      const user = await provisionFirebaseUser(db, verified);
      return getSelf(db, user.id);
    }),
  );

  // ── Email verification & password recovery (public, enumeration-safe) ─────
  app.post(
    "/api/auth/verify-email",
    route(async (req) => {
      const db = await getDb();
      await enforceRateLimit(db, `verify-attempt:${clientIp(req)}`, 30, 3600, "Too many attempts. Try again later.");
      await verifyEmail(db, parseInput(tokenSchema, req.body).token);
      return { ok: true };
    }),
  );

  app.post(
    "/api/auth/forgot-password",
    route(async (req) => {
      await requestPasswordReset(await getDb(), parseInput(forgotPasswordSchema, req.body).email, clientIp(req));
      return { ok: true, message: "If an account exists for that address, we have emailed instructions." };
    }),
  );

  app.post(
    "/api/auth/reset-password",
    route(async (req) => {
      const db = await getDb();
      await enforceRateLimit(db, `reset-attempt:${clientIp(req)}`, 20, 3600, "Too many attempts. Try again later.");
      await resetPassword(db, parseInput(resetPasswordSchema, req.body));
      return { ok: true };
    }),
  );

  // ── Current user ──────────────────────────────────────────────────────────
  app.get("/api/me", ...authed, route(async (req) => getSelf(await getDb(), actor(req).id)));
  app.get("/api/me/summary", ...member, route(async (req) => getActivitySummary(await getDb(), actor(req))));

  // ── Notifications ─────────────────────────────────────────────────────────
  app.get("/api/notifications", ...authed, route(async (req) => listNotifications(await getDb(), actor(req).id)));
  app.post(
    "/api/notifications/read",
    ...authed,
    route(async (req) => {
      const { ids } = parseInput(markNotificationsReadSchema, req.body ?? {});
      await markNotificationsRead(await getDb(), actor(req).id, ids);
      return { ok: true };
    }),
  );
  app.put(
    "/api/me/notifications",
    ...authed,
    route(async (req) => {
      const db = await getDb();
      await setEmailNotifications(db, actor(req), parseInput(notificationPrefsSchema, req.body).email);
      return getSelf(db, actor(req).id);
    }),
  );

  app.post(
    "/api/me/onboarding",
    ...authed,
    route(async (req) => {
      const db = await getDb();
      const user = await completeOnboarding(db, actor(req), parseInput(onboardingSchema, req.body));
      return getSelf(db, user.id);
    }),
  );

  app.patch(
    "/api/me/profile",
    ...member,
    route(async (req) => {
      const db = await getDb();
      const user = await updateProfile(db, actor(req), parseInput(profileUpdateSchema, req.body));
      return getSelf(db, user.id);
    }),
  );

  app.put(
    "/api/me/photo",
    ...member,
    route(async (req) => {
      const db = await getDb();
      await uploadPhoto(db, actor(req), parseInput(photoUploadSchema, req.body));
      return getSelf(db, actor(req).id);
    }),
  );

  app.delete(
    "/api/me/photo",
    ...member,
    route(async (req) => {
      const db = await getDb();
      await deletePhoto(db, actor(req));
      return getSelf(db, actor(req).id);
    }),
  );

  app.get(
    "/api/photos/:userId/:variant",
    ...authed,
    route(async (req: Request, res: Response) => {
      const variant = parseInput(photoVariantSchema, req.params.variant);
      const photo = await readPhoto(await getDb(), actor(req), uuidParam(req.params.userId, "user id"), variant);
      res.setHeader("Content-Type", photo.mimeType);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Content-Disposition", "inline");
      res.send(photo.data);
      return undefined;
    }),
  );

  // ── Account security, privacy & safety ────────────────────────────────────
  app.post(
    "/api/me/verify-email/resend",
    ...authed,
    route(async (req) => sendVerificationEmail(await getDb(), actor(req))),
  );

  app.post(
    "/api/me/password",
    ...authed,
    route(async (req): Promise<SessionTokenResponse> => {
      const updated = await changePassword(await getDb(), actor(req), parseInput(changePasswordSchema, req.body));
      return { token: await signSessionToken(updated) };
    }),
  );

  app.post(
    "/api/me/sessions/revoke",
    ...authed,
    route(async (req) => {
      await signOutEverywhere(await getDb(), actor(req));
      return { ok: true };
    }),
  );

  app.post(
    "/api/me/terms",
    ...authed,
    route(async (req) => {
      const db = await getDb();
      const user = await acceptTerms(db, actor(req), parseInput(acceptTermsSchema, req.body).version);
      return getSelf(db, user.id);
    }),
  );

  app.get(
    "/api/me/export",
    ...authed,
    route(async (req: Request, res: Response) => {
      const data = await exportAccountData(await getDb(), actor(req));
      res.setHeader("Content-Disposition", 'attachment; filename="nikahpath-my-data.json"');
      return data;
    }),
  );

  app.post(
    "/api/me/delete",
    ...authed,
    route(async (req) => {
      await deleteAccount(await getDb(), actor(req), parseInput(deleteAccountSchema, req.body));
      return { ok: true };
    }),
  );

  app.get("/api/blocks", ...member, route(async (req) => listBlockedMembers(await getDb(), actor(req))));
  app.put(
    "/api/blocks/:id",
    ...member,
    route(async (req) => {
      const db = await getDb();
      const id = uuidParam(req.params.id, "member id");
      if (parseInput(blockSchema, req.body).blocked) await blockMember(db, actor(req), id);
      else await unblockMember(db, actor(req), id);
      return { ok: true };
    }),
  );

  // ── Safety Centre ─────────────────────────────────────────────────────────
  app.get("/api/safety", ...authed, route(async (req) => getSafetyOverview(await getDb(), actor(req))));
  app.post(
    "/api/safety/cases",
    ...authed,
    route(async (req) => openSafetyCase(await getDb(), actor(req), parseInput(createSafetyCaseSchema, req.body))),
  );

  /**
   * Appeals from suspended/banned members, who cannot pass `requireAuth`. Accepts their
   * session token, Google ID token, or the short-lived appeal token issued at sign-in.
   */
  app.get(
    "/api/appeals/restricted",
    route(async (req) => {
      const db = await getDb();
      await enforceRateLimit(db, `appeal-read:${clientIp(req)}`, 60, 3600, "Too many requests. Try again later.");
      return getRestrictedStatus(db, await authenticateRestricted(db, req));
    }),
  );
  app.post(
    "/api/appeals/restricted",
    route(async (req) => {
      const db = await getDb();
      await enforceRateLimit(db, `appeal-ip:${clientIp(req)}`, 10, 3600, "Too many requests. Try again later.");
      const user = await authenticateRestricted(db, req);
      return openRestrictedAppeal(db, user, parseInput(restrictedAppealSchema, req.body).message);
    }),
  );

  // ── Readiness Hub ─────────────────────────────────────────────────────────
  app.post(
    "/api/readiness/:moduleId",
    ...member,
    route(async (req) => {
      const { answers } = parseInput(readinessSubmissionSchema, req.body);
      return submitReadinessModule(await getDb(), actor(req), String(req.params.moduleId), answers);
    }),
  );

  // ── Matchmaking ───────────────────────────────────────────────────────────
  app.get("/api/feed", ...member, route(async (req) => getFeed(await getDb(), actor(req))));
  app.get(
    "/api/seekers/search",
    ...member,
    route(async (req) => {
      const query = parseInput(seekerSearchQuerySchema, req.query);
      return searchSeekers(await getDb(), actor(req), query);
    }),
  );
  app.get("/api/seekers/saved", ...member, route(async (req) => listSavedProfiles(await getDb(), actor(req))));
  app.delete("/api/seekers/passes", ...member, route(async (req) => resetPasses(await getDb(), actor(req))));
  app.put(
    "/api/seekers/:id/reaction",
    ...member,
    route(async (req) =>
      setReaction(await getDb(), actor(req), uuidParam(req.params.id, "member id"), parseInput(reactionSchema, req.body).kind),
    ),
  );
  app.put(
    "/api/seekers/:id/note",
    ...member,
    route(async (req) =>
      setSavedNote(await getDb(), actor(req), uuidParam(req.params.id, "member id"), parseInput(savedNoteSchema, req.body).note),
    ),
  );
  app.delete(
    "/api/seekers/:id/reaction",
    ...member,
    route(async (req) => clearReaction(await getDb(), actor(req), uuidParam(req.params.id, "member id"))),
  );
  app.get("/api/connections", ...member, route(async (req) => listConnections(await getDb(), actor(req))));

  app.post(
    "/api/connections",
    ...member,
    route(async (req) => {
      const { receiverId } = parseInput(createConnectionSchema, req.body);
      return createConnection(await getDb(), actor(req), receiverId);
    }),
  );

  app.post(
    "/api/connections/:id/decision",
    ...member,
    route(async (req) =>
      decideConnection(await getDb(), actor(req), uuidParam(req.params.id), parseInput(connectionDecisionSchema, req.body)),
    ),
  );

  app.post(
    "/api/connections/:id/withdraw",
    ...member,
    route(async (req) => withdrawConnection(await getDb(), actor(req), uuidParam(req.params.id))),
  );

  app.post(
    "/api/connections/:id/terminate",
    ...member,
    route(async (req) => {
      const { reason } = parseInput(terminateConnectionSchema, req.body ?? {});
      return terminateConnection(await getDb(), actor(req), uuidParam(req.params.id), reason);
    }),
  );

  app.post(
    "/api/connections/:id/photo-consent",
    ...member,
    route(async (req) => {
      const { consent } = parseInput(photoConsentSchema, req.body);
      return setPhotoConsent(await getDb(), actor(req), uuidParam(req.params.id), consent);
    }),
  );

  // ── Chat ──────────────────────────────────────────────────────────────────
  app.get(
    "/api/chats/:id",
    ...member,
    route(async (req) => {
      const { after, channel } = parseInput(chatQuerySchema, req.query);
      return getChat(
        await getDb(),
        actor(req),
        uuidParam(req.params.id),
        after ? new Date(after) : undefined,
        channel,
      );
    }),
  );

  app.post(
    "/api/chats/:id/messages",
    ...member,
    route(async (req) => {
      const { text, channel } = parseInput(sendMessageSchema, req.body);
      return sendMessage(await getDb(), actor(req), uuidParam(req.params.id), text, channel);
    }),
  );

  // ── Family links ──────────────────────────────────────────────────────────
  app.get("/api/family", ...member, route(async (req) => getFamilyOverview(await getDb(), actor(req))));

  app.post(
    "/api/family/invites",
    ...member,
    route(async (req) => createInvite(await getDb(), actor(req), parseInput(createInviteSchema, req.body).kind)),
  );

  app.delete(
    "/api/family/invites/:id",
    ...member,
    route(async (req) => revokeInvite(await getDb(), actor(req), uuidParam(req.params.id))),
  );

  app.post(
    "/api/family/redeem",
    ...member,
    route(async (req) => redeemInvite(await getDb(), actor(req), parseInput(redeemInviteSchema, req.body).code)),
  );

  app.delete(
    "/api/family/links/:id",
    ...member,
    route(async (req) => removeLink(await getDb(), actor(req), uuidParam(req.params.id))),
  );

  // ── Reports ───────────────────────────────────────────────────────────────
  app.post(
    "/api/reports",
    ...member,
    route(async (req) => createReport(await getDb(), actor(req), parseInput(reportSchema, req.body))),
  );

  // ── Admin ─────────────────────────────────────────────────────────────────
  app.get("/api/admin/metrics", ...adminOnly, route(async () => admin.getSystemMetrics(await getDb())));
  app.get(
    "/api/admin/moderation",
    ...adminOnly,
    route(async () => {
      const db = await getDb();
      const [queue, cases] = await Promise.all([admin.getModerationQueue(db), listOpenSafetyCases(db)]);
      return { ...queue, cases };
    }),
  );
  app.post(
    "/api/admin/safety-cases/:id/resolve",
    ...adminOnly,
    route(async (req) =>
      resolveSafetyCase(await getDb(), actor(req), uuidParam(req.params.id), parseInput(resolveSafetyCaseSchema, req.body)),
    ),
  );

  app.get(
    "/api/admin/users",
    ...adminOnly,
    route(async (req) => admin.listUsers(await getDb(), parseInput(userDirectoryQuerySchema, req.query))),
  );

  app.get(
    "/api/admin/users/:id",
    ...adminOnly,
    route(async (req) => getUserDetail(await getDb(), uuidParam(req.params.id))),
  );

  app.post(
    "/api/admin/users/:id/status",
    ...adminOnly,
    route(async (req) =>
      admin.setUserAccountStatus(await getDb(), actor(req), uuidParam(req.params.id), parseInput(accountActionSchema, req.body)),
    ),
  );

  app.post(
    "/api/admin/users/:id/role",
    ...adminOnly,
    route(async (req) =>
      admin.assignUserRole(await getDb(), actor(req), uuidParam(req.params.id), parseInput(assignRoleSchema, req.body)),
    ),
  );

  app.delete(
    "/api/admin/users/:id/photo",
    ...adminOnly,
    route(async (req) =>
      admin.removeUserPhoto(
        await getDb(),
        actor(req),
        uuidParam(req.params.id),
        parseInput(removePhotoSchema, req.body).reason,
      ),
    ),
  );

  app.get(
    "/api/admin/connections",
    ...adminOnly,
    route(async (req) => listAllConnections(await getDb(), parseInput(adminConnectionsQuerySchema, req.query))),
  );

  app.get(
    "/api/admin/connections/:id/transcript",
    ...adminOnly,
    route(async (req) => getConversationTranscript(await getDb(), actor(req), uuidParam(req.params.id))),
  );

  app.patch(
    "/api/admin/reports/:id",
    ...adminOnly,
    route(async (req) =>
      admin.updateReport(await getDb(), actor(req), uuidParam(req.params.id), parseInput(reportUpdateSchema, req.body)),
    ),
  );

  app.get(
    "/api/admin/audit-logs",
    ...adminOnly,
    route(async (req) => admin.listAuditLogs(await getDb(), parseInput(auditQuerySchema, req.query))),
  );

  app.post(
    "/api/admin/maintenance/cleanup",
    ...adminOnly,
    route(async () => cleanupStaleConnections(await getDb())),
  );

  // ── Cron (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`) ─────────
  const cron = route(async (req) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new AppError(503, "CRON_NOT_CONFIGURED", "CRON_SECRET is not configured.");
    const provided = bearerFrom(req);
    if (!provided || !secretsMatch(provided, secret)) throw errors.unauthorized("Invalid cron secret.", "INVALID_CRON_SECRET");
    return cleanupStaleConnections(await getDb());
  });
  app.get("/api/cron/cleanup-stale-connections", cron);
  app.post("/api/cron/cleanup-stale-connections", cron);

  app.use("/api", (_req, _res, next) => next(errors.notFound("Endpoint not found.", "ENDPOINT_NOT_FOUND")));
  app.use(errorMiddleware);
  return app;
}

const app = createApp();
export default app;
