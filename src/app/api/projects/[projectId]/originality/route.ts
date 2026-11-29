import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  evaluateProjectOriginalityLive,
  loadSavedOriginalityReport,
  ORIGINALITY_REPORT_ARTIFACT_TYPE,
  runAndSaveOriginalityCheckTx,
} from "@/lib/story/originality-checker";

const runSchema = z.object({
  expectedVersionNumber: z.number().int().nonnegative().optional(),
});

/**
 * GET /api/projects/[projectId]/originality
 * Read-only retrieval of saved ORIGINALITY_REPORT plus a non-mutating live evaluation
 * so opening Story Studio, Overview, or Launch Kit never alters historical data.
 */
export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const [{ report: savedReport, versionNumber }, liveEvaluation, auditEvents] = await Promise.all([
    loadSavedOriginalityReport(project.id),
    evaluateProjectOriginalityLive(project.id),
    prisma.auditEvent.findMany({
      where: {
        projectId: project.id,
        eventType: { startsWith: "PHASE7_ORIGINALITY" },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  return {
    savedReport,
    versionNumber,
    liveEvaluation,
    artifactType: ORIGINALITY_REPORT_ARTIFACT_TYPE,
    recentAuditEvents: auditEvents,
  };
});

/**
 * POST /api/projects/[projectId]/originality
 * Runs deterministic cross-episode originality evaluation and persists an immutable
 * ArtifactVersion + AuditEvent cleanly.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const raw = await req.json().catch(() => ({}));
  const parsed = runSchema.safeParse(raw);
  if (!parsed.success) {
    throw badRequest("Invalid originality check request", parsed.error.issues);
  }

  const { report, versionNumber } = await runAndSaveOriginalityCheckTx({
    projectId: project.id,
    userId: ownerId,
    expectedVersionNumber: parsed.data.expectedVersionNumber,
  });

  return {
    ok: true,
    report,
    versionNumber,
  };
});
