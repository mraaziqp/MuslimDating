/**
 * API server for the browser journeys (npm run test:e2e). It wipes a dedicated PGlite
 * directory, seeds it with the sample community (without downloading photos) and
 * starts the API on API_PORT. It refuses to run when DATABASE_URL is set, so a
 * journey can never write to Neon or any other real database.
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

if (process.env.DATABASE_URL?.trim()) {
  console.error("[e2e] DATABASE_URL is set. The browser journeys only run against a throwaway local database.");
  process.exit(1);
}

const dir = path.resolve(".data/e2e-db");
rmSync(dir, { recursive: true, force: true });

const env = { ...process.env, PGLITE_DIR: dir, SEED_PHOTOS: "false", NODE_ENV: "development" };
execFileSync(process.execPath, ["--import", "tsx", "scripts/seed.ts"], { env, stdio: "inherit" });

Object.assign(process.env, { PGLITE_DIR: dir, NODE_ENV: "development" });
await import("../server/index.js");
