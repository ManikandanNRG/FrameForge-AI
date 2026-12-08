import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { enqueue } from "@/lib/jobs/queue";
import { runJobsInBackground } from "@/lib/jobs/run-inline";
import { getShotAudioData } from "@/lib/shots/audio-defaults";
import { deriveShotProductionStatus } from "@/lib/production/job-status";
import { getProjectProductionSummary } from "@/lib/production/external-tracker";
import { CLIP_PLAN_TRACE_ARTIFACT_TYPE, type ClipPlanShotTrace } from "@/lib/production/clip-compiler";

export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;
  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      series: {
        select: {
          id: true,
          title: true,
          slug: true,
          workflowModule: true,
          visualStyle: true,
          genre: true,
          storyLanguage: true,
          aspectRatio: true,
          defaultStudioEnvironment: true,
          creativeProfileJson: true,
        },
      },
    },
  });
  if (!project) throw notFound();
  if (project.ownerId !== ownerId) throw forbidden();

  const [scenes, jobs, traceArtifact, trackerData] = await Promise.all([
    prisma.scene.findMany({
      where: { projectId: projectId as string },
      include: {
        shots: {
          include: {
            mediaVersions: { orderBy: { versionNumber: "desc" } },
            assetRefs: {
              include: {
                asset: {
                  select: { id: true, name: true, assetType: true, canonicalMediaId: true },
                },
              },
            },
          },
          orderBy: { shotNumber: "asc" },
        },
      },
      orderBy: { sceneNumber: "asc" },
    }),
    prisma.generationJob.findMany({
      where: {
        projectId: projectId as string,
        jobType: { in: ["IMAGE_GENERATION", "VIDEO_GENERATION"] },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.storyArtifact.findFirst({
      where: { projectId: projectId as string, artifactType: CLIP_PLAN_TRACE_ARTIFACT_TYPE },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
    }),
    getProjectProductionSummary(project.id),
  ]);

  let clipTraces: ClipPlanShotTrace[] = [];
  if (traceArtifact?.versions[0]?.contentJson) {
    try {
      const parsed = JSON.parse(traceArtifact.versions[0].contentJson);
      if (Array.isArray(parsed)) clipTraces = parsed;
    } catch {}
  }

  const scenesWithAudio = scenes.map((sc) => ({
    ...sc,
    shots: sc.shots.map((sh) => {
      const audio = getShotAudioData(sh.negativeConstraints, sc.sceneNumber, sh.shotNumber, sh.actionDescription);
      const productionStatus = deriveShotProductionStatus({
        shotId: sh.id,
        mediaVersions: sh.mediaVersions,
        jobs,
      });
      const clipPlanTrace =
        clipTraces.find(
          (t) => t.sceneNumber === sc.sceneNumber && t.shotNumber === sh.shotNumber,
        ) ?? null;

      return {
        ...sh,
        voiceover: audio.voiceover,
        dialogue: audio.dialogue,
        audioPrompt: audio.audioPrompt,
        characterAnchor: audio.characterAnchor,
        characterTag: audio.characterTag,
        characterName: audio.characterName,
        productionStatus,
        externalTracking: trackerData.summary.shotViews[sh.id] ?? null,
        clipPlanTrace,
      };
    }),
  }));

  return {
    project: {
      id: project.id,
      title: project.title,
      sourceIdea: project.sourceIdea,
      episodeNumber: project.episodeNumber,
      seriesId: project.seriesId,
      series: project.series,
      workflowModule: project.workflowModule,
      creativeProfileJson: project.creativeProfileJson,
      dialogueMode: project.dialogueMode,
      aspectRatio: project.aspectRatio,
      storyLanguage: project.storyLanguage,
      visualStyle: project.visualStyle,
      genre: project.genre,
      tone: project.tone,
      targetRuntime: project.targetRuntime,
      studioEnvironment: project.studioEnvironment,
    },
    scenes: scenesWithAudio,
    productionSummary: trackerData.summary,
  };
});

const generateSchema = z.object({ modelId: z.string().optional(), useMock: z.boolean().optional() });

export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;
  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      series: {
        select: {
          id: true,
          title: true,
          slug: true,
          workflowModule: true,
          visualStyle: true,
          genre: true,
          storyLanguage: true,
          aspectRatio: true,
          defaultStudioEnvironment: true,
          creativeProfileJson: true,
        },
      },
    },
  });
  if (!project) throw notFound();
  if (project.ownerId !== ownerId) throw forbidden();

  const parsed = generateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw badRequest("Invalid request");
  const { modelId = "gpt-4o-mini", useMock = false } = parsed.data;

  if (!useMock) {
    const conn = await prisma.providerConnection.findFirst({ where: { ownerId, providerId: { in: ["openai", "gemini", "openrouter"] }, isEnabled: true } });
    if (!conn) throw badRequest("No AI provider configured.");
  }

  const job = await enqueue({
    jobType: "SHOT_PLAN",
    idempotencyKey: `shots-${projectId as string}-${Date.now()}`,
    requestPayload: { projectId, modelId, useMock },
    projectId: projectId as string,
  });
  runJobsInBackground([job.id], async () => (await import("@/lib/jobs/shots-handler")).shotsHandler, "SHOT_PLAN_FAILED");
  return { jobId: job.id, status: job.status };
});
