import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { rowsOf } from "./rows.js";

type AnyPgDatabase = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

interface Migration {
  id: string;
  statements: string[];
}

// ─── Statement helpers (every statement is idempotent) ───────────────────────

const createEnum = (name: string, values: string[]) => [
  `DO $$ BEGIN CREATE TYPE ${name} AS ENUM (${values.map((v) => `'${v}'`).join(", ")}); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  // Legacy databases were created with fewer values.
  ...values.map((v) => `ALTER TYPE ${name} ADD VALUE IF NOT EXISTS '${v}';`),
];

const addColumn = (table: string, definition: string) =>
  `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${definition};`;

const addConstraint = (table: string, name: string, definition: string) =>
  `DO $$ BEGIN ALTER TABLE ${table} ADD CONSTRAINT ${name} ${definition}; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;`;

const fk = (table: string, column: string, onDelete: "cascade" | "set null" | "no action") =>
  addConstraint(
    table,
    `${table}_${column}_users_id_fk`,
    `FOREIGN KEY (${column}) REFERENCES public.users(id) ON DELETE ${onDelete} ON UPDATE no action`,
  );

// ─── Migrations ──────────────────────────────────────────────────────────────

export const MIGRATIONS: Migration[] = [
  {
    id: "0001_nikahpath_core",
    statements: [
      ...createEnum("user_role", ["SOLO", "DEPENDENT", "PARENT", "MAHRAM", "ADMIN"]),
      ...createEnum("connection_status", [
        "PENDING_MALE_PARENT",
        "PENDING_FEMALE_PARENT",
        "APPROVED",
        "REJECTED",
        "TERMINATED",
      ]),
      ...createEnum("account_status", ["ACTIVE", "SUSPENDED", "BANNED"]),
      ...createEnum("report_status", ["PENDING", "REVIEWED", "RESOLVED"]),
      ...createEnum("link_kind", ["WALI", "MAHRAM"]),

      // ── users ──
      `CREATE TABLE IF NOT EXISTS users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        firebase_uid text NOT NULL,
        email text NOT NULL,
        role user_role NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT users_firebase_uid_unique UNIQUE (firebase_uid),
        CONSTRAINT users_email_unique UNIQUE (email)
      );`,
      `DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'is_intro_completed')
           AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'readiness_completed') THEN
          ALTER TABLE users RENAME COLUMN is_intro_completed TO readiness_completed;
        END IF;
      END $$;`,
      addColumn("users", "password_hash text"),
      addColumn("users", "phone text"),
      addColumn("users", "account_status account_status NOT NULL DEFAULT 'ACTIVE'"),
      addColumn("users", "suspended_until timestamptz"),
      addColumn("users", "onboarding_completed boolean NOT NULL DEFAULT false"),
      addColumn("users", "requires_parental_vetting boolean NOT NULL DEFAULT false"),
      addColumn("users", "modesty_blur_enabled boolean NOT NULL DEFAULT true"),
      "ALTER TABLE users ALTER COLUMN modesty_blur_enabled SET DEFAULT true;",
      addColumn("users", "display_name text"),
      addColumn("users", "gender text"),
      addColumn("users", "age integer"),
      addColumn("users", "location text"),
      addColumn("users", "profession text"),
      addColumn("users", "prayer_frequency text"),
      addColumn("users", "dietary_habits text"),
      addColumn("users", "bio text"),
      addColumn("users", "height text"),
      addColumn("users", "marital_status text"),
      addColumn("users", "education text"),
      addColumn("users", "nationality text"),
      addColumn("users", "languages text[] NOT NULL DEFAULT ARRAY[]::text[]"),
      addColumn("users", "hidden_fields text[] NOT NULL DEFAULT ARRAY[]::text[]"),
      addColumn("users", "readiness_completed boolean NOT NULL DEFAULT false"),
      addColumn("users", "completed_modules text[] NOT NULL DEFAULT ARRAY[]::text[]"),
      addColumn("users", "last_seen_at timestamptz"),
      "ALTER TABLE users DROP COLUMN IF EXISTS photo_url;",
      // Legacy rows that already had a gender were onboarded by the old flow.
      "UPDATE users SET onboarding_completed = true WHERE onboarding_completed = false AND gender IS NOT NULL AND display_name IS NOT NULL;",
      "UPDATE users SET requires_parental_vetting = true WHERE role = 'DEPENDENT' AND requires_parental_vetting = false;",
      addConstraint("users", "chk_users_age", "CHECK (age IS NULL OR (age BETWEEN 18 AND 99)) NOT VALID"),
      addConstraint("users", "chk_users_gender", "CHECK (gender IS NULL OR gender IN ('male', 'female')) NOT VALID"),
      "CREATE INDEX IF NOT EXISTS idx_users_role ON users USING btree (role);",
      "CREATE INDEX IF NOT EXISTS idx_users_gender_role ON users USING btree (gender, role);",

      // ── profile_photos ──
      `CREATE TABLE IF NOT EXISTS profile_photos (
        user_id uuid PRIMARY KEY,
        mime_type text NOT NULL,
        full_data text NOT NULL,
        blur_data text NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );`,
      fk("profile_photos", "user_id", "cascade"),

      // ── parent_child_links ──
      `CREATE TABLE IF NOT EXISTS parent_child_links (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        parent_id uuid NOT NULL,
        child_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_parent_child UNIQUE (parent_id, child_id)
      );`,
      addColumn("parent_child_links", "kind link_kind NOT NULL DEFAULT 'WALI'"),
      fk("parent_child_links", "parent_id", "cascade"),
      fk("parent_child_links", "child_id", "cascade"),
      addConstraint("parent_child_links", "chk_links_not_self", "CHECK (parent_id <> child_id) NOT VALID"),
      "CREATE INDEX IF NOT EXISTS idx_links_child ON parent_child_links USING btree (child_id);",

      // ── link_invites ──
      `CREATE TABLE IF NOT EXISTS link_invites (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        child_id uuid NOT NULL,
        kind link_kind NOT NULL,
        code_hash text NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        used_by uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT link_invites_code_hash_unique UNIQUE (code_hash)
      );`,
      fk("link_invites", "child_id", "cascade"),
      fk("link_invites", "used_by", "set null"),
      "CREATE INDEX IF NOT EXISTS idx_invites_child ON link_invites USING btree (child_id);",

      // ── connections ──
      `CREATE TABLE IF NOT EXISTS connections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        sender_id uuid NOT NULL,
        receiver_id uuid NOT NULL,
        status connection_status NOT NULL DEFAULT 'PENDING_MALE_PARENT',
        mahram_id uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );`,
      addColumn("connections", "sender_guardian_approved_by uuid"),
      addColumn("connections", "sender_guardian_approved_at timestamptz"),
      addColumn("connections", "receiver_guardian_approved_by uuid"),
      addColumn("connections", "receiver_guardian_approved_at timestamptz"),
      addColumn("connections", "receiver_accepted_at timestamptz"),
      addColumn("connections", "sender_photo_consent boolean NOT NULL DEFAULT false"),
      addColumn("connections", "receiver_photo_consent boolean NOT NULL DEFAULT false"),
      addColumn("connections", "closed_by uuid"),
      addColumn("connections", "closed_reason text"),
      addColumn("connections", "version integer NOT NULL DEFAULT 0"),
      addColumn("connections", "last_activity_at timestamptz NOT NULL DEFAULT now()"),
      fk("connections", "sender_id", "cascade"),
      fk("connections", "receiver_id", "cascade"),
      fk("connections", "mahram_id", "set null"),
      fk("connections", "sender_guardian_approved_by", "set null"),
      fk("connections", "receiver_guardian_approved_by", "set null"),
      fk("connections", "closed_by", "set null"),
      addConstraint("connections", "chk_connections_not_self", "CHECK (sender_id <> receiver_id) NOT VALID"),
      // Collapse legacy duplicate pairs (either direction) so the unique index can be built.
      `WITH ranked AS (
        SELECT id, row_number() OVER (
          PARTITION BY LEAST(sender_id, receiver_id), GREATEST(sender_id, receiver_id)
          ORDER BY (status = 'APPROVED') DESC, created_at DESC
        ) AS rn
        FROM connections WHERE status <> 'TERMINATED'
      )
      UPDATE connections c
         SET status = 'TERMINATED', closed_reason = 'DUPLICATE_PAIR_MIGRATION', updated_at = now()
        FROM ranked r
       WHERE c.id = r.id AND r.rn > 1;`,
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_connections_active_pair
         ON connections USING btree (LEAST(sender_id, receiver_id), GREATEST(sender_id, receiver_id))
         WHERE status <> 'TERMINATED';`,
      "CREATE INDEX IF NOT EXISTS idx_connections_sender_status ON connections USING btree (sender_id, status);",
      "CREATE INDEX IF NOT EXISTS idx_connections_receiver_status ON connections USING btree (receiver_id, status);",
      "CREATE INDEX IF NOT EXISTS idx_connections_mahram ON connections USING btree (mahram_id);",
      "CREATE INDEX IF NOT EXISTS idx_connections_status_activity ON connections USING btree (status, last_activity_at);",

      // ── messages ──
      `CREATE TABLE IF NOT EXISTS messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        connection_id uuid NOT NULL,
        sender_id uuid NOT NULL,
        text text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );`,
      addConstraint(
        "messages",
        "messages_connection_id_connections_id_fk",
        "FOREIGN KEY (connection_id) REFERENCES public.connections(id) ON DELETE cascade ON UPDATE no action",
      ),
      fk("messages", "sender_id", "cascade"),
      addConstraint("messages", "chk_messages_length", "CHECK (char_length(text) BETWEEN 1 AND 2000) NOT VALID"),
      "CREATE INDEX IF NOT EXISTS idx_messages_connection_created ON messages USING btree (connection_id, created_at);",

      // ── audit_logs ──
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_id uuid,
        target_id uuid,
        action text NOT NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );`,
      fk("audit_logs", "actor_id", "no action"),
      fk("audit_logs", "target_id", "no action"),
      "CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs USING btree (created_at);",
      "CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs USING btree (actor_id);",
      "CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs USING btree (target_id);",
      "CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs USING btree (action);",
      `CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'insufficient_privilege';
      END $$;`,
      "DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;",
      "CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();",

      // ── reports ──
      `CREATE TABLE IF NOT EXISTS reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reporter_id uuid NOT NULL,
        reported_id uuid NOT NULL,
        reason text NOT NULL,
        status report_status NOT NULL DEFAULT 'PENDING',
        resolved_by uuid,
        resolution_note text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );`,
      fk("reports", "reporter_id", "cascade"),
      fk("reports", "reported_id", "cascade"),
      fk("reports", "resolved_by", "set null"),
      addConstraint("reports", "chk_reports_not_self", "CHECK (reporter_id <> reported_id)"),
      "CREATE INDEX IF NOT EXISTS idx_reports_status ON reports USING btree (status, created_at);",
      "CREATE INDEX IF NOT EXISTS idx_reports_reported ON reports USING btree (reported_id);",

      // ── rate_limits ──
      `CREATE TABLE IF NOT EXISTS rate_limits (
        key text PRIMARY KEY,
        window_start timestamptz NOT NULL,
        count integer NOT NULL
      );`,

      // ── Approval invariants enforced inside the database ──
      // Serialises approvals per user with advisory locks so concurrent requests
      // cannot push either party past the active-chat cap.
      `CREATE OR REPLACE FUNCTION enforce_connection_approval_rules() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        sender_active integer;
        receiver_active integer;
      BEGIN
        IF NEW.status = 'APPROVED' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'APPROVED') THEN
          IF NEW.mahram_id IS NULL THEN
            RAISE EXCEPTION 'MAHRAM_REQUIRED: a mahram must be assigned before a connection is approved'
              USING ERRCODE = 'check_violation';
          END IF;
          IF NEW.mahram_id = NEW.sender_id OR NEW.mahram_id = NEW.receiver_id THEN
            RAISE EXCEPTION 'MAHRAM_INVALID: a party cannot chaperone their own connection'
              USING ERRCODE = 'check_violation';
          END IF;

          PERFORM pg_advisory_xact_lock(hashtextextended(LEAST(NEW.sender_id, NEW.receiver_id)::text, 7));
          PERFORM pg_advisory_xact_lock(hashtextextended(GREATEST(NEW.sender_id, NEW.receiver_id)::text, 7));

          SELECT count(*) INTO sender_active FROM connections
           WHERE status = 'APPROVED' AND id <> NEW.id
             AND (sender_id = NEW.sender_id OR receiver_id = NEW.sender_id);
          SELECT count(*) INTO receiver_active FROM connections
           WHERE status = 'APPROVED' AND id <> NEW.id
             AND (sender_id = NEW.receiver_id OR receiver_id = NEW.receiver_id);

          IF sender_active >= 3 OR receiver_active >= 3 THEN
            RAISE EXCEPTION 'ACTIVE_CHAT_LIMIT: sender=% receiver=%', sender_active, receiver_active
              USING ERRCODE = 'check_violation';
          END IF;

          NEW.last_activity_at := now();
        END IF;
        RETURN NEW;
      END $$;`,
      "DROP TRIGGER IF EXISTS trg_connections_approval_rules ON connections;",
      "CREATE TRIGGER trg_connections_approval_rules BEFORE INSERT OR UPDATE OF status ON connections FOR EACH ROW EXECUTE FUNCTION enforce_connection_approval_rules();",
    ],
  },
  {
    id: "0002_usernames",
    statements: [
      addColumn("users", "username text"),
      "UPDATE users SET username = lower(username) WHERE username IS NOT NULL AND username <> lower(username);",
      addConstraint("users", "users_username_unique", "UNIQUE (username)"),
    ],
  },
  {
    id: "0003_chat_channels",
    statements: [
      addColumn("messages", "channel text NOT NULL DEFAULT 'FAMILY'"),
      "CREATE INDEX IF NOT EXISTS idx_messages_connection_channel_created ON messages (connection_id, channel, created_at);",
    ],
  },
  {
    id: "0004_profile_reactions",
    statements: [
      ...createEnum("reaction_kind", ["SAVED", "PASSED"]),
      `CREATE TABLE IF NOT EXISTS profile_reactions (
        user_id uuid NOT NULL,
        target_id uuid NOT NULL,
        kind reaction_kind NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT profile_reactions_pk PRIMARY KEY (user_id, target_id)
      );`,
      fk("profile_reactions", "user_id", "cascade"),
      fk("profile_reactions", "target_id", "cascade"),
      addConstraint("profile_reactions", "chk_reactions_not_self", "CHECK (user_id <> target_id)"),
      "CREATE INDEX IF NOT EXISTS idx_reactions_user_kind ON profile_reactions USING btree (user_id, kind);",
    ],
  },
  {
    id: "0005_chat_reads_and_saved_notes",
    statements: [
      `CREATE TABLE IF NOT EXISTS chat_reads (
        connection_id uuid NOT NULL,
        user_id uuid NOT NULL,
        channel text NOT NULL,
        last_read_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chat_reads_pk PRIMARY KEY (connection_id, user_id, channel)
      );`,
      addConstraint(
        "chat_reads",
        "chat_reads_connection_id_connections_id_fk",
        "FOREIGN KEY (connection_id) REFERENCES public.connections(id) ON DELETE cascade ON UPDATE no action",
      ),
      fk("chat_reads", "user_id", "cascade"),
      addConstraint("chat_reads", "chk_chat_reads_channel", "CHECK (channel IN ('FAMILY', 'DIRECT'))"),
      // Existing chats start as read, so nobody opens the app to a backlog of "unread" history.
      `INSERT INTO chat_reads (connection_id, user_id, channel)
       SELECT c.id, p.user_id, ch.channel
         FROM connections c
         CROSS JOIN LATERAL (VALUES (c.sender_id), (c.receiver_id), (c.mahram_id)) AS p(user_id)
         CROSS JOIN (VALUES ('FAMILY'), ('DIRECT')) AS ch(channel)
        WHERE p.user_id IS NOT NULL
          AND (ch.channel = 'FAMILY' OR p.user_id IS DISTINCT FROM c.mahram_id)
       ON CONFLICT DO NOTHING;`,
      addColumn("profile_reactions", "note text"),
      addConstraint("profile_reactions", "chk_reactions_note_length", "CHECK (note IS NULL OR char_length(note) <= 500)"),
    ],
  },
  {
    // Additive only: new columns have safe defaults and nothing existing is rewritten
    // except a backfill that marks Google accounts (verified by Google) as email-verified.
    id: "0006_account_security_and_safety",
    statements: [
      // ── Session revocation, verification, consent, deletion ──
      addColumn("users", "session_version integer NOT NULL DEFAULT 0"),
      addColumn("users", "email_verified_at timestamptz"),
      addColumn("users", "terms_version text"),
      addColumn("users", "terms_accepted_at timestamptz"),
      addColumn("users", "deleted_at timestamptz"),
      `UPDATE users SET email_verified_at = created_at
        WHERE email_verified_at IS NULL AND firebase_uid NOT LIKE 'local:%' AND firebase_uid NOT LIKE 'deleted:%';`,

      // ── Single-use, hashed, expiring tokens (email verification, password reset) ──
      `CREATE TABLE IF NOT EXISTS auth_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        purpose text NOT NULL,
        token_hash text NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );`,
      fk("auth_tokens", "user_id", "cascade"),
      addConstraint("auth_tokens", "auth_tokens_token_hash_unique", "UNIQUE (token_hash)"),
      addConstraint("auth_tokens", "chk_auth_tokens_purpose", "CHECK (purpose IN ('VERIFY_EMAIL', 'RESET_PASSWORD'))"),
      "CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose ON auth_tokens USING btree (user_id, purpose);",

      // ── Blocking (private; hides both members from each other everywhere) ──
      `CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_id uuid NOT NULL,
        blocked_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT user_blocks_pk PRIMARY KEY (blocker_id, blocked_id)
      );`,
      fk("user_blocks", "blocker_id", "cascade"),
      fk("user_blocks", "blocked_id", "cascade"),
      addConstraint("user_blocks", "chk_user_blocks_not_self", "CHECK (blocker_id <> blocked_id)"),
      "CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks USING btree (blocked_id);",

      // ── Pending-request cap enforced atomically (was a read-then-insert check) ──
      `CREATE OR REPLACE FUNCTION enforce_pending_request_limit() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        pending integer;
      BEGIN
        IF NEW.status IN ('PENDING_MALE_PARENT', 'PENDING_FEMALE_PARENT') THEN
          PERFORM pg_advisory_xact_lock(hashtextextended(NEW.sender_id::text, 11));
          SELECT count(*) INTO pending FROM connections
           WHERE sender_id = NEW.sender_id AND id <> NEW.id
             AND status IN ('PENDING_MALE_PARENT', 'PENDING_FEMALE_PARENT');
          IF pending >= 5 THEN
            RAISE EXCEPTION 'PENDING_LIMIT: sender has % pending requests', pending
              USING ERRCODE = 'check_violation';
          END IF;
        END IF;
        RETURN NEW;
      END $$;`,
      "DROP TRIGGER IF EXISTS trg_connections_pending_limit ON connections;",
      "CREATE TRIGGER trg_connections_pending_limit BEFORE INSERT ON connections FOR EACH ROW EXECUTE FUNCTION enforce_pending_request_limit();",
    ],
  },
  {
    // Additive: existing reports become category OTHER / severity MEDIUM.
    id: "0007_safety_centre",
    statements: [
      // ── Richer reports: what kind of concern, how serious, which message ──
      addColumn("reports", "category text NOT NULL DEFAULT 'OTHER'"),
      addColumn("reports", "severity text NOT NULL DEFAULT 'MEDIUM'"),
      addColumn("reports", "message_id uuid"),
      // Evidence kept with the report, so it survives the sender deleting their account.
      addColumn("reports", "message_excerpt text"),
      addColumn("reports", "action_taken text"),
      addColumn("reports", "reviewed_at timestamptz"),
      addConstraint(
        "reports",
        "chk_reports_category",
        "CHECK (category IN ('HARASSMENT', 'INAPPROPRIATE_CONTENT', 'IMPERSONATION', 'SCAM', 'SPAM', 'MISREPRESENTATION', 'UNDERAGE', 'SAFETY_THREAT', 'OTHER'))",
      ),
      addConstraint("reports", "chk_reports_severity", "CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'))"),
      addConstraint(
        "reports",
        "reports_message_id_messages_id_fk",
        "FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE set null ON UPDATE no action",
      ),
      addConstraint("reports", "chk_reports_excerpt_length", "CHECK (message_excerpt IS NULL OR char_length(message_excerpt) <= 2000)"),
      "CREATE INDEX IF NOT EXISTS idx_reports_reporter ON reports USING btree (reporter_id, created_at);",

      // ── Appeals and help requests, answered by the safety team ──
      `CREATE TABLE IF NOT EXISTS safety_cases (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        kind text NOT NULL,
        subject text NOT NULL,
        message text NOT NULL,
        status text NOT NULL DEFAULT 'OPEN',
        outcome text,
        response text,
        handled_by uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        resolved_at timestamptz
      );`,
      fk("safety_cases", "user_id", "cascade"),
      fk("safety_cases", "handled_by", "set null"),
      addConstraint("safety_cases", "chk_safety_cases_kind", "CHECK (kind IN ('APPEAL', 'HELP'))"),
      addConstraint(
        "safety_cases",
        "chk_safety_cases_subject",
        "CHECK (subject IN ('ACCOUNT_SUSPENDED', 'ACCOUNT_BANNED', 'PHOTO_REMOVED', 'ROLE_CHANGED', 'SAFETY_CONCERN', 'ACCOUNT_HELP', 'TECHNICAL', 'OTHER'))",
      ),
      addConstraint("safety_cases", "chk_safety_cases_status", "CHECK (status IN ('OPEN', 'RESOLVED'))"),
      addConstraint("safety_cases", "chk_safety_cases_outcome", "CHECK (outcome IS NULL OR outcome IN ('UPHELD', 'OVERTURNED', 'ANSWERED'))"),
      addConstraint("safety_cases", "chk_safety_cases_lengths", "CHECK (char_length(message) BETWEEN 10 AND 2000 AND (response IS NULL OR char_length(response) <= 2000))"),
      "CREATE INDEX IF NOT EXISTS idx_safety_cases_status ON safety_cases USING btree (status, created_at);",
      "CREATE INDEX IF NOT EXISTS idx_safety_cases_user ON safety_cases USING btree (user_id, created_at);",
      // At most one open appeal per member at a time.
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_safety_cases_open_appeal ON safety_cases (user_id) WHERE kind = 'APPEAL' AND status = 'OPEN';",
    ],
  },
  {
    id: "0008_notifications",
    statements: [
      // ── In-app notifications (and the record of which ones were also emailed) ──
      `CREATE TABLE IF NOT EXISTS notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        kind text NOT NULL,
        title text NOT NULL,
        body text NOT NULL,
        link text NOT NULL,
        connection_id uuid,
        emailed_at timestamptz,
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );`,
      fk("notifications", "user_id", "cascade"),
      addConstraint(
        "notifications",
        "notifications_connection_id_connections_id_fk",
        "FOREIGN KEY (connection_id) REFERENCES public.connections(id) ON DELETE cascade ON UPDATE no action",
      ),
      addConstraint(
        "notifications",
        "chk_notifications_kind",
        "CHECK (kind IN ('REQUEST_RECEIVED', 'WALI_APPROVAL_NEEDED', 'REQUEST_DECLINED', 'CHAT_OPENED', 'NEW_MESSAGE', 'CHAT_CLOSING_SOON', 'CHAT_CLOSED', 'SAFETY_CASE_REPLY'))",
      ),
      addConstraint("notifications", "chk_notifications_link", "CHECK (left(link, 1) = '/' AND char_length(link) <= 200)"),
      "CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications USING btree (user_id, created_at);",
      "CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications USING btree (user_id) WHERE read_at IS NULL;",

      // Members may turn email notifications off; in-app notifications always appear.
      addColumn("users", "notify_email boolean NOT NULL DEFAULT true"),
      // Set when the "chat closes soon" warning goes out; a newer last_activity_at re-arms it.
      addColumn("connections", "closing_warned_at timestamptz"),
    ],
  },
];

/**
 * Applies pending migrations. Statements run one at a time (the Neon HTTP
 * driver has no interactive transactions); each is idempotent so a partially
 * applied migration can simply be re-run.
 */
export async function runMigrations<TSchema extends Record<string, unknown>>(
  db: PgDatabase<PgQueryResultHKT, TSchema>,
  log: (message: string) => void = () => {},
): Promise<string[]> {
  const database = db as unknown as AnyPgDatabase;
  await database.execute(
    sql.raw(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );`),
  );
  const applied = new Set(
    rowsOf(await database.execute(sql.raw("SELECT id FROM schema_migrations"))).map((r) => String(r.id)),
  );

  const newlyApplied: string[] = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    log(`Applying ${migration.id} (${migration.statements.length} statements)`);
    for (const statement of migration.statements) {
      await database.execute(sql.raw(statement));
    }
    await database.execute(sql`INSERT INTO schema_migrations (id) VALUES (${migration.id}) ON CONFLICT DO NOTHING`);
    newlyApplied.push(migration.id);
  }
  return newlyApplied;
}

export async function pendingMigrations<TSchema extends Record<string, unknown>>(
  db: PgDatabase<PgQueryResultHKT, TSchema>,
): Promise<string[]> {
  const database = db as unknown as AnyPgDatabase;
  try {
    const applied = new Set(
      rowsOf(await database.execute(sql.raw("SELECT id FROM schema_migrations"))).map((r) => String(r.id)),
    );
    return MIGRATIONS.map((m) => m.id).filter((id) => !applied.has(id));
  } catch {
    return MIGRATIONS.map((m) => m.id);
  }
}
