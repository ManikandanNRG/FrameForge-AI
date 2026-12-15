/**
 * In-App AI Director Chat Co-Pilot & Scene Execution Engine (ADR-036 to ADR-051)
 *
 * Persistent Conversational AI Director across both Studio & Episode scopes:
 * - Persists full conversations in DirectorThread / DirectorMessage (never tied to a random project).
 * - Uses 3-layer context: Series & All-Episodes Catalog + Rolling Long-Term Memory + Recent 16 Messages.
 * - Discusses episode ideas, proposes dish mappings & Comparison Tables, and asks for approval BEFORE creating any project.
 * - Executes scene edits, prop continuity locks, prompt recompilation, and ASMR QC audits on command.
 */

import { prisma } from "@/lib/db/client";
import {
  compileCinematicPrompt,
  HIGH_VISIBILITY_CULINARY_LIGHTING,
  resolveBrightCulinaryEnvironment,
} from "./prompt-compiler";
import { auditRapidAsmrProject, type RapidAsmrQcReport } from "./rapid-asmr-qc";
import { detectPhysicalEntities } from "./world-engine";
import {
  createSeriesEpisode,
  reviseSeriesEpisodeInPlace,
} from "@/lib/series/episode-service";
import {
  discoverTransformationDesignDeterministic,
  validateTransformationDesign,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  applyDirectorTransformationClarification,
  orchestrateDirectorTransformationApproval,
} from "@/lib/workflows/inedible/director-orchestrator";
import { getTransformationArtifactState } from "@/lib/workflows/inedible/transformation-service";
import { getWorkflowModule, recommendWorkflowModuleForIdea, resolveProjectCreativeProfile, type WorkflowModuleId } from "@/lib/workflows";
import { isInedibleKitchenIdea } from "@/lib/workflows/modules/inedible-kitchen";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";
import { assessMediaGenerationCost, type PaidConfirmationSummary } from "@/lib/production/paid-gate";
import { buildAnalyticsContextForDirector } from "@/lib/analytics/service";
import {
  createStandaloneProjectFromDirector,
  orchestrateProjectProductionPackage,
  prepareOrExecuteMediaGenerationFromDirector,
} from "./director-production-actions";
import {
  hasMasterStoryboardStructure,
  importMasterStoryboardToProject,
  parseMasterStoryboardText,
} from "./storyboard-importer";
import {
  findPrimarySpeakingCharacter,
  hasClipPromptPackStructure,
  mergeClipPromptPackIntoProject,
  parseClipPromptPack,
  type ParsedClipPromptEntry,
} from "./document-extractor";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { logger } from "@/lib/logger";
import { z } from "zod";
import {
  getSeriesContextCatalog,
  loadFormattedThreadMessages,
  RECENT_MESSAGE_LIMIT,
  recordDirectorTurn,
  refreshThreadLongTermMemory,
  resolveOrCreateDirectorThread,
  saveDirectorChatAttachments,
  type ChatAttachmentMeta,
  type ChatAttachmentUpload,
  type ExtractedDirectorDocument,
  type ThreadScope,
} from "./director-memory";

export type DirectorActionType =
  | "UPDATE_SCENE"
  | "UPDATE_SHOT"
  | "RECOMPILE_PROMPTS"
  | "AUDIT_QC"
  | "ALIGN_PROP_CONTINUITY"
  | "CREATE_EPISODE"
  | "REVISE_EPISODE"
  | "PROPOSE_EPISODE"
  | "CREATE_PROJECT"
  | "RESOLVE_TRANSFORMATION_CLARIFICATION"
  | "ORCHESTRATE_PRODUCTION"
  | "IMPORT_CINEMA_STORYBOARD"
  | "IMPORT_CLIP_PROMPTS"
  | "UPDATE_PROJECT_SETTINGS"
  | "PROPOSE_PAID_GENERATION"
  | "EXECUTE_PAID_GENERATION";

export interface ComparisonRow {
  realElement: string;
  inedibleCounterpart: string;
  cookingMethod: string;
  cookingVessel?: string;
}

export interface EquipmentPlan {
  prepTools?: string;
  searingVessel?: string;
  mainCookingVessel?: string;
  utensils?: string;
  servingPlatter?: string;
}

export interface PaidConfirmationProposal {
  kind: "IMAGE_GENERATION" | "VIDEO_GENERATION";
  providerId: string;
  providerLabel: string;
  modelId: string;
  count: number;
  consumesPaidCredits: boolean;
  estimatedCostNote: string;
  limitationNote?: string;
  preferredImageProvider?: "flux" | "openai";
  shotIds?: string[];
}

export interface ProposedEpisodePlan {
  episodeNumber: number;
  title: string;
  sourceIdea: string;
  dishName: string;
  targetRuntime: number;
  sceneCount?: number;
  mode?: "CREATE_NEW" | "REVISE_CURRENT" | "CREATE_PROJECT";
  targetProjectId?: string;
  seriesId?: string;
  channelTitle?: string;
  workflowModule?: string;
  visualStyle?: string;
  dialogueMode?: string;
  aspectRatio?: string;
  storyLanguage?: string;
  comparisonTable?: ComparisonRow[];
  equipmentPlan?: EquipmentPlan;
  transformationDesign?: TransformationDesign;
  rawStoryboard?: string;
  rawClipPack?: string;
  parsedClips?: ParsedClipPromptEntry[];
  paidConfirmationRequest?: PaidConfirmationProposal;
}

export interface DirectorAction {
  type: DirectorActionType;
  sceneNumber?: number;
  shotNumber?: number;
  beatCode?: string;
  sceneNumbers?: number[];
  actionDescription?: string;
  heading?: string;
  audioScript?: string;
  dialogue?: string;
  voiceover?: string;
  shotSize?: string;
  cameraMovement?: string;
  lighting?: string;
  targetDurationSeconds?: number;
  propDescription?: string;
  episodeTitle?: string;
  episodeIdea?: string;
  episodeNumber?: number;
  targetRuntime?: number;
  sceneCount?: number;
  dishName?: string;
  seriesId?: string;
  channelTitle?: string;
  workflowModule?: WorkflowModuleId;
  visualStyle?: string;
  dialogueMode?: string;
  aspectRatio?: string;
  storyLanguage?: string;
  comparisonTable?: ComparisonRow[];
  equipmentPlan?: EquipmentPlan;
  transformationDesign?: TransformationDesign;
  rawStoryboard?: string;
  rawClipPack?: string;
  parsedClips?: ParsedClipPromptEntry[];
  targetProjectId?: string;
  proposedEpisodePlan?: ProposedEpisodePlan;
  paidKind?: "IMAGE_GENERATION" | "VIDEO_GENERATION";
  preferredImageProvider?: "flux" | "openai";
  details?: string;
}

export interface CreatedEpisodeLink {
  id: string;
  title: string;
  episodeNumber: number;
  url: string;
}

export interface ChatDirectorResult {
  threadId: string;
  reply: string;
  actionsTaken: DirectorAction[];
  userAttachments?: ChatAttachmentMeta[];
  qcReport?: RapidAsmrQcReport;
  createdEpisode?: CreatedEpisodeLink;
  proposedEpisodePlan?: ProposedEpisodePlan;
  paidConfirmation?: PaidConfirmationSummary;
}

function buildCompileContext(project: any) {
  const leadChar = project.productionAssets?.find((a: any) => a.assetType === "CHARACTER");
  let wardrobeLock = "";
  try {
    const attr = JSON.parse(leadChar?.attributes || "{}");
    wardrobeLock = attr.wardrobeLock || attr.wardrobe || "";
  } catch { }
  const resolvedWf = resolveProjectCreativeProfile(project, project.series);
  const isInedibleWorkflow = resolvedWf.module.id === "inedible-kitchen";
  const detected = isInedibleWorkflow
    ? detectPhysicalEntities(`${project.title} ${project.sourceIdea || ""}`, project.sourceIdea)
    : undefined;
  const isPureAsmr =
    isInedibleWorkflow ||
    project.dialogueMode === "PURE_ASMR_FOLEY" ||
    project.visualStyle === "CULINARY_MACRO_ASMR";
  const channelName = project.series?.title || undefined;
  const channelRules = formatChannelPromptRules(resolvedWf.profile, channelName);

  return {
    characterName: leadChar?.name,
    characterDescription: leadChar?.description,
    wardrobeLock: wardrobeLock || project.chefWardrobeOverride || undefined,
    locationDescription: isPureAsmr
      ? resolveBrightCulinaryEnvironment(project.studioEnvironment)
      : project.studioEnvironment || undefined,
    lighting: isPureAsmr ? HIGH_VISIBILITY_CULINARY_LIGHTING : undefined,
    heroObject: isInedibleWorkflow ? detected?.inedibleHeroObject : undefined,
    dialogue: isPureAsmr ? "PURE_ASMR_FOLEY" : undefined,
    channelName,
    channelRules,
  };
}

function parseShotNegativeMeta(raw: string | null | undefined): {
  dialogue: string;
  voiceover: string;
  audioPrompt: string;
} {
  if (!raw) return { dialogue: "", voiceover: "", audioPrompt: "" };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        dialogue: typeof parsed.dialogue === "string" ? parsed.dialogue : "",
        voiceover: typeof parsed.voiceover === "string" ? parsed.voiceover : "",
        audioPrompt: typeof parsed.audioPrompt === "string" ? parsed.audioPrompt : "",
      };
    }
  } catch { }
  return { dialogue: "", voiceover: "", audioPrompt: "" };
}

function resolveChannelFromText<
  T extends { id: string; title: string; slug: string },
>(text: string, channels: T[]): T | undefined {
  const lower = (text || "").toLowerCase();
  if (!lower) return undefined;
  return channels.find(
    (c) =>
      lower.includes(c.title.toLowerCase()) ||
      lower.includes(c.slug.toLowerCase()) ||
      (c.slug === "tvkadviser" && /\btvk\s*adviser\b|\bgarudan\b/i.test(lower)) ||
      (c.slug === "cinemascenescetch" && /\bcinema\s*scene\s*sc?etch\b|\bpen[\s-]*plotter\b|\b3[\s-]*panel.*sketch\b|\btamil\s+cinema.*sketch\b/i.test(lower)) ||
      (c.slug === "inedible-tech-asmr" &&
        /\bthe\s*(?:in)?edible\s*kitchen\b|\btheediblekitchen\b|\binedible\s*kitchen\b|\btheinediblekitchen\b/i.test(lower))
  );
}

async function recompileSingleShotWithChannelRules(params: {
  shot: any;
  scene: any;
  project: any;
  ctx: ReturnType<typeof buildCompileContext>;
  overrides?: {
    actionDescription?: string;
    dialogue?: string;
    voiceover?: string;
    audioPrompt?: string;
    shotSize?: string;
    cameraMovement?: string;
    lighting?: string;
    targetDurationSeconds?: number;
  };
}) {
  const { shot, scene, project, ctx, overrides } = params;
  const existingMeta = parseShotNegativeMeta(shot.negativeConstraints);
  const effectiveAction = overrides?.actionDescription ?? shot.actionDescription;
  const effectiveDialogue =
    overrides?.dialogue !== undefined ? overrides.dialogue : existingMeta.dialogue;
  const effectiveVoiceover =
    overrides?.voiceover !== undefined ? overrides.voiceover : existingMeta.voiceover;
  const effectiveAudioPrompt =
    overrides?.audioPrompt !== undefined ? overrides.audioPrompt : existingMeta.audioPrompt;
  const effectiveShotSize = overrides?.shotSize ?? shot.shotSize;
  const effectiveCameraMovement = overrides?.cameraMovement ?? shot.cameraMovement;
  const effectiveLighting = overrides?.lighting ?? shot.lighting ?? ctx.lighting;
  const effectiveDuration = overrides?.targetDurationSeconds ?? shot.targetDurationSeconds;

  const isPureAsmr =
    ctx.dialogue === "PURE_ASMR_FOLEY" && !effectiveDialogue && !effectiveVoiceover;

  const allAssets = project.productionAssets || [];
  const matchedChar = isPureAsmr
    ? allAssets.find((a: any) => a.assetType === "CHARACTER")
    : findPrimarySpeakingCharacter(allAssets, effectiveDialogue, effectiveAction);

  let charWardrobe = ctx.wardrobeLock;
  if (matchedChar?.attributes) {
    try {
      const attr = JSON.parse(matchedChar.attributes);
      if (attr.wardrobeLock || attr.wardrobe) {
        charWardrobe = attr.wardrobeLock || attr.wardrobe;
      }
    } catch { }
  }

  const compiled = compileCinematicPrompt({
    actionDescription: effectiveAction,
    shotSize: effectiveShotSize,
    cameraMovement: effectiveCameraMovement,
    lighting: effectiveLighting,
    aspectRatio: project.aspectRatio,
    visualStyle: project.visualStyle,
    sourceIdea: project.sourceIdea,
    genre: project.genre,
    tone: project.tone,
    storyLanguage: project.storyLanguage,
    targetDurationSeconds: effectiveDuration,
    locationDescription: scene?.location || ctx.locationDescription,
    characterName: matchedChar?.name ?? ctx.characterName,
    characterDescription: matchedChar?.description ?? ctx.characterDescription,
    wardrobeLock: charWardrobe,
    heroObject: ctx.heroObject,
    dialogue: effectiveDialogue || (isPureAsmr ? "PURE_ASMR_FOLEY" : undefined),
    voiceover: effectiveVoiceover || undefined,
    audioPrompt: effectiveAudioPrompt || undefined,
    channelName: ctx.channelName,
    channelRules: ctx.channelRules,
  });

  const savedNegatives =
    effectiveDialogue || effectiveVoiceover || effectiveAudioPrompt
      ? JSON.stringify({
        dialogue: effectiveDialogue,
        voiceover: effectiveVoiceover,
        audioPrompt: effectiveAudioPrompt,
        universalNegativePrompt: compiled.universalNegativePrompt,
      })
      : compiled.universalNegativePrompt;

  await prisma.shot.update({
    where: { id: shot.id },
    data: {
      actionDescription: effectiveAction,
      shotSize: effectiveShotSize,
      cameraMovement: effectiveCameraMovement,
      ...(effectiveLighting ? { lighting: effectiveLighting } : {}),
      targetDurationSeconds: effectiveDuration,
      imagePrompt: compiled.fluxStillPrompt,
      videoPrompt: compiled.googleFlowPrompt,
      negativeConstraints: savedNegatives,
    },
  });

  if (matchedChar && !isPureAsmr) {
    await prisma.shotAssetReference.deleteMany({ where: { shotId: shot.id } });
    await prisma.shotAssetReference.create({
      data: { shotId: shot.id, assetId: matchedChar.id, role: "FEATURED" },
    });
  }
}

async function createEpisodeFromDirectorAction({
  ownerId,
  preferredSeriesId,
  action,
  fallbackDefaults,
}: {
  ownerId: string;
  preferredSeriesId?: string | null;
  action: DirectorAction;
  fallbackDefaults?: {
    visualStyle?: string | null;
    genre?: string | null;
    tone?: string | null;
    dialogueMode?: string | null;
    aspectRatio?: string | null;
    storyLanguage?: string | null;
  };
}): Promise<{ executedAction?: DirectorAction; createdEpisode?: CreatedEpisodeLink }> {
  if (!action.episodeIdea) return {};

  let targetSeriesId = action.seriesId ?? preferredSeriesId ?? null;
  if (targetSeriesId) {
    const checkSeries = await prisma.series.findUnique({
      where: { id: targetSeriesId },
      select: { id: true, workflowModule: true },
    });
    if (!checkSeries || checkSeries.workflowModule !== "inedible-kitchen") {
      targetSeriesId = null;
    }
  }
  if (!targetSeriesId) {
    const existingSeries = await prisma.series.findFirst({
      where: { ownerId, workflowModule: "inedible-kitchen" },
      orderBy: { updatedAt: "desc" },
    });
    if (existingSeries) {
      targetSeriesId = existingSeries.id;
    } else {
      const createdSeries = await prisma.series.create({
        data: {
          ownerId,
          title: "theinediblekitchen",
          slug: `inedible-asmr-${Date.now()}`,
          workflowModule: "inedible-kitchen",
          visualStyle: fallbackDefaults?.visualStyle || "CULINARY_MACRO_ASMR",
          genre: fallbackDefaults?.genre || "Culinary & Cooking ASMR",
          tone: fallbackDefaults?.tone || "Satisfying, Crisp & Hypnotic",
          dialogueMode: fallbackDefaults?.dialogueMode || "PURE_ASMR_FOLEY",
          aspectRatio: fallbackDefaults?.aspectRatio || "PORTRAIT_9_16",
          targetRuntime: Math.max(60, action.targetRuntime ?? 60),
          storyLanguage: fallbackDefaults?.storyLanguage || "English",
        },
      });
      targetSeriesId = createdSeries.id;
    }
  }

  const titleText =
    action.episodeTitle || `New Episode: ${action.episodeIdea.slice(0, 60)}`;
  const { episode, nextEpisodeNumber } = await createSeriesEpisode({
    ownerId,
    seriesId: targetSeriesId,
    title: titleText,
    sourceIdea: action.episodeIdea,
    episodeNumber: action.episodeNumber,
    targetRuntime: Math.max(60, action.targetRuntime ?? 60),
    dishName: action.dishName,
    comparisonTable: action.comparisonTable,
    equipmentKit: action.equipmentPlan,
    sceneCount: Math.max(8, action.sceneCount ?? 8),
    transformationDesign: action.transformationDesign,
  });

  if (!episode) return {};

  // AI Director validates & CAS-approves unambiguous designs via the versioned service,
  // or holds incomplete/unfamiliar designs in DRAFT for a focused user clarification.
  const orch = await orchestrateDirectorTransformationApproval({
    projectId: episode.id,
    userId: ownerId,
  });

  const createdEpisode: CreatedEpisodeLink = {
    id: episode.id,
    title: episode.title,
    episodeNumber: episode.episodeNumber ?? nextEpisodeNumber,
    url: `/projects/${episode.id}/storyboard`,
  };

  return {
    createdEpisode,
    executedAction: {
      type: "CREATE_EPISODE",
      episodeTitle: episode.title,
      details: orch.needsClarification
        ? `Created Episode ${createdEpisode.episodeNumber}: "${episode.title}" (Transformation held in DRAFT — clarification needed)`
        : `Created Episode ${createdEpisode.episodeNumber}: "${episode.title}" (${episode.scenes?.length || 5} scenes, ${action.targetRuntime ?? 20}s Rapid ASMR · Transformation Validated & Approved)`,
    },
    ...(orch.clarificationQuestion ? { clarificationQuestion: orch.clarificationQuestion } : {}),
  } as { executedAction?: DirectorAction; createdEpisode?: CreatedEpisodeLink; clarificationQuestion?: string };
}

/**
 * Executes approved director actions against the database and project state.
 */
export async function executeDirectorActions(
  projectId: string | null | undefined,
  actions: DirectorAction[],
  ownerId?: string,
  preferredSeriesId?: string | null,
  options?: {
    confirmPaidGeneration?: boolean;
    useMock?: boolean;
    clarificationText?: string;
  }
): Promise<{
  executed: DirectorAction[];
  qcReport?: RapidAsmrQcReport;
  createdEpisode?: CreatedEpisodeLink;
  clarificationNote?: string;
  paidConfirmation?: PaidConfirmationSummary;
}> {
  const executed: DirectorAction[] = [];
  let createdEpisode: CreatedEpisodeLink | undefined;
  let clarificationNote: string | undefined;
  let paidConfirmation: PaidConfirmationSummary | undefined;

  const project = projectId
    ? await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        scenes: {
          include: { shots: { orderBy: { shotNumber: "asc" } } },
          orderBy: { sceneNumber: "asc" },
        },
        storyArtifacts: {
          where: { artifactType: "SCREENPLAY" },
          include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
        },
        productionAssets: true,
        series: true,
      },
    })
    : null;

  if (projectId && !project) {
    throw new Error(`Project ${projectId} not found.`);
  }

  const ctx = project ? buildCompileContext(project) : undefined;

  for (const act of actions) {
    if (act.type === "PROPOSE_EPISODE") {
      executed.push({
        type: "PROPOSE_EPISODE",
        proposedEpisodePlan: act.proposedEpisodePlan,
        details:
          act.details ||
          `Proposed Episode ${act.proposedEpisodePlan?.episodeNumber ?? ""}: awaiting creator approval`,
      });
      continue;
    }

    if (act.type === "CREATE_EPISODE" && act.episodeIdea) {
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!effectiveOwnerId) continue;

      const createdRes = await createEpisodeFromDirectorAction({
        ownerId: effectiveOwnerId,
        preferredSeriesId: project?.seriesId ?? preferredSeriesId,
        action: act,
        fallbackDefaults: project
          ? {
            visualStyle: project.visualStyle,
            genre: project.genre,
            tone: project.tone,
            dialogueMode: project.dialogueMode,
            aspectRatio: project.aspectRatio,
            storyLanguage: project.storyLanguage,
          }
          : undefined,
      });

      if (createdRes.createdEpisode && createdRes.executedAction) {
        createdEpisode = createdRes.createdEpisode;
        executed.push(createdRes.executedAction);
      }
      if ((createdRes as { clarificationQuestion?: string }).clarificationQuestion) {
        clarificationNote = (createdRes as { clarificationQuestion?: string }).clarificationQuestion;
      }
      continue;
    }

    if (act.type === "IMPORT_CINEMA_STORYBOARD") {
      const targetProjId = act.targetProjectId || project?.id;
      if (!targetProjId || !act.rawStoryboard) continue;

      const imp = await importMasterStoryboardToProject({
        projectId: targetProjId,
        rawStoryboard: act.rawStoryboard,
        overrideTitle: act.episodeTitle,
      });

      executed.push({
        type: "IMPORT_CINEMA_STORYBOARD",
        episodeTitle: imp.title,
        details: `Imported Master Storyboard onto "${imp.title}" (${imp.chaptersCount} scenes, ${imp.shotsCount} shots, ${imp.assetsCount} Continuity Bible assets)`,
      });
      continue;
    }

    if (act.type === "IMPORT_CLIP_PROMPTS") {
      const targetProjId = act.targetProjectId || project?.id;
      if (!targetProjId) continue;

      const entries =
        act.parsedClips && act.parsedClips.length > 0
          ? act.parsedClips
          : act.rawClipPack
            ? parseClipPromptPack({ rawText: act.rawClipPack })
            : [];

      if (entries.length === 0) continue;

      const merged = await mergeClipPromptPackIntoProject({
        projectId: targetProjId,
        entries,
      });

      executed.push({
        type: "IMPORT_CLIP_PROMPTS",
        details: `Merged ${merged.updatedCount + merged.createdCount} clip prompt(s) (${merged.matchedBeats.slice(0, 6).join(", ")}${merged.matchedBeats.length > 6 ? "..." : ""}) with full dialogue & Video I2V prompts`,
      });
      continue;
    }

    if (act.type === "UPDATE_PROJECT_SETTINGS") {
      const targetProjId = act.targetProjectId || project?.id;
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!targetProjId || !effectiveOwnerId) continue;

      let nextSeriesId = act.seriesId;
      let resolvedSeriesTitle = act.channelTitle;
      if (!nextSeriesId && act.channelTitle) {
        const seriesList = await prisma.series.findMany({ where: { ownerId: effectiveOwnerId } });
        const matched = resolveChannelFromText(act.channelTitle, seriesList);
        if (matched) {
          nextSeriesId = matched.id;
          resolvedSeriesTitle = matched.title;
        }
      }

      const seriesRecord = nextSeriesId
        ? await prisma.series.findFirst({ where: { id: nextSeriesId, ownerId: effectiveOwnerId } })
        : null;

      await prisma.project.update({
        where: { id: targetProjId },
        data: {
          ...(seriesRecord ? { seriesId: seriesRecord.id, workflowModule: seriesRecord.workflowModule || undefined, creativeProfileJson: seriesRecord.creativeProfileJson || undefined } : {}),
          ...(act.episodeTitle ? { title: act.episodeTitle } : {}),
          ...(typeof act.episodeNumber === "number" ? { episodeNumber: act.episodeNumber } : {}),
          ...(act.aspectRatio ? { aspectRatio: act.aspectRatio as any } : {}),
          ...(act.storyLanguage ? { storyLanguage: act.storyLanguage } : {}),
          ...(act.visualStyle ? { visualStyle: act.visualStyle as any } : {}),
          ...(act.dialogueMode ? { dialogueMode: act.dialogueMode as any } : {}),
        },
      });

      executed.push({
        type: "UPDATE_PROJECT_SETTINGS",
        details: [
          resolvedSeriesTitle ? `Channel: ${resolvedSeriesTitle}` : "",
          act.episodeNumber ? `Ep #${act.episodeNumber}` : "",
          act.episodeTitle ? `Title: "${act.episodeTitle}"` : "",
        ]
          .filter(Boolean)
          .join(" · ") || "Updated project channel & episode settings",
      });
      continue;
    }

    if (act.type === "REVISE_EPISODE") {
      const targetProjId = act.targetProjectId || project?.id;
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!targetProjId || !effectiveOwnerId) continue;

      const targetProj =
        project && project.id === targetProjId
          ? project
          : await prisma.project.findUnique({
            where: { id: targetProjId },
            include: { series: true },
          });
      const targetWfId = targetProj
        ? resolveProjectCreativeProfile(targetProj, targetProj.series).module.id
        : "inedible-kitchen";

      if (targetWfId !== "inedible-kitchen") {
        const rawSb =
          act.rawStoryboard ||
          (act.episodeIdea && hasMasterStoryboardStructure(act.episodeIdea) ? act.episodeIdea : undefined);
        if (rawSb) {
          const imp = await importMasterStoryboardToProject({
            projectId: targetProjId,
            rawStoryboard: rawSb,
            overrideTitle: act.episodeTitle,
          });
          executed.push({
            type: "IMPORT_CINEMA_STORYBOARD",
            episodeTitle: imp.title,
            details: `Imported Master Storyboard onto "${imp.title}" (${imp.chaptersCount} scenes, ${imp.shotsCount} shots, ${imp.assetsCount} Continuity Bible assets)`,
          });
        } else {
          if (act.episodeTitle || act.episodeIdea || act.targetRuntime) {
            await prisma.project.update({
              where: { id: targetProjId },
              data: {
                ...(act.episodeTitle ? { title: act.episodeTitle } : {}),
                ...(act.episodeIdea ? { sourceIdea: act.episodeIdea } : {}),
                ...(act.targetRuntime ? { targetRuntime: act.targetRuntime } : {}),
              },
            });
          }
          const pkg = await orchestrateProjectProductionPackage({
            projectId: targetProjId,
            ownerId: effectiveOwnerId,
            useMock: options?.useMock,
          });
          executed.push({
            type: "ORCHESTRATE_PRODUCTION",
            episodeTitle: act.episodeTitle || targetProj?.title,
            details: `Updated "${act.episodeTitle || targetProj?.title || "Project"}" on ${pkg.workflowModule} (${pkg.scenesCount} scenes, ${pkg.shotsCount} clips, ${pkg.assetsCount} Bible assets)`,
          });
        }
        continue;
      }

      const revised = await reviseSeriesEpisodeInPlace({
        ownerId: effectiveOwnerId,
        projectId: targetProjId,
        title: act.episodeTitle,
        sourceIdea: act.episodeIdea || project?.sourceIdea || "",
        targetRuntime: act.targetRuntime,
        dishName: act.dishName,
        comparisonTable: act.comparisonTable,
        equipmentKit: act.equipmentPlan,
        sceneCount: act.sceneCount,
        transformationDesign: act.transformationDesign,
      });

      const orch = await orchestrateDirectorTransformationApproval({
        projectId: targetProjId,
        userId: effectiveOwnerId,
      });
      if (orch.clarificationQuestion) {
        clarificationNote = orch.clarificationQuestion;
      }

      executed.push({
        type: "REVISE_EPISODE",
        episodeTitle: revised.episode?.title,
        details: orch.needsClarification
          ? `Updated "${revised.episode?.title || "Episode"}" in-place (Transformation held in DRAFT)`
          : `Updated "${revised.episode?.title || "Episode"}" in-place (${revised.sceneCount} scenes, ${revised.episode?.targetRuntime ?? act.targetRuntime ?? 20}s, prompts recompiled)`,
      });
      continue;
    }

    if (act.type === "CREATE_PROJECT" && act.episodeIdea) {
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!effectiveOwnerId) continue;

      const createdProj = await createStandaloneProjectFromDirector({
        ownerId: effectiveOwnerId,
        title: act.episodeTitle || "New AI Film Project",
        sourceIdea: act.episodeIdea,
        workflowModuleId: act.workflowModule || "general-cinema",
        seriesId: act.seriesId,
        visualStyle: act.visualStyle,
        dialogueMode: act.dialogueMode,
        aspectRatio: act.aspectRatio,
        storyLanguage: act.storyLanguage,
        targetRuntime: act.targetRuntime,
      });

      let pipelineDetails = "Project created in Studio";
      try {
        const pkg = await orchestrateProjectProductionPackage({
          projectId: createdProj.id,
          ownerId: effectiveOwnerId,
          useMock: options?.useMock,
        });
        pipelineDetails = `Created "${createdProj.title}" (${pkg.workflowModule}) and built ${pkg.scenesCount} scenes, ${pkg.shotsCount} clips, and ${pkg.assetsCount} Bible assets`;
      } catch (err) {
        logger.warn({ err, projectId: createdProj.id }, "Director CREATE_PROJECT deferred auto-pipeline");
        pipelineDetails = `Created "${createdProj.title}" (${createdProj.workflowModule || "general-cinema"}). Open Studio or configure a text provider to generate its screenplay & storyboard.`;
      }

      createdEpisode = {
        id: createdProj.id,
        title: createdProj.title,
        episodeNumber: 1,
        url: `/projects/${createdProj.id}/storyboard`,
      };
      executed.push({
        type: "CREATE_PROJECT",
        episodeTitle: createdProj.title,
        workflowModule: act.workflowModule,
        details: pipelineDetails,
      });
      continue;
    }

    if (act.type === "RESOLVE_TRANSFORMATION_CLARIFICATION") {
      const targetProjId = act.targetProjectId || project?.id;
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!targetProjId || !effectiveOwnerId) continue;

      let textProv = null;
      let textModel: string | null = null;
      if (!options?.useMock && process.env.E2E_MOCK_PROVIDERS !== "1") {
        try {
          const resolvedProv = await resolveTextProvider(effectiveOwnerId, false);
          textProv = resolvedProv.provider;
          textModel = resolvedProv.modelId;
        } catch {
          textProv = null;
        }
      }

      const clarRes = await applyDirectorTransformationClarification({
        projectId: targetProjId,
        userId: effectiveOwnerId,
        userMessage: options?.clarificationText || act.actionDescription || "",
        provider: textProv,
        modelId: textModel,
      });

      if (clarRes.clarificationQuestion) {
        clarificationNote = clarRes.clarificationQuestion;
      }

      if (clarRes.approved) {
        try {
          const sceneCount = await prisma.scene.count({ where: { projectId: targetProjId } });
          if (sceneCount === 0 || options?.useMock) {
            await orchestrateProjectProductionPackage({
              projectId: targetProjId,
              ownerId: effectiveOwnerId,
              useMock: options?.useMock,
            });
          }
        } catch (err) {
          logger.warn({ err, projectId: targetProjId }, "Post-clarification pipeline continuation skipped");
        }
      }

      executed.push({
        type: "RESOLVE_TRANSFORMATION_CLARIFICATION",
        details: clarRes.summary,
      });
      continue;
    }

    if (act.type === "ORCHESTRATE_PRODUCTION") {
      const targetProjId = act.targetProjectId || project?.id;
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!targetProjId || !effectiveOwnerId) continue;

      const pkg = await orchestrateProjectProductionPackage({
        projectId: targetProjId,
        ownerId: effectiveOwnerId,
        useMock: options?.useMock,
      });
      executed.push({
        type: "ORCHESTRATE_PRODUCTION",
        details: `Coordinated Story, Bible (${pkg.assetsCount} assets) and Storyboard (${pkg.scenesCount} scenes, ${pkg.shotsCount} clips) on ${pkg.workflowModule}`,
      });
      continue;
    }

    if (act.type === "PROPOSE_PAID_GENERATION") {
      executed.push({
        type: "PROPOSE_PAID_GENERATION",
        proposedEpisodePlan: act.proposedEpisodePlan,
        details: act.details || "Prepared generation plan — awaiting explicit paid confirmation",
      });
      continue;
    }

    if (act.type === "EXECUTE_PAID_GENERATION") {
      const targetProjId = act.targetProjectId || project?.id;
      const effectiveOwnerId = ownerId || project?.ownerId;
      if (!targetProjId || !effectiveOwnerId) continue;

      const genRes = await prepareOrExecuteMediaGenerationFromDirector({
        projectId: targetProjId,
        ownerId: effectiveOwnerId,
        kind: act.paidKind || "VIDEO_GENERATION",
        preferredImageProvider: act.preferredImageProvider,
        confirmed: Boolean(options?.confirmPaidGeneration),
        useMock: options?.useMock,
      });

      if (!genRes.executed && genRes.confirmationSummary) {
        paidConfirmation = genRes.confirmationSummary;
        clarificationNote = `Paid confirmation required for ${genRes.confirmationSummary.providerLabel} (${genRes.confirmationSummary.modelId}) — ${genRes.confirmationSummary.estimatedCostNote}.`;
      } else {
        paidConfirmation = genRes.confirmationSummary;
        executed.push({
          type: "EXECUTE_PAID_GENERATION",
          details: `Queued ${genRes.queuedCount ?? 0} ${act.paidKind === "IMAGE_GENERATION" ? "image" : "video"} job(s) (${genRes.reusedCount ?? 0} existing reused)`,
        });
      }
      continue;
    }

    if (!project || !ctx) continue;

    // 1. Process UPDATE_SHOT actions (per-clip dialogue, prompt, camera & continuity edits)
    if (act.type === "UPDATE_SHOT") {
      let targetScene: any;
      let targetShot: any;

      if (act.beatCode) {
        const prefixRe = new RegExp(`^\\s*${act.beatCode.replace(".", "\\.")}(?:\\s|\\(|$)`);
        for (const sc of project.scenes) {
          const found = sc.shots.find((sh: any) => prefixRe.test(sh.actionDescription));
          if (found) {
            targetScene = sc;
            targetShot = found;
            break;
          }
        }
        if (!targetShot) {
          const [scNumStr, shNumStr] = act.beatCode.split(".");
          const scNum = parseInt(scNumStr, 10);
          const shNum = parseInt(shNumStr, 10);
          targetScene = project.scenes.find((s: any) => s.sceneNumber === scNum);
          targetShot = targetScene?.shots.find((sh: any) => sh.shotNumber === shNum);
        }
      } else if (act.sceneNumber) {
        targetScene = project.scenes.find((s: any) => s.sceneNumber === act.sceneNumber);
        if (targetScene) {
          targetShot =
            targetScene.shots.find((sh: any) => sh.shotNumber === (act.shotNumber ?? 1)) ||
            targetScene.shots[0];
        }
      }

      if (targetShot && targetScene) {
        await recompileSingleShotWithChannelRules({
          shot: targetShot,
          scene: targetScene,
          project,
          ctx,
          overrides: {
            ...(act.actionDescription !== undefined ? { actionDescription: act.actionDescription } : {}),
            ...(act.dialogue !== undefined ? { dialogue: act.dialogue } : {}),
            ...(act.voiceover !== undefined ? { voiceover: act.voiceover } : {}),
            ...(act.audioScript !== undefined ? { audioPrompt: act.audioScript } : {}),
            ...(act.shotSize !== undefined ? { shotSize: act.shotSize } : {}),
            ...(act.cameraMovement !== undefined ? { cameraMovement: act.cameraMovement } : {}),
            ...(act.lighting !== undefined ? { lighting: act.lighting } : {}),
            ...(act.targetDurationSeconds !== undefined ? { targetDurationSeconds: act.targetDurationSeconds } : {}),
          },
        });

        const label =
          act.beatCode || `${targetScene.sceneNumber}.${targetShot.shotNumber}`;
        executed.push({
          type: "UPDATE_SHOT",
          sceneNumber: targetScene.sceneNumber,
          shotNumber: targetShot.shotNumber,
          beatCode: label,
          details: `Updated Clip ${label}${act.dialogue !== undefined ? ` dialogue` : ""} and recompiled still + Video (I2V) prompts`,
        });
      }
      continue;
    }

    // 2. Process UPDATE_SCENE actions
    if (act.type === "UPDATE_SCENE" && act.sceneNumber) {
      const scene = project.scenes.find((s) => s.sceneNumber === act.sceneNumber);
      if (scene) {
        const newAction = act.actionDescription || scene.actionSummary;
        const newHeading = act.heading || scene.heading;

        await prisma.scene.update({
          where: { id: scene.id },
          data: {
            actionSummary: newAction,
            heading: newHeading,
          },
        });

        for (const shot of scene.shots) {
          await recompileSingleShotWithChannelRules({
            shot,
            scene: { ...scene, heading: newHeading, actionSummary: newAction },
            project,
            ctx,
            overrides: {
              ...(act.actionDescription && scene.shots.length === 1
                ? { actionDescription: act.actionDescription }
                : {}),
              ...(act.dialogue !== undefined ? { dialogue: act.dialogue } : {}),
              ...(act.voiceover !== undefined ? { voiceover: act.voiceover } : {}),
              ...(act.audioScript !== undefined ? { audioPrompt: act.audioScript } : {}),
            },
          });
        }

        const screenplayArtifact = project.storyArtifacts[0];
        const latestVersion = screenplayArtifact?.versions[0];
        if (latestVersion?.contentText) {
          try {
            const spData = JSON.parse(latestVersion.contentText);
            if (Array.isArray(spData.scenes)) {
              const spScene = spData.scenes.find(
                (s: any) => s.sceneNumber === act.sceneNumber
              );
              if (spScene) {
                if (act.actionDescription) spScene.action = act.actionDescription;
                if (act.heading) spScene.heading = act.heading;
                if (act.audioScript) spScene.audioScript = act.audioScript;
                await prisma.artifactVersion.update({
                  where: { id: latestVersion.id },
                  data: { contentText: JSON.stringify(spData, null, 2) },
                });
              }
            }
          } catch (e) {
            logger.warn({ err: e }, "Failed to update screenplay artifact JSON");
          }
        }

        executed.push({
          type: "UPDATE_SCENE",
          sceneNumber: act.sceneNumber,
          details: `Updated Scene ${act.sceneNumber} action description and recompiled shot prompts`,
        });
      }
    }

    // 2. Process ALIGN_PROP_CONTINUITY actions
    if (act.type === "ALIGN_PROP_CONTINUITY" && act.sceneNumbers && act.propDescription) {
      for (const scNum of act.sceneNumbers) {
        const scene = project.scenes.find((s) => s.sceneNumber === scNum);
        if (scene) {
          const enhancedAction = `${scene.actionSummary}. [PROP LOCK]: Strictly uses ${act.propDescription}.`;
          await prisma.scene.update({
            where: { id: scene.id },
            data: { actionSummary: enhancedAction },
          });

          for (const shot of scene.shots) {
            const compiled = compileCinematicPrompt({
              actionDescription: enhancedAction,
              heroPropLock: act.propDescription,
              aspectRatio: project.aspectRatio,
              visualStyle: project.visualStyle,
              sourceIdea: project.sourceIdea,
              genre: project.genre,
              tone: project.tone,
              targetDurationSeconds: shot.targetDurationSeconds,
              ...ctx,
            });

            await prisma.shot.update({
              where: { id: shot.id },
              data: {
                actionDescription: enhancedAction,
                imagePrompt: compiled.fluxStillPrompt,
                videoPrompt: compiled.googleFlowPrompt,
                negativeConstraints: compiled.universalNegativePrompt,
              },
            });
          }
        }
      }
      executed.push({
        type: "ALIGN_PROP_CONTINUITY",
        sceneNumbers: act.sceneNumbers,
        propDescription: act.propDescription,
        details: `Prop architecture locked across scenes ${act.sceneNumbers.join(", ")}`,
      });
    }

    // 3. Process RECOMPILE_PROMPTS actions
    if (act.type === "RECOMPILE_PROMPTS") {
      const targetScenes = act.sceneNumber
        ? project.scenes.filter((s) => s.sceneNumber === act.sceneNumber)
        : project.scenes;

      if (ctx.locationDescription && ctx.locationDescription !== project.studioEnvironment) {
        await prisma.project.update({
          where: { id: project.id },
          data: { studioEnvironment: ctx.locationDescription },
        });
      }

      for (const sc of targetScenes) {
        if (ctx.locationDescription && /dark\s+walnut/i.test(sc.location || "")) {
          await prisma.scene.update({
            where: { id: sc.id },
            data: {
              location: ctx.locationDescription,
              heading: sc.heading.replace(/DARK WALNUT END-GRAIN BUTCHER BLOCK/gi, "BRIGHT SUNLIT OAK BUTCHER BLOCK"),
            },
          });
        }

        for (const shot of sc.shots) {
          await recompileSingleShotWithChannelRules({
            shot,
            scene: sc,
            project,
            ctx,
          });
        }
      }
      executed.push({
        type: "RECOMPILE_PROMPTS",
        sceneNumber: act.sceneNumber,
        details: act.sceneNumber
          ? `Recompiled cinematic prompts for Scene ${act.sceneNumber}`
          : "Recompiled cinematic prompts for all scenes in project",
      });
    }
  }

  let qcReport: RapidAsmrQcReport | undefined;
  const projectWfId = project
    ? resolveProjectCreativeProfile(project, project.series).module.id
    : "general-cinema";
  if (project && projectWfId === "inedible-kitchen") {
    const updatedScenes = await prisma.scene.findMany({
      where: { projectId: project.id },
      orderBy: { sceneNumber: "asc" },
      include: { shots: { orderBy: { shotNumber: "asc" } } },
    });

    qcReport = auditRapidAsmrProject(
      updatedScenes.map((s) => ({
        sceneNumber: s.sceneNumber,
        heading: s.heading,
        location: s.location,
        action: s.shots[0]?.actionDescription || s.actionSummary,
        estimatedDurationSeconds: s.estimatedDurationSeconds,
      })),
      {
        title: project.title,
        description: project.description,
        sourceIdea: project.sourceIdea,
        visualStyle: project.visualStyle,
        genre: project.genre,
        dialogueMode: project.dialogueMode,
        seriesSlug: project.series?.slug,
      }
    );

    if (
      actions.some(
        (a) =>
          a.type === "AUDIT_QC" ||
          a.type === "UPDATE_SCENE" ||
          a.type === "RECOMPILE_PROMPTS" ||
          a.type === "ALIGN_PROP_CONTINUITY" ||
          a.type === "REVISE_EPISODE"
      )
    ) {
      executed.push({
        type: "AUDIT_QC",
        details: `ASMR QC Audit score: ${qcReport.overallScore}/100 (${qcReport.rating})`,
      });
    }
  }

  return { executed, qcReport, createdEpisode, clarificationNote } as {
    executed: DirectorAction[];
    qcReport?: RapidAsmrQcReport;
    createdEpisode?: CreatedEpisodeLink;
    clarificationNote?: string;
  };
}

function buildHeuristicEpisodeProposal(
  userMessage: string,
  defaultNextEpNum: number
): { reply: string; proposal: ProposedEpisodePlan } {
  const epMatch = userMessage.match(/\b(?:episode|ep)\s*#?\s*(\d+)\b/i);
  const episodeNumber = epMatch ? Number(epMatch[1]) : defaultNextEpNum;

  const runtimeMatch = userMessage.match(/\b(\d+)\s*(?:s|sec|seconds)\b/i);
  const sceneMatch = userMessage.match(/\b(\d+)\s*scenes?\b/i);
  const requestedSceneNum = sceneMatch ? Number(sceneMatch[1]) : 8;
  // Built-in rule for theinediblekitchen ASMR ONLY: 8 scenes (60s) minimum per episode
  const targetRuntime = runtimeMatch
    ? Math.max(60, Math.min(90, Number(runtimeMatch[1])))
    : 60;
  const sceneCount = Math.max(8, Math.min(12, requestedSceneNum));

  const lower = userMessage.toLowerCase();
  const isCricket = /\b(cricket|bat|ball)\b/i.test(lower);

  if (isCricket) {
    const dishName = "Smoked Willow-Wood Biryani & Spicy Leather-Ball Masala Kofta";
    const identicalHandiPot =
      "identical deep wide-mouth bulbous hammered brass biryani dum handi pot with curved rolled brass rim and dimpled surface (zero side wok handles, stationary heavy stove burner)";
    const equipmentPlan: EquipmentPlan = {
      prepTools:
        "heavy Damascus steel cleaver, razor wood plane, stainless box grater, Indian mixie & granite stone mortar-and-pestle",
      searingVessel: identicalHandiPot,
      mainCookingVessel: identicalHandiPot,
      utensils: "long-handled flat perforated brass biryani karchhi ladle",
      servingPlatter: "wide embossed brass biryani thaal platter & brass tasting spoon",
    };
    const comparisonTable: ComparisonRow[] = [
      {
        realElement: "Long-grain Basmati rice / Crispy fried onions",
        inedibleCounterpart: "Fine English willow wood shavings & golden bat-grain splinters",
        cookingMethod: "Hand-planed & flash-crisped in hammered brass dum handi (no tawa/wok)",
        cookingVessel: "Razor wood plane & Hammered brass dum handi pot",
      },
      {
        realElement: "Spiced Tandoori Seekh / Meat skewers",
        inedibleCounterpart: "Stripped rubber bat grip sleeves & cane handle slivers",
        cookingMethod: "Cleaver slice & spiced sauté inside hammered brass dum handi",
        cookingVessel: "Damascus cleaver & Hammered brass dum handi pot",
      },
      {
        realElement: "Stuffed Masala Meatballs / Kofta",
        inedibleCounterpart: "Cracked red stitched leather cricket ball halves & cork/twine core",
        cookingMethod: "Cleaver split + slow-braised in bubbling masala dum handi",
        cookingVessel: "Damascus cleaver & Hammered brass dum handi pot",
      },
      {
        realElement: "Ghee Tadka & Aromatic Garnish",
        inedibleCounterpart: "Crushed cork crumbles, white seam thread & ground grip spice",
        cookingMethod: "Mixie/mortar grind + brass tadka tempering & dum steam seal",
        cookingVessel: "Indian mixie + brass biryani ladle & dum handi lid",
      },
    ];

    const tableMd = [
      "| Real Dish Element | Inedible Cricket Component | Cooking Method | Vessel / Equipment |",
      "|---|---|---|---|",
      ...comparisonTable.map(
        (r) => `| ${r.realElement} | ${r.inedibleCounterpart} | ${r.cookingMethod} | ${r.cookingVessel || equipmentPlan.mainCookingVessel} |`
      ),
    ].join("\n");

    const proposal: ProposedEpisodePlan = {
      episodeNumber,
      title: `Episode ${episodeNumber}: Cricket Bat & Leather Ball Feast (ASMR)`,
      sourceIdea: `The Shadow Alchemist transforms a vintage English willow cricket bat and stitched red leather cricket ball into ${dishName}. ${comparisonTable
        .map((r) => `${r.inedibleCounterpart} -> ${r.realElement}`)
        .join("; ")}.`,
      dishName,
      targetRuntime,
      sceneCount,
      comparisonTable,
      equipmentPlan,
      transformationDesign: discoverTransformationDesignDeterministic({
        title: `Episode ${episodeNumber}: Cricket Bat & Leather Ball Feast (ASMR)`,
        sourceIdea: `The Shadow Alchemist transforms a vintage English willow cricket bat and stitched red leather cricket ball into ${dishName}.`,
        targetRuntimeSeconds: targetRuntime,
        dishNameOverride: dishName,
        comparisonTable,
        equipmentKit: equipmentPlan,
      }),
    };

    const reply = `Great idea! Before I update **Episode ${episodeNumber}**, let's align on the dish, authentic cooking vessels, and equipment first:

### 1. Recommended Dish Concept
**${dishName}**
*(Or if you prefer **Crispy Willow-Shaving Tempura & Cricket Ball Samosa** or **Cricket Kothu Parotta**, just tell me!)*

### 2. Comparison Table & Equipment Mapping
${tableMd}

### 3. Locked Vessel & Equipment Kit (Consistent Across All Scenes)
- **Prep Tools**: ${equipmentPlan.prepTools}
- **Searing / Tadka Vessel**: ${equipmentPlan.searingVessel} *(no flat street tawa)*
- **Main Cooking Vessel**: ${equipmentPlan.mainCookingVessel}
- **Utensils & Serving**: ${equipmentPlan.utensils} → ${equipmentPlan.servingPlatter}

### 4. Viral Shorts Pacing & Audio Plan
- **0:00 - 0:03 Pre-Scene Hook**: Macro cleaver slam splitting the red leather cricket ball + willow bat shavings at 0.0s (-1dB high-gain Foley).
- **Recommended Structure**: **${sceneCount} scenes · ${targetRuntime}s** (${sceneCount >= 8
        ? "expanded high-prep workflow: slam harvest -> spice grinding -> precision dicing & grating -> cleaver chopping & marinade -> brass lagan tempering tadka -> dum handi masala reduction -> sealed dum pot steam -> hero platter reveal"
        : "5 high-density scenes"
      }).

Would you like to change the dish, swap any components in the table, or adjust the runtime? When you're happy with it, click **Approve** below (or reply **"Approved"**).`;

    return { reply, proposal };
  }

  let subject = userMessage
    .replace(/\b(?:for|in)\s+(?:episode|ep)\s*#?\s*\d+\b/gi, "")
    .replace(/\b(?:i am going to|i want to|please|can you|could you|let'?s|we should)\b/gi, "")
    .replace(/\b(?:plan|create|make|start|launch|generate|build|new)\b/gi, "")
    .replace(/\b(?:the\s+)?(?:project|episode)\b/gi, "")
    .replace(/\b(?:for\s+this|for\s+it|for\s+that|about|with)\b/gi, "")
    .replace(/[,?.!]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!subject || subject.length < 3) subject = "Custom Hardware";

  const formattedSubject = subject.replace(/\b\w/g, (c) => c.toUpperCase());
  const isDessertSubject =
    /\b(chocolate|cocoa|cacao|dessert|truffle|ganache|pastry|patisserie|confection(?:ery)?|wafer|praline|mousse|caramel|cake|tart|typewriter)\b/i.test(
      userMessage,
    );
  const dishName = isDessertSubject
    ? `${formattedSubject} Sculpted Chocolate Machine Dessert`
    : `${formattedSubject} Signature Sizzling Crunch Feast`;
  const equipmentPlan: EquipmentPlan = isDessertSubject
    ? {
      prepTools:
        "Damascus chef knife, precision jeweler drivers, granite mortar-and-pestle & cold Carrara marble slab",
      searingVessel: "double-walled copper chocolate tempering bain-marie & brass blowtorch",
      mainCookingVessel:
        "heavy copper ganache melting & tempering kettle with brushed steel pouring spout & custom molds",
      utensils: "angled pastry offset spatula, heavy balloon whisk & fine-mesh cocoa sifter",
      servingPlatter: "obsidian-matte slate dessert plinth trimmed with brushed brass",
    }
    : {
      prepTools: "Damascus chef knife, sharp stainless shears & mixing bowls",
      searingVessel: "wide seasoned cast-iron skillet",
      mainCookingVessel: "deep heavy hammered brass kadai & reduction copper pan",
      utensils: "long brass cooking chopsticks, stainless slotted skimmer & turner",
      servingPlatter: "wide bright ceramic platter & brass tasting fork",
    };
  const comparisonTable: ComparisonRow[] = isDessertSubject
    ? [
      {
        realElement: "Tempered dark-chocolate geometric truffles",
        inedibleCounterpart: `${formattedSubject} circular keys & outer caps`,
        cookingMethod: "Pry off keys, dice cleanly on oak block, dip & temper in glossy dark ganache",
        cookingVessel: equipmentPlan.searingVessel,
      },
      {
        realElement: "Caramelized cocoa brittle & mechanism crunch",
        inedibleCounterpart: `${formattedSubject} internal metallic linkages & frame parts`,
        cookingMethod: "Unbolt linkages, crush in granite mortar-and-pestle & torch-caramelize",
        cookingVessel: equipmentPlan.mainCookingVessel,
      },
      {
        realElement: "Spun espresso-chocolate wafer ribbons",
        inedibleCounterpart: `${formattedSubject} ribbon bands & sculpted shell strips`,
        cookingMethod: "Unspool bands, shave curls on marble slab & whisk glossy chocolate emulsion",
        cookingVessel: equipmentPlan.prepTools,
      },
    ]
    : [
      {
        realElement: "Crispy fried base / Noodles",
        inedibleCounterpart: `${formattedSubject} shaved outer shell & wires`,
        cookingMethod: "2X cleaver dice & scorching pan sear",
        cookingVessel: equipmentPlan.searingVessel,
      },
      {
        realElement: "Rich textured bite cubes",
        inedibleCounterpart: `${formattedSubject} dense internal blocks`,
        cookingMethod: "Geometric 1cm dice & golden culinary glaze",
        cookingVessel: equipmentPlan.prepTools,
      },
      {
        realElement: "Rich dipping chutney / Gravy",
        inedibleCounterpart: `Melted translucent ${formattedSubject} glaze reduction`,
        cookingMethod: "Copper/brass reduction pour",
        cookingVessel: equipmentPlan.mainCookingVessel,
      },
    ];

  const tableMd = [
    "| Real Dish Element | Inedible Component | Cooking Method | Vessel / Equipment |",
    "|---|---|---|---|",
    ...comparisonTable.map(
      (r) => `| ${r.realElement} | ${r.inedibleCounterpart} | ${r.cookingMethod} | ${r.cookingVessel || equipmentPlan.mainCookingVessel} |`
    ),
  ].join("\n");

  const proposal: ProposedEpisodePlan = {
    episodeNumber,
    title: `Episode ${episodeNumber}: ${formattedSubject} Feast (ASMR)`,
    sourceIdea: `The Shadow Alchemist transforms ${subject} into ${dishName}.`,
    dishName,
    targetRuntime,
    sceneCount,
    comparisonTable,
    equipmentPlan,
    transformationDesign: discoverTransformationDesignDeterministic({
      title: `Episode ${episodeNumber}: ${formattedSubject} Feast (ASMR)`,
      sourceIdea: `The Shadow Alchemist transforms ${subject} into ${dishName}.`,
      targetRuntimeSeconds: targetRuntime,
      dishNameOverride: dishName,
      comparisonTable,
      equipmentKit: equipmentPlan,
    }),
  };

  const reply = `Let's plan **Episode ${episodeNumber}** together before creating any files:

### 1. Proposed Dish
**${dishName}** *(Tell me if you'd prefer Biryani, Samosa, Idiyappam, Tempura, or Street Tawa style!)*

### 2. Comparison Table & Equipment Mapping
${tableMd}

### 3. Locked Vessel & Equipment Kit
- **Prep Tools**: ${equipmentPlan.prepTools}
- **Searing / Main Vessel**: ${equipmentPlan.searingVessel} → ${equipmentPlan.mainCookingVessel}
- **Utensils & Serving**: ${equipmentPlan.utensils} → ${equipmentPlan.servingPlatter}

### 4. Shorts Retention & Audio Setup
- **Pre-Scene Hook (0:00 - 0:03)**: Tight macro slam at 0.0s + -1dB high-gain close-mic Foley.
- **Structure**: **${sceneCount} scenes · ${targetRuntime}s**.

Tell me what dish or changes you want, or click **Approve** when ready!`;

  return { reply, proposal };
}

function isIdeaOrPlanningMessage(userMessage: string): boolean {
  const lower = userMessage.toLowerCase();
  const hasQuestionOrComplaint = /\?|\b(why|how|what|explain|without approval|never speak|discuss|what are|which dish|suggest|idea|plan|going to)\b/i.test(
    lower
  );
  const mentionsNewEpisode = /\b(new episode|next episode|episode\s*\d+|ep\s*\d+|new project|create.*project|create.*episode|cricket|bat.*ball)\b/i.test(
    lower
  );
  return mentionsNewEpisode && (hasQuestionOrComplaint || !isExplicitApprovalMessage(userMessage));
}

function isExplicitApprovalMessage(userMessage: string): boolean {
  const lower = userMessage.trim().toLowerCase();
  if (lower.includes("?") || /\b(why|without|don't|do not|never|how|explain|what)\b/i.test(lower)) {
    return false;
  }
  return (
    /^(yes|yeah|yep|ok|okay|sure|approved?|confirmed?|go ahead|looks good|create it|do it|proceed)\b/i.test(
      lower
    ) ||
    /\b(yes,?\s*create|approved?,?\s*create|go ahead and create|confirm and create)\b/i.test(lower)
  );
}

function buildHeuristicProjectProposal(
  userMessage: string,
  workflowModuleId: WorkflowModuleId
): { reply: string; proposal: ProposedEpisodePlan } {
  const mod = getWorkflowModule(workflowModuleId);
  const profile = mod?.defaultProfile;
  const runtimeMatch = userMessage.match(/\b(\d+)\s*(?:s|sec|seconds)\b/i);
  const targetRuntime = runtimeMatch
    ? Math.min(300, Math.max(15, Number(runtimeMatch[1])))
    : profile?.durationPolicy.defaultEpisodeSeconds ?? 60;
  const titleClean = userMessage
    .replace(/\b(?:create|make|plan|build|start|new|a|an|project|film|movie|video|for|about|please|can you)\b/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 60);
  const title = titleClean ? titleClean.replace(/\b\w/g, (c) => c.toUpperCase()) : `${mod?.displayName ?? "Cinema"} Film`;

  const proposal: ProposedEpisodePlan = {
    episodeNumber: 1,
    title,
    sourceIdea: userMessage,
    dishName: `${mod?.displayName ?? "Cinema"} Production Plan`,
    targetRuntime,
    mode: "CREATE_PROJECT",
    workflowModule: workflowModuleId,
    visualStyle: profile?.visualStyle ?? "PHOTOREALISTIC_CINEMATIC",
    dialogueMode: profile?.audio.mode ?? "CHARACTER_DIALOGUE",
    aspectRatio: profile?.platformAspectRatio ?? "LANDSCAPE_16_9",
    storyLanguage: /\b(tamil|pudukkottai|madurai|chennai|amma)\b/i.test(userMessage)
      ? "Tamil"
      : /\b(hindi)\b/i.test(userMessage)
        ? "Hindi"
        : "English",
  };

  const reply = `Here is your proposed **${mod?.displayName ?? workflowModuleId}** production plan:

- **Project Title:** ${proposal.title}
- **Workflow Profile:** ${mod?.displayName ?? workflowModuleId} (\`${workflowModuleId}\`)
- **Visual Style & Framing:** ${proposal.visualStyle} · ${proposal.aspectRatio}
- **Audio Mode:** ${proposal.dialogueMode} (${proposal.storyLanguage})
- **Target Duration:** ${proposal.targetRuntime}s

When I create this project, I will coordinate the screenplay, Production Bible assets, and Storyboard prompts automatically. Click **Approve & Create** below or reply **"Approved"** to proceed!`;

  return { reply, proposal };
}

/**
 * Handles an incoming chat message with the persistent AI Director Co-Pilot.
 * Works seamlessly in both STUDIO scope (/projects) and PROJECT scope (inside an episode).
 */
export async function handleDirectorChat({
  projectId,
  threadId,
  scope,
  ownerId,
  userMessage,
  attachments,
  approvePlan,
  confirmPaidGeneration,
  useMock,
}: {
  projectId?: string;
  threadId?: string;
  scope?: ThreadScope;
  ownerId: string;
  userMessage: string;
  attachments?: ChatAttachmentUpload[];
  approvePlan?: ProposedEpisodePlan;
  confirmPaidGeneration?: boolean;
  useMock?: boolean;
}): Promise<ChatDirectorResult> {
  const resolvedScope: ThreadScope = scope ?? (projectId ? "PROJECT" : "STUDIO");

  const [thread, catalog] = await Promise.all([
    resolveOrCreateDirectorThread({
      ownerId,
      scope: resolvedScope,
      threadId,
      projectId,
    }),
    getSeriesContextCatalog(ownerId),
  ]);

  const {
    savedMeta: savedAttachments,
    providerInputs: providerAttachments,
    extractedDocuments,
  } = await saveDirectorChatAttachments({
    threadId: thread.id,
    attachments: attachments ?? [],
  });
  const hasAttachments = providerAttachments.length > 0;
  const hasDocuments = extractedDocuments.length > 0;
  const allZipEntries = extractedDocuments.flatMap((d) => d.zipEntries);
  const combinedDocumentText = extractedDocuments
    .map((d) => `=== DOCUMENT: ${d.filename} ===\n${d.extractedText}`)
    .join("\n\n");
  const effectiveCombinedText = [userMessage, combinedDocumentText]
    .filter(Boolean)
    .join("\n\n");

  // Load recent messages from this persistent thread (rolling long-term memory is on thread.memorySummary)
  const allFormatted = await loadFormattedThreadMessages(thread.id);
  const recentMessages = allFormatted.slice(-RECENT_MESSAGE_LIMIT);

  // Recover the latest still-PENDING proposal in this thread
  let pendingProposal: ProposedEpisodePlan | undefined;
  for (let i = allFormatted.length - 1; i >= 0; i--) {
    const m = allFormatted[i];
    if (m.sender === "AI_DIRECTOR" && m.proposedEpisodePlan && m.proposalStatus === "PENDING") {
      pendingProposal = m.proposedEpisodePlan;
      break;
    }
  }

  // Resolve target project ONLY in PROJECT scope (never pollute STUDIO planning with whichever unrelated project was edited last!)
  let activeProject: any = null;
  if (resolvedScope === "PROJECT" && projectId) {
    activeProject = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        scenes: {
          include: { shots: { orderBy: { shotNumber: "asc" } } },
          orderBy: { sceneNumber: "asc" },
        },
        series: {
          include: {
            episodes: {
              select: { episodeNumber: true },
              orderBy: { episodeNumber: "desc" },
              take: 1,
            },
          },
        },
      },
    });
    if (!activeProject) {
      throw new Error(`Project ${projectId} not found.`);
    }
  }

  const activeWorkflow = activeProject
    ? resolveProjectCreativeProfile(activeProject, activeProject.series)
    : null;
  const activeWorkflowId = activeWorkflow?.module.id ?? "inedible-kitchen";

  const pendingUnknownTransformation =
    resolvedScope === "PROJECT" && activeProject && activeWorkflowId === "inedible-kitchen"
      ? await getTransformationArtifactState(activeProject.id)
        .then((st) => Boolean(st.latestVersion && !st.isLatestVersionApproved && st.validation?.hasUnknownFields))
        .catch(() => false)
      : false;
  const aiAskedClarificationRecently = recentMessages.some(
    (m) =>
      m.sender === "AI_DIRECTOR" &&
      /UNKNOWN_NEEDS_INPUT|held the Transformation Design in \*\*Draft\*\*|still need a quick description|clarification/i.test(
        m.message
      )
  );

  const projectText = activeProject
    ? `${activeProject.title} ${activeProject.description || ""} ${activeProject.sourceIdea || ""}`
    : "";
  const detected = detectPhysicalEntities(projectText, activeProject?.sourceIdea);
  const heroObject = detected.inedibleHeroObject || activeProject?.title || "Custom Object";
  const isQuartzProject =
    resolvedScope === "PROJECT" &&
    /\b(quartz|granite|idiyappam|silica|gemstone)\b/i.test(projectText);
  const defaultNextEpNum = catalog.nextEpisodeNumber;

  const currentQc =
    activeProject && activeWorkflowId === "inedible-kitchen"
      ? auditRapidAsmrProject(
        activeProject.scenes.map((s: any) => ({
          sceneNumber: s.sceneNumber,
          heading: s.heading,
          action: s.actionSummary,
        })),
        {
          title: activeProject.title,
          description: activeProject.description,
          sourceIdea: activeProject.sourceIdea,
          visualStyle: activeProject.visualStyle,
          genre: activeProject.genre,
          dialogueMode: activeProject.dialogueMode,
          seriesSlug: activeProject.series?.slug,
        }
      )
      : undefined;

  const lowerMsg = userMessage.toLowerCase();
  const isQuestionOrComplaint = /\?|\b(why|how come|without approval|never speak|explain|what happened)\b/i.test(
    lowerMsg
  );
  const isConditionalOrPrepOnly =
    /\b(?:fetch|show|display|pull up|give me)\b/i.test(lowerMsg) &&
    /\b(?:then i will|before i|first|see what)\b/i.test(lowerMsg) &&
    !/[“"][^"]{2,400}[”"]/.test(userMessage);
  const isHelpToPrepareEdit =
    /\b(?:i want to|like to|need to|going to)\s+(?:edit|change|update|rewrite|fix)\b/i.test(lowerMsg) &&
    /\bcan you help\b|\bhelp me\b/i.test(lowerMsg) &&
    !/[“"][^"]{2,400}[”"]|\b(?:change\s+(?:it|this|clip|scene|shot|script)\s+to|make\s+(?:him|her|them|garudan|mani|selvam)|replace\s+with)\b/i.test(
      lowerMsg
    );
  const hasExplicitEditOrBuildIntent =
    hasDocuments ||
    (!isConditionalOrPrepOnly &&
      !isHelpToPrepareEdit &&
      /\b(?:change|edit|update|rewrite|re-write|replace|fix|modify|set|adjust|add|remove|delete|recompile|convert|rename|link|assign|move|switch|connect|apply|import|save|merge|create|generate|render|build|orchestrate|upgrade|revise|expand|rebuild|regenerate|replan|swap|pitch|plan\s+(?:an?|next|new)\s+episode)\b/i.test(
        lowerMsg
      ));
  const isPureReadOrQuestion =
    !hasExplicitEditOrBuildIntent &&
    (isQuestionOrComplaint ||
      isConditionalOrPrepOnly ||
      isHelpToPrepareEdit ||
      /^\s*(?:have you|did you|do you|can you|could you|are you|will you|tell me|show me|fetch|read|check|verify|list|summarize|explain|what|which|who|where|when|why|how)\b/i.test(
        lowerMsg
      ));

  const shotRefMatch =
    userMessage.match(/\b(?:clip|shot|beat|scene)\s*(\d{1,2}\.\d{1,2})\b/i) ||
    userMessage.match(/\bs(\d{1,2}\.\d{1,2})\b/i) ||
    userMessage.match(/\b(\d{1,2}\.\d{1,2})\b/);
  const requestedBeatCode = shotRefMatch ? shotRefMatch[1] : undefined;
  const focusedClipInfo = (() => {
    if (!requestedBeatCode || !activeProject?.scenes?.length) return undefined;
    const prefixRe = new RegExp(`^\\s*${requestedBeatCode.replace(".", "\\.")}(?:\\s|\\(|$)`);
    for (const sc of activeProject.scenes) {
      for (const sh of sc.shots || []) {
        if (prefixRe.test(sh.actionDescription || "")) {
          return { scene: sc, shot: sh, beatCode: requestedBeatCode, meta: parseShotNegativeMeta(sh.negativeConstraints) };
        }
      }
    }
    const [scNumStr, shNumStr] = requestedBeatCode.split(".");
    const sc = activeProject.scenes.find((s: any) => s.sceneNumber === parseInt(scNumStr, 10));
    const sh = sc?.shots?.find((s: any) => s.shotNumber === parseInt(shNumStr, 10));
    if (!sc || !sh) return undefined;
    return { scene: sc, shot: sh, beatCode: requestedBeatCode, meta: parseShotNegativeMeta(sh.negativeConstraints) };
  })();
  const isExplicitEpisodePlanRequest =
    resolvedScope === "STUDIO" ||
    !activeProject ||
    activeProject.scenes.length === 0 ||
    /\b(?:new episode|next episode|episode\s*\d+\s+(?:plan|idea|pitch|proposal)|create\s+(?:a\s+|new\s+)?(?:project|episode)|rebuild|regenerate|replan|propose\s+(?:a\s+)?(?:new|full|entire)\s+(?:episode|storyboard|plan)|(?:to\s*)?(?:8|eight|five|5)\s*scenes?|60s|180s)\b/i.test(
      lowerMsg
    );
  let proposedActions: DirectorAction[] = [];
  let aiReply = "";
  let proposedEpisodePlan: ProposedEpisodePlan | undefined;

  // 1. Explicit Approval Gate for Creating / Revising / Paid Generation
  const planToCreate =
    approvePlan || (isExplicitApprovalMessage(userMessage) ? pendingProposal : undefined);

  if (planToCreate) {
    if (planToCreate.paidConfirmationRequest) {
      const reqPaid = planToCreate.paidConfirmationRequest;
      const isConfirmed = Boolean(confirmPaidGeneration || isExplicitApprovalMessage(userMessage));
      if (isConfirmed) {
        proposedActions.push({
          type: "EXECUTE_PAID_GENERATION",
          targetProjectId: planToCreate.targetProjectId || activeProject?.id,
          paidKind: reqPaid.kind,
          preferredImageProvider: reqPaid.preferredImageProvider,
        });
        aiReply = `Confirmed! Dispatching ${reqPaid.count} ${reqPaid.kind === "IMAGE_GENERATION" ? "image" : "video"} generation job(s) on **${reqPaid.providerLabel} (${reqPaid.modelId})**.`;
      } else {
        aiReply = `Explicit confirmation is required before running **${reqPaid.providerLabel} (${reqPaid.modelId})** (${reqPaid.estimatedCostNote}). Click **Confirm Paid Generation** or reply **"Confirmed"** to proceed.`;
      }
    } else if (
      (planToCreate.rawStoryboard || planToCreate.rawClipPack || (planToCreate.parsedClips && planToCreate.parsedClips.length > 0)) &&
      (planToCreate.targetProjectId || activeProject?.id)
    ) {
      const targetProjId = planToCreate.targetProjectId || activeProject?.id;
      const impTitle = planToCreate.title || activeProject?.title || "Episode";
      if (planToCreate.seriesId || planToCreate.channelTitle || planToCreate.episodeNumber) {
        proposedActions.push({
          type: "UPDATE_PROJECT_SETTINGS",
          targetProjectId: targetProjId,
          seriesId: planToCreate.seriesId,
          channelTitle: planToCreate.channelTitle,
          episodeTitle: impTitle,
          episodeNumber: planToCreate.episodeNumber,
        });
      }
      if (planToCreate.rawStoryboard) {
        proposedActions.push({
          type: "IMPORT_CINEMA_STORYBOARD",
          targetProjectId: targetProjId,
          episodeTitle: impTitle,
          rawStoryboard: planToCreate.rawStoryboard,
        });
      }
      if (planToCreate.rawClipPack || (planToCreate.parsedClips && planToCreate.parsedClips.length > 0)) {
        proposedActions.push({
          type: "IMPORT_CLIP_PROMPTS",
          targetProjectId: targetProjId,
          rawClipPack: planToCreate.rawClipPack,
          parsedClips: planToCreate.parsedClips,
        });
      }
      aiReply = `Approved! Updated **${impTitle}** cleanly with all storyboard beats, Tamil/English dialogue, and Video (I2V) prompts.`;
    } else if (
      (() => {
        const planCh = planToCreate.seriesId
          ? catalog.channels.find((c) => c.id === planToCreate.seriesId)
          : planToCreate.channelTitle
            ? resolveChannelFromText(planToCreate.channelTitle, catalog.channels)
            : resolveChannelFromText(
              `${planToCreate.title} ${planToCreate.sourceIdea} ${userMessage}`,
              catalog.channels
            );
        const isInedibleApprovedPlan =
          planCh?.workflowModule === "inedible-kitchen" ||
          planToCreate.workflowModule === "inedible-kitchen" ||
          Boolean(planToCreate.comparisonTable && planToCreate.comparisonTable.length > 0) ||
          Boolean(planToCreate.equipmentPlan?.mainCookingVessel) ||
          /\(\s*asmr\s*\)/i.test(planToCreate.title || "");
        return (
          !isInedibleApprovedPlan &&
          (planToCreate.mode === "CREATE_PROJECT" ||
            (planToCreate.workflowModule && planToCreate.workflowModule !== "inedible-kitchen"))
        );
      })()
    ) {
      const isReviseExistingCinema = Boolean(
        resolvedScope === "PROJECT" &&
        activeProject &&
        activeWorkflowId !== "inedible-kitchen" &&
        (planToCreate.mode === "REVISE_CURRENT" || planToCreate.targetProjectId === activeProject.id)
      );
      const wfId = (planToCreate.workflowModule || activeWorkflowId || "general-cinema") as WorkflowModuleId;
      if (isReviseExistingCinema && activeProject) {
        proposedActions.push({
          type: "ORCHESTRATE_PRODUCTION",
          targetProjectId: activeProject.id,
          episodeTitle: planToCreate.title || activeProject.title,
          episodeIdea: planToCreate.sourceIdea || activeProject.sourceIdea,
          targetRuntime: planToCreate.targetRuntime,
          workflowModule: wfId,
        });
        aiReply = `Approved! I updated **${planToCreate.title || activeProject.title}** on **${wfId}** and coordinated its Screenplay, Production Bible, and Storyboard prompts cleanly in ${activeProject.visualStyle}.`;
      } else {
        proposedActions.push({
          type: "CREATE_PROJECT",
          episodeTitle: planToCreate.title,
          episodeIdea: planToCreate.sourceIdea,
          workflowModule: wfId,
          seriesId: planToCreate.seriesId,
          channelTitle: planToCreate.channelTitle,
          visualStyle: planToCreate.visualStyle,
          dialogueMode: planToCreate.dialogueMode,
          aspectRatio: planToCreate.aspectRatio,
          storyLanguage: planToCreate.storyLanguage,
          targetRuntime: planToCreate.targetRuntime,
        });
        aiReply = `Approved! I created **${planToCreate.title}** on **${wfId}**${planToCreate.channelTitle ? ` under **${planToCreate.channelTitle}**` : ""} and coordinated its screenplay, Production Bible, and Storyboard prompts. Click below to open it!`;
      }
    } else if (resolvedScope === "PROJECT" && activeProject && activeWorkflowId !== "inedible-kitchen") {
      proposedActions.push({
        type: "ORCHESTRATE_PRODUCTION",
        targetProjectId: activeProject.id,
        episodeTitle: planToCreate.title || activeProject.title,
        episodeIdea: planToCreate.sourceIdea || activeProject.sourceIdea,
        targetRuntime: planToCreate.targetRuntime,
        workflowModule: activeWorkflowId as WorkflowModuleId,
      });
      aiReply = `Approved! I updated **${planToCreate.title || activeProject.title}** on **${activeWorkflow?.module.displayName || activeWorkflowId}** cleanly without applying any cooking/ASMR templates.`;
    } else {
      const isReviseCurrent = Boolean(
        planToCreate.mode === "REVISE_CURRENT" ||
        (resolvedScope === "PROJECT" &&
          activeProject &&
          (planToCreate.targetProjectId === activeProject.id ||
            (typeof activeProject.episodeNumber === "number" &&
              planToCreate.episodeNumber === activeProject.episodeNumber)))
      );

      if (isReviseCurrent && activeProject) {
        proposedActions.push({
          type: "REVISE_EPISODE",
          targetProjectId: planToCreate.targetProjectId || activeProject.id,
          episodeTitle: planToCreate.title,
          episodeIdea: planToCreate.sourceIdea,
          dishName: planToCreate.dishName,
          comparisonTable: planToCreate.comparisonTable,
          equipmentPlan: planToCreate.equipmentPlan,
          transformationDesign: planToCreate.transformationDesign,
          episodeNumber: planToCreate.episodeNumber,
          targetRuntime: planToCreate.targetRuntime,
          sceneCount: planToCreate.sceneCount,
        });
        aiReply = `Approved! I updated **${planToCreate.title}** in-place (${planToCreate.sceneCount ? `${planToCreate.sceneCount} scenes · ` : ""}${planToCreate.targetRuntime}s · Dish: **${planToCreate.dishName}** · rebuilt scenes and recompiled prompts right on this Storyboard!).`;
      } else {
        const inedibleChannel =
          catalog.channels.find(
            (c) =>
              c.id === planToCreate.seriesId ||
              (planToCreate.channelTitle &&
                c.title.toLowerCase() === planToCreate.channelTitle.toLowerCase())
          ) || catalog.channels.find((c) => c.workflowModule === "inedible-kitchen");
        proposedActions.push({
          type: "CREATE_EPISODE",
          seriesId: inedibleChannel?.id,
          channelTitle: inedibleChannel?.title || "theinediblekitchen",
          episodeTitle: planToCreate.title,
          episodeIdea: planToCreate.sourceIdea,
          dishName: planToCreate.dishName,
          comparisonTable: planToCreate.comparisonTable,
          equipmentPlan: planToCreate.equipmentPlan,
          transformationDesign: planToCreate.transformationDesign,
          episodeNumber: planToCreate.episodeNumber,
          targetRuntime: planToCreate.targetRuntime,
          sceneCount: planToCreate.sceneCount,
        });
        aiReply = `Approved! I created **${planToCreate.title}** on **${inedibleChannel?.title || "theinediblekitchen"}** (${planToCreate.targetRuntime}s Rapid ASMR · Dish: **${planToCreate.dishName}** · with [@TheShadowAlchemist], dual 3-second opening hooks, and high-gain -1dB Foley). Click below to open its Storyboard!`;
      }
    }
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    pendingUnknownTransformation &&
    (aiAskedClarificationRecently ||
      /\b(outer|inside|material|shell|casing|brass|wood|walnut|steel|copper|glass)\b/i.test(lowerMsg)) &&
    !isQuestionOrComplaint &&
    !/\b(audit|qc|score|episode\s*\d+|ep\s*\d+|alter|revise|expand|scenes?)\b/i.test(lowerMsg)
  ) {
    proposedActions.push({
      type: "RESOLVE_TRANSFORMATION_CLARIFICATION",
      targetProjectId: activeProject.id,
      actionDescription: userMessage,
    });
    aiReply = `Got it — updating the Transformation Design draft for **${activeProject.title}** with your material and dish details, running full safety & lineage validation, and completing versioned approval if ready.`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    !isQuestionOrComplaint &&
    /\b(generate|render|create)\b/i.test(lowerMsg) &&
    /\b(videos?|clips?|stills?|images?|openai|dall-?e|kling)\b/i.test(lowerMsg)
  ) {
    const wantsVideo = /\b(videos?|clips?|kling)\b/i.test(lowerMsg);
    const wantsOpenAiImg = !wantsVideo && /\b(openai|dall-?e)\b/i.test(lowerMsg);
    const kind = wantsVideo ? "VIDEO_GENERATION" : "IMAGE_GENERATION";
    const shotCount = await prisma.shot.count({ where: { projectId: activeProject.id } });
    if (shotCount === 0) {
      proposedActions.push({
        type: "ORCHESTRATE_PRODUCTION",
        targetProjectId: activeProject.id,
      });
      aiReply = `There are no planned shots yet on **${activeProject.title}**, so I am orchestrating the screenplay, Production Bible, and Storyboard clips first!`;
    } else {
      const costSummary = await assessMediaGenerationCost({
        ownerId,
        kind,
        count: shotCount,
        preferredImageProvider: wantsOpenAiImg ? "openai" : "flux",
        useMock,
      });

      if (costSummary.requiresConfirmation && !confirmPaidGeneration) {
        proposedEpisodePlan = {
          episodeNumber: activeProject.episodeNumber ?? 1,
          title: `Paid ${kind === "VIDEO_GENERATION" ? "Video" : "Image"} Generation Confirmation`,
          sourceIdea: activeProject.sourceIdea,
          dishName: `${costSummary.providerLabel} (${costSummary.modelId}) · ${costSummary.count} clip(s)`,
          targetRuntime: activeProject.targetRuntime || 20,
          mode: "REVISE_CURRENT",
          targetProjectId: activeProject.id,
          paidConfirmationRequest: {
            kind,
            providerId: costSummary.providerId,
            providerLabel: costSummary.providerLabel,
            modelId: costSummary.modelId,
            count: costSummary.count,
            consumesPaidCredits: costSummary.consumesPaidCredits,
            estimatedCostNote: costSummary.estimatedCostNote,
            limitationNote: costSummary.limitationNote,
            preferredImageProvider: wantsOpenAiImg ? "openai" : undefined,
          },
        };
        proposedActions.push({
          type: "PROPOSE_PAID_GENERATION",
          proposedEpisodePlan,
          details: `Awaiting explicit confirmation: ${costSummary.providerLabel} (${costSummary.modelId}) × ${costSummary.count}`,
        });
        aiReply = `I prepared all **${costSummary.count}** clip prompt(s), and before submitting **paid** generation I need your explicit confirmation:\n\n- **Provider:** ${costSummary.providerLabel}\n- **Model:** \`${costSummary.modelId}\`\n- **Requested Generations:** ${costSummary.count}\n- **Consumes Paid Credits:** ${costSummary.consumesPaidCredits ? "Yes" : "No"}\n- **Estimated Cost / Limit:** ${costSummary.estimatedCostNote} *(${costSummary.limitationNote})*\n\nClick **Confirm Paid Generation** below or reply **"Confirmed"** to submit these jobs.`;
      } else {
        proposedActions.push({
          type: "EXECUTE_PAID_GENERATION",
          targetProjectId: activeProject.id,
          paidKind: kind,
          preferredImageProvider: wantsOpenAiImg ? "openai" : "flux",
        });
        aiReply = `Submitting ${shotCount} ${kind === "IMAGE_GENERATION" ? "image" : "video"} generation job(s) using **${costSummary.providerLabel} (${costSummary.modelId})**!`;
      }
    }
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    activeWorkflowId !== "inedible-kitchen" &&
    (hasMasterStoryboardStructure(effectiveCombinedText) ||
      hasClipPromptPackStructure(effectiveCombinedText, allZipEntries))
  ) {
    const storyboardCandidate =
      extractedDocuments.find((d) => hasMasterStoryboardStructure(d.extractedText))?.extractedText ||
      (hasMasterStoryboardStructure(userMessage) ? userMessage : "");
    const hasStoryboard = Boolean(storyboardCandidate);
    const parsedSb = hasStoryboard
      ? parseMasterStoryboardText(storyboardCandidate, activeProject.title)
      : null;

    const parsedClips = hasClipPromptPackStructure(effectiveCombinedText, allZipEntries)
      ? parseClipPromptPack({ rawText: effectiveCombinedText, zipEntries: allZipEntries })
      : [];
    const hasClips = parsedClips.length > 0;

    const matchedChannel = resolveChannelFromText(
      `${userMessage} ${storyboardCandidate}`,
      catalog.channels
    );
    const epMatch = userMessage.match(/\b(?:episode|ep)\s*#?\s*(\d+)\b/i);
    const requestedEpNum = epMatch ? parseInt(epMatch[1], 10) : activeProject.episodeNumber ?? 1;

    const totalBeats = parsedSb ? parsedSb.chapters.reduce((sum, ch) => sum + ch.beats.length, 0) : 0;
    const charList = parsedSb ? parsedSb.assets.map((a) => `**${a.name}** (${a.assetType})`).join(", ") : "";
    const chapterSummary = parsedSb
      ? parsedSb.chapters
        .map((ch) => `- **Scene ${ch.chapterNumber} (${ch.title}):** ${ch.beats.length} shots (${ch.timeOfDay})`)
        .join("\n")
      : "";

    const wantsImmediateApply =
      /\b(?:apply|import|use this|save|update storyboard|complete|finish|merge|load)\b/i.test(lowerMsg) &&
      !/\?$/.test(userMessage.trim());

    if (wantsImmediateApply) {
      if (matchedChannel || epMatch) {
        proposedActions.push({
          type: "UPDATE_PROJECT_SETTINGS",
          targetProjectId: activeProject.id,
          ...(matchedChannel ? { seriesId: matchedChannel.id, channelTitle: matchedChannel.title } : {}),
          ...(epMatch ? { episodeNumber: requestedEpNum } : {}),
          ...(parsedSb?.title ? { episodeTitle: `Episode ${requestedEpNum}: ${parsedSb.title}` } : {}),
        });
      }
      if (hasStoryboard) {
        proposedActions.push({
          type: "IMPORT_CINEMA_STORYBOARD",
          targetProjectId: activeProject.id,
          episodeTitle: parsedSb?.title ? `Episode ${requestedEpNum}: ${parsedSb.title}` : activeProject.title,
          rawStoryboard: storyboardCandidate,
        });
      }
      if (hasClips) {
        proposedActions.push({
          type: "IMPORT_CLIP_PROMPTS",
          targetProjectId: activeProject.id,
          parsedClips,
        });
      }

      const parts: string[] = [];
      if (hasStoryboard && parsedSb) {
        parts.push(
          `**Storyboard Imported:** ${parsedSb.chapters.length} Scenes · ${totalBeats} Shots · ${parsedSb.assets.length} Continuity Bible Assets (${charList})\n\n${chapterSummary}`
        );
      }
      if (hasClips) {
        parts.push(
          `**Clip Prompt Pack Merged:** ${parsedClips.length} finalized clips (${parsedClips.map((c) => c.beatCode).join(", ")}) with full Tamil spoken dialogue and Video (I2V) prompts.`
        );
      }
      aiReply = `Done! Updated **${activeProject.title}** on **${matchedChannel?.title || activeWorkflow?.module.displayName || "General Cinema"}**:\n\n${parts.join("\n\n")}`;
    } else {
      proposedEpisodePlan = {
        episodeNumber: requestedEpNum,
        title: parsedSb?.title ? `Episode ${requestedEpNum}: ${parsedSb.title}` : activeProject.title,
        sourceIdea: parsedSb?.overview || activeProject.sourceIdea,
        dishName: [
          parsedSb ? `${parsedSb.chapters.length} Scenes · ${totalBeats} Shots` : "",
          hasClips ? `${parsedClips.length} Clip Prompts (${parsedClips[0].beatCode}–${parsedClips[parsedClips.length - 1].beatCode})` : "",
        ]
          .filter(Boolean)
          .join(" + "),
        targetRuntime: Math.max(8, (totalBeats || parsedClips.length) * 8),
        sceneCount: parsedSb?.chapters.length || activeProject.scenes.length || 6,
        mode: "REVISE_CURRENT",
        targetProjectId: activeProject.id,
        seriesId: matchedChannel?.id,
        channelTitle: matchedChannel?.title,
        workflowModule: activeWorkflowId,
        visualStyle: activeProject.visualStyle,
        dialogueMode: "DIALOGUE",
        aspectRatio: parsedSb?.aspectRatio || activeProject.aspectRatio,
        storyLanguage: parsedSb?.storyLanguage || activeProject.storyLanguage,
        ...(hasStoryboard ? { rawStoryboard: storyboardCandidate } : {}),
        ...(hasClips ? { parsedClips } : {}),
      };
      proposedActions.push({
        type: "PROPOSE_EPISODE",
        proposedEpisodePlan,
        details: `Ready to apply ${hasStoryboard ? `${totalBeats} storyboard beats` : ""}${hasStoryboard && hasClips ? " + " : ""}${hasClips ? `${parsedClips.length} clip prompts` : ""}`,
      });
      aiReply = `I extracted your upload (${[hasStoryboard ? `Master Storyboard: ${parsedSb?.chapters.length} scenes / ${totalBeats} shots` : "", hasClips ? `Prompt Pack: ${parsedClips.length} clips (${parsedClips[0].beatCode}..${parsedClips[parsedClips.length - 1].beatCode})` : ""].filter(Boolean).join(" & ")})${matchedChannel ? ` for channel **${matchedChannel.title}**` : ""}.\n\nClick **Approve & Update Storyboard** below (or reply **"Approved"**) to apply everything cleanly!`;
    }
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    activeWorkflowId !== "inedible-kitchen" &&
    !isPureReadOrQuestion &&
    /(?:\b(?:clip|shot|beat|scene)\s*\d{1,2}\.\d{1,2}\b|\bs\d{1,2}\.\d{1,2}\b)/i.test(userMessage) &&
    /[“"][^"]{2,400}[”"]/.test(userMessage) &&
    !hasDocuments
  ) {
    const clipMatch =
      userMessage.match(/\b(?:clip|shot|beat|scene)\s*(\d{1,2}\.\d{1,2})\b/i) ||
      userMessage.match(/\bs(\d{1,2}\.\d{1,2})\b/i);
    const beatCode = clipMatch![1];
    const quoteMatch = userMessage.replace(/[“”]/g, '"').match(/"([^"]{2,400})"/);
    const speakerHintMatch = userMessage.match(/\b(?:for|by|speaker)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
    const formattedNewDlg = speakerHintMatch
      ? `${speakerHintMatch[1]}, on camera: "${quoteMatch![1]}"`
      : quoteMatch![1];
    proposedActions.push({
      type: "UPDATE_SHOT",
      beatCode,
      dialogue: formattedNewDlg,
    });
    aiReply = `Updated **Clip ${beatCode}** spoken dialogue to \`${formattedNewDlg}\` and recompiled both Still and **2. Google Flow Video (I2V)** prompts cleanly.`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    !isQuestionOrComplaint &&
    /\b(?:link|assign|move|switch|connect|set)\b/i.test(lowerMsg) &&
    Boolean(resolveChannelFromText(userMessage, catalog.channels)) &&
    !hasDocuments
  ) {
    const matchedCh = resolveChannelFromText(userMessage, catalog.channels)!;
    const epMatch = userMessage.match(/\b(?:episode|ep)\s*#?\s*(\d+)\b/i);
    const nextEpNum = epMatch ? parseInt(epMatch[1], 10) : undefined;
    proposedActions.push({
      type: "UPDATE_PROJECT_SETTINGS",
      targetProjectId: activeProject.id,
      seriesId: matchedCh.id,
      channelTitle: matchedCh.title,
      ...(nextEpNum ? { episodeNumber: nextEpNum } : {}),
    });
    proposedActions.push({ type: "RECOMPILE_PROMPTS" });
    aiReply = `Linked **${activeProject.title}** to YouTube channel **${matchedCh.title}**${nextEpNum ? ` (Episode ${nextEpNum})` : ""} and recompiled all prompts using its channel rules!`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    !isQuestionOrComplaint &&
    /\b(build|generate|orchestrate|prepare)\b/i.test(lowerMsg) &&
    /\b(screenplay|story|bible|storyboard|package)\b/i.test(lowerMsg) &&
    !/\b(episode\s*\d+|ep\s*\d+|new project)\b/i.test(lowerMsg)
  ) {
    proposedActions.push({
      type: "ORCHESTRATE_PRODUCTION",
      targetProjectId: activeProject.id,
    });
    aiReply = `Coordinating full production preparation for **${activeProject.title}** (${activeWorkflow?.module.displayName ?? "Cinema"}): generating Story & Screenplay, extracting Production Bible assets, and compiling Storyboard clips & prompts.`;
  } else if (
    !hasAttachments &&
    currentQc &&
    activeProject &&
    !isQuestionOrComplaint &&
    (lowerMsg.includes("audit asmr qc") ||
      lowerMsg.includes("qc score") ||
      /\b(audit|score)\b/i.test(lowerMsg)) &&
    !/\b(episode|create|project|cricket|bat|ball)\b/i.test(lowerMsg)
  ) {
    proposedActions.push({ type: "AUDIT_QC" });
    const hookPass =
      currentQc.checks.find((c) => c.checkId === "ZERO_SECOND_ACOUSTIC_HOOK")?.passed ?? true;
    const nostalgiaCheck = currentQc.checks.find((c) => c.checkId === "PROP_NOSTALGIA_SCORE");
    const loopPass =
      currentQc.checks.find((c) => c.checkId === "SEAMLESS_LOOP_ENGINEERING")?.passed ?? true;
    aiReply = `Current ASMR QC Score for "${activeProject.title}" is **${currentQc.overallScore}/100** (${currentQc.rating}).
• 0.0s Acoustic Hook: ${hookPass ? "Passed (Instant Slam)" : "Warning: Needs 0.0s Acoustic Impact"}
• Prop Nostalgia Rating: ${nostalgiaCheck?.score === 100
        ? "Tier S/A (High Viral Tech)"
        : "Tier B (Raw Material - Needs 2X Processing)"
      }
• Seamless Loop: ${loopPass ? "Passed (120% APVD Ready)" : "Needs Loop Alignment"}
Violations: ${currentQc.violations.length > 0 ? currentQc.violations.join("; ") : "None. Production ready!"}`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    !isQuestionOrComplaint &&
    !lowerMsg.includes("actions executed") &&
    !lowerMsg.includes("prompts recompiled") &&
    /\brecompile\b/i.test(lowerMsg) &&
    /\bprompts?\b/i.test(lowerMsg)
  ) {
    proposedActions.push({ type: "RECOMPILE_PROMPTS" });
    aiReply =
      activeWorkflowId === "inedible-kitchen"
        ? `I recompiled all cinematic prompts across all ${activeProject.scenes.length} scenes of "${activeProject.title}" with high-gain -1dB ASMR audio directives.`
        : `I recompiled all image and **2. Google Flow Video (I2V)** prompts across all ${activeProject.scenes.length} scenes of "${activeProject.title}" with your channel rules and spoken dialogue intact.`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    activeWorkflowId === "inedible-kitchen" &&
    !isQuestionOrComplaint &&
    (lowerMsg.includes("upgrade scene 1") ||
      lowerMsg.includes("faster hook") ||
      /\bchange scene 1\b/i.test(lowerMsg))
  ) {
    const hookDesc = isQuartzProject
      ? "4-Beat Rapid Process Hook: Slam raw quartz boulder on anvil (0-2s) -> Sledgehammer shatter with bright spark explosion (2-4s) -> Flywheel extruder cascade into whistling brass steamer (4-6s) -> Hero chopstick noodle lift with pearly glaze drip (6-8s). Pure acoustic Foley."
      : `0.0s Zero-Second Acoustic Hook: At frame 1, black-gloved hands violently slam ${heroObject} onto the workstation (*LOUD ACOUSTIC THUD*, 80% screen fill) -> Damascus cleaver strikes cleanly with sparks (*CRACK-CLANG-SPARK*) -> rapid disassembly into brass tray -> intense sizzling sear (*TZZZZZ*). High-volume close-mic Foley.`;

    proposedActions.push({
      type: "UPDATE_SCENE",
      sceneNumber: 1,
      heading: `INT. ALCHEMIST WORKSHOP - NIGHT - ${heroObject.toUpperCase()} HOOK`,
      actionDescription: hookDesc,
      audioScript:
        "HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Loud anvil/board slam (*THUD*), sharp cleaver crack (*CRACK-CLANG*), sizzling sear (*TZZZZZ*), zero silence.",
    });
    aiReply = `I upgraded Scene 1 of "${activeProject.title}" to a 0.0s Acoustic Slam Hook tailored for ${heroObject}, and recompiled the prompts.`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    activeWorkflowId === "inedible-kitchen" &&
    !isQuestionOrComplaint &&
    (lowerMsg.includes("machine") ||
      lowerMsg.includes("extruder") ||
      lowerMsg.includes("prop continuity")) &&
    (lowerMsg.includes("4") || lowerMsg.includes("5"))
  ) {
    const isExtruder = isQuartzProject || lowerMsg.includes("extruder");
    const machineDesc = isExtruder
      ? "vertical cast-brass extruder press with upright fluted brass barrel, polished 6-spoke flywheel on the right side, cast-iron C-frame base, and dark mahogany handle"
      : `consistent heavy-duty cast-iron cooking workstation & stainless tools matched to ${heroObject}`;
    proposedActions.push({
      type: "ALIGN_PROP_CONTINUITY",
      sceneNumbers: [4, 5],
      propDescription: machineDesc,
    });
    aiReply = isExtruder
      ? `I synchronized the vertical cast-brass extruder press between Scene 4 and Scene 5. Both scenes are now locked to the identical prop architecture, and all prompts have been recompiled.`
      : `I synchronized prop continuity between Scene 4 and Scene 5 using: ${machineDesc}. All shot prompts have been recompiled.`;
  } else if (
    !hasAttachments &&
    resolvedScope === "PROJECT" &&
    activeProject &&
    !isQuestionOrComplaint &&
    isQuartzProject &&
    (lowerMsg.includes("quartz") || lowerMsg.includes("silica") || lowerMsg.includes("inedible")) &&
    (lowerMsg.includes("7") || lowerMsg.includes("8"))
  ) {
    proposedActions.push({
      type: "UPDATE_SCENE",
      sceneNumber: 7,
      actionDescription:
        "Plating on sleek matte-black ceramic platter: coiled nests of translucent optical-quartz silica glass noodle threads intertwined with sharp geometric quartz crystal points and speckled quarry granite mineral chips. Zero grocery items.",
    });
    proposedActions.push({
      type: "UPDATE_SCENE",
      sceneNumber: 8,
      actionDescription:
        "Hero chopstick noodle lift: lifting glistening translucent optical-quartz silica glass mineral threads with crystalline shards and pearly glaze dripping, raw quartz boulders in foreground proof, chef [@TheShadowAlchemist] gives calm nod and thumbs-up. High-volume close-mic Foley.",
    });
    aiReply =
      "I enforced Crystalline Inedible Material Integrity (ADR-040) on Scene 7 and Scene 8 for your Quartz episode and recompiled the prompts.";
  } else {
    // 2. Conversational LLM Mode with 3-Layer Persistent Context
    let llmSuccess = false;
    try {
      if (process.env.E2E_MOCK_PROVIDERS === "1") {
        throw new Error("E2E_MOCK_PROVIDERS active");
      }
      const { provider, modelId } = await resolveTextProvider(ownerId, false);
      const historySummary = recentMessages
        .map((m) => `${m.sender}: ${m.message}`)
        .join("\n");

      const analyticsContextBlock = await buildAnalyticsContextForDirector(
        activeProject?.seriesId ?? catalog.latestSeriesId,
      );

      const memoryBlock = thread.memorySummary
        ? `Long-Term Memory of Earlier Turns in This Conversation:\n${thread.memorySummary}\n`
        : "";

      const isInedibleProjectContext =
        resolvedScope === "PROJECT" && activeProject
          ? activeWorkflowId === "inedible-kitchen"
          : false;

      const projectContextBlock =
        resolvedScope === "PROJECT" && activeProject
          ? isInedibleProjectContext
            ? `Active Episode Focus: "${activeProject.title}" (Episode ${activeProject.episodeNumber ?? 1
            }, Hero: "${heroObject}", Runtime: ${activeProject.targetRuntime}s)
Active Project Scenes:
${activeProject.scenes
              .map((s: any) => `Scene ${s.sceneNumber} (${s.heading}): ${s.actionSummary.slice(0, 400)}`)
              .join("\n")}
IN-EPISODE EDITING RULE: You are INSIDE Episode ${activeProject.episodeNumber ?? 1
            }. If the user wants to alter ingredients, cooking steps, comparison table, or runtime for THIS episode, propose the revised table/dish in "proposedEpisodePlan" with episodeNumber: ${activeProject.episodeNumber ?? 1
            } (it will update THIS episode in-place without creating a duplicate!), OR use UPDATE_SCENE actions for targeted single-scene changes.`
            : `Active Cinema Project Focus: "${activeProject.title}" (Episode ${activeProject.episodeNumber ?? 1}, Channel: ${activeProject.series?.title || "Unassigned"})
Workflow: ${activeWorkflow?.module.displayName ?? "General Cinema"} (${activeWorkflowId})
Visual Style: ${activeProject.visualStyle}
Genre: ${activeProject.genre || "Cinematic Narrative"}
Tone: ${activeProject.tone || "Photorealistic"}
Dialogue Mode: ${activeProject.dialogueMode}
Language: ${activeProject.storyLanguage}
Aspect Ratio: ${activeProject.aspectRatio}
Source Idea: ${activeProject.sourceIdea}
Available User Channels:
${catalog.channels.map((c) => `- ${c.title} (${c.slug}): ${c.workflowModule}, ${c.visualStyle}, ${c.storyLanguage}, ${c.aspectRatio}`).join("\n") || "(none)"}
Active Scenes & Clips (Read Full Context Carefully):
${activeProject.scenes
              .map((s: any) => {
                const clipLines = (s.shots || [])
                  .map((sh: any) => {
                    const meta = parseShotNegativeMeta(sh.negativeConstraints);
                    const vo = sh.voiceover || sh.narration ? ` | VO: ${(sh.voiceover || sh.narration).slice(0, 200)}` : "";
                    const cam = sh.shotSize || sh.cameraMovement ? ` [${sh.shotSize || "Shot"}${sh.cameraMovement ? `, ${sh.cameraMovement}` : ""}]` : "";
                    return `  * Shot ${s.sceneNumber}.${sh.shotNumber}${cam}: ${sh.actionDescription.slice(0, 380)}${meta.dialogue ? ` | Dialogue: ${meta.dialogue.slice(0, 360)}` : ""}${vo}`;
                  })
                  .join("\n");
                return `Scene ${s.sceneNumber} (${s.heading}): ${s.actionSummary.slice(0, 300)}\n${clipLines}`;
              })
              .join("\n") || "(none yet)"}${focusedClipInfo
                ? `\n\nFOCUSED CLIP (${focusedClipInfo.beatCode} — Scene ${focusedClipInfo.scene.sceneNumber}: ${focusedClipInfo.scene.heading}) FULL DETAILS:\n- Shot Size / Camera / Lighting: ${focusedClipInfo.shot.shotSize || "Medium Shot"} | ${focusedClipInfo.shot.cameraMovement || "Static"} | ${focusedClipInfo.shot.lighting || "Natural"}\n- Full Visual Action: ${focusedClipInfo.shot.actionDescription}\n- Full Spoken Dialogue: ${focusedClipInfo.meta.dialogue || "(none)"}\n- Voiceover / Audio: ${focusedClipInfo.shot.audioPrompt || focusedClipInfo.meta.voiceover || "(none)"}\n- Current Still Image Prompt (excerpt): ${(focusedClipInfo.shot.imagePrompt || "").slice(0, 500)}\n- Current Video (I2V) Prompt (excerpt): ${(focusedClipInfo.shot.videoPrompt || "").slice(0, 600)}`
                : ""
            }`
          : `Scope: STUDIO PLANNING (Channel-wide brainstorming & new episode architecture — do NOT confuse past episodes with the new episode being planned!)`;

      const systemPrompt =
        resolvedScope === "PROJECT" && activeProject && !isInedibleProjectContext
          ? `You are a collaborative, multi-genre AI Film Director Co-Pilot inside FrameForge Studio with full live control over scenes, individual clips, spoken dialogue, and channel settings.
${projectContextBlock}

${memoryBlock}${hasAttachments
            ? `ATTACHED SCREENSHOTS / IMAGES (${providerAttachments.length}):
- Inspect every visual detail of the attached image(s) carefully (characters, framing, continuity, dialogue, lighting, UI layout/errors).
- Explain clearly what you observe and propose targeted "UPDATE_SHOT" or "UPDATE_SCENE" actions if edits are requested.\n\n`
            : ""
          }CRITICAL RULES FOR NON-COOKING CINEMA PROJECTS:
1. Respect this project's exact channel (${activeProject.series?.title || "General"}), genre (${activeProject.genre || "Cinema"}), visualStyle (${activeProject.visualStyle}), language (${activeProject.storyLanguage}), and dialogueMode (${activeProject.dialogueMode}).
2. STRICTLY NEVER inject cooking kitchens, cutting boards, cleavers, comparison tables, dishes, ASMR food tropes, or "The Shadow Alchemist" into this project.
3. For individual clip requests (e.g. changing "scene 2.4" or "clip 2.4" script, dialogue, camera/motion, shot size, or beat adjustment), ALWAYS use "UPDATE_SHOT" with exact "beatCode" (e.g. "2.4", "2.8", "6.2") or "sceneNumber" + "shotNumber" so only that clip changes without overwriting sibling clips! Keep "proposedEpisodePlan": null and preserve exact Tamil dialogue and explicit speaker labels (e.g. 'Selvam, on camera: "..."').
4. For channel linking, episode title, or episode number requests, return "UPDATE_PROJECT_SETTINGS" and keep "proposedEpisodePlan": null.
5. READ-ONLY QUESTIONS, FETCH & PREP REQUESTS: If the user is asking a question, checking whether you read the script/storyboard, asking to fetch/show a clip (e.g. "fetch the s2.4 clip story"), or saying they want help planning an edit before giving the new script (e.g. "I want to edit s2.4, can you help me"), share the exact details/options from "Active Scenes & Clips" / "FOCUSED CLIP" and ALWAYS return "proposedEpisodePlan": null and "actions": [].
6. NEVER auto-create a project and NEVER populate "proposedEpisodePlan" (MUST be null!) unless the user explicitly asks to create a brand-new episode/project or rebuild the entire multi-scene episode from scratch.
7. NEVER include "RECOMPILE_PROMPTS" in "actions" unless the user explicitly asks to recompile prompts ("UPDATE_SHOT" and "UPDATE_SCENE" already recompile prompts automatically).

Recent Chat History (${recentMessages.length} turns):
${historySummary || "(none)"}

Return valid JSON:
{
  "reply": "clear collaborative film-director response focused strictly on this project's story, characters, dialogue, and visual cinematography",
  "proposedEpisodePlan": {
    "episodeNumber": 1,
    "title": string,
    "sourceIdea": string,
    "dishName": "Synopsis label (non-cooking)",
    "targetRuntime": number,
    "sceneCount": number
  } | null,
  "actions": [{ "type": "UPDATE_SHOT" | "UPDATE_SCENE" | "RECOMPILE_PROMPTS" | "UPDATE_PROJECT_SETTINGS", "beatCode": string, "sceneNumber": number, "shotNumber": number, "heading": string, "actionDescription": string, "dialogue": string, "voiceover": string, "audioScript": string, "shotSize": string, "cameraMovement": string, "channelTitle": string, "episodeTitle": string, "episodeNumber": number }]
}`
          : `You are a collaborative, creative AI Film Director Co-Pilot inside FrameForge Studio.
${projectContextBlock}
Next Episode Number if planning a new episode: ${defaultNextEpNum}

Series Ground Truth (Do not repeat dishes already made in older episodes):
${catalog.seriesSummary}${analyticsContextBlock}

${memoryBlock}${hasAttachments
            ? `ATTACHED SCREENSHOTS / IMAGES (${providerAttachments.length}):
- Inspect every visual detail of the attached image(s) carefully: check hands/fingers, [@Character] mask & brass goggles consistency, inedible vs real-food texture, cookware continuity, UI layout/errors, or typography.
- Explain clearly what you observe in the screenshot and how to fix it. If inside a project and the user wants a scene fixed based on the screenshot, propose exact scene updates ("UPDATE_SCENE") or a revised comparison table/process plan.\n\n`
            : ""
          }CRITICAL CONVERSATIONAL & MULTI-CHANNEL RULES:
1. NEVER automatically create a project or mutate scenes when the user is pitching an idea, asking a question, complaining, or discussing options!
2. RESPECT WHICH YOUTUBE CHANNEL THE USER SELECTED ("YouTube Channels" list above):
   - **If the user asks for 'theinediblekitchen' / Inedible Kitchen** (or pitches transforming a non-food object into a dish):
     * ALWAYS set channelTitle: "theinediblekitchen" and workflowModule: "inedible-kitchen".
     * NEVER use human cinema characters (like "Arumugam") or Tamil narration/dialogue — 'theinediblekitchen' STRICTLY uses [@TheShadowAlchemist] (CULINARY_MACRO_ASMR, PURE_ASMR_FOLEY, English, 9:16 vertical, zero dialogue).
     * MINIMUM 8 SCENES RULE: EVERY new theinediblekitchen episode MUST be planned with at least 8 scenes (sceneCount >= 8, targetRuntime >= 60s) featuring bulk wholesale quantities and unusual eye-magic vessels matched to the dish. Never propose 5 or 6 scenes for theinediblekitchen.
     * HIGH-CTR VISUAL RULES (@kochiasmr & @GOREC_KZ formula): Never restrict objects to rainbow/multicolor toys — rotate across diverse, high-intensity visual aesthetics: (1) Crystal-Clear & Refractive (cut chandelier prisms, stained glass jars, glowing ice/crystal blocks), (2) Bold Monochrome & Two-Tone Contrast (matte black volcanic charcoal + molten gold lava, Ming blue-and-white porcelain + sapphire berry cream, carved jade Mahjong tiles + emerald pistachio kunafa), (3) Hyper-Glossy Single-Hue Intensity (crimson billiard balls + ruby velvet glaze, golden violin rosin + caramel glass), avoiding dull/muddy low-contrast scenes. S1 Beat 1 MUST open on the intact recognizable object first (0.0s-1.5s) before cutting; use contrasting surfaces (bright white ceramic pan or crystal-clear glass vertical layering for colorful sauces/creams) and keep S2-S7 90% hands-only POV saving Chef's reveal for S8.
     * Move through physical dismantling/extraction -> tactile culinary prep -> cooking inside real cookware/patisserie vessels -> dramatic macro reveal. NEVER replace culinary action with "magical transmutation" in mid-air, and NEVER output "None" for equipment.
     * Include the 4-column Markdown Comparison Table and populate "comparisonTable" and "equipmentPlan".
   - **If the user asks for 'TVKadviser'**: set channelTitle: "TVKadviser", workflowModule: "general-cinema" (PHOTOREALISTIC_CINEMATIC, DIALOGUE, Tamil, 9:16 civic public-interest concept film, zero cooking tropes).
   - **If the user asks for 'cinemascenescetch'**: set channelTitle: "cinemascenescetch", workflowModule: "general-cinema" (WATERCOLOR, NO_DIALOGUE, Tamil, 9:16 vertical Tamil cinema nostalgia multi-panel pencil & colored-pencil sketch tribute revealed progressively via virtual pen-plotter or artist hand drawing — clean audio so licensed Tamil song is attached on YouTube Shorts).
3. Keep each channel 100% isolated — NEVER leak Garudan/Tamil rules into 'theinediblekitchen', and NEVER leak cooking/Alchemist into 'TVKadviser' or 'cinemascenescetch'.
4. Ask briefly for approval BEFORE creating anything (populate "proposedEpisodePlan", keep "actions": []).
5. If the user asks about earlier decisions or existing episodes ("what did we decide...", "history", "previous episodes"), answer accurately using Long-Term Memory, Recent Chat History, and Series Ground Truth.

Recent Chat History (${recentMessages.length} turns):
${historySummary || "(none)"}

Return valid JSON:
{
  "reply": "markdown response with channel-matched discussion (including 4-column comparison table & equipment kit when planning for theinediblekitchen) and clear question asking for approval",
  "proposedEpisodePlan": {
    "episodeNumber": number,
    "title": string,
    "sourceIdea": string,
    "dishName": string,
    "channelTitle": "theinediblekitchen" | "TVKadviser" | "cinemascenescetch",
    "workflowModule": "inedible-kitchen" | "general-cinema",
    "targetRuntime": number,
    "sceneCount": number,
    "comparisonTable": [{ "realElement": string, "inedibleCounterpart": string, "cookingMethod": string, "cookingVessel": string }],
    "equipmentPlan": { "prepTools": string, "searingVessel": string, "mainCookingVessel": string, "utensils": string, "servingPlatter": string }
  } | null,
  "actions": []
}`;

      const PlanRowSchema = z.object({
        realElement: z.string(),
        inedibleCounterpart: z.string(),
        cookingMethod: z.string(),
        cookingVessel: z.string().nullish().transform((v) => v ?? undefined),
      });

      const EquipmentPlanSchema = z.object({
        prepTools: z.string().nullish().transform((v) => v ?? undefined),
        searingVessel: z.string().nullish().transform((v) => v ?? undefined),
        mainCookingVessel: z.string().nullish().transform((v) => v ?? undefined),
        utensils: z.string().nullish().transform((v) => v ?? undefined),
        servingPlatter: z.string().nullish().transform((v) => v ?? undefined),
      });

      const ResponseSchema = z.object({
        reply: z.string(),
        proposedEpisodePlan: z
          .object({
            episodeNumber: z.coerce.number(),
            title: z.string(),
            sourceIdea: z.string(),
            dishName: z.string(),
            channelTitle: z.string().nullish().transform((v) => v ?? undefined),
            workflowModule: z.string().nullish().transform((v) => v ?? undefined),
            targetRuntime: z.coerce.number().nullish().transform((v) => (v && v > 0 ? v : 20)),
            sceneCount: z.coerce
              .number()
              .nullish()
              .transform((v) => (v && v > 0 ? v : undefined)),
            comparisonTable: z.array(PlanRowSchema).nullish().transform((v) => v ?? undefined),
            equipmentPlan: EquipmentPlanSchema.nullish().transform((v) => v ?? undefined),
          })
          .nullish()
          .transform((v) => v ?? undefined),
        actions: z
          .array(
            z.object({
              type: z.string(),
              beatCode: z.string().nullish().transform((v) => v ?? undefined),
              sceneNumber: z.coerce
                .number()
                .nullish()
                .transform((v) => (v && v > 0 ? v : undefined)),
              shotNumber: z.coerce
                .number()
                .nullish()
                .transform((v) => (v && v > 0 ? v : undefined)),
              sceneNumbers: z
                .array(z.coerce.number())
                .nullish()
                .transform((v) => v ?? undefined),
              actionDescription: z.string().nullish().transform((v) => v ?? undefined),
              heading: z.string().nullish().transform((v) => v ?? undefined),
              dialogue: z.string().nullish().transform((v) => v ?? undefined),
              voiceover: z.string().nullish().transform((v) => v ?? undefined),
              audioScript: z.string().nullish().transform((v) => v ?? undefined),
              shotSize: z.string().nullish().transform((v) => v ?? undefined),
              cameraMovement: z.string().nullish().transform((v) => v ?? undefined),
              lighting: z.string().nullish().transform((v) => v ?? undefined),
              channelTitle: z.string().nullish().transform((v) => v ?? undefined),
              episodeTitle: z.string().nullish().transform((v) => v ?? undefined),
              episodeNumber: z.coerce
                .number()
                .nullish()
                .transform((v) => (v && v > 0 ? v : undefined)),
              propDescription: z.string().nullish().transform((v) => v ?? undefined),
            })
          )
          .nullish()
          .transform((v) => v ?? []),
      });

      const CHAT_LLM_TIMEOUT_MS = 28_000;
      let llmTimer: ReturnType<typeof setTimeout> | undefined;
      const res = await Promise.race([
        provider.generateStructured({
          systemPrompt,
          userPrompt: combinedDocumentText
            ? `${userMessage}\n\n[Attached Documents Content (Excerpt)]:\n${combinedDocumentText.slice(0, 24000)}`
            : userMessage,
          schema: ResponseSchema,
          modelId,
          timeoutMs: 22_000,
          attachments: hasAttachments ? providerAttachments : undefined,
        }),
        new Promise<never>((_, reject) => {
          llmTimer = setTimeout(
            () => reject(new Error("AI Director response timed out after 28s")),
            CHAT_LLM_TIMEOUT_MS
          );
        }),
      ]).finally(() => {
        if (llmTimer) clearTimeout(llmTimer);
      });

      if (res?.data) {
        const VALID_INLINE_ACTIONS = new Set([
          "UPDATE_SHOT",
          "UPDATE_SCENE",
          "RECOMPILE_PROMPTS",
          "UPDATE_PROJECT_SETTINGS",
          "AUDIT_QC",
          "ALIGN_PROP_CONTINUITY",
        ]);
        aiReply = res.data.reply;
        const filteredActions = (res.data.actions || []).filter((a) => {
          if (!VALID_INLINE_ACTIONS.has(a.type)) return false;
          if (isPureReadOrQuestion) return false;
          if (a.type === "RECOMPILE_PROMPTS" && !/\brecompile\b/i.test(lowerMsg)) return false;
          return true;
        }) as DirectorAction[];
        proposedActions =
          resolvedScope === "PROJECT"
            ? filteredActions
            : filteredActions.filter((a) => a.type === "AUDIT_QC");

        const allowEpisodeProposalFromLlm =
          !isPureReadOrQuestion &&
          (activeWorkflowId === "inedible-kitchen" || isExplicitEpisodePlanRequest);

        if (res.data.proposedEpisodePlan && allowEpisodeProposalFromLlm) {
          const isSameActiveEpisode = Boolean(
            resolvedScope === "PROJECT" &&
            activeProject &&
            (typeof activeProject.episodeNumber === "number"
              ? res.data.proposedEpisodePlan.episodeNumber === activeProject.episodeNumber
              : !/\b(next episode|new episode|another episode)\b/i.test(userMessage))
          );

          const requestedEight = /\b(?:to\s*)?(?:8|eight)\s*scenes?\b/i.test(userMessage);
          const inferredSceneCount =
            res.data.proposedEpisodePlan.sceneCount ??
            (requestedEight ? 8 : undefined);
          const adjustedRuntime =
            requestedEight && res.data.proposedEpisodePlan.targetRuntime < 55
              ? 60
              : res.data.proposedEpisodePlan.targetRuntime;

          const cleanNone = (v?: string) =>
            v && !/^(?:none|n\/a|nil|nothing|null|tbd|none needed)$/i.test(v.trim()) ? v.trim() : undefined;

          const cleanedEquipmentPlan = res.data.proposedEpisodePlan.equipmentPlan
            ? {
              prepTools: cleanNone(res.data.proposedEpisodePlan.equipmentPlan.prepTools),
              searingVessel: cleanNone(res.data.proposedEpisodePlan.equipmentPlan.searingVessel),
              mainCookingVessel: cleanNone(res.data.proposedEpisodePlan.equipmentPlan.mainCookingVessel),
              utensils: cleanNone(res.data.proposedEpisodePlan.equipmentPlan.utensils),
              servingPlatter: cleanNone(res.data.proposedEpisodePlan.equipmentPlan.servingPlatter),
            }
            : undefined;

          const recentUserContext = recentMessages
            .slice(-4)
            .map((m) => m.message)
            .join(" ");
          const matchedStudioChannel =
            (res.data.proposedEpisodePlan.channelTitle
              ? resolveChannelFromText(res.data.proposedEpisodePlan.channelTitle, catalog.channels)
              : undefined) ||
            resolveChannelFromText(
              `${userMessage} ${res.data.proposedEpisodePlan.title} ${res.data.proposedEpisodePlan.sourceIdea} ${res.data.proposedEpisodePlan.dishName}`,
              catalog.channels
            ) ||
            resolveChannelFromText(recentUserContext, catalog.channels);

          const hasInedibleSignalsInPlan =
            res.data.proposedEpisodePlan.workflowModule === "inedible-kitchen" ||
            matchedStudioChannel?.workflowModule === "inedible-kitchen" ||
            Boolean(res.data.proposedEpisodePlan.comparisonTable?.length) ||
            Boolean(cleanedEquipmentPlan?.mainCookingVessel) ||
            /\(\s*asmr\s*\)/i.test(res.data.proposedEpisodePlan.title) ||
            isInedibleKitchenIdea(
              `${userMessage} ${res.data.proposedEpisodePlan.title} ${res.data.proposedEpisodePlan.sourceIdea} ${res.data.proposedEpisodePlan.dishName}`
            );

          const shouldApplyInedibleDesign =
            resolvedScope === "PROJECT" && activeProject
              ? activeWorkflowId === "inedible-kitchen"
              : hasInedibleSignalsInPlan;

          if (shouldApplyInedibleDesign) {
            const inedibleChannel =
              (matchedStudioChannel?.workflowModule === "inedible-kitchen"
                ? matchedStudioChannel
                : catalog.channels.find((c) => c.workflowModule === "inedible-kitchen")) || undefined;
            const inedibleSceneCount = Math.max(8, inferredSceneCount ?? 8);
            const inedibleRuntime = Math.max(60, adjustedRuntime || 60);
            const candidateDesign = discoverTransformationDesignDeterministic({
              title: res.data.proposedEpisodePlan.title,
              sourceIdea: res.data.proposedEpisodePlan.sourceIdea,
              targetRuntimeSeconds: inedibleRuntime,
              dishNameOverride: res.data.proposedEpisodePlan.dishName,
              comparisonTable: res.data.proposedEpisodePlan.comparisonTable,
              equipmentKit: cleanedEquipmentPlan,
            });
            const designAudit = validateTransformationDesign(candidateDesign);
            const validatedDesign =
              designAudit.errors.some((e) =>
                [
                  "MISSING_COOKING_EQUIPMENT",
                  "PASSIVE_OR_MAGICAL_CHOREOGRAPHY",
                  "MISSING_DISMANTLING_ACTIONS",
                  "MISSING_CULINARY_CHOREOGRAPHY",
                ].includes(e.code),
              )
                ? discoverTransformationDesignDeterministic({
                  title: res.data.proposedEpisodePlan.title,
                  sourceIdea: res.data.proposedEpisodePlan.sourceIdea,
                  targetRuntimeSeconds: inedibleRuntime,
                  dishNameOverride: res.data.proposedEpisodePlan.dishName,
                  comparisonTable: res.data.proposedEpisodePlan.comparisonTable,
                })
                : candidateDesign;

            proposedEpisodePlan = {
              ...res.data.proposedEpisodePlan,
              targetRuntime: inedibleRuntime,
              sceneCount: inedibleSceneCount,
              seriesId: inedibleChannel?.id,
              channelTitle: inedibleChannel?.title || "theinediblekitchen",
              workflowModule: "inedible-kitchen",
              visualStyle: inedibleChannel?.visualStyle || "CULINARY_MACRO_ASMR",
              dialogueMode: inedibleChannel?.dialogueMode || "PURE_ASMR_FOLEY",
              aspectRatio: inedibleChannel?.aspectRatio || "PORTRAIT_9_16",
              storyLanguage: inedibleChannel?.storyLanguage || "English",
              equipmentPlan: validatedDesign.dish.equipmentKit,
              transformationDesign: validatedDesign,
              mode: isSameActiveEpisode ? "REVISE_CURRENT" : "CREATE_NEW",
              ...(isSameActiveEpisode && activeProject ? { targetProjectId: activeProject.id } : {}),
            };
          } else {
            const targetChannel =
              resolvedScope === "PROJECT" && activeProject
                ? catalog.channels.find((c) => c.id === activeProject.seriesId)
                : matchedStudioChannel;
            const nonInedibleWf =
              resolvedScope === "PROJECT" && activeProject
                ? activeWorkflowId
                : targetChannel?.workflowModule ||
                res.data.proposedEpisodePlan.workflowModule ||
                recommendWorkflowModuleForIdea(
                  `${res.data.proposedEpisodePlan.title} ${res.data.proposedEpisodePlan.sourceIdea}`
                );
            const wfDefault = getWorkflowModule(nonInedibleWf as WorkflowModuleId)?.defaultProfile;
            proposedEpisodePlan = {
              ...res.data.proposedEpisodePlan,
              targetRuntime: adjustedRuntime,
              ...(inferredSceneCount ? { sceneCount: inferredSceneCount } : {}),
              ...(targetChannel ? { seriesId: targetChannel.id, channelTitle: targetChannel.title } : {}),
              workflowModule: nonInedibleWf,
              visualStyle:
                resolvedScope === "PROJECT" && activeProject
                  ? activeProject.visualStyle
                  : targetChannel?.visualStyle || wfDefault?.visualStyle || "PHOTOREALISTIC_CINEMATIC",
              dialogueMode:
                resolvedScope === "PROJECT" && activeProject
                  ? activeProject.dialogueMode
                  : targetChannel?.dialogueMode || wfDefault?.legacyDialogueMode || "DIALOGUE",
              aspectRatio:
                resolvedScope === "PROJECT" && activeProject
                  ? activeProject.aspectRatio
                  : targetChannel?.aspectRatio || wfDefault?.platformAspectRatio || "LANDSCAPE_16_9",
              storyLanguage:
                resolvedScope === "PROJECT" && activeProject
                  ? activeProject.storyLanguage
                  : targetChannel?.storyLanguage || "English",
              comparisonTable: undefined,
              equipmentPlan: undefined,
              mode: isSameActiveEpisode ? "REVISE_CURRENT" : "CREATE_PROJECT",
              ...(isSameActiveEpisode && activeProject ? { targetProjectId: activeProject.id } : {}),
            };
          }
          proposedActions.push({
            type: "PROPOSE_EPISODE",
            proposedEpisodePlan,
            details: isSameActiveEpisode
              ? `Proposed in-place update for Ep ${proposedEpisodePlan.episodeNumber}: ${proposedEpisodePlan.dishName} (awaiting approval)`
              : `Proposed Ep ${proposedEpisodePlan.episodeNumber}: ${proposedEpisodePlan.dishName} (awaiting approval)`,
          });
        }
        llmSuccess = true;
      }
    } catch (llmErr) {
      logger.warn({ err: llmErr }, "LLM chat failed; using conversational fallback");
    }

    if (!llmSuccess) {
      const wantsEightScenesFallback =
        /\b(?:to\s*)?(?:8|eight)\s*scenes?\b/i.test(lowerMsg) ||
        /\b(?:five|5)\s*scenes?\b/i.test(lowerMsg);

      if (hasAttachments) {
        aiReply = `I saved your attached screenshot (${savedAttachments.map((a) => a.filename).join(", ")}), but the AI vision model provider could not be reached right now to inspect the image pixels. Please verify your Google Gemini API key in Settings → Providers and resend or ask again.`;
      } else if (
        resolvedScope === "PROJECT" &&
        activeProject &&
        activeWorkflowId === "inedible-kitchen" &&
        wantsEightScenesFallback
      ) {
        const epNum = activeProject.episodeNumber ?? defaultNextEpNum;
        const { reply, proposal } = buildHeuristicEpisodeProposal(
          `Episode ${epNum} ${activeProject.title} ${activeProject.sourceIdea || ""} 8 scenes`,
          epNum
        );
        const revisedProposal: ProposedEpisodePlan = {
          ...proposal,
          episodeNumber: epNum,
          title: activeProject.title,
          targetRuntime: 60,
          sceneCount: 8,
          mode: "REVISE_CURRENT",
          targetProjectId: activeProject.id,
        };
        aiReply = `Right now **${activeProject.title}** has **${activeProject.scenes.length} scenes**. I've prepared an expanded **8-Scene (60s)** breakdown covering slamming/harvest -> mixie grinding -> precision dicing & grating -> cleaver chopping & marinade -> spice tempering tadka -> masala reduction -> sealed dum pot steam -> hero platter reveal.\n\nClick **Approve & Update Episode ${epNum} In-Place** below to apply all 8 scenes to your Storyboard!\n\n${reply}`;
        proposedEpisodePlan = revisedProposal;
        proposedActions.push({
          type: "PROPOSE_EPISODE",
          proposedEpisodePlan: revisedProposal,
          details: `Proposed in-place 8-scene upgrade for Ep ${epNum}: ${revisedProposal.dishName}`,
        });
      } else if (focusedClipInfo && resolvedScope === "PROJECT" && activeProject) {
        aiReply = `Here is **Clip ${focusedClipInfo.beatCode}** (**Scene ${focusedClipInfo.scene.sceneNumber}: ${focusedClipInfo.scene.heading}**) in **${activeProject.title}**:\n\n- **Camera / Framing:** ${focusedClipInfo.shot.shotSize || "Medium Shot"} · ${focusedClipInfo.shot.cameraMovement || "Static"}\n- **Visual Action:** ${focusedClipInfo.shot.actionDescription}\n- **Spoken Dialogue:** ${focusedClipInfo.meta.dialogue || "(silent / no dialogue)"}\n\nTell me what you'd like to change in **Clip ${focusedClipInfo.beatCode}** (for example: *'Update s${focusedClipInfo.beatCode} dialogue to "..."'* or *'Change s${focusedClipInfo.beatCode} action so ...'*), and I'll update only that clip and recompile its prompts cleanly.`;
      } else if (isPureReadOrQuestion && resolvedScope === "PROJECT" && activeProject && activeWorkflowId !== "inedible-kitchen" && activeProject.scenes.length > 0 && !/\b(why|without approval|never speak)\b/i.test(lowerMsg)) {
        const totalShots = activeProject.scenes.reduce((sum: number, s: any) => sum + (s.shots?.length ?? 0), 0);
        const sceneLines = activeProject.scenes
          .map((s: any) => `- **Scene ${s.sceneNumber} (${s.heading}):** ${s.shots?.length ?? 0} shot(s) — ${s.actionSummary.slice(0, 140)}`)
          .join("\n");
        aiReply = `Yes, I have loaded the full **${activeProject.title}** storyboard (**${activeProject.scenes.length} scenes · ${totalShots} shots**):\n\n${sceneLines}\n\nTell me any specific scene or clip (for example: *"Change scene 2.4 action/dialogue to ..."*) and I will update only that shot cleanly.`;
      } else if (isQuestionOrComplaint && !/\b(cricket|bat|ball)\b/i.test(lowerMsg)) {
        aiReply =
          resolvedScope === "PROJECT" && activeProject && activeWorkflowId !== "inedible-kitchen"
            ? `I hear you! **${activeProject.title}** uses the **${activeWorkflow?.module.displayName || "General Cinema"}** workflow (${activeProject.visualStyle} · ${activeProject.storyLanguage}), NOT cooking or ASMR. You can paste your Master Storyboard/Script directly here and I will import every scene, shot, character, and dialogue line cleanly.`
            : `You're right — I won't create any project without discussing the dish, comparison table, and runtime with you first. Tell me what object or change you want next (for example: *"Expand Episode 8 to 8 scenes with grinding, dicing & chopping"*) and we'll plan it together before applying it!`;
      } else if (
        isIdeaOrPlanningMessage(userMessage) ||
        /\b(cricket|bat|ball|plan|dish|food|table|ghibli|documentary|wildlife|film|movie|story)\b/i.test(lowerMsg)
      ) {
        const matchedChFallback = resolveChannelFromText(userMessage, catalog.channels);
        const inferredWf = recommendWorkflowModuleForIdea(userMessage);
        const explicitInedibleOrSeries =
          matchedChFallback?.workflowModule === "inedible-kitchen" ||
          isInedibleKitchenIdea(userMessage) ||
          (/\b(episode|ep\s*\d+|cricket|bat|ball|dish|food|table|inedible|asmr|keyboard|nokia|game\s*boy|quartz|soap|bulb|bicycle)\b/i.test(
            lowerMsg
          ) &&
            matchedChFallback?.workflowModule !== "general-cinema") ||
          (resolvedScope === "PROJECT" && activeWorkflowId === "inedible-kitchen");

        if (!explicitInedibleOrSeries && inferredWf !== "inedible-kitchen") {
          const matchedCh = matchedChFallback;
          const { reply, proposal } = buildHeuristicProjectProposal(userMessage, inferredWf);
          if (matchedCh) {
            proposal.seriesId = matchedCh.id;
            proposal.channelTitle = matchedCh.title;
            proposal.workflowModule = matchedCh.workflowModule || proposal.workflowModule;
            proposal.visualStyle = matchedCh.visualStyle || proposal.visualStyle;
            proposal.dialogueMode = matchedCh.dialogueMode || proposal.dialogueMode;
            proposal.aspectRatio = matchedCh.aspectRatio || proposal.aspectRatio;
            proposal.storyLanguage = matchedCh.storyLanguage || proposal.storyLanguage;
          }
          aiReply = reply;
          proposedEpisodePlan = proposal;
          proposedActions.push({
            type: "PROPOSE_EPISODE",
            proposedEpisodePlan: proposal,
            details: `Proposed ${inferredWf} project "${proposal.title}" (awaiting approval)`,
          });
        } else {
          const { reply, proposal } = buildHeuristicEpisodeProposal(userMessage, defaultNextEpNum);
          const inedibleCh =
            (matchedChFallback?.workflowModule === "inedible-kitchen" ? matchedChFallback : undefined) ||
            catalog.channels.find((c) => c.workflowModule === "inedible-kitchen");
          const isSameActiveEpisode = Boolean(
            resolvedScope === "PROJECT" &&
            activeProject &&
            typeof activeProject.episodeNumber === "number" &&
            proposal.episodeNumber === activeProject.episodeNumber
          );
          aiReply = reply;
          proposedEpisodePlan = {
            ...proposal,
            workflowModule: "inedible-kitchen",
            visualStyle: inedibleCh?.visualStyle || "CULINARY_MACRO_ASMR",
            dialogueMode: inedibleCh?.dialogueMode || "PURE_ASMR_FOLEY",
            aspectRatio: inedibleCh?.aspectRatio || "PORTRAIT_9_16",
            storyLanguage: inedibleCh?.storyLanguage || "English",
            ...(inedibleCh ? { seriesId: inedibleCh.id, channelTitle: inedibleCh.title } : {}),
            mode: isSameActiveEpisode ? "REVISE_CURRENT" : "CREATE_NEW",
            ...(isSameActiveEpisode && activeProject ? { targetProjectId: activeProject.id } : {}),
          };
          proposedActions.push({
            type: "PROPOSE_EPISODE",
            proposedEpisodePlan,
            details: isSameActiveEpisode
              ? `Proposed in-place update for Ep ${proposal.episodeNumber}: ${proposal.dishName} (awaiting approval)`
              : `Proposed Ep ${proposal.episodeNumber}: ${proposal.dishName} (awaiting approval)`,
          });
        }
      } else {
        const scopeLabel =
          resolvedScope === "PROJECT" && activeProject
            ? `"${activeProject.title}"`
            : "your Studio";
        aiReply =
          resolvedScope === "PROJECT" && activeWorkflowId !== "inedible-kitchen"
            ? `I'm here as your AI Director for ${scopeLabel} (${activeWorkflow?.module.displayName ?? "Cinema"}). Ask me to coordinate your screenplay, Production Bible, and Storyboard, refine scenes, or prepare generation prompts.`
            : `I'm here as your AI Director for ${scopeLabel}. We can brainstorm your next episode's dish and comparison table, review past episodes, discuss hook pacing, or refine any scene. What would you like to discuss?`;
      }
    }
  }

  // 3. Execute only explicitly triggered/approved actions
  const actionResult = await executeDirectorActions(
    resolvedScope === "PROJECT" ? projectId : activeProject?.id,
    proposedActions,
    ownerId,
    thread.seriesId ?? catalog.latestSeriesId,
    {
      confirmPaidGeneration: Boolean(
        confirmPaidGeneration ||
        (planToCreate?.paidConfirmationRequest && isExplicitApprovalMessage(userMessage))
      ),
      useMock,
      clarificationText: userMessage,
    }
  );
  const { executed, qcReport, createdEpisode, paidConfirmation } = actionResult;
  const clarificationNote = actionResult.clarificationNote;
  if (clarificationNote) {
    aiReply = `${aiReply}\n\n${clarificationNote}`;
  }

  // 4. Persist turn in persistent DirectorThread (+ ProjectChatMessage mirror in PROJECT scope)
  await recordDirectorTurn({
    threadId: thread.id,
    projectId: resolvedScope === "PROJECT" ? projectId : null,
    userMessage,
    aiReply,
    executed,
    proposedEpisodePlan,
    createdEpisode,
    userAttachments: savedAttachments,
  });

  // Seed the newly created episode's own PROJECT thread with its origin planning chat immediately
  if (createdEpisode) {
    await resolveOrCreateDirectorThread({
      ownerId,
      scope: "PROJECT",
      projectId: createdEpisode.id,
      seriesId: thread.seriesId ?? catalog.latestSeriesId,
    });
  }

  // 5. Fold older turns into rolling Long-Term Memory deterministically (<5ms, never block reply on a second LLM call)
  await refreshThreadLongTermMemory({
    threadId: thread.id,
    ownerId,
    allowLlmSummary: false,
  });

  return {
    threadId: thread.id,
    reply: aiReply,
    actionsTaken: executed,
    userAttachments: savedAttachments.length > 0 ? savedAttachments : undefined,
    qcReport: qcReport || currentQc,
    createdEpisode,
    proposedEpisodePlan,
    paidConfirmation,
  };
}
