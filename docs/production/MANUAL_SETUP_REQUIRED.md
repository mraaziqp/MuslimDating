# Manual setup required

Things the code cannot do for itself. Each item says what, where and why. Nothing here has been done yet
unless marked ✅.

## Before the next production deploy

| # | What | Where | Why / what breaks without it |
|---|---|---|---|
| 1 | ✅ Done 13 Dec 2026 (after a `pg_dump` backup). **Run migration `0006_account_security_and_safety`** against Neon *before* deploying this branch. It is additive (new columns with defaults, new tables, a new trigger) plus one backfill marking Google accounts as email-verified. | `DATABASE_URL=… npm run db:migrate` (see DEPLOYMENT_RUNBOOK.md) | The new code reads `session_version`; without the column every authenticated request fails with `SCHEMA_OUT_OF_DATE`. |
| 1b | ✅ Done 13 Dec 2026. **Run migration `0007_safety_centre`** in the same step (same command applies all pending migrations). Additive only: new nullable/defaulted columns on `reports`, a new `safety_cases` table. | as above | Reporting, the Safety Centre and the moderation queue fail with `SCHEMA_OUT_OF_DATE`. |
| 1c | ✅ Done 13 Dec 2026 (backup first). **Run migration `0008_notifications`** before deploying the notifications change (same `npm run db:migrate`). Additive only. | as above | Signed-in requests fail with `SCHEMA_OUT_OF_DATE`. |
| 2b | **Protect `main`** so it only changes through a pull request whose CI checks pass. Required checks: `Typecheck, tests, build, audit` and `Member journeys (browser)`. | GitHub → repository → Settings → Branches → Add rule for `main` (or the `gh api` command in the PR description) | `main` deploys straight to production; without protection a broken push goes live. |
| 2c | Make sure failed-workflow emails reach you, so a failed uptime check is noticed. | GitHub → your profile → Settings → Notifications → Actions | The uptime check only helps if someone sees it fail. |
| 2 | Production is the Vercel project `muslim-dating` (account `shaderazia4-6352`), https://muslim-dating.vercel.app, deployed automatically from `main`. Check its `APP_URL` matches that address (or the custom domain, if one is added). **Set `APP_URL`** = `https://muslim-dating.vercel.app` (or the final domain). | Vercel → Project → Settings → Environment Variables (Production) | Links in verification and reset emails. Falls back to the vercel.app address in production. |

## To switch on email (verification, password reset, security notices)

| # | What | Where |
|---|---|---|
| 3 | Create a **Resend** account (or tell us which provider you prefer; the adapter is one function in `server/email.ts`). Verify a sending domain you own (SPF + DKIM DNS records — you already manage DNS in Route 53). | resend.com |
| 4 | Set `RESEND_API_KEY` and `EMAIL_FROM` (e.g. `NikahPath <no-reply@yourdomain>`). | Vercel env (Production + Preview) |
| 5 | Confirm `GET /api/health` with the cron secret reports `"emailConfigured": true`, register a test account, receive and follow the link. | — |
| 6 | Then set `REQUIRE_EMAIL_VERIFICATION=true` to require a confirmed address before sending requests. | Vercel env |

Until 3–4 are done, sign-up still works; no emails are sent and "Forgot password?" cannot deliver a link
(the page still answers neutrally). This is logged server-side as `[email] Not configured`.

## Google sign-in on production

| # | What | Where |
|---|---|---|
| 7 | Add `muslim-dating.vercel.app` (and any custom domain) to **Authorized domains**. | Firebase console → Authentication → Settings |
| 8 | Do one real Google sign-in on production and one on a preview deployment. | — |

## Content that needs a human reviewer

| # | What | Who |
|---|---|---|
| 9 | `/privacy` and `/terms` are **drafts** with `[placeholders]`: legal entity, address, Information Officer contact, Neon region, section 72 transfer basis, retention periods, support email. A banner says "Draft" until approved. | Owner + a lawyer familiar with POPIA |
| 10 | Readiness module content (`src/lib/readiness.ts`) and any new lessons. | A qualified Islamic adviser |
| 11 | ✅ Decided 13 Dec 2026: keep the Direct room, copy corrected. | — |
| 12 | ✅ Decided 13 Dec 2026: percentage removed; plain-language shared points and "worth discussing" notes instead. | — |
| 12b | Safety Centre emergency numbers (SAPS 10111, 112 from mobile) and safety tips (`src/pages/SafetyPage.tsx`). Consider adding a verified GBV / counselling helpline. | Owner |
| 12c | **Decision:** should the platform automatically flag scam-like wording in private messages for moderators? Not built; would need disclosure in the privacy notice. | Owner (privacy) |
| 12d | Staff a moderation rota: the queue now receives appeals and help requests, and members are told "we will reply here". | Owner |

## Assets and devices

| # | What |
|---|---|
| 13 | ✅ Done 13 Dec 2026: PNG icons regenerated from `public/icons/icon.svg`, plus a maskable icon. |
| 14 | Test on a real iPhone (Safari) and a real Android phone (Chrome): sign-up, Discover swipes, chat keyboard, settings. |
| 15 | Rotate the administrator password to 16+ random characters: `DATABASE_URL=… ADMIN_PASSWORD=… npm run create-admin -- <username>`. |
