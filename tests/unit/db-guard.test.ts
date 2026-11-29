import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertSafeVitestDatabaseUrl,
  getDevDatabasePath,
  isDevDatabaseUrl,
} from "@/lib/db/guard";

describe("Vitest database isolation safety guard", () => {
  const originalDbUrl = process.env.DATABASE_URL;
  const originalFlag = process.env.VITEST_ISOLATED_DB;

  afterEach(() => {
    process.env.DATABASE_URL = originalDbUrl;
    process.env.VITEST_ISOLATED_DB = originalFlag;
  });

  it("identifies all spellings of prisma/dev.db as development database URLs", () => {
    const repoRoot = process.cwd();
    const absDev = getDevDatabasePath(repoRoot).replace(/\\/g, "/");

    expect(isDevDatabaseUrl("file:./dev.db", repoRoot)).toBe(true);
    expect(isDevDatabaseUrl("file:dev.db", repoRoot)).toBe(true);
    expect(isDevDatabaseUrl("file:./prisma/dev.db", repoRoot)).toBe(true);
    expect(isDevDatabaseUrl(`file:${absDev}`, repoRoot)).toBe(true);
    expect(isDevDatabaseUrl(`file:///${absDev}`, repoRoot)).toBe(true);
    expect(isDevDatabaseUrl("file:./dev.db?connection_limit=1", repoRoot)).toBe(true);

    const isolatedPath = path.resolve(repoRoot, "tests", ".vitest-test-sample.db").replace(/\\/g, "/");
    expect(isDevDatabaseUrl(`file:${isolatedPath}`, repoRoot)).toBe(false);
  });

  it("aborts cleanly if DATABASE_URL points to prisma/dev.db, is unset, or lacks VITEST_ISOLATED_DB", () => {
    process.env.VITEST_ISOLATED_DB = "1";
    expect(() => assertSafeVitestDatabaseUrl("file:./dev.db")).toThrow(/VITEST DB ISOLATION ABORT/);
    expect(() => assertSafeVitestDatabaseUrl("")).toThrow(/VITEST DB ISOLATION ABORT/);

    process.env.VITEST_ISOLATED_DB = "0";
    expect(() => assertSafeVitestDatabaseUrl("file:D:/tmp/vitest-isolated.db")).toThrow(
      /VITEST DB ISOLATION ABORT/,
    );
  });

  it("runs active Vitest session against an isolated non-dev database URL", () => {
    expect(process.env.VITEST_ISOLATED_DB).toBe("1");
    expect(process.env.DATABASE_URL).toBeTruthy();
    expect(isDevDatabaseUrl(process.env.DATABASE_URL)).toBe(false);
  });
});
