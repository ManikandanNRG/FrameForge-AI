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
  extractCleanHeroObjectName,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import { saveTransformationDraftVersion } from "@/lib/workflows/inedible/transformation-service";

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
}

const DEFAULT_WARDROBE =
  "polished brass dual-lens goggles resting on crown, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, black textured grip gloves";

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
  leadChar: { id?: string; name: string; description: string };
  wardrobe: string;
  studioEnvironment: string;
  dishName?: string;
  comparisonTable?: InedibleComparisonRow[];
  equipmentKit?: Partial<DishEquipmentKit>;
  sceneCount?: number;
  transformationDesign?: TransformationDesign;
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
    isInedibleWorkflow = false,
    replaceExistingScenes,
  } = params;

  const detected = detectPhysicalEntities(
    `${project.title} ${project.sourceIdea}`,
    project.sourceIdea
  );
  const heroObject =
    transformationDesign?.heroObject?.name?.trim() ||
    extractCleanHeroObjectName({
      title: project.title,
      sourceIdea: project.sourceIdea,
      detectedHeroObject: detected.inedibleHeroObject,
    });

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
    await prisma.shotAssetReference.deleteMany({ where: { shot: { projectId: project.id } } });
    await prisma.shot.deleteMany({ where: { projectId: project.id } });
    await prisma.scene.deleteMany({ where: { projectId: project.id } });
    await prisma.productionAsset.deleteMany({ where: { projectId: project.id, assetType: "PROP" } });
  }

  // Ensure Continuity Bible includes Location & Key Tool/Vessel Props alongside lead character
  const ensureBibleAsset = async (
    assetType: "LOCATION" | "PROP",
    name: string,
    description: string,
    continuityRule: string,
  ) => {
    const existing = await prisma.productionAsset.findFirst({
      where: { projectId: project.id, assetType, name },
    });
    if (existing) {
      return prisma.productionAsset.update({
        where: { id: existing.id },
        data: { description, continuityRules: JSON.stringify([continuityRule]), approvalStatus: "APPROVED" },
      });
    }
    return prisma.productionAsset.create({
      data: {
        projectId: project.id,
        assetType,
        name,
        description,
        continuityRules: JSON.stringify([continuityRule]),
        approvalStatus: "APPROVED",
      },
    });
  };

  const activeKit = pipeline.equipmentKit;
  const locAsset = await ensureBibleAsset(
    "LOCATION",
    "Alchemist Studio Workbench",
    studioEnvironment,
    "Maintain consistent lighting, countertop material, and showroom background across every scene.",
  );
  const heroPropAsset = await ensureBibleAsset(
    "PROP",
    heroObject,
    `Authentic intact ${heroObject} and dismantled hardware components used for ${dishName || heroObject}.`,
    `Preserve genuine physical geometry and material identity of ${heroObject}.`,
  );
  const cleanVesselNameRaw = activeKit.mainCookingVessel?.replace(/[.,;\s]+$/g, "").trim() || "";
  const vesselAssetName =
    cleanVesselNameRaw && !/^none$/i.test(cleanVesselNameRaw)
      ? cleanVesselNameRaw.length <= 72
        ? cleanVesselNameRaw
        : cleanVesselNameRaw.slice(0, 72).replace(/[,\s]+[^\s,]*$/, "").trim() || cleanVesselNameRaw.slice(0, 72)
      : "Signature Culinary Vessel";
  const vesselPropAsset =
    activeKit.mainCookingVessel && !/^none$/i.test(activeKit.mainCookingVessel)
      ? await ensureBibleAsset(
          "PROP",
          vesselAssetName,
          `Signature processing & cooking apparatus: ${activeKit.mainCookingVessel}. Prep tools: ${activeKit.prepTools}. Serving platter: ${activeKit.servingPlatter}.`,
          "Keep exact machinery/vessel identity and material finish consistent across scenes.",
        )
      : null;

  const assetBibleBlock = [
    `LOCATION LOCK: ${studioEnvironment}`,
    `HERO OBJECT LOCK: ${heroPropAsset.description}`,
    vesselPropAsset ? `EQUIPMENT & VESSEL LOCK: ${vesselPropAsset.description}` : "",
  ]
    .filter(Boolean)
    .join("\n");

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
      assetBibleBlock,
      heroObject,
      visualStyle: project.visualStyle,
      genre: project.genre,
      tone: project.tone,
      aspectRatio: project.aspectRatio,
      targetDurationSeconds: shotDuration,
      sceneNumber: t.num,
      sourceIdea: project.sourceIdea,
      audioPrompt: t.foley,
      dialogue: "PURE_ASMR_FOLEY",
    });

    const createdShot = await prisma.shot.create({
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
        videoPrompt: bundle.videoMotionPrompt,
        negativeConstraints: bundle.universalNegativePrompt,
        approvalStatus: "APPROVED",
      },
    });

    const refIds = [...(leadChar.id ? [leadChar.id] : []), locAsset.id, heroPropAsset.id, ...(vesselPropAsset ? [vesselPropAsset.id] : [])];
    for (const assetId of Array.from(new Set(refIds))) {
      await prisma.shotAssetReference.create({
        data: { shotId: createdShot.id, assetId: assetId! },
      });
    }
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
    const episodeDesign =
      transformationDesign ??
      discoverTransformationDesignDeterministic({
        title: project.title,
        sourceIdea: project.sourceIdea,
        targetRuntimeSeconds: project.targetRuntime,
        dishNameOverride: dishName,
        comparisonTable,
        equipmentKit,
      });

    // Security invariant: episode creation/revision always saves a DRAFT version via
    // saveTransformationDraftVersion and NEVER directly grants approval. Only the versioned
    // transformation approval service can approve a validated latest ArtifactVersion.
    await saveTransformationDraftVersion({
      projectId: project.id,
      userId: ownerId,
      design: episodeDesign,
      source: "AI",
      changeSummary: transformationDesign
        ? "Saved episode TransformationDesign draft from proposal"
        : "Synthesized episode draft TransformationDesign",
      targetRuntimeSeconds: project.targetRuntime,
    });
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
  const isInedibleSeries = (series.workflowModule || "inedible-kitchen") === "inedible-kitchen";
  const rawRuntime = input.targetRuntime ?? series.targetRuntime ?? (isInedibleSeries ? 60 : 20);
  const targetRuntime = isInedibleSeries ? Math.max(60, rawRuntime) : rawRuntime;
  const enforcedSceneCount = isInedibleSeries
    ? Math.max(8, input.sceneCount ?? 8)
    : input.sceneCount;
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
      chefWardrobeOverride: input.chefWardrobeOverride || series.defaultChefWardrobe || undefined,
      workflowModule: series.workflowModule || "inedible-kitchen",
      creativeProfileJson: series.creativeProfileJson || undefined,
      currentStage: "STORY",
      status: "ACTIVE",
    },
  });

  const existingChar = await prisma.productionAsset.findFirst({
    where: {
      project: { seriesId: series.id },
      assetType: "CHARACTER",
      ...(series.workflowModule === "inedible-kitchen" ? { name: { contains: "Alchemist" } } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  const leadCharName =
    series.workflowModule === "inedible-kitchen"
      ? "The Shadow Alchemist"
      : existingChar?.name
        ? existingChar.name.replace(/\s+Chef$/i, "")
        : "The Shadow Alchemist";

  const leadChar = await prisma.productionAsset.create({
    data: {
      projectId: newProject.id,
      assetType: "CHARACTER",
      name: leadCharName,
      description:
        existingChar?.description ||
        "An athletic male artisan culinary alchemist with intense hazel eyes, swept dark tousled hair, polished brass dual-lens goggles resting on crown, a sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, and black textured grip gloves.",
      canonicalMediaId: existingChar?.canonicalMediaId || null,
      attributes: JSON.stringify({
        wardrobeLock: wardrobe,
        role: "LEAD_CHEF",
        channelId: series.id,
      }),
      continuityRules: JSON.stringify([
        `Strictly wears ${wardrobe}.`,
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
    sceneCount: enforcedSceneCount,
    transformationDesign: input.transformationDesign,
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
  const isInedibleProject = resolvedProfile.module.id === "inedible-kitchen";
  const revisedSceneCount = isInedibleProject
    ? input.sceneCount ?? (updatedProject.targetRuntime >= 55 ? 8 : undefined)
    : input.sceneCount;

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
    sceneCount: revisedSceneCount,
    transformationDesign: input.transformationDesign,
    isInedibleWorkflow: isInedibleProject,
    replaceExistingScenes: true,
  });

  return {
    episode: persisted.episode,
    heroObject: persisted.heroObject,
    sceneCount: persisted.sceneCount,
  };
}
