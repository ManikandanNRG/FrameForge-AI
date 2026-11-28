import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

function sha256FileSync(filePath: string): string {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex");
}

export default async function globalTeardown() {
  const e2eDir = path.resolve(process.cwd(), "tests/e2e");
  const baselinePath = path.resolve(e2eDir, ".e2e-baseline.json");
  const e2eDbPath = path.resolve(e2eDir, ".e2e-test.db");
  const e2eMediaRoot = path.resolve(e2eDir, ".e2e-media");

  let baselineError: Error | null = null;
  if (existsSync(baselinePath)) {
    try {
      const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as {
        devDbPath: string;
        devDbSha256: string;
      };
      const currentSha = sha256FileSync(baseline.devDbPath);
      if (currentSha !== baseline.devDbSha256) {
        baselineError = new Error(
          `CRITICAL: prisma/dev.db SHA-256 changed during E2E! Expected ${baseline.devDbSha256}, got ${currentSha}`,
        );
      }
    } finally {
      rmSync(baselinePath, { force: true });
    }
  }

  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const candidate = `${e2eDbPath}${suffix}`;
    if (existsSync(candidate)) {
      try {
        rmSync(candidate, { force: true });
      } catch {
        // Ignore transient Windows handle release race
      }
    }
  }

  if (existsSync(e2eMediaRoot)) {
    try {
      rmSync(e2eMediaRoot, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows handle release race
    }
  }

  if (baselineError) throw baselineError;
}
