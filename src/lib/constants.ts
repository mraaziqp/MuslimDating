/** Runtime constants shared by client and server. Must not import zod. */
import type { UserRole } from "./schema";

export const MAX_ACTIVE_CHATS = 3;
export const STALE_CONNECTION_DAYS = 3;
export const MAX_PENDING_OUTGOING = 5;

/** A passed profile stays out of discovery for this long, then may be suggested again. */
export const PASS_COOLDOWN_DAYS = 30;

/**
 * Version of the Terms of Use and Privacy Notice shown at sign-up. Bump it when either
 * document changes materially; members are then asked to accept the new version.
 */
export const CURRENT_TERMS_VERSION = "2026-12-draft";

export const REACTION_KINDS = ["SAVED", "PASSED"] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

export const CHAT_CHANNELS = ["FAMILY", "DIRECT"] as const;
export type ChatChannel = (typeof CHAT_CHANNELS)[number];

export const SEEKER_ROLES = ["SOLO", "DEPENDENT"] as const;
export const SELF_SELECTABLE_ROLES = ["SOLO", "DEPENDENT", "PARENT", "MAHRAM"] as const;
export const ALL_ROLES = ["SOLO", "DEPENDENT", "PARENT", "MAHRAM", "ADMIN"] as const;
export const ACCOUNT_STATUSES = ["ACTIVE", "SUSPENDED", "BANNED"] as const;
export const REPORT_STATUSES = ["PENDING", "REVIEWED", "RESOLVED"] as const;

export const PRIVACY_FIELD_KEYS = [
  "age",
  "location",
  "profession",
  "education",
  "height",
  "nationality",
  "languages",
  "maritalStatus",
  "prayerFrequency",
  "dietaryHabits",
  "bio",
] as const;
export type PrivacyFieldKey = (typeof PRIVACY_FIELD_KEYS)[number];

export const PRIVACY_FIELD_LABELS: Record<PrivacyFieldKey, string> = {
  age: "Age",
  location: "Location",
  profession: "Profession",
  education: "Education",
  height: "Height",
  nationality: "Nationality",
  languages: "Languages",
  maritalStatus: "Marital status",
  prayerFrequency: "Prayer frequency",
  dietaryHabits: "Dietary habits",
  bio: "Bio",
};

export const PRAYER_FREQUENCIES = ["Always", "Usually", "Sometimes", "Rarely"] as const;
export const DIETARY_HABITS = ["Strictly Halal", "Halal", "Flexible"] as const;
export const MARITAL_STATUSES = ["Never Married", "Divorced", "Widowed", "Annulled"] as const;
export const EDUCATION_LEVELS = ["High School", "Bachelor's", "Master's", "Doctorate", "Other"] as const;
export const PHOTO_MIME_TYPES = ["image/jpeg", "image/webp", "image/png"] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  SOLO: "Independent Seeker",
  DEPENDENT: "Dependent Seeker (Wali Involved)",
  PARENT: "Parent / Wali",
  MAHRAM: "Mahram (Chaperone)",
  ADMIN: "Administrator",
};

export const AUDIT_ACTIONS = [
  "USER_REGISTERED",
  "ADMIN_BOOTSTRAPPED",
  "ONBOARDING_COMPLETED",
  "READINESS_MODULE_COMPLETED",
  "FAMILY_LINKED",
  "FAMILY_UNLINKED",
  "CONNECTION_REQUESTED",
  "CONNECTION_GUARDIAN_APPROVED",
  "CONNECTION_ACCEPTED",
  "CONNECTION_APPROVED",
  "CONNECTION_REJECTED",
  "CONNECTION_WITHDRAWN",
  "CONNECTION_TERMINATED",
  "CONNECTION_TERMINATED_INACTIVITY",
  "PHOTO_CONSENT_CHANGED",
  "REPORT_CREATED",
  "REPORT_UPDATED",
  "ACCOUNT_SUSPENDED",
  "ACCOUNT_BANNED",
  "ACCOUNT_REINSTATED",
  "ACCOUNT_SUSPENSION_EXPIRED",
  "ROLE_RESET",
  "ROLE_ASSIGNED",
  "PHOTO_REMOVED",
  "ADMIN_VIEWED_CONVERSATION",
  "EMAIL_VERIFIED",
  "PASSWORD_RESET",
  "PASSWORD_CHANGED",
  "SESSIONS_REVOKED",
  "TERMS_ACCEPTED",
  "DATA_EXPORTED",
  "ACCOUNT_DELETED",
  "SAFETY_CASE_OPENED",
  "SAFETY_CASE_RESOLVED",
] as const;

// ─── Safety Centre ────────────────────────────────────────────────────────────

export const NOTIFICATION_KINDS = [
  "REQUEST_RECEIVED",
  "WALI_APPROVAL_NEEDED",
  "REQUEST_DECLINED",
  "CHAT_OPENED",
  "NEW_MESSAGE",
  "CHAT_CLOSING_SOON",
  "CHAT_CLOSED",
  "SAFETY_CASE_REPLY",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const REPORT_CATEGORIES = [
  "HARASSMENT",
  "INAPPROPRIATE_CONTENT",
  "IMPERSONATION",
  "SCAM",
  "SPAM",
  "MISREPRESENTATION",
  "UNDERAGE",
  "SAFETY_THREAT",
  "OTHER",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type ReportSeverity = (typeof REPORT_SEVERITIES)[number];

export const REPORT_CATEGORY_INFO: Record<ReportCategory, { label: string; hint: string; severity: ReportSeverity }> = {
  SAFETY_THREAT: { label: "Threat or danger", hint: "Threats, intimidation, or you feel unsafe", severity: "CRITICAL" },
  UNDERAGE: { label: "May be under 18", hint: "The member appears to be a minor", severity: "CRITICAL" },
  HARASSMENT: { label: "Harassment", hint: "Pressure, insults, unwanted contact", severity: "HIGH" },
  SCAM: { label: "Money or scam", hint: "Asks for money, gifts, crypto or bank details", severity: "HIGH" },
  IMPERSONATION: { label: "Fake profile", hint: "Uses someone else's photo or identity", severity: "HIGH" },
  INAPPROPRIATE_CONTENT: { label: "Inappropriate content", hint: "Immodest, explicit or offensive messages", severity: "MEDIUM" },
  MISREPRESENTATION: { label: "Not honest", hint: "Already married, not seeking marriage, false details", severity: "MEDIUM" },
  SPAM: { label: "Spam or advertising", hint: "Promotions, links, other services", severity: "LOW" },
  OTHER: { label: "Something else", hint: "Anything else our team should know", severity: "MEDIUM" },
};

export const SAFETY_CASE_SUBJECTS = [
  "ACCOUNT_SUSPENDED",
  "ACCOUNT_BANNED",
  "PHOTO_REMOVED",
  "ROLE_CHANGED",
  "SAFETY_CONCERN",
  "ACCOUNT_HELP",
  "TECHNICAL",
  "OTHER",
] as const;
export type SafetyCaseSubject = (typeof SAFETY_CASE_SUBJECTS)[number];

/** Which subjects belong to which kind of case. */
export const APPEAL_SUBJECTS = ["ACCOUNT_SUSPENDED", "ACCOUNT_BANNED", "PHOTO_REMOVED", "ROLE_CHANGED", "OTHER"] as const;
export const HELP_SUBJECTS = ["SAFETY_CONCERN", "ACCOUNT_HELP", "TECHNICAL", "OTHER"] as const;

export const SAFETY_CASE_SUBJECT_LABELS: Record<SafetyCaseSubject, string> = {
  ACCOUNT_SUSPENDED: "My account was suspended",
  ACCOUNT_BANNED: "My account was banned",
  PHOTO_REMOVED: "My photo was removed",
  ROLE_CHANGED: "My role was changed",
  SAFETY_CONCERN: "I'm worried about my safety",
  ACCOUNT_HELP: "Help with my account",
  TECHNICAL: "Something isn't working",
  OTHER: "Something else",
};
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const CONNECTION_STATUSES = [
  "PENDING_MALE_PARENT",
  "PENDING_FEMALE_PARENT",
  "APPROVED",
  "REJECTED",
  "TERMINATED",
] as const;

/** Narrows a free string (e.g. a <select> value) to one of the allowed options. */
export function oneOf<T extends string>(options: readonly T[], value: string): T | null {
  return options.find((option) => option === value) ?? null;
}

export const ROLE_HOME: Record<UserRole, string> = {
  SOLO: "/discover",
  DEPENDENT: "/discover",
  PARENT: "/parent-dashboard",
  MAHRAM: "/chats",
  ADMIN: "/admin",
};
