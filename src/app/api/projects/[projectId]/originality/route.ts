import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import {
  evaluateEpisodeOriginality,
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

  const [{ report: savedReport, versionNumber }, targetWithData, auditEvents] = await Promise.all([
    loadSavedOriginalityReport(project.id),
    prisma.project.findUniqueOrThrow({
      where: { id: project.id },
      include: {
        scenes: {
          orderBy: { sceneNumber: "asc" },
          select: { sceneNumber: true, heading: true, actionSummary: true },
        },
        storyArtifacts: {
          where: {
            artifactType: { in: ["TRANSFORMATION_DESIGN", "LOGLINE", "YOUTUBE_THUMBNAIL"] },
          },
          include: {
            versions: {
              orderBy: { versionNumber: "desc" },
              take: 1,
              select: { contentJson: true, contentText: true },
            },
          },
        },
      },
    }),
    prisma.auditEvent.findMany({
      where: {
        projectId: project.id,
        eventType: { startsWith: "PHASE7_ORIGINALITY" },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const { module } = resolveProjectCreativeProfile(targetWithData);
  const comparisonScope: "SERIES" | "OWNER_WORKFLOW" = targetWithData.seriesId
    ? "SERIES"
    : "OWNER_WORKFLOW";

  const peerRows = await prisma.project.findMany({
    where: targetWithData.seriesId
      ? { seriesId: targetWithData.seriesId, id: { not: targetWithData.id } }
      : { ownerId: targetWithData.ownerId, id: { not: targetWithData.id } },
    orderBy: [{ episodeNumber: "asc" }, { updatedAt: "desc" }],
    take: targetWithData.seriesId ? 50 : 25,
    include: {
      scenes: {
        orderBy: { sceneNumber: "asc" },
        select: { sceneNumber: true, heading: true, actionSummary: true },
      },
      storyArtifacts: {
        where: {
          artifactType: { in: ["TRANSFORMATION_DESIGN", "LOGLINE", "YOUTUBE_THUMBNAIL"] },
        },
        include: {
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { contentJson: true, contentText: true },
          },
        },
      },
    },
  });

  const peers = peerRows
    .map((r) => ({ ...r, artifacts: r.storyArtifacts }))
    .filter((p) =>
      targetWithData.seriesId ? true : resolveProjectCreativeProfile(p).module.id === module.id,
    );

  const liveEvaluation = evaluateEpisodeOriginality({
    target: { ...targetWithData, artifacts: targetWithData.storyArtifacts },
    peers,
    comparisonScope,
  });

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
