/**
 * Safety Centre: a member's own reports and support cases, appeals against moderation
 * (including from suspended/banned accounts), and the admin side of resolving them.
 */
import { and, asc, count, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type {
  AdminSafetyCase,
  CreateSafetyCaseInput,
  MyReportView,
  ResolveSafetyCaseInput,
  SafetyCaseView,
  SafetyOverview,
} from "../../src/lib/contracts.js";
import { reports, safetyCases, userBlocks, users, type User } from "../../src/lib/schema.js";
import { recordAudit } from "../audit.js";
import type { Database } from "../db.js";
import { errors } from "../http.js";
import { enforceRateLimit } from "../rate-limit.js";
import { setUserAccountStatus } from "./admin.js";
import { notify } from "../notifications.js";
import { SAFETY_CASE_SUBJECT_LABELS } from "../../src/lib/constants.js";

type SafetyCase = typeof safetyCases.$inferSelect;

function present(row: SafetyCase): SafetyCaseView {
  return {
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    message: row.message,
    status: row.status,
    outcome: row.outcome ?? null,
    response: row.response,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}

async function listCasesFor(db: Database, userId: string): Promise<SafetyCaseView[]> {
  const rows = await db
    .select()
    .from(safetyCases)
    .where(eq(safetyCases.userId, userId))
    .orderBy(desc(safetyCases.createdAt))
    .limit(50);
  return rows.map(present);
}

// ─── Member ───────────────────────────────────────────────────────────────────

export async function getSafetyOverview(db: Database, user: User): Promise<SafetyOverview> {
  const reported = alias(users, "reported");
  const [reportRows, cases, [blocked]] = await Promise.all([
    db
      .select({ report: reports, name: reported.displayName })
      .from(reports)
      .innerJoin(reported, eq(reported.id, reports.reportedId))
      .where(eq(reports.reporterId, user.id))
      .orderBy(desc(reports.createdAt))
      .limit(50),
    listCasesFor(db, user.id),
    db.select({ n: count() }).from(userBlocks).where(eq(userBlocks.blockerId, user.id)),
  ]);

  // Status only: what happened to the other member's account stays private to them.
  const myReports: MyReportView[] = reportRows.map(({ report, name }) => ({
    id: report.id,
    reportedName: name ?? "Member",
    category: report.category,
    status: report.status,
    createdAt: report.createdAt.toISOString(),
  }));
  return { reports: myReports, cases, blockedCount: blocked?.n ?? 0 };
}

async function insertCase(
  db: Database,
  user: User,
  values: Pick<SafetyCase, "kind" | "subject" | "message">,
): Promise<SafetyCaseView> {
  await enforceRateLimit(db, `safety-case:${user.id}`, 5, 86_400, "You can open at most 5 requests per day.");

  if (values.kind === "APPEAL") {
    const [open] = await db
      .select({ id: safetyCases.id })
      .from(safetyCases)
      .where(and(eq(safetyCases.userId, user.id), eq(safetyCases.kind, "APPEAL"), eq(safetyCases.status, "OPEN")))
      .limit(1);
    if (open) {
      throw errors.conflict("You already have an appeal under review. We will reply to it first.", "APPEAL_OPEN");
    }
  }

  const [created] = await db
    .insert(safetyCases)
    .values({ userId: user.id, ...values })
    .returning();
  if (!created) throw new Error("Failed to open safety case");

  await recordAudit(db, {
    actorId: user.id,
    targetId: user.id,
    action: "SAFETY_CASE_OPENED",
    metadata: { caseId: created.id, kind: created.kind, subject: created.subject },
  });
  return present(created);
}

export async function openSafetyCase(db: Database, user: User, input: CreateSafetyCaseInput): Promise<SafetyCaseView> {
  return insertCase(db, user, input);
}

// ─── Restricted accounts ──────────────────────────────────────────────────────

export interface RestrictedStatus {
  accountStatus: User["accountStatus"];
  suspendedUntil: string | null;
  appeals: SafetyCaseView[];
}

function assertRestricted(user: User): void {
  if (user.accountStatus === "ACTIVE") {
    throw errors.conflict("Your account is active. Use the Safety Centre for other requests.", "NOT_RESTRICTED");
  }
}

export async function getRestrictedStatus(db: Database, user: User): Promise<RestrictedStatus> {
  assertRestricted(user);
  const appeals = (await listCasesFor(db, user.id)).filter((c) => c.kind === "APPEAL");
  return {
    accountStatus: user.accountStatus,
    suspendedUntil: user.suspendedUntil?.toISOString() ?? null,
    appeals,
  };
}

export async function openRestrictedAppeal(db: Database, user: User, message: string): Promise<SafetyCaseView> {
  assertRestricted(user);
  return insertCase(db, user, {
    kind: "APPEAL",
    subject: user.accountStatus === "BANNED" ? "ACCOUNT_BANNED" : "ACCOUNT_SUSPENDED",
    message,
  });
}

// ─── Admin ────────────────────────────────────────────────────────────────────

export async function listOpenSafetyCases(db: Database): Promise<AdminSafetyCase[]> {
  const handler = alias(users, "handler");
  const rows = await db
    .select({ row: safetyCases, member: users, handlerName: handler.displayName })
    .from(safetyCases)
    .innerJoin(users, eq(users.id, safetyCases.userId))
    .leftJoin(handler, eq(handler.id, safetyCases.handledBy))
    .where(eq(safetyCases.status, "OPEN"))
    .orderBy(asc(safetyCases.createdAt))
    .limit(100);
  return rows.map(({ row, member, handlerName }) => ({
    ...present(row),
    member: {
      id: member.id,
      displayName: member.displayName ?? "Member",
      role: member.role,
      email: member.email,
      accountStatus: member.accountStatus,
    },
    handledBy: handlerName ?? null,
  }));
}

const ACCOUNT_APPEALS = new Set(["ACCOUNT_SUSPENDED", "ACCOUNT_BANNED"]);

export async function resolveSafetyCase(
  db: Database,
  admin: User,
  caseId: string,
  input: ResolveSafetyCaseInput,
): Promise<SafetyCaseView> {
  const [current] = await db.select().from(safetyCases).where(eq(safetyCases.id, caseId)).limit(1);
  if (!current) throw errors.notFound("Case not found.");
  if (current.status !== "OPEN") throw errors.conflict("This case has already been resolved.", "CASE_RESOLVED");
  if (current.userId === admin.id) throw errors.forbidden("You cannot resolve your own case.");

  const expectsAppealOutcome = current.kind === "APPEAL";
  if (expectsAppealOutcome === (input.outcome === "ANSWERED")) {
    throw errors.badRequest(
      expectsAppealOutcome ? "An appeal is either upheld or overturned." : "A help request is answered.",
      "INVALID_OUTCOME",
    );
  }

  // Guarded on status so two admins cannot both resolve it.
  const [resolved] = await db
    .update(safetyCases)
    .set({ status: "RESOLVED", outcome: input.outcome, response: input.response, handledBy: admin.id, resolvedAt: new Date() })
    .where(and(eq(safetyCases.id, caseId), eq(safetyCases.status, "OPEN")))
    .returning();
  if (!resolved) throw errors.conflict("This case has already been resolved.", "CASE_RESOLVED");

  let reinstated = false;
  if (input.outcome === "OVERTURNED" && ACCOUNT_APPEALS.has(resolved.subject)) {
    const [member] = await db.select().from(users).where(eq(users.id, resolved.userId)).limit(1);
    if (member && member.accountStatus !== "ACTIVE") {
      await setUserAccountStatus(db, admin, member.id, {
        action: "REINSTATE",
        reason: `Appeal overturned: ${input.response}`.slice(0, 500),
      });
      reinstated = true;
    }
  }

  const [member] = await db.select({ accountStatus: users.accountStatus }).from(users).where(eq(users.id, resolved.userId));
  await notify(db, [
    {
      userId: resolved.userId,
      kind: "SAFETY_CASE_REPLY",
      title: "The safety team has replied",
      body: SAFETY_CASE_SUBJECT_LABELS[resolved.subject],
      // A member who is still restricted can only read the reply on the appeal page.
      link: member?.accountStatus === "ACTIVE" ? "/safety" : "/appeal",
    },
  ]);

  await recordAudit(db, {
    actorId: admin.id,
    targetId: resolved.userId,
    action: "SAFETY_CASE_RESOLVED",
    metadata: { caseId, kind: resolved.kind, subject: resolved.subject, outcome: input.outcome, reinstated },
  });
  return present(resolved);
}
