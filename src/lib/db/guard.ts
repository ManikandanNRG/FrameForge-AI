import path from "node:path";

/**
 * Resolves filesystem path candidates for a SQLite `file:` Prisma DATABASE_URL,
 * evaluating both `prisma/`-relative (Prisma schema/runtime convention) and
 * CWD-relative forms so no spelling of `prisma/dev.db` can slip past.
 */
export function resolveDatabaseFileCandidates(
  databaseUrl: string | undefined,
  repoRoot: string = process.cwd(),
): string[] {
  if (!databaseUrl) return [];
  const trimmed = databaseUrl.trim();
  if (!trimmed.toLowerCase().startsWith("file:")) return [];

  let withoutScheme = trimmed.slice(5).split("?")[0].split("#")[0];
  try {
    withoutScheme = decodeURIComponent(withoutScheme);
  } catch {
    // Keep raw string if malformed URI escape sequences are present
  }

  // Handle `file:///D:/...`, `file://D:/...`, `file:/D:/...`, and `file://localhost/...` cleanly
  withoutScheme = withoutScheme.replace(/^\/\/localhost\//i, "/");
  if (/^\/+[A-Za-z]:[/\\]/.test(withoutScheme)) {
    withoutScheme = withoutScheme.replace(/^\/+/, "");
  }

  if (!withoutScheme || withoutScheme === ":memory:") return [];

  if (path.isAbsolute(withoutScheme)) {
    return [path.resolve(withoutScheme)];
  }

  return [
    path.resolve(repoRoot, "prisma", withoutScheme),
    path.resolve(repoRoot, withoutScheme),
  ];
}

function normalizePathForCompare(target: string): string {
  const resolved = path.resolve(target);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function getDevDatabasePath(repoRoot: string = process.cwd()): string {
  return path.resolve(repoRoot, "prisma", "dev.db");
}

/**
 * Returns true if `databaseUrl` resolves to `prisma/dev.db` (or its SQLite WAL/SHM/journal sidecars).
 */
export function isDevDatabaseUrl(
  databaseUrl: string | undefined,
  repoRoot: string = process.cwd(),
): boolean {
  const devPath = normalizePathForCompare(getDevDatabasePath(repoRoot));
  const candidates = resolveDatabaseFileCandidates(databaseUrl, repoRoot);
  return candidates.some((candidate) => {
    const norm = normalizePathForCompare(candidate);
    return (
      norm === devPath ||
      norm === `${devPath}-wal` ||
      norm === `${devPath}-shm` ||
      norm === `${devPath}-journal`
    );
  });
}

/**
 * Hard safety guard for Vitest test execution. Aborts immediately if `DATABASE_URL`
 * is missing, non-isolated, or resolves to `prisma/dev.db`.
 */
export function assertSafeVitestDatabaseUrl(
  databaseUrl: string | undefined = process.env.DATABASE_URL,
  repoRoot: string = process.cwd(),
): string {
  if (!databaseUrl || !databaseUrl.trim()) {
    throw new Error(
      "VITEST DB ISOLATION ABORT: DATABASE_URL is unset inside Vitest. Refusing to initialize PrismaClient.",
    );
  }
  if (isDevDatabaseUrl(databaseUrl, repoRoot)) {
    throw new Error(
      `VITEST DB ISOLATION ABORT: Refusing to connect Vitest to development database (${getDevDatabasePath(repoRoot)}). Configured DATABASE_URL="${databaseUrl}".`,
    );
  }
  if (process.env.VITEST_ISOLATED_DB !== "1") {
    throw new Error(
      "VITEST DB ISOLATION ABORT: VITEST_ISOLATED_DB flag is missing. Ensure Vitest runs with tests/vitest-global-setup.ts configured.",
    );
  }
  return databaseUrl;
}
