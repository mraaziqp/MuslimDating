# Deployment runbook

Production: Vercel project `muslim-dating`, auto-deploys from GitHub `main`. Database: Neon (`neondb`).
Every branch push gets a preview deployment; preview deployments use whatever database their
`DATABASE_URL` points at, so **give Preview its own Neon branch** — never the production database.

## Environment variables

| Name | Required | Purpose | Where | Rotation |
|---|---|---|---|---|
| `DATABASE_URL` | Yes | Neon Postgres connection string | Vercel (per environment) | Rotate the Neon role password, update Vercel, redeploy |
| `JWT_SECRET` | Yes (≥ 32 chars) | Signs session tokens | Vercel | Changing it signs everyone out (acceptable in an incident) |
| `CRON_SECRET` | Yes | Authenticates Vercel Cron and detailed `/api/health` | Vercel | Change in Vercel; Vercel Cron picks it up automatically |
| `APP_URL` | Yes | Base URL in emails | Vercel | — |
| `RESEND_API_KEY` | For email | Transactional email | Vercel | Create new key in Resend, update, revoke old |
| `EMAIL_FROM` | For email | Sender, on a verified domain | Vercel | — |
| `REQUIRE_EMAIL_VERIFICATION` | No (`true`/unset) | Require a confirmed email before sending requests | Vercel | — |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Optional | Bootstrap the admin account on first sign-in | Vercel | Use `npm run create-admin` to reset |
| `ADMIN_EMAIL` | Optional | Promote this verified Google account to admin | Vercel | — |
| `FIREBASE_PROJECT_ID` | No | Overrides the Firebase project used to verify Google tokens | Vercel | — |

Never print values in logs, issues or reports.

## Release procedure

1. **Branch & PR.** Work on a feature branch; open a PR into `main`. Vercel builds a preview.
2. **Local gates** (run tests from an `E:\` PowerShell prompt — see note below):
   ```
   npm ci
   npm run lint        # tsc --noEmit
   npm test            # vitest integration suite
   npm run build
   npm audit --omit=dev
   ```
3. **Backup.** In Neon, create a branch of production named `pre-<release>` (instant, copy-on-write). This
   is the rollback point.
4. **Migrate production** (migrations are additive and idempotent; run *before* the code that needs them):
   ```
   # in a temporary folder, never inside the repo:
   vercel link --yes --project muslim-dating
   vercel env pull .env.production --environment=production --yes
   # then from the repo, with DATABASE_URL taken from that file:
   DATABASE_URL=… npm run db:migrate
   ```
   Verify: `curl -H "Authorization: Bearer $CRON_SECRET" https://muslim-dating.vercel.app/api/health`
   → `"pendingMigrations": []`. Delete the temporary folder.
5. **Merge the PR** (owner approval). Vercel deploys in about a minute.
6. **Smoke test production:** sign in with email, sign in with Google, open Discover, send/withdraw a
   request between test accounts, open a chat, open Account & privacy.
7. **Watch** Vercel → Logs for 5xx for 30 minutes.

## Rollback

- **Code:** Vercel → Deployments → previous production deployment → *Promote to Production*.
- **Schema:** migrations only add; the previous code ignores new columns and tables, so a code rollback
  needs no schema rollback. The `trg_connections_pending_limit` trigger enforces a rule the old code also
  applies, so it is safe to leave.
- **Data:** restore from the `pre-<release>` Neon branch only for data corruption (owner approval — it
  discards writes made since the branch).
- Outages and restores step by step: `INCIDENT_AND_RESTORE_RUNBOOK.md`.

## Notes

- `npm test` fails with "Vitest failed to find the runner" when launched from a lower-case `e:\` path
  (drive-letter casing duplicates the module). Run it from `E:\`.
- The daily cron (`/api/cron/cleanup-stale-connections`, 03:00 UTC) also purges expired auth tokens and
  finishes interrupted account deletions.
