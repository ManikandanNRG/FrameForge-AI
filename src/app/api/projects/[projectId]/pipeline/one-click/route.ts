import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { generateStory } from "@/lib/story/service";
import { extractBible } from "@/lib/bible/service";
import { generateShotPlan } from "@/lib/shots/service";
import type { ProjectBrief } from "@/lib/story/prompts";
import { enqueue } from "@/lib/jobs/queue";
import { logger } from "@/lib/logger";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { formatTransformationSummaryText } from "@/lib/workflows/inedible/transformation-graph";
import { enforceTransformationGateForProject } from "@/lib/workflows/inedible/transformation-service";

const oneClickSchema = z.object({
  useMock: z.boolean().optional(),
  autoGenerateVideos: z.boolean().optional(),
  autoApproveTransformation: z.boolean().optional().default(true),
});

export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const parsed = oneClickSchema.safeParse(await req.json().catch(() => ({})));
  const { useMock = false, autoGenerateVideos = false, autoApproveTransformation = true } = parsed.success ? parsed.data : {};

  logger.info({ projectId, useMock, autoGenerateVideos }, "starting 1-click full studio pipeline");

  const { provider, modelId } = await resolveTextProvider(ownerId, useMock);
  const resolved = resolveProjectCreativeProfile(project, project.series);

  // Enforce versioned Transformation Gate for Inedible Kitchen (auto-discovers + validates + CAS-approves
  // when unambiguous; halts cleanly with 409 if UNKNOWN_NEEDS_INPUT or safety issues exist). Non-Inedible bypasses.
  const gate = await enforceTransformationGateForProject({
    projectId: project.id,
    userId: ownerId,
    autoApproveRequested: autoApproveTransformation,
    provider,
    modelId,
  });

  // Step 1: Generate Full Story & Screenplay respecting CreativeProfile & audio mode
  const brief: ProjectBrief = {
    title: project.title,
    sourceIdea: project.sourceIdea,
    genre: resolved.profile.genre,
    tone: project.tone ?? undefined,
    visualStyle: resolved.profile.visualStyle,
    dialogueMode: resolved.profile.audio.mode,
    targetRuntimeMinutes: Math.max(1, Math.round((project.targetRuntime || resolved.profile.durationPolicy.defaultEpisodeSeconds || 60) / 60)),
    targetRuntimeSeconds: project.targetRuntime || resolved.profile.durationPolicy.defaultEpisodeSeconds || 60,
    audience: project.audience ?? undefined,
    storyLanguage: project.storyLanguage || "English",
    workflowModuleId: resolved.module.id,
    creativeProfile: resolved.profile,
    ...(gate.required && gate.design
      ? {
          transformationSummary: formatTransformationSummaryText(gate.design),
          fictionalSafetyStatement: gate.design.safetyPolicy.safetyStatement,
        }
      : {}),
  };

  const storyJobId = `story-1click-${Date.now()}`;
  await generateStory(provider, modelId, projectId as string, brief, storyJobId);

  // Approve screenplay automatically for frictionless pipeline
  const screenplayArtifact = await prisma.storyArtifact.findFirst({
    where: { projectId: projectId as string, artifactType: "SCREENPLAY" },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });
  if (screenplayArtifact) {
    await prisma.storyArtifact.update({
      where: { id: screenplayArtifact.id },
      data: { approvalStatus: "APPROVED" },
    });
  }
  const screenplayText = screenplayArtifact?.versions[0]?.contentText ?? "";

  // Step 2: Extract Production Bible (Characters, Locations, Props with Google Flow prompts)
  const bibleJobId = `bible-1click-${Date.now()}`;
  await extractBible(provider, modelId, projectId as string, screenplayText, bibleJobId);

  // Approve all extracted characters
  await prisma.productionAsset.updateMany({
    where: { projectId: projectId as string },
    data: { approvalStatus: "APPROVED" },
  });

  // Step 3: Plan Shots with [@CharacterName] tags and full production specs
  await generateShotPlan(provider, modelId, projectId as string, screenplayText);

  // Update project stage
  await prisma.project.update({
    where: { id: projectId as string },
    data: { currentStage: "STORYBOARD", status: "ACTIVE" },
  });

  // Query results summary
  const [scenes, characters] = await Promise.all([
    prisma.scene.findMany({
      where: { projectId: projectId as string },
      include: { shots: true },
    }),
    prisma.productionAsset.findMany({
      where: { projectId: projectId as string, assetType: "CHARACTER" },
    }),
  ]);

  const shotsCount = scenes.reduce((acc, s) => acc + s.shots.length, 0);

  // Optional: Auto-queue video generation if requested
  let queuedVideosCount = 0;
  if (autoGenerateVideos && shotsCount > 0) {
    const allShots = scenes.flatMap((s) => s.shots);
    const videoJobs = await Promise.all(
      allShots.map((sh) =>
        enqueue({
          jobType: "VIDEO_GENERATION",
          projectId: projectId as string,
          requestPayload: { projectId: projectId as string, shotId: sh.id, useLocalMotion: true },
          idempotencyKey: `vid-${sh.id}-${Date.now()}`,
        })
      )
    );
    queuedVideosCount = videoJobs.length;
  }

  logger.info({ projectId, scenesCount: scenes.length, shotsCount, charactersCount: characters.length }, "1-click pipeline completed successfully");

  return {
    ok: true,
    stage: "STORYBOARD",
    scenesCount: scenes.length,
    shotsCount,
    charactersCount: characters.length,
    queuedVideosCount,
  };
});

