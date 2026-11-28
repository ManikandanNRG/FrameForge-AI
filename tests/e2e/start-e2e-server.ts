import "dotenv/config";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);

function sha256FileSync(filePath: string): string {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex");
}

const rootDir = process.cwd();
const devDbPath = path.resolve(rootDir, "prisma/dev.db");
const e2eDir = path.resolve(rootDir, "tests/e2e");
const e2eDbPath = path.resolve(e2eDir, ".e2e-test.db");
const baselinePath = path.resolve(e2eDir, ".e2e-baseline.json");
const e2eMediaRoot = process.env.LOCAL_MEDIA_ROOT || path.resolve(e2eDir, ".e2e-media");

if (!existsSync(devDbPath)) {
  throw new Error(`Expected source database at ${devDbPath}`);
}

for (const suffix of ["", "-wal", "-shm", "-journal"]) {
  const candidate = `${e2eDbPath}${suffix}`;
  if (existsSync(candidate)) rmSync(candidate, { force: true });
}

copyFileSync(devDbPath, e2eDbPath);
mkdirSync(e2eMediaRoot, { recursive: true });

const devDbSha256 = sha256FileSync(devDbPath);
writeFileSync(
  baselinePath,
  JSON.stringify(
    {
      devDbPath,
      devDbSha256,
      e2eDbPath,
      e2eMediaRoot,
      createdAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);

const e2eDbUrl = `file:${e2eDbPath.replace(/\\/g, "/")}`;

// Redirect MediaRoot entries inside the isolated .e2e-test.db ONLY to tests/e2e/.e2e-media
async function redirectE2EMediaRoots() {
  const prisma = new PrismaClient({ datasources: { db: { url: e2eDbUrl } } });
  try {
    await prisma.mediaRoot.updateMany({ data: { path: e2eMediaRoot } });
  } finally {
    await prisma.$disconnect();
  }
}

void redirectE2EMediaRoots().then(() => {
  const nextBin = require.resolve("next/dist/bin/next");
  console.log("[e2e-server] starting next start on 127.0.0.1:" + (process.env.PORT || "3102"));

  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", process.env.PORT || "3102"], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: e2eDbUrl,
      E2E_MOCK_PROVIDERS: "1",
      LOCAL_MEDIA_ROOT: e2eMediaRoot,
    },
  });

  const shutdown = (signal: NodeJS.Signals) => {
    if (!child.killed) child.kill(signal);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
});
