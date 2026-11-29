import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { assertSafeVitestDatabaseUrl, getDevDatabasePath } from "../src/lib/db/guard";

const require = createRequire(import.meta.url);

function sha256FileSync(filePath: string): string {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex");
}

function removeFileWithSidecars(basePath: string): void {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const candidate = `${basePath}${suffix}`;
    if (existsSync(candidate)) {
      try {
        rmSync(candidate, { force: true });
      } catch {
        // Ignore transient Windows lock races during teardown; swept at next setup()
      }
    }
  }
}

function sweepStaleVitestDatabases(testsDir: string): void {
  if (!existsSync(testsDir)) return;
  for (const entry of readdirSync(testsDir)) {
    if (
      entry.startsWith(".vitest-test-") ||
      entry === ".vitest-baseline.json"
    ) {
      try {
        rmSync(path.join(testsDir, entry), { force: true });
      } catch {
        // Best-effort cleanup of stale artifacts from interrupted runs
      }
    }
  }
}

let activeIsolatedDbPath: string | null = null;
let baselinePathGlobal: string | null = null;
let signalHandlersRegistered = false;

function emergencyCleanup(): void {
  if (activeIsolatedDbPath) {
    removeFileWithSidecars(activeIsolatedDbPath);
  }
  if (baselinePathGlobal && existsSync(baselinePathGlobal)) {
    try {
      rmSync(baselinePathGlobal, { force: true });
    } catch {}
  }
}

export async function setup(): Promise<void> {
  const repoRoot = process.cwd();
  const testsDir = path.resolve(repoRoot, "tests");
  mkdirSync(testsDir, { recursive: true });

  // Clean up any leftover ephemeral DB files from previously interrupted runs
  sweepStaleVitestDatabases(testsDir);

  const devDbPath = getDevDatabasePath(repoRoot);
  const devDbSha256 = existsSync(devDbPath) ? sha256FileSync(devDbPath) : null;

  const runToken = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const isolatedDbPath = path.resolve(testsDir, `.vitest-test-${runToken}.db`);
  const isolatedDbUrl = `file:${isolatedDbPath.replace(/\\/g, "/")}`;
  const baselinePath = path.resolve(testsDir, ".vitest-baseline.json");

  activeIsolatedDbPath = isolatedDbPath;
  baselinePathGlobal = baselinePath;

  if (existsSync(devDbPath)) {
    // Byte-level copy without opening prisma/dev.db via Prisma or SQLite write mode
    copyFileSync(devDbPath, isolatedDbPath);
  } else {
    // Initialize schema on a blank ephemeral SQLite database for CI / fresh checkouts
    const prismaCli = require.resolve("prisma/build/index.js");
    execFileSync(
      process.execPath,
      [prismaCli, "db", "push", "--skip-generate"],
      {
        stdio: "pipe",
        env: {
          ...process.env,
          DATABASE_URL: isolatedDbUrl,
        },
      },
    );
  }

  writeFileSync(
    baselinePath,
    JSON.stringify(
      {
        devDbPath,
        devDbSha256,
        isolatedDbPath,
        isolatedDbUrl,
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );

  process.env.VITEST_ISOLATED_DB = "1";
  process.env.VITEST_ISOLATED_DB_URL = isolatedDbUrl;
  process.env.VITEST_ISOLATED_DB_PATH = isolatedDbPath;
  process.env.DATABASE_URL = isolatedDbUrl;

  assertSafeVitestDatabaseUrl(process.env.DATABASE_URL, repoRoot);

  if (!signalHandlersRegistered) {
    signalHandlersRegistered = true;
    process.once("SIGINT", () => {
      emergencyCleanup();
      process.exit(130);
    });
    process.once("SIGTERM", () => {
      emergencyCleanup();
      process.exit(143);
    });
  }
}

export async function teardown(): Promise<void> {
  const testsDir = path.resolve(process.cwd(), "tests");
  const baselinePath = baselinePathGlobal || path.resolve(testsDir, ".vitest-baseline.json");

  let integrityError: Error | null = null;
  if (existsSync(baselinePath)) {
    try {
      const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as {
        devDbPath: string;
        devDbSha256: string | null;
        isolatedDbPath: string;
      };
      if (baseline.devDbSha256 && existsSync(baseline.devDbPath)) {
        const currentSha = sha256FileSync(baseline.devDbPath);
        if (currentSha !== baseline.devDbSha256) {
          integrityError = new Error(
            `CRITICAL VITEST ISOLATION BREACH: prisma/dev.db SHA-256 changed during Vitest run! Expected ${baseline.devDbSha256}, got ${currentSha}.`,
          );
        }
      }
      if (baseline.isolatedDbPath) {
        removeFileWithSidecars(baseline.isolatedDbPath);
      }
    } finally {
      try {
        rmSync(baselinePath, { force: true });
      } catch {}
    }
  }

  if (activeIsolatedDbPath) {
    removeFileWithSidecars(activeIsolatedDbPath);
  }
  sweepStaleVitestDatabases(testsDir);

  if (integrityError) {
    throw integrityError;
  }
}
