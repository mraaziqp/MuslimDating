# Production checklist (Definition of Done)

A box is ticked only with evidence: a passing test, a verified browser run, or an inspected configuration.
`◐` = done in code but not yet verified in production / needs setup.

| | Item | Evidence / what remains |
|---|---|---|
| ✅ | Existing functionality audited | PRODUCTION_READINESS_REPORT.md § Workstream 0 |
| ✅ | No unexplained regressions | 68 pre-existing tests still pass; browser smoke on 3 sizes |
| ✅ | Authentication works (email/password) | `tests/api.test.ts`, `tests/account-security.test.ts` |
| ☐ | Google sign-in works in production | MANUAL_SETUP_REQUIRED #7–8 |
| ◐ | Email verification works | Tested with captured email; needs provider (#3–6) |
| ◐ | Password recovery works | Tested end to end with captured email; needs provider |
| ◐ | Secure sessions | Revocation ✅ tested; httpOnly cookie migration open |
| ✅ | Role permissions enforced | `tests/api.test.ts`, `tests/admin-oversight.test.ts` |
| ✅ | Readiness gate enforced | `tests/matchmaking.test.ts` |
| ✅ | Wali approvals work | `tests/matchmaking.test.ts` |
| ✅ | Recipient consent works | `tests/matchmaking.test.ts` |
| ✅ | Mahram assignment works | `tests/matchmaking.test.ts` (DB trigger) |
| ✅ | Both chat channels enforce permissions | `tests/chat-channels.test.ts` |
| ☐ | Chat channel policy matches what members are promised | Owner decision — readiness report § Islamic product audit |
| ✅ | Photo consent works | `tests/matchmaking.test.ts` |
| ✅ | Hidden fields cannot leak | `tests/discovery.test.ts`, `tests/search.test.ts` |
| ✅ | Connection limits enforced under concurrency | Active-chat trigger; pending-cap trigger (`account-security.test.ts`) |
| ◐ | Chat realtime + notifications reliable | Notifications ✅ (in-app + email once Resend is set up); chat still polls every 4 s |
| ✅ | Blocking works | `account-security.test.ts` + browser flow |
| ✅ | Reporting & moderation operational | Categories, severity, message reports, Safety Centre, appeals (incl. banned accounts); needs a staffed rota |
| ✅ | Account deletion works | `account-security.test.ts` (incl. interrupted-deletion recovery) |
| ◐ | Privacy documentation available | Drafts at `/privacy`, `/terms`; legal review needed |
| ✅ | Data migrations safe | 0006 additive + idempotent; ran on fresh DB in every test run |
| ☐ | Migration 0006 applied to production | DEPLOYMENT_RUNBOOK step 4 (owner approval) |
| ✅ | Admin functions secure | Existing tests; health endpoint locked down |
| ✅ | Integration tests pass | 84/84 |
| ✅ | E2E journeys automated | `e2e/` (Playwright, `npm run test:e2e`): sign-up + consent + readiness gate, under-18 refused, wali → recipient → wali + mahram → chat, notifications + mahram room limits, report → queue, ban → appeal → overturn, data export + deletion. The 3-day close itself is covered by integration tests; the browser checks the countdown only |
| ✅ | Production build passes | `npm run build` |
| ☐ | Mobile works on real devices | Emulated only |
| ✅ | PWA (service worker, offline) | Service worker, offline page, regenerated icons; verify install on real devices |
| ◐ | Monitoring and alerts | Uptime workflow every 15 min (health, database, home page), failures email the repo owner. No paging or error tracking yet |
| ✅ | Backups and restore tested | Rehearsed 13 Dec 2026 (`scripts/restore-rehearsal.sh`, INCIDENT_AND_RESTORE_RUNBOOK.md) |
| ✅ | No unresolved critical/high security issues in code | SECURITY_REVIEW.md (open items are medium / need providers) |
| ☐ | Launch documentation | Partly (runbook, setup); FAQ, guides, support process open |
| ◐ | CI gate on `main` | `.github/workflows/ci.yml` (typecheck, integration tests, build, audit, browser journeys). Branch protection: owner to switch on (MANUAL_SETUP_REQUIRED #2b) |
| ☐ | Owner approved production deploy | — |
