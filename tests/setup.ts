import dotenv from "dotenv";
import { assertSafeVitestDatabaseUrl } from "../src/lib/db/guard";

// Capture the isolated DATABASE_URL injected by tests/vitest-global-setup.ts BEFORE dotenv loads .env.
const isolatedDatabaseUrl = process.env.DATABASE_URL;
const expectedIsolatedUrl = process.env.VITEST_ISOLATED_DB_URL;

// Populate non-DB env vars (e.g. SESSION_SECRET, AUTH_PASSCODE) without overriding existing env values.
dotenv.config({ override: false });

// Restore & verify isolated DATABASE_URL unconditionally so .env cannot redirect Prisma to prisma/dev.db.
if (expectedIsolatedUrl) {
  process.env.DATABASE_URL = expectedIsolatedUrl;
} else if (isolatedDatabaseUrl) {
  process.env.DATABASE_URL = isolatedDatabaseUrl;
}

const verifiedUrl = assertSafeVitestDatabaseUrl(process.env.DATABASE_URL);
if (expectedIsolatedUrl && verifiedUrl !== expectedIsolatedUrl) {
  throw new Error(
    `VITEST DB ISOLATION ABORT: DATABASE_URL (${verifiedUrl}) drifted from expected isolated URL (${expectedIsolatedUrl}).`,
  );
}
