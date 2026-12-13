# Incident and restore runbook

What to do when NikahPath is down or its data is damaged. Production is the Vercel
project **muslim-dating** (https://muslim-dating.vercel.app), deployed from `main`,
with its database on Neon. For normal releases and rollbacks see `DEPLOYMENT_RUNBOOK.md`.

**Golden rule:** never run destructive SQL on production, and never restore over it,
without the owner's explicit approval. Take a backup before any change.

## How you find out

- **Uptime check** (`.github/workflows/uptime.yml`) runs every 15 minutes from GitHub.
  It checks that `/api/health` answers, that the API reaches the database (a sign-in
  with a made-up account must be refused as "incorrect email or password"), and that
  the site's page loads. A failed run emails the repository owner (GitHub → Settings →
  Notifications → Actions: "Send notifications for failed workflows only").
- Members report problems through the Safety Centre or by email.

GitHub may run the 15-minute schedule late when it is busy, and pauses schedules in a
repository with no activity for 60 days; a push re-enables it.

## 1. The site is down

1. Open the failed **Uptime** run in GitHub Actions; the log says which check failed.
2. Check https://www.vercel-status.com and https://neonstatus.com. If either provider
   is down, wait and post a short notice; nothing in our code will fix it.
3. In Vercel → muslim-dating → Deployments, look at the latest production deployment.
   - **It failed or is erroring after a release:** promote the previous good deployment
     ("Instant Rollback"). That changes code only; the database is untouched.
   - **Functions show `SCHEMA_OUT_OF_DATE`:** a deployment went out before its
     migration. Either roll back, or (owner approval, backup first) run
     `npm run db:migrate` against Neon as described in `DEPLOYMENT_RUNBOOK.md`.
   - **`DATABASE_URL` errors / "password authentication failed":** the Neon password
     changed. Update `DATABASE_URL` in Vercel (Production) and redeploy.
4. Run the **Uptime** workflow by hand (Actions → Uptime → Run workflow) to confirm.

## 2. Data is damaged or lost

Only for corruption or accidental deletion, and only with owner approval.

1. **Stop the damage:** if a bug is still writing bad data, roll the code back first.
2. **Pick a restore point:**
   - Neon keeps a point-in-time history; how far back depends on the plan (see the
     project's history retention setting in the Neon console). Create a **branch** of
     production from a time before the damage. This does not change production.
   - Otherwise use the newest `pg_dump` file (backups are taken before every
     migration; keep them outside the repository, e.g. `nikahpath-backups/`).
3. **Check the restored copy first.** Compare row counts with what you expect, and
   look at the damaged records.
4. **Switch over** (owner approval): either point `DATABASE_URL` in Vercel at the
   restored Neon branch and redeploy, or copy the affected rows back. Prefer copying
   rows when the damage is small: a full switch loses everything written since the
   restore point.
5. Write down what happened, what was lost and what was done, in the audit trail and
   in `CHANGELOG_PRODUCTION.md`.

## Restore rehearsal

Run this whenever the backup process changes, and at least every quarter:

```bash
PG_BIN="/c/Program Files/PostgreSQL/18/bin" scripts/restore-rehearsal.sh /path/to/backup.dump
```

It restores a `pg_dump` file into a throwaway local Postgres (port 5499), prints row
counts, upgrades the copy to the current schema and shuts it down. It never connects
to Neon.

**Neon dumps need one adjustment.** They contain a Neon-only column setting
(`pg_attver`) that ordinary Postgres rejects. A straight `pg_restore` then silently
loses most tables (64 errors in the first rehearsal). The script strips those lines
first; do the same in a real restore onto non-Neon Postgres. Restoring into a Neon
branch does not need this.

### Rehearsal log

| Date | Backup | Result |
| --- | --- | --- |
| 13 Dec 2026 | `neondb-pre-0008-20261213-184622.dump` (1.3 MB) | Restored with 0 errors in about 1 second: 7 migrations, 33 users, 4 connections, 8 messages, 0 reports, 20 audit entries, 15 tables (matches production at backup time). Upgraded to 0008 cleanly. A plain `pg_restore` failed on `pg_attver`, now handled by the script. |
