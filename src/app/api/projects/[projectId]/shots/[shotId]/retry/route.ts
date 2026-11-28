import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { requestCancel } from "@/lib/jobs/queue";
import {
  ACTIVE_JOB_STATUSES,
  enqueueShotGenerationJob,
  extractShotIdFromPayload,
  runShotGenerationJobs,
} from "@/lib/production/job-status";

const bodySchema = z.object({
  action: z.enum(["retry", "cancel"]).default("retry"),
  kind: z.enum(["IMAGE", "VIDEO", "BOTH"]).default("BOTH"),
  useLocalMotion: z.boolean().optional().default(true),
});

export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, shotId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const shot = await prisma.shot.findFirst({
    where: { id: shotId as string, projectId: projectId as string },
  });
  if (!shot) throw notFound("Shot not found");

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw badRequest("Invalid retry/cancel request", parsed.error.issues);
  const { action, kind, useLocalMotion } = parsed.data;

  const jobTypes =
    kind === "IMAGE"
      ? (["IMAGE_GENERATION"] as const)
      : kind === "VIDEO"
      ? (["VIDEO_GENERATION"] as const)
      : (["IMAGE_GENERATION", "VIDEO_GENERATION"] as const);

  if (action === "cancel") {
    const jobs = await prisma.generationJob.findMany({
      where: {
        projectId: projectId as string,
        jobType: { in: [...jobTypes] },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const activeForShot = jobs.filter(
      (j) => ACTIVE_JOB_STATUSES.has(j.status) && extractShotIdFromPayload(j.requestPayload) === shot.id,
    );
    for (const j of activeForShot) {
      await requestCancel(j.id).catch(() => {});
    }
    return { ok: true, cancelledCount: activeForShot.length };
  }

  const createdImageJobIds: string[] = [];
  const createdVideoJobIds: string[] = [];

  if (kind === "IMAGE" || kind === "BOTH") {
    const res = await enqueueShotGenerationJob({
      projectId: projectId as string,
      shotId: shot.id,
      jobType: "IMAGE_GENERATION",
      requestPayload: { projectId: projectId as string, shotId: shot.id },
      force: true,
    });
    if (!res.reused) createdImageJobIds.push(res.job.id);
  }

  if (kind === "VIDEO" || kind === "BOTH") {
    const res = await enqueueShotGenerationJob({
      projectId: projectId as string,
      shotId: shot.id,
      jobType: "VIDEO_GENERATION",
      requestPayload: { projectId: projectId as string, shotId: shot.id, useLocalMotion },
      force: true,
    });
    if (!res.reused) createdVideoJobIds.push(res.job.id);
  }

  setImmediate(() => {
    void (async () => {
      if (createdImageJobIds.length > 0) {
        await runShotGenerationJobs({ jobIds: createdImageJobIds, jobType: "IMAGE_GENERATION" });
      }
      if (createdVideoJobIds.length > 0) {
        await runShotGenerationJobs({ jobIds: createdVideoJobIds, jobType: "VIDEO_GENERATION" });
      }
    })();
  });

  return {
    ok: true,
    imageJobIds: createdImageJobIds,
    videoJobIds: createdVideoJobIds,
  };
});
