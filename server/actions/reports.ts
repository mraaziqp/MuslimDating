import { and, eq } from "drizzle-orm";
import { REPORT_CATEGORY_INFO, type ReportInput } from "../../src/lib/contracts.js";
import { connections, messages, reports, users, type User } from "../../src/lib/schema.js";
import { recordAudit } from "../audit.js";
import type { Database } from "../db.js";
import { errors } from "../http.js";
import { enforceRateLimit } from "../rate-limit.js";

/**
 * Loads a message the reporter is allowed to see and that the reported member sent.
 * Suitors see both rooms of their chat; the mahram sees only the family lounge.
 */
async function loadReportableMessage(db: Database, reporter: User, reportedId: string, messageId: string) {
  const [row] = await db
    .select({ message: messages, connection: connections })
    .from(messages)
    .innerJoin(connections, eq(connections.id, messages.connectionId))
    .where(eq(messages.id, messageId))
    .limit(1);
  if (!row || row.message.senderId !== reportedId) throw errors.notFound("Message not found.");

  const { message, connection } = row;
  const isSuitor = connection.senderId === reporter.id || connection.receiverId === reporter.id;
  const isMahram = connection.mahramId === reporter.id && message.channel === "FAMILY";
  if (!isSuitor && !isMahram) throw errors.notFound("Message not found.");
  return message;
}

export async function createReport(db: Database, reporter: User, input: ReportInput): Promise<{ id: string }> {
  if (input.reportedId === reporter.id) throw errors.badRequest("You cannot report yourself.");
  await enforceRateLimit(db, `report:${reporter.id}`, 5, 86_400, "You can submit at most 5 reports per day.");

  const [reported] = await db.select({ id: users.id }).from(users).where(eq(users.id, input.reportedId)).limit(1);
  if (!reported) throw errors.notFound("Member not found.");

  const message = input.messageId
    ? await loadReportableMessage(db, reporter, input.reportedId, input.messageId)
    : null;

  const [existing] = await db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(eq(reports.reporterId, reporter.id), eq(reports.reportedId, input.reportedId), eq(reports.status, "PENDING")),
    )
    .limit(1);
  if (existing) {
    throw errors.conflict("You have already reported this member. Our team is reviewing it.", "REPORT_EXISTS");
  }

  const category = input.category ?? "OTHER";
  const [created] = await db
    .insert(reports)
    .values({
      reporterId: reporter.id,
      reportedId: input.reportedId,
      reason: input.reason,
      category,
      severity: REPORT_CATEGORY_INFO[category].severity,
      // A snapshot, so the evidence survives if the chat is later closed or deleted.
      messageId: message?.id ?? null,
      messageExcerpt: message?.text ?? null,
    })
    .returning({ id: reports.id });
  if (!created) throw new Error("Failed to create report");

  await recordAudit(db, {
    actorId: reporter.id,
    targetId: input.reportedId,
    action: "REPORT_CREATED",
    metadata: { reportId: created.id, category, withMessage: Boolean(message) },
  });
  return created;
}
