# NikahPath production readiness report

_Last updated: 12 December 2026 · branch `feature/production-readiness` · baseline: production commit `16491d1`_

## Verdict: **READY FOR INTERNAL TESTING** — not yet invited beta

The core product is solid and its rules are enforced on the server and in the database. It is not ready
for real members outside the team because: email is not connected (no password recovery or verification
in practice), the privacy notice and terms are unreviewed drafts, the Direct-room policy is unresolved,
and nothing has been tested on a physical phone. The path to **invited beta** is short: the items marked
*Beta blocker* below.

## Workstream 0 — baseline audit (what exists today)

**Baseline:** typecheck ✅, production build ✅, 68/68 integration tests ✅ (once launched from `E:\`; from a
lower-case `e:\` path every test file fails with "Vitest failed to find the runner" — an environment quirk,
not a code fault).

### Working and enforced (verified in code and tests)

- Opposite-gender discovery; filters and keyword search never match hidden fields; LIKE wildcards escaped.
- Readiness gate (service layer + inside the `INSERT`); only the *Etiquette of Halal Courtship* module is required.
- Connection state machine with optimistic concurrency (`version`), recipient consent always required,
  wali approval for `DEPENDENT`/vetted members on either side, mahram required for `APPROVED` (DB trigger),
  3-active-chat cap (DB trigger + advisory locks), one live connection per pair (partial unique index),
  10 requests/day (atomic Postgres rate limiter), 3-day inactivity close (cron, audited in the same statement).
- Photos: stored server-side, 24 px blur before mutual consent, EXIF stripped, streamed after authorisation.
- Two chat rooms with server-enforced access (mahram is refused the Direct room on read and write).
- Unread counts without read receipts. Admin suite with audited transcript access; append-only audit log.

### Gaps found (and what happened to them)

| Area | Gap | Status |
|---|---|---|
| Auth | No session revocation, no password reset, no email verification | **Fixed** (findings 39–41) — email delivery needs setup |
| Privacy | No data export or account deletion; no recorded consent | **Fixed** (42) + consent recorded with version at sign-up/onboarding |
| Safety | No blocking | **Fixed** (43) |
| Concurrency | Pending-request cap not atomic | **Fixed** (44) |
| Disclosure | Public health endpoint revealed config | **Fixed** (45) |
| Dependencies | 6 advisories incl. 1 critical | **Fixed** (46) — `npm audit` clean |
| Sessions | Token in `localStorage`; Firebase tokens used directly as bearer | Open — next auth change |
| Chat | 4-second polling | Open — provider decision |
| Photos | Base64 in Postgres | Open — provider decision |
| Notifications | None (in-app badges only) | **Fixed**: in-app notifications + privacy-safe emails (delivered once Resend is configured), opt-out, closing-soon warning |
| Moderation | Reports have no category/severity; no appeals; no message-level reports | **Fixed** (48–50): Safety Centre, categories, message reports, appeals incl. banned accounts |
| Profile | No marriage-intention fields; no profile completeness guide | Open |
| Learning | 3 modules | Open — content needs an Islamic adviser |
| Testing | No E2E suite in the repo | Open — a smoke script was used for this pass |
| PWA | Manifest + icons only; no service worker / offline page | **Fixed**: service worker (no API caching), offline page, regenerated icons |

## Islamic product audit — chat rooms

> **Decision (owner, 13 Dec 2026): keep the Direct room and correct the copy.** Done: the landing page,
> Discover header, chat room, requests, family, profile and admin wording now say that every chat opens with
> a mahram in the family lounge and that the Direct room is private to the couple; "Wali / Mahram" labels
> became "Mahram". The readiness module's statement about how the app works (and its quiz question) was
> corrected the same way; **the module still needs review by an Islamic adviser.**

**What members are promised:**
- Landing page: *"every step after it is deliberate, approved, and chaperoned"*, and *"A mahram joins the
  family lounge"*.
- Chat room, Family tab: *"Visible to both prospective spouses and the Wali / Mahram"*.
- Chat room, Direct tab: *"Direct conversation between prospective spouses…"*

**What the code does:**
- Every approved connection has two rooms. **Family lounge**: both members + the assigned mahram.
  **Direct**: only the two members. The mahram cannot read or post there (enforced in `server/actions/chat.ts`,
  covered by `tests/chat-channels.test.ts`).
- **Walis are never chat participants.** They approve requests; only the mahram is in the lounge. The
  "Wali / Mahram" label overstates who is present.
- Administrators can read both rooms; each view is audited.

**So:** the claim that every step is chaperoned is not accurate while the Direct room exists. Opinions differ
among scholars on unsupervised conversation between prospective spouses; this is a policy question for you
and your adviser, not an engineering one. Options, all implementable without weakening access control:

1. **Keep Direct, correct the copy.** Say plainly that a private room exists for the couple and the lounge
   is chaperoned. Smallest change.
2. **Direct is visible (read-only) to the mahram.** Everything stays chaperoned; the couple still has a
   separate thread.
3. **Remove Direct.** All conversation in the chaperoned lounge.
4. **Per-connection choice** made by the woman (and her wali where vetted) when the mahram is assigned;
   default chaperoned.

Until you decide, nothing has been changed. Either way the "Wali / Mahram" label should become "Mahram".

## What this pass delivered

See CHANGELOG_PRODUCTION.md. In short: account security (verification, recovery, revocation,
password change), privacy rights (export, deletion, consent), blocking, an atomic pending cap,
reduced health disclosure, clean dependency audit, Account & privacy settings page, recovery screens,
draft legal pages, and the emerald/cream visual direction with a display serif.

## Evidence

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run lint` | pass |
| Integration tests | `npx vitest run` (from `E:\`) | **106 passed / 106** (68 original + 16 `account-security` + 2 compatibility + 10 `safety-centre` + 10 `notifications`) |
| Build | `npm run build` | pass |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |
| Browser smoke | Playwright (Edge) against local API + seeded PGlite: iPhone 13 (390×844, touch), iPhone SE (375×667, touch), desktop 1280×860 | Landing, sign-up with consent, forgot-password, privacy, Discover, settings render; 0 console errors; 0 px horizontal overflow; block → listed in settings → unblock works end to end |
| Safety smoke | Same harness, 13 Dec 2026 | Member reports a chat message (category + excerpt), files a help request; mahram reports a family-lounge message (no block option); banned member signs in → banner → `/appeal` → appeal filed; admin sees severity-sorted queue with the excerpt, overturns → member can sign in again. 0 console errors, 0 px overflow |
| Notifications + PWA smoke | Production build (`vite preview`) + seeded PGlite, iPhone SE / iPhone 13 | Bell shows unread count and clears after reading; message notification opens the right chat; email toggle saves; service worker controls the page; no `/api/` response in any cache; offline navigation shows the offline page; 0 px header overflow on iPhone SE; 0 console errors |
| Not tested | Real iOS/Android devices; production Google sign-in; real email delivery; production migration | — |

## Beta blockers (in order)

1. ~~Run migrations 0006 and 0007 on Neon~~ (done 13 Dec 2026, backup taken first). Deploy this branch once Vercel's fair-use block is lifted.
2. Connect email (Resend) and test verification + reset on production; then require verification.
3. Complete and legally review `/privacy` and `/terms`.
4. ~~Decide the Direct-room policy~~ (decided; copy corrected). Adviser review of the readiness module.
5. Real-device pass on iPhone and Android.
6. Firebase authorised domain + one real Google sign-in.
7. ~~Moderation: report categories, message-level reports, appeal path~~ (done). Staff a moderation rota.
