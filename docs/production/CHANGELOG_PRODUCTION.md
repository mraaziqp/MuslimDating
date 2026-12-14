# Production changelog

## Unreleased — `feature/islamic-tone-redesign`

Presentation only. Owner decisions of 13 Dec 2026 keep every rule as it was: two chat rooms, a wali optional but strongly prompted for sisters, either side may request, photos private until mutual consent.

- **Introductions instead of Discover:** the swipe deck, its gestures and the heart, ✕ and "Pass" buttons are gone. Profiles are calm biodata cards with "Request introduction", "Not for me" (private, with undo) and a private "Shortlist". The first visit shows "How introductions work" (read the biodata, request, talk with a mahram present, involve families and make istikhara).
- **One look for every profile:** a deep-green band with a gold geometric pattern and a small private photo, in place of colourful gradient panels with the name overlaid.
- **New mark:** an eight-pointed star replaces the heart in the header and the app icons.
- **Sisters' guardians:** a "Set up your wali and mahram" prompt on Introductions and Requests until a wali or mahram is linked (it can be put off for a visit). The Family page has an "Involving your family" checklist (link wali, link mahram, turn on wali review) and clearer invite instructions. Sign-up advises sisters who choose to go without wali review.
- **Chats:** the rooms are "Family lounge (with mahram)" and "Private room (the two of you)", each with its own etiquette note. The private room's conversation starters are about marriage, deen and family. Notifications say "In your private room".
- Wording across the landing page, requests, the match dialog and the profile settings ("Wali review").

## Unreleased — `feature/release-safety-net`

### Release safety net
- **CI** (`.github/workflows/ci.yml`) on every pull request and on `main`: typecheck, integration tests, production build, `npm audit` (production dependencies, high+), and the browser journeys.
- **Browser journeys** (`e2e/`, Playwright): sign-up with consent and the readiness gate; under-18 profiles refused by the server; a request through the sender's wali, the recipient and her wali with a mahram before the chat opens; message notifications and the mahram's family-lounge-only view; report to the moderation queue with the message excerpt; ban, appeal and overturn; data export and account deletion. They run against a throwaway, freshly seeded PGlite database (`scripts/e2e-api.ts` refuses to start if `DATABASE_URL` is set).
- **Uptime check** (`.github/workflows/uptime.yml`) every 15 minutes against production.
- **Restore rehearsal** (`scripts/restore-rehearsal.sh`) and `INCIDENT_AND_RESTORE_RUNBOOK.md`. Found and handled: Neon dumps carry a `pg_attver` column option that plain Postgres rejects, which made a straight `pg_restore` lose most tables.
- `SEED_PHOTOS=false` skips the seed's photo downloads.
- Removed an unused import in `scripts/seed.ts` that failed the typecheck on `main`.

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

### Notifications
- In-app notifications with a bell (unread count) in the top bar and a `/notifications` page: new request, wali approval needed, request not taken forward, chat opened, new message, chat closing soon, chat closed, safety-team reply.
- Emails for the ones that need action, sent through the existing email adapter. **Emails never contain names or message text.** Message emails are limited to one per chat until it is opened, and skipped while the member is active in the app. Members can turn emails off under Account & privacy.
- "Closes soon" warning once a chat has been quiet for a day (at least a day's notice before the 3-day close); only the two members' messages reset it, as before.
- Opening a chat clears its notifications. Read notifications are deleted after 60 days, all after 180. Notifications are included in the data export and removed on account deletion.
- Migration `0008_notifications` (additive: `notifications` table, `users.notify_email`, `connections.closing_warned_at`).

### Installable app (PWA)
- Service worker (`public/sw.js`): caches only the app's own static files. **Nothing under `/api/` is ever cached.** When the network is gone, pages show an offline screen.
- App icons regenerated from the emerald SVG (192, 512, maskable 512, Apple touch), favicon updated, manifest gains a separate maskable icon and shortcuts (Chats, Notifications).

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
