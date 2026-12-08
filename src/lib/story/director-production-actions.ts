import { prisma } from "@/lib/db/client";
import { resolveProjectCreativeProfile, getWorkflowModule, type WorkflowModuleId } from "@/lib/workflows";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { MockTextProvider } from "@/lib/providers/mock-text";
import { enforceTransformationGateForProject } from "@/lib/workflows/inedible/transformation-service";
import { formatTransformationSummaryText } from "@/lib/workflows/inedible/transformation-graph";
import { generateStory } from "./service";
import { extractBible } from "@/lib/bible/service";
import { generateShotPlan } from "@/lib/shots/service";
import { enqueueShotGenerationJob, runShotGenerationJobs } from "@/lib/production/job-status";
import { assessMediaGenerationCost, type PaidConfirmationSummary } from "@/lib/production/paid-gate";
import type { ProjectBrief } from "./prompts";

export async function createStandaloneProjectFromDirector(params: {
  ownerId: string;
  title: string;
  sourceIdea: string;
  workflowModuleId: WorkflowModuleId;
  seriesId?: string;
  visualStyle?: string;
  dialogueMode?: string;
  aspectRatio?: string;
  storyLanguage?: string;
  targetRuntime?: number;
}) {
  const series = params.seriesId
    ? await prisma.series.findFirst({ where: { id: params.seriesId, ownerId: params.ownerId } })
    : null;
  const effectiveWorkflow = (series?.workflowModule || params.workflowModuleId) as WorkflowModuleId;
  const mod = getWorkflowModule(effectiveWorkflow);
  const defaults = mod?.defaultProfile;

  const project = await prisma.project.create({
    data: {
      ownerId: params.ownerId,
      ...(series ? { seriesId: series.id } : {}),
      title: params.title,
      sourceIdea: params.sourceIdea,
      genre: series?.genre || defaults?.genre,
      tone: series?.tone || undefined,
      visualStyle:
        (params.visualStyle ?? series?.visualStyle ?? defaults?.visualStyle ?? "PHOTOREALISTIC_CINEMATIC") as any,
      dialogueMode:
        (params.dialogueMode ?? series?.dialogueMode ?? defaults?.legacyDialogueMode ?? "DIALOGUE") as any,
      aspectRatio:
        (params.aspectRatio ?? series?.aspectRatio ?? defaults?.platformAspectRatio ?? "LANDSCAPE_16_9") as any,
      storyLanguage: params.storyLanguage || series?.storyLanguage || "English",
      targetRuntime:
        params.targetRuntime ?? series?.targetRuntime ?? defaults?.durationPolicy.defaultEpisodeSeconds ?? 60,
      studioEnvironment: series?.defaultStudioEnvironment || undefined,
      chefWardrobeOverride: series?.defaultChefWardrobe || undefined,
      creativeProfileJson: series?.creativeProfileJson || undefined,
      audience: defaults?.targetAudience,
      workflowModule: effectiveWorkflow,
    },
  });

  return project;
}

/**
 * Coordinates internal Story -> Bible -> Storyboard/Shot/Prompt generation cleanly
 * for a project using its resolved WorkflowModule & CreativeProfile.
 * Uses connected text provider, or falls back safely to MockTextProvider when useMock is requested.
 */
export async function orchestrateProjectProductionPackage(params: {
  projectId: string;
  ownerId: string;
  useMock?: boolean;
}) {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: { series: true },
  });
  if (!project) throw new Error(`Project not found: ${params.projectId}`);

  const resolved = resolveProjectCreativeProfile(project, project.series);
  let provider;
  let modelId: string;

  if (params.useMock) {
    provider = new MockTextProvider();
    modelId = "mock-model";
  } else {
    try {
      const textRes = await resolveTextProvider(params.ownerId, false);
      provider = textRes.provider;
      modelId = textRes.modelId;
    } catch {
      throw new Error(
        "No text AI provider configured. Connect Gemini, OpenRouter, or OpenAI in Settings → Providers to generate scripts and prompts.",
      );
    }
  }

  // Respect versioned Transformation Gate for inedible-kitchen; non-Inedible bypasses cleanly.
  const gate = await enforceTransformationGateForProject({
    projectId: project.id,
    userId: params.ownerId,
    autoApproveRequested: false,
    provider,
    modelId,
  });

  const brief: ProjectBrief = {
    title: project.title,
    sourceIdea: project.sourceIdea,
    genre: resolved.profile.genre,
    tone: project.tone ?? undefined,
    visualStyle: resolved.profile.visualStyle,
    dialogueMode: resolved.profile.audio.mode,
    targetRuntimeMinutes: Math.max(
      1,
      Math.round((project.targetRuntime || resolved.profile.durationPolicy.defaultEpisodeSeconds || 60) / 60),
    ),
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

  await generateStory(provider, modelId, project.id, brief, `dir-story-${Date.now()}`);

  const screenplayArtifact = await prisma.storyArtifact.findFirst({
    where: { projectId: project.id, artifactType: "SCREENPLAY" },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });
  if (screenplayArtifact) {
    await prisma.storyArtifact.update({
      where: { id: screenplayArtifact.id },
      data: { approvalStatus: "APPROVED" },
    });
  }
  const screenplayText = screenplayArtifact?.versions[0]?.contentText ?? project.sourceIdea;

  await extractBible(provider, modelId, project.id, screenplayText, `dir-bible-${Date.now()}`);
  await prisma.productionAsset.updateMany({
    where: { projectId: project.id },
    data: { approvalStatus: "APPROVED" },
  });

  await generateShotPlan(provider, modelId, project.id, screenplayText);
  await prisma.project.update({
    where: { id: project.id },
    data: { currentStage: "STORYBOARD", status: "ACTIVE" },
  });

  const [scenesCount, shotsCount, assetsCount] = await Promise.all([
    prisma.scene.count({ where: { projectId: project.id } }),
    prisma.shot.count({ where: { projectId: project.id } }),
    prisma.productionAsset.count({ where: { projectId: project.id } }),
  ]);

  return {
    workflowModule: resolved.module.id,
    scenesCount,
    shotsCount,
    assetsCount,
  };
}

export async function prepareOrExecuteMediaGenerationFromDirector(params: {
  projectId: string;
  ownerId: string;
  kind: "IMAGE_GENERATION" | "VIDEO_GENERATION";
  preferredImageProvider?: "flux" | "openai";
  confirmed: boolean;
  useMock?: boolean;
}): Promise<{
  executed: boolean;
  confirmationSummary?: PaidConfirmationSummary;
  queuedCount?: number;
  reusedCount?: number;
  jobIds?: string[];
}> {
  const shots = await prisma.shot.findMany({
    where: { projectId: params.projectId },
    orderBy: [{ scene: { sceneNumber: "asc" } }, { shotNumber: "asc" }],
  });
  const targetShots = shots.filter((s) => (s.imagePrompt || s.videoPrompt || s.actionDescription));
  if (targetShots.length === 0) {
    throw new Error("No planned shots exist yet. Let me build the screenplay and storyboard first.");
  }

  const cost = await assessMediaGenerationCost({
    ownerId: params.ownerId,
    kind: params.kind,
    count: targetShots.length,
    preferredImageProvider: params.preferredImageProvider,
    useMock: params.useMock,
  });

  if (cost.requiresConfirmation && !params.confirmed) {
    return {
      executed: false,
      confirmationSummary: cost,
    };
  }

  const results = [];
  for (const shot of targetShots) {
    results.push(
      await enqueueShotGenerationJob({
        projectId: params.projectId,
        shotId: shot.id,
        jobType: params.kind,
        requestPayload: {
          projectId: params.projectId,
          shotId: shot.id,
          ...(params.kind === "IMAGE_GENERATION" && params.preferredImageProvider
            ? { preferredProvider: params.preferredImageProvider }
            : {}),
          ...(params.kind === "VIDEO_GENERATION" ? { useLocalMotion: true } : {}),
        },
      }),
    );
  }

  const freshJobIds = results.filter((r) => !r.reused).map((r) => r.job.id);
  const reusedCount = results.filter((r) => r.reused).length;
  if (freshJobIds.length > 0 && !params.useMock) {
    setImmediate(() => {
      void runShotGenerationJobs({ jobIds: freshJobIds, jobType: params.kind });
    });
  }

  return {
    executed: true,
    confirmationSummary: cost,
    queuedCount: results.length,
    reusedCount,
    jobIds: results.map((r) => r.job.id),
  };
}
