import { apiHandler } from "@/lib/api/handler";
import { prisma } from "@/lib/db/client";
import { getExportPreflightStatus } from "@/lib/edit/preflight";

/** Liveness + readiness. Public (no auth). Pings the DB and checks FFmpeg export readiness. */
export const GET = apiHandler(async () => {
  let db: "ok" | "error" = "error";
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = "ok";
  } catch {
    db = "error";
  }
  const exportCapabilities = getExportPreflightStatus();
  return {
    status: "ok",
    service: "ai-filmmaking-studio",
    phase: "4",
    db,
    exportCapabilities,
    time: new Date().toISOString(),
  };
});
