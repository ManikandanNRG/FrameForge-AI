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
  type ThreadScope,
} from "./director-memory";

export type DirectorActionType =
  | "UPDATE_SCENE"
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
  workflowModule?: string;
  visualStyle?: string;
  dialogueMode?: string;
  aspectRatio?: string;
  storyLanguage?: string;
  comparisonTable?: ComparisonRow[];
  equipmentPlan?: EquipmentPlan;
  transformationDesign?: TransformationDesign;
  rawStoryboard?: string;
  paidConfirmationRequest?: PaidConfirmationProposal;
}

export interface DirectorAction {
  type: DirectorActionType;
  sceneNumber?: number;
  sceneNumbers?: number[];
  actionDescription?: string;
  heading?: string;
  audioScript?: string;
  propDescription?: string;
  episodeTitle?: string;
  episodeIdea?: string;
  episodeNumber?: number;
  targetRuntime?: number;
  sceneCount?: number;
  dishName?: string;
  workflowModule?: WorkflowModuleId;
  visualStyle?: string;
  dialogueMode?: string;
  aspectRatio?: string;
  storyLanguage?: string;
  comparisonTable?: ComparisonRow[];
  equipmentPlan?: EquipmentPlan;
  transformationDesign?: TransformationDesign;
  rawStoryboard?: string;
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
  } catch {}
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

  let targetSeriesId = preferredSeriesId ?? null;
  if (!targetSeriesId) {
    const existingSeries = await prisma.series.findFirst({
      where: { ownerId },
      orderBy: { updatedAt: "desc" },
    });
    if (existingSeries) {
      targetSeriesId = existingSeries.id;
    } else {
      const createdSeries = await prisma.series.create({
        data: {
          ownerId,
          title: "The Shadow Alchemist — Inedible ASMR",
          slug: `inedible-asmr-${Date.now()}`,
          visualStyle: fallbackDefaults?.visualStyle || "CULINARY_MACRO_ASMR",
          genre: fallbackDefaults?.genre || "Culinary & Cooking ASMR",
          tone: fallbackDefaults?.tone || "Satisfying, Crisp & Hypnotic",
          dialogueMode: fallbackDefaults?.dialogueMode || "PURE_ASMR_FOLEY",
          aspectRatio: fallbackDefaults?.aspectRatio || "PORTRAIT_9_16",
          targetRuntime: action.targetRuntime ?? 20,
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
    targetRuntime: action.targetRuntime ?? 20,
    dishName: action.dishName,
    comparisonTable: action.comparisonTable,
    equipmentKit: action.equipmentPlan,
    sceneCount: action.sceneCount,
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
            include: { shots: true },
            orderBy: { sceneNumber: "asc" },
          },
          storyArtifacts: {
            where: { artifactType: "SCREENPLAY" },
            include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
          },
          productionAssets: { where: { assetType: "CHARACTER" } },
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

    // 1. Process UPDATE_SCENE actions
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
          const compiled = compileCinematicPrompt({
            actionDescription: newAction,
            aspectRatio: project.aspectRatio,
            visualStyle: project.visualStyle,
            sourceIdea: project.sourceIdea,
            genre: project.genre,
            tone: project.tone,
            storyLanguage: project.storyLanguage,
            targetDurationSeconds: shot.targetDurationSeconds,
            audioPrompt: act.audioScript,
            ...ctx,
          });

          await prisma.shot.update({
            where: { id: shot.id },
            data: {
              ...(ctx.lighting ? { lighting: ctx.lighting } : {}),
              actionDescription: newAction,
              imagePrompt: compiled.fluxStillPrompt,
              videoPrompt: compiled.googleFlowPrompt,
              negativeConstraints: compiled.universalNegativePrompt,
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
          const compiled = compileCinematicPrompt({
            actionDescription: shot.actionDescription,
            shotSize: shot.shotSize,
            cameraMovement: shot.cameraMovement,
            aspectRatio: project.aspectRatio,
            visualStyle: project.visualStyle,
            sourceIdea: project.sourceIdea,
            genre: project.genre,
            tone: project.tone,
            storyLanguage: project.storyLanguage,
            targetDurationSeconds: shot.targetDurationSeconds,
            ...ctx,
          });

          await prisma.shot.update({
            where: { id: shot.id },
            data: {
              ...(ctx.lighting ? { lighting: ctx.lighting } : {}),
              imagePrompt: compiled.fluxStillPrompt,
              videoPrompt: compiled.googleFlowPrompt,
              negativeConstraints: compiled.universalNegativePrompt,
            },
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
  const wantsEightScenes = /\b(?:to\s*)?(?:8|eight)\s*scenes?\b/i.test(userMessage);
  const targetRuntime = runtimeMatch
    ? Math.min(90, Math.max(15, Number(runtimeMatch[1])))
    : wantsEightScenes
    ? 60
    : 20;
  const sceneCount = wantsEightScenes ? 8 : targetRuntime >= 55 ? 8 : targetRuntime >= 40 ? 6 : 5;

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
- **Recommended Structure**: **${sceneCount} scenes · ${targetRuntime}s** (${
      sceneCount >= 8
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

  const { savedMeta: savedAttachments, providerInputs: providerAttachments } =
    await saveDirectorChatAttachments({
      threadId: thread.id,
      attachments: attachments ?? [],
    });
  const hasAttachments = providerAttachments.length > 0;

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

  // Resolve target project for scene inspection/auditing
  let activeProject: any = null;
  if (resolvedScope === "PROJECT" && projectId) {
    activeProject = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        scenes: {
          include: { shots: true },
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
  } else {
    activeProject = await prisma.project.findFirst({
      where: { ownerId },
      orderBy: { updatedAt: "desc" },
      include: {
        scenes: { orderBy: { sceneNumber: "asc" } },
        series: true,
      },
    });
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
      planToCreate.rawStoryboard &&
      (planToCreate.targetProjectId || activeProject?.id)
    ) {
      const impTitle = planToCreate.title || activeProject?.title || "Master Storyboard";
      proposedActions.push({
        type: "IMPORT_CINEMA_STORYBOARD",
        targetProjectId: planToCreate.targetProjectId || activeProject?.id,
        episodeTitle: impTitle,
        rawStoryboard: planToCreate.rawStoryboard,
      });
      aiReply = `Approved! I imported your full Master Storyboard into **${impTitle}** (${planToCreate.sceneCount ?? ""} scenes, preserving every visual beat, Continuity Bible asset, and Tamil/English dialogue without altering your genre)!`;
    } else if (
      planToCreate.mode === "CREATE_PROJECT" ||
      (planToCreate.workflowModule && planToCreate.workflowModule !== "inedible-kitchen")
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
          visualStyle: planToCreate.visualStyle,
          dialogueMode: planToCreate.dialogueMode,
          aspectRatio: planToCreate.aspectRatio,
          storyLanguage: planToCreate.storyLanguage,
          targetRuntime: planToCreate.targetRuntime,
        });
        aiReply = `Approved! I created **${planToCreate.title}** on **${wfId}** and coordinated its screenplay, Production Bible, and Storyboard prompts. Click below to open it!`;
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
        proposedActions.push({
          type: "CREATE_EPISODE",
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
        aiReply = `Approved! I created **${planToCreate.title}** (${planToCreate.targetRuntime}s Rapid ASMR · Dish: **${planToCreate.dishName}** · with dual 3-second opening hooks and high-gain -1dB Foley). Click below to open its Storyboard!`;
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
    hasMasterStoryboardStructure(userMessage)
  ) {
    const parsedSb = parseMasterStoryboardText(userMessage, activeProject.title);
    const totalBeats = parsedSb.chapters.reduce((sum, ch) => sum + ch.beats.length, 0);
    const charList = parsedSb.assets.map((a) => `**${a.name}** (${a.assetType})`).join(", ");
    const chapterSummary = parsedSb.chapters
      .map((ch) => `- **Scene ${ch.chapterNumber} (${ch.title}):** ${ch.beats.length} shots (${ch.timeOfDay})`)
      .join("\n");

    const wantsImmediateApply = /\b(?:apply|import|use this|save|update storyboard)\b/i.test(lowerMsg) && !/\?$/.test(userMessage.trim());

    if (wantsImmediateApply) {
      proposedActions.push({
        type: "IMPORT_CINEMA_STORYBOARD",
        targetProjectId: activeProject.id,
        episodeTitle: parsedSb.title || activeProject.title,
        rawStoryboard: userMessage,
      });
      aiReply = `Imported your **${parsedSb.title || activeProject.title}** Master Storyboard cleanly on **${activeWorkflow?.module.displayName || "General Cinema"}** (${parsedSb.storyLanguage || activeProject.storyLanguage} · ${parsedSb.aspectRatio || activeProject.aspectRatio}):\n\n${chapterSummary}\n\n**Total:** ${parsedSb.chapters.length} Scenes · ${totalBeats} Shots · ${parsedSb.assets.length} Continuity Bible Assets (${charList}). Every beat, Tamil/English dialogue, and visual note is preserved with zero cooking/ASMR contamination!`;
    } else {
      proposedEpisodePlan = {
        episodeNumber: activeProject.episodeNumber ?? 1,
        title: parsedSb.title || activeProject.title,
        sourceIdea: parsedSb.overview || activeProject.sourceIdea,
        dishName: `${activeWorkflow?.module.displayName || "General Cinema"} (${parsedSb.chapters.length} Scenes · ${totalBeats} Shots)`,
        targetRuntime: Math.max(8, totalBeats * 8),
        sceneCount: parsedSb.chapters.length,
        mode: "REVISE_CURRENT",
        targetProjectId: activeProject.id,
        workflowModule: activeWorkflowId,
        visualStyle: activeProject.visualStyle,
        dialogueMode: "DIALOGUE",
        aspectRatio: parsedSb.aspectRatio || activeProject.aspectRatio,
        storyLanguage: parsedSb.storyLanguage || activeProject.storyLanguage,
        rawStoryboard: userMessage,
      };
      proposedActions.push({
        type: "PROPOSE_EPISODE",
        proposedEpisodePlan,
        details: `Ready to import Master Storyboard: ${parsedSb.chapters.length} scenes, ${totalBeats} shots, ${parsedSb.assets.length} Continuity Bible assets`,
      });
      aiReply = `I read your complete **${parsedSb.title || activeProject.title}** Master Storyboard (${parsedSb.storyLanguage || activeProject.storyLanguage} · ${activeWorkflow?.module.displayName || "General Cinema"}) — **zero cooking/ASMR templates will be used**:\n\n${chapterSummary}\n\n**Continuity Bible Extracted (${parsedSb.assets.length} assets):** ${charList}\n\nClick **Approve & Update** below (or reply **"Approved"**) to import all **${parsedSb.chapters.length} scenes and ${totalBeats} shots** with exact Tamil dialogue and photorealistic cinema prompts onto your Storyboard!`;
    }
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
• Prop Nostalgia Rating: ${
      nostalgiaCheck?.score === 100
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
    aiReply = `I recompiled all cinematic prompts across all ${activeProject.scenes.length} scenes of "${activeProject.title}" with high-gain -1dB ASMR audio directives.`;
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
            ? `Active Episode Focus: "${activeProject.title}" (Episode ${
                activeProject.episodeNumber ?? 1
              }, Hero: "${heroObject}", Runtime: ${activeProject.targetRuntime}s)
Active Project Scenes:
${activeProject.scenes
  .map((s: any) => `Scene ${s.sceneNumber} (${s.heading}): ${s.actionSummary.slice(0, 400)}`)
  .join("\n")}
IN-EPISODE EDITING RULE: You are INSIDE Episode ${
                activeProject.episodeNumber ?? 1
              }. If the user wants to alter ingredients, cooking steps, comparison table, or runtime for THIS episode, propose the revised table/dish in "proposedEpisodePlan" with episodeNumber: ${
                activeProject.episodeNumber ?? 1
              } (it will update THIS episode in-place without creating a duplicate!), OR use UPDATE_SCENE actions for targeted single-scene changes.`
            : `Active Cinema Project Focus: "${activeProject.title}"
Workflow: ${activeWorkflow?.module.displayName ?? "General Cinema"} (${activeWorkflowId})
Visual Style: ${activeProject.visualStyle}
Genre: ${activeProject.genre || "Cinematic Narrative"}
Tone: ${activeProject.tone || "Photorealistic"}
Dialogue Mode: ${activeProject.dialogueMode}
Language: ${activeProject.storyLanguage}
Aspect Ratio: ${activeProject.aspectRatio}
Source Idea: ${activeProject.sourceIdea}
Active Scenes:
${activeProject.scenes
  .map((s: any) => `Scene ${s.sceneNumber} (${s.heading}): ${s.actionSummary.slice(0, 400)}`)
  .join("\n") || "(none yet)"}`
          : `Scope: STUDIO PLANNING (Channel-wide brainstorming & new episode architecture — do NOT confuse past episodes with the new episode being planned!)`;

      const systemPrompt =
        resolvedScope === "PROJECT" && activeProject && !isInedibleProjectContext
          ? `You are a collaborative, multi-genre AI Film Director Co-Pilot inside FrameForge Studio.
${projectContextBlock}

${memoryBlock}${
              hasAttachments
                ? `ATTACHED SCREENSHOTS / IMAGES (${providerAttachments.length}):
- Inspect every visual detail of the attached image(s) carefully (characters, framing, continuity, dialogue, lighting, UI layout/errors).
- Explain clearly what you observe and propose targeted "UPDATE_SCENE" actions if edits are requested.\n\n`
                : ""
            }CRITICAL RULES FOR NON-COOKING CINEMA PROJECTS:
1. Respect this project's exact genre (${activeProject.genre || "Cinema"}), visualStyle (${activeProject.visualStyle}), language (${activeProject.storyLanguage}), and dialogueMode (${activeProject.dialogueMode}).
2. STRICTLY NEVER inject cooking kitchens, cutting boards, cleavers, comparison tables, dishes, ASMR food tropes, or "The Shadow Alchemist" into this project.
3. NEVER auto-create a project or mutate scenes without creator confirmation.
4. For targeted changes on existing scenes, return "UPDATE_SCENE" actions matching the scene numbers cleanly, preserving authentic dialogue and languages (including Tamil if present).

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
  "actions": [{ "type": "UPDATE_SCENE" | "RECOMPILE_PROMPTS", "sceneNumber": number, "heading": string, "actionDescription": string, "audioScript": string }]
}`
          : `You are a collaborative, creative AI Film Director Co-Pilot inside FrameForge Studio.
${projectContextBlock}
Next Episode Number if planning a new episode: ${defaultNextEpNum}

Series Ground Truth (Do not repeat dishes already made in older episodes):
${catalog.seriesSummary}${analyticsContextBlock}

${memoryBlock}${
              hasAttachments
                ? `ATTACHED SCREENSHOTS / IMAGES (${providerAttachments.length}):
- Inspect every visual detail of the attached image(s) carefully: check hands/fingers, [@Character] mask & brass goggles consistency, inedible vs real-food texture, cookware continuity, UI layout/errors, or typography.
- Explain clearly what you observe in the screenshot and how to fix it. If inside a project and the user wants a scene fixed based on the screenshot, propose exact scene updates ("UPDATE_SCENE") or a revised comparison table/process plan.\n\n`
                : ""
            }CRITICAL CONVERSATIONAL RULES:
1. NEVER automatically create a project or mutate scenes when the user is pitching an idea, asking a question, complaining, or discussing options!
2. Maintain seamless continuity with Long-Term Memory and Recent Chat History below. Do NOT anchor on an unrelated old episode unless the user explicitly asks to compare or revisit it.
3. If the user pitches a new episode/object (e.g. "Episode ${defaultNextEpNum} cricket bat and ball" or "vintage typewriter chocolate dessert") OR asks to discuss food & comparison tables:
   - PROTECT THE CORE INEDIBLE KITCHEN IDENTITY AUTOMATICALLY:
     * Every episode MUST move through physical dismantling/extraction -> tactile culinary-inspired prep (chopping, slicing, dicing, crushing, grinding, milling, shaving, whisking) -> progressive culinary transformation inside real cookware/patisserie vessels (melting, tempering, searing, caramelizing, steaming, frying, glazing) -> sculpted assembly & dramatic macro reveal (cross-section slice / drizzle / crunch pull + thumbs-up).
     * NEVER abandon dismantling or culinary prep to keep the hero object static/intact, NEVER replace culinary action with "magical transmutation", and NEVER output "None" or "N/A" for any vessel/equipment slot. Adapt tools & vessels to the dish (e.g. patisserie desserts use a copper tempering kettle, Carrara marble slab, pastry blowtorch & Damascus knife; street dishes use tawa/kadai/handi/steamer).
   - Discuss the creative direction conversationally like a real filmmaker, making smart creative choices directly rather than repeatedly quizzing the user on routine steps (only ask about genuinely open creative trade-offs).
   - Propose 1–2 fresh creative culinary dish concepts mapped to the inedible item (distinct from previous episodes in the Series catalog).
   - Include a clear **Markdown Comparison Table** mapping: | Real Dish Element | Inedible Component | Culinary Prep & Cooking Method | Vessel / Equipment |.
   - Plan & lock ONE consistent **Equipment & Vessel Kit** in "equipmentPlan" matching the cuisine (every field populated with real tools/vessels — zero "None").
   - Recommend organic story-driven pacing and a 0.0s Kinetic Slam & Latch-Crack Hook.
   - Ask briefly for approval or tweak requests BEFORE creating anything!
   - Populate "proposedEpisodePlan" in the JSON (and keep "actions" empty — NEVER CREATE_EPISODE here!).
4. If the user asks about earlier decisions or existing episodes ("what did we decide...", "history", "previous episodes"), answer accurately using Long-Term Memory, Recent Chat History, and Series Ground Truth.

Recent Chat History (${recentMessages.length} turns):
${historySummary || "(none)"}

Return valid JSON:
{
  "reply": "markdown response with discussion, 4-column comparison table including Vessel/Equipment, Equipment Kit summary, and clear question asking for approval",
  "proposedEpisodePlan": {
    "episodeNumber": number,
    "title": string,
    "sourceIdea": string,
    "dishName": string,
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
              sceneNumber: z.coerce
                .number()
                .nullish()
                .transform((v) => (v && v > 0 ? v : undefined)),
              sceneNumbers: z
                .array(z.coerce.number())
                .nullish()
                .transform((v) => v ?? undefined),
              actionDescription: z.string().nullish().transform((v) => v ?? undefined),
              heading: z.string().nullish().transform((v) => v ?? undefined),
              audioScript: z.string().nullish().transform((v) => v ?? undefined),
              propDescription: z.string().nullish().transform((v) => v ?? undefined),
            })
          )
          .nullish()
          .transform((v) => v ?? []),
      });

      const CHAT_LLM_TIMEOUT_MS = 40_000;
      let llmTimer: ReturnType<typeof setTimeout> | undefined;
      const res = await Promise.race([
        provider.generateStructured({
          systemPrompt,
          userPrompt: userMessage,
          schema: ResponseSchema,
          modelId,
          attachments: hasAttachments ? providerAttachments : undefined,
        }),
        new Promise<never>((_, reject) => {
          llmTimer = setTimeout(
            () => reject(new Error("AI Director response timed out after 40s")),
            CHAT_LLM_TIMEOUT_MS
          );
        }),
      ]).finally(() => {
        if (llmTimer) clearTimeout(llmTimer);
      });

      if (res?.data) {
        const VALID_INLINE_ACTIONS = new Set([
          "UPDATE_SCENE",
          "RECOMPILE_PROMPTS",
          "AUDIT_QC",
          "ALIGN_PROP_CONTINUITY",
        ]);
        aiReply = res.data.reply;
        const filteredActions = (res.data.actions || []).filter((a) =>
          VALID_INLINE_ACTIONS.has(a.type)
        ) as DirectorAction[];
        proposedActions =
          resolvedScope === "PROJECT"
            ? filteredActions
            : filteredActions.filter((a) => a.type === "AUDIT_QC");

        if (res.data.proposedEpisodePlan) {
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

          const shouldApplyInedibleDesign =
            resolvedScope === "PROJECT" && activeProject
              ? activeWorkflowId === "inedible-kitchen"
              : recommendWorkflowModuleForIdea(
                  `${res.data.proposedEpisodePlan.title} ${res.data.proposedEpisodePlan.sourceIdea}`
                ) === "inedible-kitchen";

          if (shouldApplyInedibleDesign) {
            const candidateDesign = discoverTransformationDesignDeterministic({
              title: res.data.proposedEpisodePlan.title,
              sourceIdea: res.data.proposedEpisodePlan.sourceIdea,
              targetRuntimeSeconds: adjustedRuntime,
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
                    targetRuntimeSeconds: adjustedRuntime,
                    dishNameOverride: res.data.proposedEpisodePlan.dishName,
                  })
                : candidateDesign;

            proposedEpisodePlan = {
              ...res.data.proposedEpisodePlan,
              targetRuntime: adjustedRuntime,
              ...(inferredSceneCount ? { sceneCount: inferredSceneCount } : {}),
              workflowModule: "inedible-kitchen",
              equipmentPlan: validatedDesign.dish.equipmentKit,
              transformationDesign: validatedDesign,
              mode: isSameActiveEpisode ? "REVISE_CURRENT" : "CREATE_NEW",
              ...(isSameActiveEpisode && activeProject ? { targetProjectId: activeProject.id } : {}),
            };
          } else {
            const nonInedibleWf =
              resolvedScope === "PROJECT" && activeProject
                ? activeWorkflowId
                : recommendWorkflowModuleForIdea(
                    `${res.data.proposedEpisodePlan.title} ${res.data.proposedEpisodePlan.sourceIdea}`
                  );
            proposedEpisodePlan = {
              ...res.data.proposedEpisodePlan,
              targetRuntime: adjustedRuntime,
              ...(inferredSceneCount ? { sceneCount: inferredSceneCount } : {}),
              workflowModule: nonInedibleWf,
              visualStyle: activeProject?.visualStyle,
              dialogueMode: activeProject?.dialogueMode,
              aspectRatio: activeProject?.aspectRatio,
              storyLanguage: activeProject?.storyLanguage,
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
      } else if (isQuestionOrComplaint && !/\b(cricket|bat|ball)\b/i.test(lowerMsg)) {
        aiReply =
          resolvedScope === "PROJECT" && activeProject && activeWorkflowId !== "inedible-kitchen"
            ? `I hear you! **${activeProject.title}** uses the **${activeWorkflow?.module.displayName || "General Cinema"}** workflow (${activeProject.visualStyle} · ${activeProject.storyLanguage}), NOT cooking or ASMR. You can paste your Master Storyboard/Script directly here and I will import every scene, shot, character, and dialogue line cleanly.`
            : `You're right — I won't create any project without discussing the dish, comparison table, and runtime with you first. Tell me what object or change you want next (for example: *"Expand Episode 8 to 8 scenes with grinding, dicing & chopping"*) and we'll plan it together before applying it!`;
      } else if (
        isIdeaOrPlanningMessage(userMessage) ||
        /\b(cricket|bat|ball|plan|dish|food|table|ghibli|documentary|wildlife|film|movie|story)\b/i.test(lowerMsg)
      ) {
        const inferredWf = recommendWorkflowModuleForIdea(userMessage);
        const explicitInedibleOrSeries =
          /\b(episode|ep\s*\d+|cricket|bat|ball|dish|food|table|inedible|asmr|keyboard|nokia|game\s*boy|quartz|soap|bulb|bicycle)\b/i.test(
            lowerMsg
          ) || (resolvedScope === "PROJECT" && activeWorkflowId === "inedible-kitchen");

        if (!explicitInedibleOrSeries && inferredWf !== "inedible-kitchen") {
          const { reply, proposal } = buildHeuristicProjectProposal(userMessage, inferredWf);
          aiReply = reply;
          proposedEpisodePlan = proposal;
          proposedActions.push({
            type: "PROPOSE_EPISODE",
            proposedEpisodePlan: proposal,
            details: `Proposed ${inferredWf} project "${proposal.title}" (awaiting approval)`,
          });
        } else {
          const { reply, proposal } = buildHeuristicEpisodeProposal(userMessage, defaultNextEpNum);
          const isSameActiveEpisode = Boolean(
            resolvedScope === "PROJECT" &&
              activeProject &&
              typeof activeProject.episodeNumber === "number" &&
              proposal.episodeNumber === activeProject.episodeNumber
          );
          aiReply = reply;
          proposedEpisodePlan = {
            ...proposal,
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

  // 5. Fold older turns into rolling Long-Term Memory when conversation grows beyond RECENT_MESSAGE_LIMIT
  await refreshThreadLongTermMemory({
    threadId: thread.id,
    ownerId,
    allowLlmSummary: true,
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
