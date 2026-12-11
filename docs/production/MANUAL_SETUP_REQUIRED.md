# Manual setup required

Things the code cannot do for itself. Each item says what, where and why. Nothing here has been done yet
unless marked ✅.

## Before the next production deploy

| # | What | Where | Why / what breaks without it |
|---|---|---|---|
| 1 | **Run migration `0006_account_security_and_safety`** against Neon *before* deploying this branch. It is additive (new columns with defaults, new tables, a new trigger) plus one backfill marking Google accounts as email-verified. | `DATABASE_URL=… npm run db:migrate` (see DEPLOYMENT_RUNBOOK.md) | The new code reads `session_version`; without the column every authenticated request fails with `SCHEMA_OUT_OF_DATE`. |
| 2 | **Set `APP_URL`** = `https://muslim-dating.vercel.app` (or the final domain). | Vercel → Project → Settings → Environment Variables (Production) | Links in verification and reset emails. Falls back to the vercel.app address in production. |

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
| 11 | **Decision: the Direct chat room** — see PRODUCTION_READINESS_REPORT.md § Islamic product audit. | Owner (with adviser) |
| 12 | **Decision: the "% in common" figure** on discovery cards (computed only from fields both members share, but it is a percentage score). | Owner |

## Assets and devices

| # | What |
|---|---|
| 13 | Regenerate `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` from the recoloured `public/icons/icon.svg` (the PNGs still show the old rose icon). |
| 14 | Test on a real iPhone (Safari) and a real Android phone (Chrome): sign-up, Discover swipes, chat keyboard, settings. |
| 15 | Rotate the administrator password to 16+ random characters: `DATABASE_URL=… ADMIN_PASSWORD=… npm run create-admin -- <username>`. |
