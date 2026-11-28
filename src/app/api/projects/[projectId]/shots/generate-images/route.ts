import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { enqueueShotGenerationJob, runShotGenerationJobs } from "@/lib/production/job-status";
import { assessMediaGenerationCost } from "@/lib/production/paid-gate";
import { conflict } from "@/lib/errors";

/**
 * POST /api/projects/[projectId]/shots/generate-images
 * Enqueues an IMAGE_GENERATION job per target shot with active-job deduplication
 * and bounded transient retry handling. Supports explicit paid confirmation when a funded
 * paid image provider (e.g., OpenAI DALL-E 3) is requested.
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
    preferredProvider?: "flux" | "openai";
    confirmPaidGeneration?: boolean;
    useMock?: boolean;
  };
  const force = body.force ?? false;
  const targetShotId = body.shotId;

  const shots = await prisma.shot.findMany({
    where: {
      projectId: projectId as string,
      ...(targetShotId ? { id: targetShotId } : {}),
    },
    include: {
      mediaVersions: { where: { kind: "STORYBOARD_STILL" }, take: 1 },
    },
    orderBy: [{ scene: { sceneNumber: "asc" } }, { shotNumber: "asc" }],
  });

  let shotsNeedingImages: typeof shots = [];

  if (targetShotId) {
    shotsNeedingImages = shots;
  } else {
    shotsNeedingImages = force
      ? shots.filter((s) => s.imagePrompt || s.actionDescription)
      : shots.filter((s) => s.mediaVersions.length === 0 && (s.imagePrompt || s.actionDescription));

    if (shotsNeedingImages.length === 0) {
      shotsNeedingImages = shots.filter((s) => s.imagePrompt || s.actionDescription);
    }
  }

  if (shotsNeedingImages.length === 0) {
    return { queued: 0, reused: 0, message: "No shots found to generate images" };
  }

  const costEstimate = await assessMediaGenerationCost({
    ownerId,
    kind: "IMAGE_GENERATION",
    count: shotsNeedingImages.length,
    preferredImageProvider: body.preferredProvider,
    useMock: body.useMock,
  });

  if (costEstimate.requiresConfirmation && !body.confirmPaidGeneration) {
    throw conflict(
      `PAID_CONFIRMATION_REQUIRED: ${costEstimate.providerLabel} (${costEstimate.modelId}) for ${costEstimate.count} image(s) consumes paid credits (${costEstimate.estimatedCostNote}).`,
      { paidConfirmationRequired: true, costEstimate },
    );
  }

  const results = [];
  for (const shot of shotsNeedingImages) {
    results.push(
      await enqueueShotGenerationJob({
        projectId: projectId as string,
        shotId: shot.id,
        jobType: "IMAGE_GENERATION",
        requestPayload: {
          projectId: projectId as string,
          shotId: shot.id,
          preferredProvider: body.preferredProvider,
        },
        force,
      }),
    );
  }

  const freshJobIds = results.filter((r) => !r.reused).map((r) => r.job.id);
  const reusedCount = results.filter((r) => r.reused).length;

  if (freshJobIds.length > 0 && !body.useMock) {
    setImmediate(() => {
      void runShotGenerationJobs({ jobIds: freshJobIds, jobType: "IMAGE_GENERATION" });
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
