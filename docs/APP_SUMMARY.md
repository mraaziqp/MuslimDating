# NikahPath — Full App Summary (context brief for planning)

> Paste this whole document into ChatGPT (or any planning assistant) as context. It describes what the app is,
> what is already built, how it works, and what is still open. Ask it for roadmaps, feature plans, and
> ready-to-use coding prompts based on this.

---

## 1. What the product is

**NikahPath** is a halal, family-first Muslim matchmaking web app (marriage-focused, not casual dating).

- **Live:** https://muslim-dating.vercel.app (Vercel, auto-deploys from GitHub `main`)
- **Positioning:** "Intentional matchmaking." The Discover screen feels like a modern swipe app, but every right
  swipe is a real, limited request that must pass through family (wali) approval and only opens a
  **chaperoned** chat (a mahram is present).
- **Core Islamic principles built into the rules:**
  - A **wali** (guardian, usually father) can be required to approve connections.
  - A **mahram** (chaperone) must be assigned before any chat opens.
  - **Photos stay private** until both sides consent.
  - A **readiness course** (Islamic etiquette quiz) must be passed before anyone can connect.
  - Seekers only ever see the **opposite gender**.
  - Hard limits on volume: **max 3 active chats, 5 pending outgoing requests, 10 requests/day**.
  - Chats with **no messages for 3 days are closed automatically** (anti-ghosting).

---

## 2. Users and roles

| Role | Who | Home screen |
|---|---|---|
| `SOLO` | Independent adult seeker | `/discover` |
| `DEPENDENT` | Seeker whose requests always need wali approval (vetting forced on) | `/discover` |
| `PARENT` | Wali / guardian linked to one or more seekers | `/parent-dashboard` |
| `MAHRAM` | Chaperone linked to one or more seekers; sits in family chats | `/chats` |
| `ADMIN` | Platform administrator (cannot be self-selected) | `/admin` |

Users pick SOLO / DEPENDENT / PARENT / MAHRAM during onboarding. ADMIN is only assigned via CLI, env vars, or
by another admin. A SOLO user can also opt in to "wali vetting".

**Family linking:** a seeker generates a **single-use, hashed, expiring invite code** for their wali or mahram;
the parent/mahram redeems it to create the link (`WALI` or `MAHRAM` link kind). Links can be removed.

---

## 3. Tech stack

- **Frontend:** React 19, Vite 8, TypeScript 7 (strict), Tailwind CSS 4, shadcn/ui-style primitives on Base UI,
  React Router 7, `motion` (animations / swipe deck), lucide icons, sonner toasts, Geist font.
  Visual style: light, slate neutrals with a **rose** accent colour.
- **Backend:** Express 5 running as a **Vercel serverless function** (`api/index.ts` → `server/app.ts`).
  Business logic in `server/actions/*`.
- **Database:** Postgres on **Neon** (prod), Drizzle ORM, hand-written idempotent SQL migrations with triggers
  and constraints. Local dev uses **PGlite** (embedded Postgres) automatically — zero config.
- **Auth:** email/password (bcrypt, HS256 JWT via `jose`) + **Google sign-in via Firebase Auth** (ID tokens
  verified server-side against Google JWKS). Admins can sign in with a username.
- **Validation:** zod schemas shared between client and server (`src/lib/contracts.ts`).
- **Testing:** vitest integration tests (~70 tests) against in-memory Postgres: matchmaking state machine,
  discovery/search privacy, chat channels, unread counts, admin, cron, HTTP auth boundary, Vercel entry.
- **Cron:** Vercel cron daily at 03:00 runs the stale-chat cleaner.
- **PWA:** installable (manifest + icons); mobile-first, tested 320 px → tablet.
- **Security headers:** strict CSP, HSTS, X-Frame-Options DENY, etc. (in `vercel.json`).

---

## 4. Data model (Postgres tables)

- **users** — identity (firebase_uid, email, username, password_hash), role, account_status
  (ACTIVE/SUSPENDED/BANNED, suspended_until), onboarding flag, requires_parental_vetting, modesty_blur_enabled,
  profile fields (display_name, gender, age 18–99, location, profession, prayer_frequency, dietary_habits, bio,
  height, marital_status, education, nationality, languages[]), **hidden_fields[]** (per-field privacy),
  readiness_completed, completed_modules[], last_seen_at.
- **profile_photos** — one photo per user stored in Postgres as base64: full image + a ~24 px blur thumbnail.
  EXIF stripped. Full image only served after mutual consent.
- **parent_child_links** — wali/mahram ↔ seeker links (kind WALI | MAHRAM).
- **link_invites** — hashed single-use invite codes with expiry.
- **profile_reactions** — private SAVED / PASSED per viewer→target, optional private note (≤500 chars) on saves.
  Passes hide a profile for 30 days. Never shown to the other person.
- **connections** — sender, receiver, status, sender-guardian approval, receiver-guardian approval, receiver
  accepted, mahram_id, per-side photo consent, closed_by/closed_reason, version (optimistic concurrency),
  last_activity_at.
- **messages** — connection_id, sender, **channel (FAMILY | DIRECT)**, text.
- **chat_reads** — last-read position per participant per room (for unread counts; no read receipts).
- **reports** — user reports, status PENDING/REVIEWED/RESOLVED.
- **audit_logs** — append-only (DB trigger blocks UPDATE/DELETE); ~25 action types.
- **rate_limits** — Postgres-backed fixed-window limiter (works across serverless instances).

**Database-enforced rules:** one live connection per pair (unique index on unordered pair, excluding
TERMINATED); 3-active-chat cap and "mahram required for APPROVED" enforced by a trigger with advisory locks;
readiness gate enforced inside the INSERT.

---

## 5. The matchmaking state machine

```
request ─┬─ sender requires vetting ─► PENDING_MALE_PARENT ── sender's wali approves ─┐
         └─ otherwise ──────────────────────────────────────────────────────────────┴─► PENDING_FEMALE_PARENT
PENDING_FEMALE_PARENT ── recipient accepts (+ recipient's wali approves if DEPENDENT/vetted)
                      ── mahram assigned ──► APPROVED (chat unlocked)
any pending stage ── declined ──► REJECTED
APPROVED ── ended by a party / admin / ban / 3 days idle ──► TERMINATED
```

- Names are historical: `PENDING_MALE_PARENT` = "sender-side guardian stage", `PENDING_FEMALE_PARENT` =
  "awaiting receiving side". Women can initiate too.
- Recipient consent is **always** required (no one can force a chat open).
- REJECTED pairs cannot request again; withdrawn/ended pairs can.
- Mahram options come from existing family links (the woman's mahram is offered first).

---

## 6. Features by screen

### Landing (`/`)
Marketing page: "From first look to first conversation", "Why NikahPath is different".

### Onboarding (`/onboarding`)
Sign in / register (email or username + password, or Google) → profile basics (full name, age, gender,
location) → role choice → optional wali-vetting toggle.

### Discover (`/discover`) — seeker home
- Three tabs: **Today** (up to 5 daily picks, stable for the day), **Browse** (everyone eligible, keyword search +
  filters), **Saved** (private shortlist with notes).
- Two views: **swipe card deck** or **grid**.
- Swipe **right** = send connection request, **up** = save, **left** = pass. Buttons and arrow keys too.
  **Undo** last action (undoing a request withdraws it).
- Tap a card → full profile sheet with a **"what you have in common"** summary (compares only fields both members
  share; no score if too little data — no fake percentages).
- **Gate notice** if the user hasn't passed the readiness course.
- **Search privacy:** filters/keyword/age sort never match hidden fields (so hidden data can't be inferred);
  LIKE wildcards escaped.
- Report a profile from the card.

### Requests (`/requests`)
Incoming and outgoing requests with status; accept/decline, withdraw. Nav badge shows items awaiting action.

### Parent / Wali dashboard (`/parent-dashboard`)
View linked seekers and the requests needing guardian approval; approve or decline; view candidate profiles.

### Family (`/family`)
Generate invite codes for wali/mahram, see and remove links.

### Chats (`/chats`, `/chat/:id`)
- **Dual-channel chat** per approved connection:
  - **Family Lounge (FAMILY)** — both suitors + the mahram.
  - **Direct (DIRECT)** — only the two prospective spouses; mahram cannot read or post there.
- Unread counts per conversation and per room; nav badge. No read receipts (deliberate).
- Per-side **photo consent** toggle — full photos unlock only when both consent.
- End chat / report. Only suitors' messages reset the 3-day inactivity timer.
- Full-screen on mobile. Polling every 4 s (not realtime yet); nav summary polls every 45 s.
- Rate limit: 30 messages/minute.

### Readiness (`/readiness`, `/readiness/:moduleId`)
Course modules with server-graded quizzes (must get every answer right):
1. **Etiquette of Halal Courtship** — **required** to connect.
2. **The Role of the Wali** — optional.
3. **Financial Responsibilities** — optional.

### Profile (`/profile`)
Edit all profile fields, upload/remove photo, **per-field privacy toggles** (hide age, location, profession,
education, height, nationality, languages, marital status, prayer, diet, bio), modesty blur toggle.

### Admin (`/admin`)
- **Overview:** live metrics + charts, manual run of the inactivity cleaner.
- **Users:** search by name/username/email/phone, filter by role/status, full record view (incl. hidden fields,
  photo, family links, connections, reports, activity); suspend / ban / reinstate / reset role / assign role /
  remove photo.
- **Connections:** every connection in every state, message counts, full transcripts (each view is audited as
  `ADMIN_VIEWED_CONVERSATION`).
- **Moderation:** reports queue + automatically flagged unusual activity.
- **Audit trail:** live, filterable, append-only.
- Admins can **preview discovery** (search/feed) for either gender.

---

## 7. API surface (all under `/api`, bearer-token auth unless noted)

- Auth: `POST /auth/register`, `/auth/login`, `/auth/firebase`; `GET /health` (public diagnostics)
- Me: `GET /me`, `GET /me/summary` (badges/unread), `POST /me/onboarding`, `PATCH|PUT /me/profile`,
  `PUT|DELETE /me/photo`
- Photos: `GET /photos/:userId/:variant` (authorised streaming, blur vs full)
- Discovery: `GET /feed`, `GET /seekers/search`, `GET /seekers/saved`, `PUT|DELETE /seekers/:id/reaction`,
  `PUT /seekers/:id/note`, `DELETE /seekers/passes`
- Connections: `GET|POST /connections`, `POST /connections/:id/decision|withdraw|terminate|photo-consent`
- Chat: `GET /chats/:id`, `POST /chats/:id/messages`
- Readiness: `POST /readiness/:moduleId`
- Family: `GET /family`, `POST /family/invites`, `DELETE /family/invites/:id`, `POST /family/redeem`,
  `DELETE /family/links/:id`
- Reports: `POST /reports`
- Admin: `/admin/metrics`, `/admin/moderation`, `/admin/users`, `/admin/users/:id` (+ `/status`, `/role`,
  `/photo`), `/admin/connections`, `/admin/connections/:id/transcript`, `/admin/reports/:id`,
  `/admin/audit-logs`, `/admin/maintenance/cleanup`
- Cron: `GET|POST /cron/cleanup-stale-connections` (CRON_SECRET)

---

## 8. Security & privacy already in place

- Every route verifies a token; acting user always loaded from DB (never trusted from the client).
- Explicit DTOs — password hashes, emails, phones and hidden fields never leave the server.
- Role can't be self-escalated; admin bootstrap only via verified Google identity or CLI.
- Wali decisions derived from the actor's verified relationship to the connection.
- Rate limits on login (10 / 15 min per username), registration, requests, messages.
- Photos only streamed after authorisation; 24 px thumbnail before consent.
- Append-only audit log; admin transcript views logged.
- Strict CSP verified against Google sign-in on the production build. `npm audit` clean.
- Two security audits done (Sept & Oct 2026) — ~38 findings, all fixed.

---

## 9. Current status

- **Deployed** to production (commit `16491d1`, 14 Oct 2026); production DB has migrations 0001–0005.
- Seeded demo data available locally (admin, seekers of both genders, walis, a mahram, a reported user).

## 10. Known gaps / outstanding work (good candidates for the roadmap)

1. **Google sign-in on production** — the domain must be added to Firebase Auth → Authorized domains (config,
   not code); verify with one real sign-in.
2. **Password reset & email verification** — needs an email provider (e.g. Resend, Postmark, SES).
3. **Session tokens in localStorage** → move to httpOnly cookies + CSRF protection.
4. **Realtime chat** — currently 4-second polling; consider websockets/SSE/Pusher/Ably/Supabase Realtime.
5. **Photo storage** — base64 in Postgres (≤1.5 MB each); move to S3/R2 with signed URLs.
6. **Automated content moderation** for photos and messages.
7. **Real-device testing** — iPhone and Android (keyboard, home-indicator inset, real touch drags) were only
   emulated.
8. **Push / email notifications** — none yet (new request, wali approval needed, new message).
9. No payments/monetisation, no verification of identity (ID/selfie check), no multi-language UI, no native
   mobile apps yet.
10. Admin password should be long and random; admin access = full data access.

---

## 11. Constraints any plan must respect

- Keep the Islamic guardrails: opposite-gender only, wali approval path, mahram before chat, readiness gate,
  photo consent, limits (3 chats / 5 pending / 10 per day), 3-day inactivity close.
- Privacy by default: hidden fields must never be searchable or inferable; saves/passes stay private;
  no read receipts.
- Server is the source of truth: every rule enforced server-side (and in the DB where possible), not just UI.
- Stack stays Vite + React + Express on Vercel + Neon Postgres + Drizzle unless there's a strong reason.
- Mobile-first (must work at 320 px wide).
- Every new feature should come with vitest integration tests and, where it touches data, an idempotent
  migration in `server/migrations.ts`.

---

## 12. What I want from you (ChatGPT)

Using the above:
1. Propose a **prioritised roadmap** (now / next / later) to take NikahPath from working MVP to a launch-ready,
   trustworthy product, including growth and monetisation ideas that fit an Islamic, family-first brand.
2. For each roadmap item, write a **detailed implementation plan** (data model changes, API endpoints, UI
   screens, edge cases, tests).
3. For each item, write a **ready-to-paste prompt for an AI coding agent (Claude Code)** that works in this
   repository, referencing the file layout: `server/app.ts` (routes), `server/actions/*` (logic),
   `server/migrations.ts` (SQL), `src/lib/schema.ts` (Drizzle), `src/lib/contracts.ts` (zod),
   `src/pages/*` and `src/components/*` (UI), `tests/*` (vitest).
