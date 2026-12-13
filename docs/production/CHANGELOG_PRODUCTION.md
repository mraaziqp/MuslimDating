# Production changelog

## Unreleased — `feature/production-readiness`

### Security & accounts
- Session revocation via `users.session_version` (token claim `sv`); existing tokens stay valid.
- Email verification (`/verify-email`), resend from settings; optional enforcement with `REQUIRE_EMAIL_VERIFICATION`.
- Forgot/reset password (`/forgot-password`, `/reset-password`), enumeration-safe and rate limited.
- Change password (signs out other devices, keeps this one) and "Sign out everywhere".
- Transactional email adapter (`server/email.ts`, Resend) with plain-text templates; never logs recipients.
- `/api/health` only reveals configuration to the cron secret holder.
- Dependency advisories resolved (`npm audit` clean).

### Privacy (POPIA)
- Terms & privacy consent recorded with version and timestamp at sign-up, or at profile setup for Google sign-ups and older accounts.
- Data export (`GET /api/me/export`, "Download my data").
- Account deletion with anonymisation and full purge; the daily job finishes interrupted deletions.
- Draft `/privacy` and `/terms` pages (marked as drafts, with placeholders).

### Safety
- Private blocking from the profile sheet, the chat menu, or while reporting ("Also block", on by default). Blocked members are listed under Account & privacy, where they can be unblocked.
- Pending-request cap enforced by a database trigger.
- **Safety Centre** (`/safety`, linked from Account & privacy and the chat menu): emergency numbers (SAPS 10111, 112), safety advice, the member's own reports (status only, never the outcome for the other member), and a form for help requests and appeals with replies shown in place.
- Reports now carry a **category** (harassment, scam, fake profile, threat, possible minor…) with a severity derived from it, and can cite a **specific message**: a flag beside each message in chat. The mahram can report family-lounge messages. A copy of the message is kept as evidence.
- **Appeals for suspended or banned members**, who cannot sign in: a correct password (or their Google sign-in, or their existing session) gives a one-hour appeal-only token; the ban banner links to `/appeal`. One open appeal at a time.
- Admin moderation queue: sorted by severity, shows category, the reported message, who reviewed it and the action taken; new "Appeals & help requests" column. Overturning an account appeal reinstates the account (audited).
- Migration `0007_safety_centre` (additive: report columns, `safety_cases` table).

### Experience
- Compatibility: the "% in common" score is gone. Cards show the strongest shared point; the profile sheet lists what you share and, neutrally, what is worth discussing. Only details both members share (including the viewer's own hidden fields) are compared.
- Accurate chaperone wording: every chat opens with a mahram in the family lounge; the Direct room is described as private to the couple; "Wali / Mahram" labels corrected to "Mahram".
- New **Account & privacy** page (gear icon in the top bar).
- Visual direction: deep emerald primary, cream surfaces, gold highlights, Fraunces display serif for titles and wordmark; red reserved for danger. Theme colour and app icon SVG updated.
- Confirm dialogs stay open when an action fails, instead of throwing an unhandled error.

### Database
- `0006_account_security_and_safety` (additive): users.`session_version`, `email_verified_at`, `terms_version`, `terms_accepted_at`, `deleted_at`; tables `auth_tokens`, `user_blocks`; trigger `trg_connections_pending_limit`.

### Tests
- `tests/account-security.test.ts` (16 tests): verification, reset, revocation, export, deletion, blocking, pending-cap trigger.
