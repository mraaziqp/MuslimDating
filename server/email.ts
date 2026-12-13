/**
 * Transactional email. Delivery goes through Resend's HTTP API when RESEND_API_KEY and
 * EMAIL_FROM are configured. Without them, development prints the message (so links can be
 * followed locally) and production records that nothing was sent — it never pretends.
 *
 * Provider credentials stay on the server; nothing here is bundled for the browser.
 */

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
}

export type EmailResult = { delivered: true } | { delivered: false; reason: "NOT_CONFIGURED" | "PROVIDER_ERROR" };

/** Test hook: captures messages instead of sending them. */
let captured: OutgoingEmail[] | null = null;
export function captureEmails(): OutgoingEmail[] {
  captured = [];
  return captured;
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

/** Base URL for links in emails. APP_URL is required in production. */
export function appUrl(): string {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? "https://muslim-dating.vercel.app" : "http://localhost:3000";
}

export async function sendEmail(message: OutgoingEmail): Promise<EmailResult> {
  if (captured) {
    captured.push(message);
    return { delivered: true };
  }

  if (!emailConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[email:dev] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`);
    } else {
      console.warn(`[email] Not configured; "${message.subject}" was not sent.`);
    }
    return { delivered: false, reason: "NOT_CONFIGURED" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Never log the recipient or body: they are personal data.
      console.error(`[email] Provider rejected "${message.subject}" with HTTP ${res.status}`);
      return { delivered: false, reason: "PROVIDER_ERROR" };
    }
    return { delivered: true };
  } catch (err) {
    console.error(`[email] Delivery of "${message.subject}" failed`, err instanceof Error ? err.message : err);
    return { delivered: false, reason: "PROVIDER_ERROR" };
  }
}

// ─── Templates (plain text: renders everywhere, nothing to escape) ────────────

const signOff = "\n\nJazakAllahu khayran,\nThe NikahPath team\n\nIf you did not expect this email, you can ignore it.";

export const emailTemplates = {
  verifyEmail: (link: string): Omit<OutgoingEmail, "to"> => ({
    subject: "Confirm your email for NikahPath",
    text: `Assalamu alaykum,\n\nPlease confirm your email address by opening this link:\n\n${link}\n\nThe link expires in 24 hours.${signOff}`,
  }),
  resetPassword: (link: string): Omit<OutgoingEmail, "to"> => ({
    subject: "Reset your NikahPath password",
    text: `Assalamu alaykum,\n\nWe received a request to reset your password. Open this link to choose a new one:\n\n${link}\n\nThe link expires in 1 hour and can be used once.${signOff}`,
  }),
  googleAccountReset: (): Omit<OutgoingEmail, "to"> => ({
    subject: "About your NikahPath sign-in",
    text: `Assalamu alaykum,\n\nSomeone asked to reset the password for this email address. Your account signs in with Google, so there is no NikahPath password to reset — use "Continue with Google" on the sign-in page.${signOff}`,
  }),
  passwordChanged: (): Omit<OutgoingEmail, "to"> => ({
    subject: "Your NikahPath password was changed",
    text: `Assalamu alaykum,\n\nThe password for your NikahPath account was just changed and every other device was signed out.\n\nIf this was not you, reset your password straight away from the sign-in page and contact support.${signOff}`,
  }),
  /**
   * Activity notification. Deliberately generic: no names and no message content, because
   * an inbox is often seen by others (shared devices, family, lock-screen previews).
   */
  activity: (subject: string, line: string, link: string): Omit<OutgoingEmail, "to"> => ({
    subject,
    text: `Assalamu alaykum,\n\n${line}\n\nOpen NikahPath: ${link}\n\nFor your privacy these emails never include names or messages. You can turn them off under Account & privacy.${signOff}`,
  }),
  accountDeleted: (): Omit<OutgoingEmail, "to"> => ({
    subject: "Your NikahPath account has been deleted",
    text: `Assalamu alaykum,\n\nYour NikahPath account and profile have been deleted as you requested. We wish you every blessing in your search.${signOff}`,
  }),
};
