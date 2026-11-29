import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import {
  archiveEpisodeAnalyticsTx,
  EPISODE_ANALYTICS_ARTIFACT_TYPE,
  getOwnerWorkflowAnalyticsComparison,
  getProjectDimensionSnapshot,
  getSeriesAnalyticsComparison,
  loadEpisodeAnalytics,
  saveEpisodeAnalyticsTx,
  SaveEpisodeAnalyticsInputSchema,
} from "@/lib/analytics/service";

const deleteSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
});

/**
 * GET /api/projects/[projectId]/analytics
 * Returns EPISODE_ANALYTICS state, historical versions summary (when requested),
 * extracted creative dimensions, and optional series/owner comparison rollup.
 */
export const GET = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const includeHistory = req.nextUrl.searchParams.get("includeHistory") === "true";
  const includeComparison = req.nextUrl.searchParams.get("includeComparison") === "true";

  const [{ document, versionNumber, versionCount }, extractedDimensions, auditEvents] =
    await Promise.all([
      loadEpisodeAnalytics(project.id),
      getProjectDimensionSnapshot(project.id),
      prisma.auditEvent.findMany({
        where: {
          projectId: project.id,
          eventType: { startsWith: "PHASE7_ANALYTICS" },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

  let versionSummaries: Array<{
    versionNumber: number;
    changeSummary: string | null;
    createdAt: Date;
  }> = [];

  if (includeHistory) {
    const art = await prisma.storyArtifact.findFirst({
      where: { projectId: project.id, artifactType: EPISODE_ANALYTICS_ARTIFACT_TYPE },
      include: {
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 25,
          select: { versionNumber: true, changeSummary: true, createdAt: true },
        },
      },
    });
    versionSummaries = art?.versions ?? [];
  }

  let comparison = null;
  if (includeComparison) {
    if (project.seriesId) {
      comparison = await getSeriesAnalyticsComparison(project.seriesId);
    } else {
      const { module } = resolveProjectCreativeProfile(project);
      comparison = await getOwnerWorkflowAnalyticsComparison({
        ownerId,
        workflowModuleId: module.id,
      });
    }
  }

  return {
    document,
    versionNumber,
    versionCount,
    extractedDimensions,
    versionSummaries,
    comparison,
    recentAuditEvents: auditEvents,
  };
});

/**
 * POST /api/projects/[projectId]/analytics
 * Records or updates episode analytics (manual or single-episode import).
 * Rejects silent overwrites and duplicate snapshots with 409 unless explicitly confirmed.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const rawBody = await req.json().catch(() => ({}));
  const parsed = SaveEpisodeAnalyticsInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw badRequest("Invalid episode analytics payload", parsed.error.issues);
  }

  const result = await saveEpisodeAnalyticsTx({
    projectId: project.id,
    userId: ownerId,
    input: parsed.data,
  });

  return {
    ok: true,
    ...result,
  };
});

/**
 * DELETE /api/projects/[projectId]/analytics
 * Explicit soft-archive that clears the active metrics view while preserving
 * all prior ArtifactVersion snapshots and logging PHASE7_ANALYTICS_ARCHIVED.
 */
export const DELETE = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const rawBody = await req.json().catch(() => ({}));
  const parsed = deleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw badRequest("Invalid archive request", parsed.error.issues);
  }

  const result = await archiveEpisodeAnalyticsTx({
    projectId: project.id,
    userId: ownerId,
    reason: parsed.data.reason,
    expectedVersionNumber: parsed.data.expectedVersionNumber,
  });

  return {
    ok: true,
    archived: true,
    ...result,
  };
});
