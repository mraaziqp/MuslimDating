# Security review — production readiness pass (December 2026)

Continues the numbering of [`docs/AUDIT.md`](../AUDIT.md) (findings 1–38). Scope: branch
`feature/production-readiness`, from commit `16491d1` (the deployed production build).

Severity: **Critical** = exploitable data breach or account takeover; **High** = serious
privacy/safety gap or broken guarantee; **Medium** = defence-in-depth or reliability gap; **Low** = hygiene.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 39 | High | **Sessions could not be revoked.** Session JWTs were valid for 7 days with no server-side state: signing out only deleted the token from the browser, a stolen token stayed valid, and there was no way to end other sessions. | Fixed. Tokens carry the account's `session_version` (`sv`); bumping it revokes every earlier token. Used by "sign out everywhere", password change, password reset and account deletion. Tokens issued before this change count as version 0, so nobody is signed out by the deploy. |
| 40 | High | **No password recovery.** A member who forgot their password lost the account permanently (support could not help safely). | Fixed. Enumeration-safe `forgot-password` (identical response for unknown addresses, rate limited per IP and per address), SHA-256-hashed single-use tokens expiring after 1 hour, earlier links voided when a new one is issued, all sessions revoked on reset, confirmation email. |
| 41 | High | **No email verification.** Anyone could register with someone else's address. | Fixed (switchable). Verification link on sign-up (24 h, hashed, single-use), resend from settings (rate limited). `REQUIRE_EMAIL_VERIFICATION=true` makes it a precondition for sending requests; it stays off until email delivery is configured, so production is not locked. Google accounts are verified by Google and were backfilled as verified. |
| 42 | High | **No account deletion or data export (POPIA s23–s25).** | Fixed. `POST /api/me/delete` (password, or typed email for Google accounts) and `GET /api/me/export`. See *Account deletion design* below. |
| 43 | Medium | **No blocking.** The only way to stop someone was to report them; there was no member-controlled, private block. | Fixed. `user_blocks`: hides both members from each other's discovery, prevents requests either way, closes any live connection, removes saves/passes between them. Private and not audited, like saves and passes. |
| 44 | Medium | **Pending-request cap was check-then-insert.** Two concurrent requests could both pass the "fewer than 5 pending" check. | Fixed. `trg_connections_pending_limit` serialises inserts per sender with an advisory lock and rejects the 6th (`PENDING_LIMIT`). Tested by bypassing the service layer. |
| 45 | Medium | **Public health endpoint disclosed configuration** (database driver, pending migration names, whether JWT/CRON secrets are set). | Fixed. Public response is `{ ok }`; details only with `Authorization: Bearer $CRON_SECRET`. |
| 46 | Medium | **6 dependency advisories** (1 critical `websocket-driver` via Firebase; React Router SSR/turbo-stream advisories, not reachable in this client-only app). | `npm audit fix` applied (within semver ranges). See test log in the readiness report. |
| 47 | Low | Unread-message and ban banners used the brand colour; danger states were indistinguishable from primary actions after the recolour. | Danger states (bans, reports, decline, block) use the red family. |

| 48 | Medium | **Banned/suspended members had no way to appeal** and no way to contact support without an account. | Fixed. `POST /api/appeals/restricted` accepts an appeal-only JWT (audience `nikahpath-appeal`, 1 h, carries `sv` so "sign out everywhere" revokes it), issued **only after a correct password**; the same endpoint accepts the member's own session or Google token. It cannot be used as a session (different audience) and refuses deleted accounts, revoked sessions and active accounts. Rate limited per IP; one open appeal per member (partial unique index + check). |
| 49 | Medium | **Reports had no category, severity or evidence.** Moderators could not triage, and a reported message could be deleted before review. | Fixed. Category → severity; queue sorted by severity. Message-level reports check the reporter could see the message (suitors: both rooms; mahram: family lounge only) and that the reported member sent it; otherwise 404 (no existence leak). The text is copied into `reports.message_excerpt`. |
| 50 | Low | Reporters could not see whether a report was handled. | `GET /api/safety` shows status only; `resolution_note` and `action_taken` are never returned to the reporter (tested). |

**Not done, needs an owner decision:** automatically scanning private messages for scam language (money transfer, crypto, gift cards, bank details) as an admin-only signal. Technically simple, but it processes private messages and must be disclosed in the privacy notice first.

## Account deletion design

The audit log is append-only (a trigger blocks `UPDATE`/`DELETE`) and references `users`, so a user row
cannot be hard-deleted. Deletion therefore:

1. In one statement: sets `deleted_at`, bumps `session_version` (instant lock-out), and overwrites every
   personal column (email → `deleted-<id>@deleted.invalid`, Firebase UID, username, password hash, phone,
   name and all profile fields).
2. Terminates live connections (`closed_reason = ACCOUNT_DELETED`), deletes the member's messages, photo,
   saves/passes (both directions), family links, invites, auth tokens and blocks.
3. The daily maintenance job finds deleted accounts that still have data attached (an interrupted deletion
   on the Neon HTTP driver, which has no multi-statement transactions) and finishes them.

Retained, without personal details: the anonymised row (id only), audit entries, and reports filed by or
about the member. **Owner/legal decision needed:** the retention period for reports and audit entries.
Administrators cannot delete their own account (prevents locking the platform out).

## Outstanding (not fixed in this pass)

| Item | Why it is open |
|---|---|
| Session token in `localStorage` (AUDIT rec. 3) | Revocation (finding 39) removes most of the risk of a stolen token. Moving to an httpOnly cookie also changes the Google flow (Firebase ID tokens are currently sent as bearer tokens) and needs CSRF protection; planned as its own change with an E2E test of both sign-in methods. |
| Firebase ID tokens are accepted directly as bearer tokens | They cannot be revoked by `session_version`. Deleted/banned accounts are still refused (the account is checked on every request). Exchanging the Firebase token for a NikahPath session at sign-in fixes this and is part of the cookie change above. |
| Two-factor authentication, new-login alerts | Need the email provider first (alerts) and an owner decision on 2FA method. |
| Photos in Postgres; automated content moderation; realtime chat | Need a provider decision (see MANUAL_SETUP_REQUIRED.md). |
| Admin password strength | Owner action: 16+ random characters, rotate with `npm run create-admin`. |
