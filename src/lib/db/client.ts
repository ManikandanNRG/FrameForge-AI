import { PrismaClient } from "@prisma/client";
import { assertSafeVitestDatabaseUrl, isDevDatabaseUrl } from "./guard";

/**
 * Single Prisma client reused across hot reloads in dev (Next dev recreates
 * modules; without this you exhaust DB connections). The worker imports the
 * same singleton.
 *
 * Inside Vitest (`process.env.VITEST`), enforces a hard isolation guard so
 * cached clients or `.env` overrides can never connect to `prisma/dev.db`.
 */
const globalForPrisma = globalThis as unknown as {
  __prisma?: PrismaClient;
  __prismaDatabaseUrl?: string;
};

function resolvePrismaClient(): PrismaClient {
  const isVitest = Boolean(process.env.VITEST);
  const safeVitestUrl = isVitest
    ? assertSafeVitestDatabaseUrl(process.env.DATABASE_URL)
    : undefined;

  const cached = globalForPrisma.__prisma as
    | (PrismaClient & { directorThread?: unknown; studioNote?: unknown })
    | undefined;
  const cachedUrl = globalForPrisma.__prismaDatabaseUrl;

  const cacheMatchesUrl =
    !isVitest ||
    (Boolean(cachedUrl) &&
      cachedUrl === safeVitestUrl &&
      !isDevDatabaseUrl(cachedUrl));

  if (cached && cached.directorThread && cached.studioNote && cacheMatchesUrl) {
    return cached;
  }

  if (cached) {
    void cached.$disconnect().catch(() => {});
  }

  if (isVitest && safeVitestUrl) {
    globalForPrisma.__prismaDatabaseUrl = safeVitestUrl;
    return new PrismaClient({
      datasources: { db: { url: safeVitestUrl } },
      log: ["warn", "error"],
    });
  }

  return new PrismaClient({ log: ["warn", "error"] });
}

export const prisma = resolvePrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__prisma = prisma;
}
