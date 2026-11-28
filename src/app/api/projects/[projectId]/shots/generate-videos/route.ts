import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { enqueueShotGenerationJob, runShotGenerationJobs } from "@/lib/production/job-status";
import { assessMediaGenerationCost } from "@/lib/production/paid-gate";
import { conflict } from "@/lib/errors";

/**
 * POST /api/projects/[projectId]/shots/generate-videos
 * Enqueues a VIDEO_GENERATION job per target shot with active-job deduplication,
 * bounded transient retry handling, and explicit paid-credit confirmation checks.
 */
export const POST = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const body = (await _req.json().catch(() => ({}))) as {
    force?: boolean;
    shotId?: string;
    useLocalMotion?: boolean;
    confirmPaidGeneration?: boolean;
    useMock?: boolean;
  };
  const force = body.force ?? false;
  const singleShotId = body.shotId;
  const useLocalMotion = body.useLocalMotion ?? true;

  const shots = await prisma.shot.findMany({
    where: {
      projectId: projectId as string,
      ...(singleShotId ? { id: singleShotId } : {}),
    },
    include: {
      mediaVersions: { where: { kind: "VIDEO_CLIP" }, take: 1 },
    },
    orderBy: [{ scene: { sceneNumber: "asc" } }, { shotNumber: "asc" }],
  });

  let targetShots = singleShotId
    ? shots
    : force
    ? shots.filter((s) => s.videoPrompt || s.imagePrompt)
    : shots.filter((s) => s.mediaVersions.length === 0 && (s.videoPrompt || s.imagePrompt));

  if (!singleShotId && targetShots.length === 0) {
    targetShots = shots.filter((s) => s.videoPrompt || s.imagePrompt);
  }

  if (targetShots.length === 0) {
    return { queued: 0, reused: 0, message: "No shots found to generate" };
  }

  const costEstimate = await assessMediaGenerationCost({
    ownerId,
    kind: "VIDEO_GENERATION",
    count: targetShots.length,
    useMock: body.useMock,
  });

  if (costEstimate.requiresConfirmation && !body.confirmPaidGeneration) {
    throw conflict(
      `PAID_CONFIRMATION_REQUIRED: ${costEstimate.providerLabel} (${costEstimate.modelId}) for ${costEstimate.count} video clip(s) consumes paid credits (${costEstimate.estimatedCostNote}).`,
      { paidConfirmationRequired: true, costEstimate },
    );
  }

  const results = [];
  for (const shot of targetShots) {
    results.push(
      await enqueueShotGenerationJob({
        projectId: projectId as string,
        shotId: shot.id,
        jobType: "VIDEO_GENERATION",
        requestPayload: { projectId: projectId as string, shotId: shot.id, useLocalMotion },
        force: Boolean(singleShotId && force),
      }),
    );
  }

  await prisma.project.update({
    where: { id: projectId as string },
    data: { currentStage: "GENERATION" },
  });

  const freshJobIds = results.filter((r) => !r.reused).map((r) => r.job.id);
  const reusedCount = results.filter((r) => r.reused).length;

  if (freshJobIds.length > 0 && !body.useMock) {
    setImmediate(() => {
      void runShotGenerationJobs({ jobIds: freshJobIds, jobType: "VIDEO_GENERATION" });
    });
  }

  return {
    queued: results.length,
    newlyEnqueued: freshJobIds.length,
    reused: reusedCount,
    jobIds: results.map((r) => r.job.id),
    costEstimate,
  };
});
