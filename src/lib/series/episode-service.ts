import { prisma } from "@/lib/db/client";
import { forbidden, notFound } from "@/lib/errors";
import {
  compileCinematicPrompt,
  HIGH_VISIBILITY_CULINARY_LIGHTING,
  HIGH_VISIBILITY_WORKSTATION_ENV,
  resolveBrightCulinaryEnvironment,
} from "@/lib/story/prompt-compiler";
import { detectPhysicalEntities } from "@/lib/story/world-engine";
import {
  generateInediblePipelineScenes,
  type DishEquipmentKit,
  type InedibleComparisonRow,
} from "@/lib/story/inedible-pipeline";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import {
  discoverTransformationDesignDeterministic,
  formatTransformationSummaryText,
  withDesignHash,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import { TRANSFORMATION_ARTIFACT_TYPE } from "@/lib/workflows/inedible/transformation-service";

export interface CreateSeriesEpisodeInput {
  ownerId: string;
  seriesId: string;
  title: string;
  sourceIdea: string;
  episodeNumber?: number;
  description?: string;
  studioEnvironment?: string;
  chefWardrobeOverride?: string;
  targetRuntime?: number;
  storyLanguage?: string;
  aspectRatio?: string;
  visualStyle?: string;
  genre?: string;
  tone?: string;
  dialogueMode?: string;
  dishName?: string;
  comparisonTable?: InedibleComparisonRow[];
  equipmentKit?: Partial<DishEquipmentKit>;
  sceneCount?: number;
  transformationDesign?: TransformationDesign;
  transformationApproved?: boolean;
}

export interface ReviseSeriesEpisodeInput {
  ownerId: string;
  projectId: string;
  title?: string;
  sourceIdea: string;
  targetRuntime?: number;
  dishName?: string;
  comparisonTable?: InedibleComparisonRow[];
  equipmentKit?: Partial<DishEquipmentKit>;
  sceneCount?: number;
  transformationDesign?: TransformationDesign;
  transformationApproved?: boolean;
}

const DEFAULT_WARDROBE =
  "vintage brass tinker goggles, sleek matte-black half-mask with gold cheekline slit vents, leather artisan apron, black grip gloves";

/**
 * Generates scenes, compiles cinematic prompts, writes Shot/Scene records,
 * and versions StoryArtifacts for either a newly created or in-place revised episode.
 */
async function persistEpisodeProduction(params: {
  ownerId: string;
  project: {
    id: string;
    title: string;
    sourceIdea: string;
    episodeNumber: number | null;
    visualStyle: string;
    genre: string | null;
    tone: string | null;
    aspectRatio: string;
    targetRuntime: number;
    studioEnvironment: string | null;
    chefWardrobeOverride: string | null;
  };
  seriesTitle: string;
  leadChar: { name: string; description: string };
  wardrobe: string;
  studioEnvironment: string;
  dishName?: string;
  comparisonTable?: InedibleComparisonRow[];
  equipmentKit?: Partial<DishEquipmentKit>;
  sceneCount?: number;
  transformationDesign?: TransformationDesign;
  transformationApproved?: boolean;
  isInedibleWorkflow?: boolean;
  replaceExistingScenes: boolean;
}) {
  const {
    ownerId,
    project,
    seriesTitle,
    leadChar,
    wardrobe,
    studioEnvironment,
    dishName,
    comparisonTable,
    equipmentKit,
    sceneCount,
    transformationDesign,
    transformationApproved = false,
    isInedibleWorkflow = false,
    replaceExistingScenes,
  } = params;

  const detected = detectPhysicalEntities(
    `${project.title} ${project.sourceIdea}`,
    project.sourceIdea
  );
  const heroObject = detected.inedibleHeroObject || "Gourmet Subject";

  const pipeline = generateInediblePipelineScenes({
    heroObject,
    sourceIdea: project.sourceIdea,
    studioEnvironment,
    targetRuntime: project.targetRuntime,
    episodeNumber: project.episodeNumber ?? 1,
    seriesTitle,
    dishName,
    comparisonTable,
    equipmentKit,
    sceneCount,
    transformationDesign,
  });

  if (replaceExistingScenes) {
    await prisma.shot.deleteMany({ where: { projectId: project.id } });
    await prisma.scene.deleteMany({ where: { projectId: project.id } });
  }

  const sceneTemplates = pipeline.scenes;
  const fallbackDuration = Math.round(
    project.targetRuntime / (sceneTemplates.length || 1)
  );

  for (const t of sceneTemplates) {
    const shotDuration = t.estimatedDurationSeconds || fallbackDuration;
    const scene = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: t.num,
        heading: t.heading,
        location: studioEnvironment,
        timeOfDay: "NIGHT",
        actionSummary: t.action,
        estimatedDurationSeconds: shotDuration,
        approvalStatus: "APPROVED",
      },
    });

    const bundle = compileCinematicPrompt({
      actionDescription: t.action,
      shotSize: t.shotSize,
      cameraMovement: t.cameraMovement,
      lighting: HIGH_VISIBILITY_CULINARY_LIGHTING,
      characterName: leadChar.name,
      characterDescription: leadChar.description,
      wardrobeLock: wardrobe,
      locationDescription: studioEnvironment,
      heroObject,
      visualStyle: project.visualStyle,
      genre: project.genre,
      tone: project.tone,
      aspectRatio: project.aspectRatio,
      targetDurationSeconds: shotDuration,
      sourceIdea: project.sourceIdea,
      audioPrompt: t.foley,
      dialogue: "PURE_ASMR_FOLEY",
    });

    await prisma.shot.create({
      data: {
        sceneId: scene.id,
        projectId: project.id,
        shotNumber: 1,
        actionDescription: t.action,
        shotSize: t.shotSize,
        cameraMovement: t.cameraMovement,
        lighting: HIGH_VISIBILITY_CULINARY_LIGHTING,
        mood: "Crisp, Vibrant & High-Visibility",
        targetDurationSeconds: shotDuration,
        aspectRatio: project.aspectRatio,
        imagePrompt: bundle.fluxStillPrompt,
        videoPrompt: bundle.googleFlowPrompt,
        negativeConstraints: bundle.universalNegativePrompt,
        approvalStatus: "APPROVED",
      },
    });
  }

  const upsertArtifactVersion = async (
    artifactType: string,
    contentText: string,
    contentJson: Record<string, unknown> = {}
  ) => {
    const existing = await prisma.storyArtifact.findFirst({
      where: { projectId: project.id, artifactType },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
    });

    if (existing) {
      const nextVersion = (existing.versions[0]?.versionNumber ?? 0) + 1;
      const version = await prisma.artifactVersion.create({
        data: {
          artifactId: existing.id,
          versionNumber: nextVersion,
          contentText,
          contentJson: JSON.stringify(contentJson),
          source: "AI",
          createdByUserId: ownerId,
        },
      });
      await prisma.storyArtifact.update({
        where: { id: existing.id },
        data: { currentVersionId: version.id, approvalStatus: "APPROVED" },
      });
      return;
    }

    const art = await prisma.storyArtifact.create({
      data: {
        projectId: project.id,
        artifactType,
        approvalStatus: "APPROVED",
        versions: {
          create: {
            versionNumber: 1,
            contentText,
            contentJson: JSON.stringify(contentJson),
            source: "AI",
            createdByUserId: ownerId,
          },
        },
      },
      include: { versions: true },
    });
    await prisma.storyArtifact.update({
      where: { id: art.id },
      data: { currentVersionId: art.versions[0]?.id },
    });
  };

  await upsertArtifactVersion("LOGLINE", pipeline.logline);
  await upsertArtifactVersion("PREMISE", pipeline.premise);
  await upsertArtifactVersion("SYNOPSIS", pipeline.synopsis);
  await upsertArtifactVersion(
    "SCREENPLAY",
    JSON.stringify(
      {
        title: project.title,
        heroObject,
        runtime: project.targetRuntime,
        scenes: pipeline.scenes,
      },
      null,
      2
    ),
    {
      title: project.title,
      heroObject,
      runtime: project.targetRuntime,
      scenes: pipeline.scenes,
    }
  );
  await upsertArtifactVersion("YOUTUBE_THUMBNAIL", pipeline.thumbnailPrompt, {
    prompt: pipeline.thumbnailPrompt,
  });

  if (isInedibleWorkflow || transformationDesign) {
    const episodeDesign = withDesignHash(
      transformationDesign ??
        discoverTransformationDesignDeterministic({
          title: project.title,
          sourceIdea: project.sourceIdea,
          targetRuntimeSeconds: project.targetRuntime,
          dishNameOverride: dishName,
          comparisonTable,
          equipmentKit,
        }),
    );

    const existingTransformArt = await prisma.storyArtifact.findFirst({
      where: { projectId: project.id, artifactType: TRANSFORMATION_ARTIFACT_TYPE },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
    });

    const approvalTimestamp = transformationApproved ? new Date() : null;
    const targetApprovalStatus = transformationApproved ? "APPROVED" : "DRAFT";

    if (existingTransformArt) {
      const nextVer = (existingTransformArt.versions[0]?.versionNumber ?? 0) + 1;
      const version = await prisma.artifactVersion.create({
        data: {
          artifactId: existingTransformArt.id,
          versionNumber: nextVer,
          contentText: formatTransformationSummaryText(episodeDesign),
          contentJson: JSON.stringify(episodeDesign),
          source: "AI",
          createdByUserId: ownerId,
          approvedAt: approvalTimestamp,
          approvedByUserId: transformationApproved ? ownerId : null,
          changeSummary: transformationApproved
            ? "Persisted from approved episode TransformationDesign"
            : "Synthesized episode draft TransformationDesign",
        },
      });
      await prisma.storyArtifact.update({
        where: { id: existingTransformArt.id },
        data: {
          currentVersionId: version.id,
          approvalStatus: targetApprovalStatus,
        },
      });
    } else {
      const createdTransformArt = await prisma.storyArtifact.create({
        data: {
          projectId: project.id,
          artifactType: TRANSFORMATION_ARTIFACT_TYPE,
          approvalStatus: targetApprovalStatus,
          versions: {
            create: {
              versionNumber: 1,
              contentText: formatTransformationSummaryText(episodeDesign),
              contentJson: JSON.stringify(episodeDesign),
              source: "AI",
              createdByUserId: ownerId,
              approvedAt: approvalTimestamp,
              approvedByUserId: transformationApproved ? ownerId : null,
              changeSummary: transformationApproved
                ? "Persisted from approved episode TransformationDesign"
                : "Synthesized episode draft TransformationDesign",
            },
          },
        },
        include: { versions: true },
      });
      await prisma.storyArtifact.update({
        where: { id: createdTransformArt.id },
        data: { currentVersionId: createdTransformArt.versions[0]?.id },
      });
    }
  }

  const completeEpisode = await prisma.project.findUnique({
    where: { id: project.id },
    include: {
      series: true,
      productionAssets: true,
      scenes: {
        include: { shots: true },
        orderBy: { sceneNumber: "asc" },
      },
    },
  });

  return { episode: completeEpisode, heroObject, sceneCount: sceneTemplates.length };
}

/**
 * Creates a new episode inside a Series, cloning the lead character anchor,
 * generating scenes via the Inedible Pipeline, compiling cinematic prompts,
 * and persisting story foundation artifacts.
 */
export async function createSeriesEpisode(input: CreateSeriesEpisodeInput) {
  const { ownerId, seriesId } = input;

  const series = await prisma.series.findUnique({
    where: { id: seriesId },
    include: {
      episodes: {
        orderBy: { episodeNumber: "desc" },
        take: 1,
      },
    },
  });

  if (!series) throw notFound("Series not found");
  if (series.ownerId !== ownerId) throw forbidden();

  const latestEpisode = series.episodes[0];
  const nextEpisodeNumber = input.episodeNumber ?? (latestEpisode?.episodeNumber ?? 0) + 1;
  const targetRuntime = input.targetRuntime ?? series.targetRuntime ?? 20;
  const visualStyle = input.visualStyle || series.visualStyle || "CULINARY_MACRO_ASMR";
  const genre = input.genre || series.genre || "Culinary & Cooking ASMR";
  const tone = input.tone || series.tone || "Satisfying, Crisp & Hypnotic";
  const dialogueMode = input.dialogueMode || series.dialogueMode || "PURE_ASMR_FOLEY";
  const aspectRatio = input.aspectRatio || series.aspectRatio || "PORTRAIT_9_16";
  const storyLanguage = input.storyLanguage || series.storyLanguage || "English";
  const studioEnvironment = resolveBrightCulinaryEnvironment(
    input.studioEnvironment ||
      series.defaultStudioEnvironment ||
      HIGH_VISIBILITY_WORKSTATION_ENV
  );
  const wardrobe =
    input.chefWardrobeOverride || series.defaultChefWardrobe || DEFAULT_WARDROBE;

  const newProject = await prisma.project.create({
    data: {
      ownerId,
      seriesId: series.id,
      episodeNumber: nextEpisodeNumber,
      title: input.title,
      description:
        input.description ||
        `Episode ${nextEpisodeNumber} of ${series.title}: ${targetRuntime}s Film Masterpiece.`,
      sourceIdea: input.sourceIdea,
      visualStyle,
      genre,
      tone,
      dialogueMode,
      aspectRatio,
      targetRuntime,
      storyLanguage,
      studioEnvironment,
      chefWardrobeOverride: input.chefWardrobeOverride,
      currentStage: "STORY",
      status: "ACTIVE",
    },
  });

  const existingChar = await prisma.productionAsset.findFirst({
    where: {
      project: { seriesId: series.id },
      assetType: "CHARACTER",
    },
    orderBy: { createdAt: "desc" },
  });

  const leadCharName = existingChar?.name
    ? existingChar.name.replace(/\s+Chef$/i, "")
    : "The Shadow Alchemist";

  const leadChar = await prisma.productionAsset.create({
    data: {
      projectId: newProject.id,
      assetType: "CHARACTER",
      name: leadCharName,
      description:
        existingChar?.description ||
        "An athletic male artisan culinary alchemist with intense hazel eyes, swept dark tousled hair, brass vintage tinker goggles with dark circular glass resting on forehead, and a bespoke aerodynamic matte-black tactical half-mask with vertical gold cheekline slit vents.",
      canonicalMediaId: existingChar?.canonicalMediaId || null,
      attributes: JSON.stringify({
        wardrobeLock: wardrobe,
        role: "LEAD_CHEF",
        channelId: series.id,
      }),
      continuityRules: JSON.stringify([
        "Strictly wears vintage brass tinker goggles, sleek matte-black half-mask with gold cheekline slit vents, black grip gloves, leather apron.",
        "Maintain 100% facial and wardrobe consistency across every scene.",
      ]),
      approvalStatus: "APPROVED",
    },
  });

  const resolvedProfile = resolveProjectCreativeProfile(newProject, series);

  const persisted = await persistEpisodeProduction({
    ownerId,
    project: newProject,
    seriesTitle: series.title,
    leadChar,
    wardrobe,
    studioEnvironment,
    dishName: input.dishName,
    comparisonTable: input.comparisonTable,
    equipmentKit: input.equipmentKit,
    sceneCount: input.sceneCount,
    transformationDesign: input.transformationDesign,
    transformationApproved: input.transformationApproved,
    isInedibleWorkflow: resolvedProfile.module.id === "inedible-kitchen",
    replaceExistingScenes: false,
  });

  return {
    episode: persisted.episode,
    heroObject: persisted.heroObject,
    nextEpisodeNumber,
  };
}

/**
 * Rebuilds an already-open episode's scenes, shot prompts, and screenplay artifacts
 * IN-PLACE when the user alters its dish, steps, or comparison table via AI Director.
 * Avoids spawning duplicate project records and preserves the active episode & chat thread.
 */
export async function reviseSeriesEpisodeInPlace(input: ReviseSeriesEpisodeInput) {
  const { ownerId, projectId } = input;

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      series: true,
      productionAssets: { where: { assetType: "CHARACTER" } },
    },
  });

  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const updatedProject = await prisma.project.update({
    where: { id: projectId },
    data: {
      ...(input.title?.trim() ? { title: input.title.trim() } : {}),
      sourceIdea: input.sourceIdea,
      ...(input.targetRuntime ? { targetRuntime: input.targetRuntime } : {}),
    },
  });

  const leadChar = project.productionAssets[0] ?? {
    name: "The Shadow Alchemist",
    description:
      "An athletic male artisan culinary alchemist with intense hazel eyes, swept dark tousled hair, brass vintage tinker goggles, and a matte-black tactical half-mask with vertical gold cheekline slit vents.",
    attributes: "{}",
  };

  let wardrobe = project.chefWardrobeOverride || DEFAULT_WARDROBE;
  try {
    const attrs = JSON.parse(leadChar.attributes || "{}");
    if (attrs.wardrobeLock || attrs.wardrobe) {
      wardrobe = attrs.wardrobeLock || attrs.wardrobe;
    }
  } catch {}

  const studioEnvironment = resolveBrightCulinaryEnvironment(
    project.studioEnvironment ||
      project.series?.defaultStudioEnvironment ||
      HIGH_VISIBILITY_WORKSTATION_ENV
  );

  const resolvedProfile = resolveProjectCreativeProfile(updatedProject, project.series);

  const persisted = await persistEpisodeProduction({
    ownerId,
    project: updatedProject,
    seriesTitle: project.series?.title || "The Shadow Alchemist — Inedible ASMR",
    leadChar,
    wardrobe,
    studioEnvironment,
    dishName: input.dishName,
    comparisonTable: input.comparisonTable,
    equipmentKit: input.equipmentKit,
    sceneCount: input.sceneCount,
    transformationDesign: input.transformationDesign,
    transformationApproved: input.transformationApproved,
    isInedibleWorkflow: resolvedProfile.module.id === "inedible-kitchen",
    replaceExistingScenes: true,
  });

  return {
    episode: persisted.episode,
    heroObject: persisted.heroObject,
    sceneCount: persisted.sceneCount,
  };
}
