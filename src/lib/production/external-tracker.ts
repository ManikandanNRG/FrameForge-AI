import { createHash } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { conflict } from "@/lib/errors";
import { ACTIVE_JOB_STATUSES, extractShotIdFromPayload } from "./job-status";

export const EXTERNAL_TRACKER_ARTIFACT_TYPE = "EXTERNAL_PRODUCTION_TRACKER";

export const EXTERNAL_MEDIA_STAGES = [
  "NOT_STARTED",
  "PROMPT_COPIED",
  "GENERATING_EXTERNAL",
  "IMPORTED",
  "SELECTED",
  "NEEDS_REVISION",
  "APPROVED",
] as const;

export type ExternalMediaStage = (typeof EXTERNAL_MEDIA_STAGES)[number];

export const EXTERNAL_EDIT_STAGES = [
  "NOT_STARTED",
  "IN_EXTERNAL_EDIT",
  "EDIT_REVISION",
  "MASTER_IMPORTED",
  "READY_FOR_COMPLETION",
] as const;

export type ExternalEditStage = (typeof EXTERNAL_EDIT_STAGES)[number];

export const DEFAULT_EXTERNAL_IMAGE_TOOLS = [
  "Google Flow",
  "FLUX.1",
  "Midjourney",
  "Imagen",
  "Ideogram",
  "Custom Tool",
] as const;

export const DEFAULT_EXTERNAL_VIDEO_TOOLS = [
  "Google Flow",
  "Veo",
  "Kling",
  "Runway",
  "Luma",
  "Wan",
  "Custom Tool",
] as const;

export const DEFAULT_EXTERNAL_EDIT_TOOLS = [
  "FrameForge NLE",
  "Premiere Pro",
  "DaVinci Resolve",
  "CapCut",
  "Final Cut Pro",
  "After Effects",
  "Custom Editor",
] as const;

export const RevisionItemSchema = z.object({
  id: z.string().min(1),
  targetKind: z.enum(["STILL", "VIDEO", "ASSET", "EDIT"]),
  round: z.number().int().positive(),
  status: z.enum(["OPEN", "RESOLVED"]),
  reason: z.string().min(1).max(1000),
  requestedByMediaId: z.string().nullable().optional(),
  resolvedMediaId: z.string().nullable().optional(),
  resolutionNote: z.string().max(1000).nullable().optional(),
  requestedAt: z.string(),
  resolvedAt: z.string().nullable().optional(),
});

export type RevisionItem = z.infer<typeof RevisionItemSchema>;

export const MediaTrackUnitSchema = z.object({
  stage: z.enum(EXTERNAL_MEDIA_STAGES).default("NOT_STARTED"),
  externalTool: z.string().max(80).nullable().optional(),
  handoffPromptHash: z.string().nullable().optional(),
  handoffPromptSnapshot: z.string().max(8000).nullable().optional(),
  handoffAt: z.string().nullable().optional(),
  generationConfirmedAt: z.string().nullable().optional(),
  lastImportedMediaId: z.string().nullable().optional(),
  lastImportedAt: z.string().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  revisions: z.array(RevisionItemSchema).default([]),
});

export type MediaTrackUnit = z.infer<typeof MediaTrackUnitSchema>;

export const ShotExternalTrackerSchema = z.object({
  shotId: z.string().min(1),
  still: MediaTrackUnitSchema.default({ stage: "NOT_STARTED", revisions: [] }),
  video: MediaTrackUnitSchema.default({ stage: "NOT_STARTED", revisions: [] }),
});

export type ShotExternalTracker = z.infer<typeof ShotExternalTrackerSchema>;

export const AssetExternalTrackerSchema = z.object({
  assetId: z.string().min(1),
  tracker: MediaTrackUnitSchema.default({ stage: "NOT_STARTED", revisions: [] }),
});

export type AssetExternalTracker = z.infer<typeof AssetExternalTrackerSchema>;

export const ExternalMasterRecordSchema = z.object({
  id: z.string().min(1),
  filename: z.string().min(1),
  storagePath: z.string().min(1),
  mimeType: z.string().min(1),
  fileSize: z.number().int().nonnegative(),
  checksum: z.string().min(1),
  durationSeconds: z.number().positive().nullable().optional(),
  externalTool: z.string().max(80).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  importedAt: z.string(),
});

export type ExternalMasterRecord = z.infer<typeof ExternalMasterRecordSchema>;

export const EditingTrackerSchema = z.object({
  mode: z.enum(["IN_APP_NLE", "EXTERNAL_NLE", "HYBRID"]).default("IN_APP_NLE"),
  externalTool: z.string().max(80).nullable().optional(),
  stage: z.enum(EXTERNAL_EDIT_STAGES).default("NOT_STARTED"),
  handoffAt: z.string().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  revisions: z.array(RevisionItemSchema).default([]),
  externalMasters: z.array(ExternalMasterRecordSchema).default([]),
  activeMasterId: z.string().nullable().optional(),
});

export type EditingTracker = z.infer<typeof EditingTrackerSchema>;

export const CompletionHistoryEntrySchema = z.object({
  id: z.string().min(1),
  status: z.enum(["COMPLETED", "REOPENED"]),
  completionMode: z.enum(["IN_APP_EXPORT", "EXTERNAL_MASTER", "MANUAL"]),
  completedAt: z.string(),
  completedByUserId: z.string().nullable().optional(),
  summaryNotes: z.string().max(1000).nullable().optional(),
  deliverablePath: z.string().nullable().optional(),
  reopenedAt: z.string().nullable().optional(),
  reopenReason: z.string().max(1000).nullable().optional(),
});

export type CompletionHistoryEntry = z.infer<typeof CompletionHistoryEntrySchema>;

export const ExternalProductionTrackerSchema = z.object({
  version: z.literal(1).default(1),
  shotTrackers: z.record(z.string(), ShotExternalTrackerSchema).default({}),
  assetTrackers: z.record(z.string(), AssetExternalTrackerSchema).default({}),
  editing: EditingTrackerSchema.default({
    mode: "IN_APP_NLE",
    stage: "NOT_STARTED",
    revisions: [],
    externalMasters: [],
  }),
  completion: z
    .object({
      isCompleted: z.boolean().default(false),
      currentCompletedAt: z.string().nullable().optional(),
      history: z.array(CompletionHistoryEntrySchema).default([]),
    })
    .default({ isCompleted: false, history: [] }),
});

export type ExternalProductionTracker = z.infer<typeof ExternalProductionTrackerSchema>;

export function emptyExternalTracker(): ExternalProductionTracker {
  return {
    version: 1,
    shotTrackers: {},
    assetTrackers: {},
    editing: {
      mode: "IN_APP_NLE",
      stage: "NOT_STARTED",
      revisions: [],
      externalMasters: [],
    },
    completion: {
      isCompleted: false,
      history: [],
    },
  };
}

export function emptyMediaTrackUnit(): MediaTrackUnit {
  return {
    stage: "NOT_STARTED",
    revisions: [],
  };
}

export function hashProductionPrompt(text?: string | null): string | null {
  const normalized = (text || "").trim();
  if (!normalized) return null;
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

export interface DerivedUnitTrackingView {
  effectiveStage: ExternalMediaStage;
  rawStage: ExternalMediaStage;
  externalTool: string | null;
  handoffAt: string | null;
  generationConfirmedAt: string | null;
  lastImportedMediaId: string | null;
  lastImportedAt: string | null;
  isPromptStale: boolean;
  handoffPromptHash: string | null;
  currentPromptHash: string | null;
  openRevisionsCount: number;
  totalRevisionsCount: number;
  latestOpenRevision: RevisionItem | null;
  revisions: RevisionItem[];
  notes: string | null;
}

export function deriveUnitTrackingView(params: {
  unit?: MediaTrackUnit | null;
  currentPrompt?: string | null;
  hasMedia: boolean;
  selectedMediaId?: string | null;
  isSelectedMediaApproved: boolean;
  hasActiveJob: boolean;
}): DerivedUnitTrackingView {
  const unit = params.unit ?? emptyMediaTrackUnit();
  const openRevisions = unit.revisions.filter((r) => r.status === "OPEN");
  const currentPromptHash = hashProductionPrompt(params.currentPrompt);
  const handoffPromptHash = unit.handoffPromptHash ?? null;
  const isPromptStale = Boolean(
    handoffPromptHash && currentPromptHash && handoffPromptHash !== currentPromptHash,
  );

  let effectiveStage: ExternalMediaStage = unit.stage;
  if (openRevisions.length > 0) {
    effectiveStage = "NEEDS_REVISION";
  } else if (params.isSelectedMediaApproved && params.hasMedia) {
    effectiveStage = "APPROVED";
  } else if (params.selectedMediaId && params.hasMedia) {
    effectiveStage = "SELECTED";
  } else if (params.hasMedia) {
    effectiveStage = "IMPORTED";
  } else if (unit.stage === "GENERATING_EXTERNAL" || params.hasActiveJob) {
    effectiveStage = "GENERATING_EXTERNAL";
  } else if (unit.stage === "PROMPT_COPIED") {
    effectiveStage = "PROMPT_COPIED";
  } else {
    effectiveStage = "NOT_STARTED";
  }

  return {
    effectiveStage,
    rawStage: unit.stage,
    externalTool: unit.externalTool ?? null,
    handoffAt: unit.handoffAt ?? null,
    generationConfirmedAt: unit.generationConfirmedAt ?? null,
    lastImportedMediaId: unit.lastImportedMediaId ?? null,
    lastImportedAt: unit.lastImportedAt ?? null,
    isPromptStale,
    handoffPromptHash,
    currentPromptHash,
    openRevisionsCount: openRevisions.length,
    totalRevisionsCount: unit.revisions.length,
    latestOpenRevision: openRevisions[openRevisions.length - 1] ?? null,
    revisions: unit.revisions,
    notes: unit.notes ?? null,
  };
}

export interface ProjectProductionSummary {
  projectId: string;
  projectStatus: string;
  currentStage: string;
  trackerVersion: number;
  completionPercent: number;
  isCompleted: boolean;
  hasStory: boolean;
  assetsTotal: number;
  assetsImported: number;
  assetsSelected: number;
  assetsApproved: number;
  assetsNeedingRevision: number;
  assetsStalePrompt: number;
  shotsTotal: number;
  shotsWithStill: number;
  shotsWithVideo: number;
  shotsSelectedVideo: number;
  shotsApproved: number;
  shotsInExternalGen: number;
  shotsPromptCopied: number;
  shotsNeedingRevision: number;
  shotsStalePrompt: number;
  openRevisionsCount: number;
  editMode: EditingTracker["mode"];
  editStage: ExternalEditStage;
  editExternalTool: string | null;
  editOpenRevisionsCount: number;
  hasInAppExport: boolean;
  hasExternalMaster: boolean;
  hasFinalMaster: boolean;
  latestExportUrl: string | null;
  latestExportFilename: string | null;
  nextRecommendedAction: {
    code:
      | "PRODUCTION_COMPLETE"
      | "RESOLVE_REVISIONS"
      | "CREATE_STORY"
      | "LOCK_ASSETS"
      | "PLAN_STORYBOARD"
      | "GENERATE_OR_IMPORT_CLIPS"
      | "REVIEW_AND_APPROVE_SHOTS"
      | "EDIT_AND_PREPARE_MASTER"
      | "MARK_COMPLETE";
    label: string;
    href: string;
  };
  shotViews: Record<
    string,
    {
      still: DerivedUnitTrackingView;
      video: DerivedUnitTrackingView;
    }
  >;
  assetViews: Record<string, DerivedUnitTrackingView>;
}

export interface ProjectSummaryQueryInput {
  id: string;
  status: string;
  currentStage: string;
  storyArtifactsCount: number;
  assets: Array<{
    id: string;
    description: string;
    attributes: string;
    approvalStatus: string;
    canonicalMediaId: string | null;
    mediaAssets: Array<{ id: string; isCanonical: boolean }>;
  }>;
  shots: Array<{
    id: string;
    imagePrompt: string | null;
    videoPrompt: string | null;
    approvalStatus: string;
    selectedStillId: string | null;
    selectedVideoId: string | null;
    mediaVersions: Array<{
      id: string;
      kind: string;
      approvalStatus: string;
    }>;
  }>;
  jobs: Array<{
    jobType: string;
    status: string;
    requestPayload: string;
  }>;
  editSequencesCount: number;
  latestSucceededExport: {
    outputPath: string | null;
    outputFilename: string | null;
  } | null;
  tracker: ExternalProductionTracker;
  trackerVersion: number;
}

function getAssetTrackingPrompt(asset: { description: string; attributes: string }): string {
  try {
    const attrs = JSON.parse(asset.attributes || "{}") as Record<string, unknown>;
    if (typeof attrs.googleFlowCharacterPrompt === "string" && attrs.googleFlowCharacterPrompt.trim()) {
      return attrs.googleFlowCharacterPrompt;
    }
  } catch {}
  return asset.description;
}

/**
 * Deterministic rollup and next-action engine handling empty projects,
 * zero-asset projects, partial external production, open revisions, and completion.
 */
export function computeProjectProductionSummary(
  input: ProjectSummaryQueryInput,
): ProjectProductionSummary {
  const { tracker } = input;
  const assetViews: Record<string, DerivedUnitTrackingView> = {};
  const shotViews: Record<
    string,
    { still: DerivedUnitTrackingView; video: DerivedUnitTrackingView }
  > = {};

  let assetsImported = 0;
  let assetsSelected = 0;
  let assetsApproved = 0;
  let assetsNeedingRevision = 0;
  let assetsStalePrompt = 0;
  let totalAssetOpenRevisions = 0;

  for (const asset of input.assets) {
    const hasMedia = asset.mediaAssets.length > 0;
    const selectedId =
      asset.canonicalMediaId ||
      asset.mediaAssets.find((m) => m.isCanonical)?.id ||
      null;
    const unit = tracker.assetTrackers[asset.id]?.tracker;
    const view = deriveUnitTrackingView({
      unit,
      currentPrompt: getAssetTrackingPrompt(asset),
      hasMedia,
      selectedMediaId: selectedId,
      isSelectedMediaApproved: asset.approvalStatus === "APPROVED" && hasMedia,
      hasActiveJob: false,
    });
    assetViews[asset.id] = view;

    if (hasMedia) assetsImported += 1;
    if (selectedId) assetsSelected += 1;
    if (view.effectiveStage === "APPROVED") assetsApproved += 1;
    if (view.effectiveStage === "NEEDS_REVISION") assetsNeedingRevision += 1;
    if (view.isPromptStale) assetsStalePrompt += 1;
    totalAssetOpenRevisions += view.openRevisionsCount;
  }

  let shotsWithStill = 0;
  let shotsWithVideo = 0;
  let shotsSelectedVideo = 0;
  let shotsApproved = 0;
  let shotsInExternalGen = 0;
  let shotsPromptCopied = 0;
  let shotsNeedingRevision = 0;
  let shotsStalePrompt = 0;
  let totalShotOpenRevisions = 0;
  let shotScoreSum = 0;

  for (const shot of input.shots) {
    const stills = shot.mediaVersions.filter((m) => m.kind === "STORYBOARD_STILL");
    const videos = shot.mediaVersions.filter((m) => m.kind === "VIDEO_CLIP");
    const selectedStill = shot.selectedStillId
      ? stills.find((m) => m.id === shot.selectedStillId) ?? null
      : null;
    const selectedVideo = shot.selectedVideoId
      ? videos.find((m) => m.id === shot.selectedVideoId) ?? null
      : null;

    const shotActiveImgJob = input.jobs.some(
      (j) =>
        j.jobType === "IMAGE_GENERATION" &&
        ACTIVE_JOB_STATUSES.has(j.status) &&
        extractShotIdFromPayload(j.requestPayload) === shot.id,
    );
    const shotActiveVidJob = input.jobs.some(
      (j) =>
        j.jobType === "VIDEO_GENERATION" &&
        ACTIVE_JOB_STATUSES.has(j.status) &&
        extractShotIdFromPayload(j.requestPayload) === shot.id,
    );

    const storedShotTracker = tracker.shotTrackers[shot.id];
    const stillView = deriveUnitTrackingView({
      unit: storedShotTracker?.still,
      currentPrompt: shot.imagePrompt,
      hasMedia: stills.length > 0,
      selectedMediaId: selectedStill?.id ?? null,
      isSelectedMediaApproved:
        stills.length > 0 &&
        (selectedStill?.approvalStatus === "APPROVED" ||
          (shot.approvalStatus === "APPROVED" && stills.some((s) => s.approvalStatus === "APPROVED"))),
      hasActiveJob: shotActiveImgJob,
    });
    const videoView = deriveUnitTrackingView({
      unit: storedShotTracker?.video,
      currentPrompt: shot.videoPrompt,
      hasMedia: videos.length > 0,
      selectedMediaId: selectedVideo?.id ?? null,
      isSelectedMediaApproved:
        videos.length > 0 &&
        shot.approvalStatus === "APPROVED" &&
        (selectedVideo ? selectedVideo.approvalStatus === "APPROVED" : true),
      hasActiveJob: shotActiveVidJob,
    });

    shotViews[shot.id] = { still: stillView, video: videoView };

    if (stills.length > 0) shotsWithStill += 1;
    if (videos.length > 0) shotsWithVideo += 1;
    if (selectedVideo) shotsSelectedVideo += 1;

    const shotHasOpenRevision =
      stillView.openRevisionsCount > 0 || videoView.openRevisionsCount > 0;
    const shotIsApproved =
      !shotHasOpenRevision &&
      videos.length > 0 &&
      shot.approvalStatus === "APPROVED";

    if (shotIsApproved) shotsApproved += 1;
    if (
      stillView.effectiveStage === "GENERATING_EXTERNAL" ||
      videoView.effectiveStage === "GENERATING_EXTERNAL"
    ) {
      shotsInExternalGen += 1;
    }
    if (
      stillView.effectiveStage === "PROMPT_COPIED" ||
      videoView.effectiveStage === "PROMPT_COPIED"
    ) {
      shotsPromptCopied += 1;
    }
    if (shotHasOpenRevision) shotsNeedingRevision += 1;
    if (stillView.isPromptStale || videoView.isPromptStale) shotsStalePrompt += 1;
    totalShotOpenRevisions += stillView.openRevisionsCount + videoView.openRevisionsCount;

    let perShotScore = 0;
    if (stills.length > 0 || videos.length > 0) perShotScore += 0.25;
    if (videos.length > 0) perShotScore += 0.35;
    if (selectedVideo) perShotScore += 0.15;
    if (shotIsApproved) perShotScore += 0.25;
    shotScoreSum += perShotScore;
  }

  const editOpenRevisions = tracker.editing.revisions.filter((r) => r.status === "OPEN").length;
  const openRevisionsCount = totalAssetOpenRevisions + totalShotOpenRevisions + editOpenRevisions;
  const hasStory =
    input.currentStage !== "BRIEF" || input.storyArtifactsCount > 0 || input.shots.length > 0;
  const hasInAppExport = Boolean(input.latestSucceededExport?.outputPath);
  const activeMaster =
    tracker.editing.activeMasterId
      ? tracker.editing.externalMasters.find((m) => m.id === tracker.editing.activeMasterId) ??
        tracker.editing.externalMasters[tracker.editing.externalMasters.length - 1]
      : tracker.editing.externalMasters[tracker.editing.externalMasters.length - 1];
  const hasExternalMaster = Boolean(activeMaster);
  const hasFinalMaster = hasInAppExport || hasExternalMaster;

  const latestExportUrl = hasInAppExport && input.latestSucceededExport?.outputPath
    ? `/api/media/file?path=${encodeURIComponent(input.latestSucceededExport.outputPath)}`
    : activeMaster
      ? `/api/media/file?path=${encodeURIComponent(activeMaster.storagePath)}`
      : null;

  const latestExportFilename = hasInAppExport
    ? input.latestSucceededExport?.outputFilename ?? "final-export.mp4"
    : activeMaster?.filename ?? null;

  const isCompleted =
    input.status === "COMPLETED" && Boolean(tracker.completion.isCompleted);

  const isCompletelyEmpty =
    !hasStory &&
    input.assets.length === 0 &&
    input.shots.length === 0 &&
    input.editSequencesCount === 0 &&
    !hasFinalMaster;

  let completionPercent = 0;
  if (isCompleted) {
    completionPercent = 100;
  } else if (!isCompletelyEmpty) {
    const weightedMilestones: Array<{ weight: number; score: number }> = [
      { weight: 15, score: hasStory ? 1 : 0 },
      { weight: 45, score: input.shots.length > 0 ? shotScoreSum / input.shots.length : 0 },
      {
        weight: 20,
        score:
          hasFinalMaster && editOpenRevisions === 0
            ? 1
            : editOpenRevisions > 0 ||
                input.editSequencesCount > 0 ||
                tracker.editing.stage === "IN_EXTERNAL_EDIT"
              ? 0.45
              : 0,
      },
    ];
    if (input.assets.length > 0) {
      weightedMilestones.push({
        weight: 15,
        score: assetsApproved / input.assets.length,
      });
    }
    const weightTotal = weightedMilestones.reduce((s, m) => s + m.weight, 0) || 1;
    const weightedSum = weightedMilestones.reduce((s, m) => s + m.weight * m.score, 0);
    completionPercent = Math.min(95, Math.round((weightedSum / weightTotal) * 95));
  }

  let nextRecommendedAction: ProjectProductionSummary["nextRecommendedAction"];
  if (isCompleted) {
    nextRecommendedAction = {
      code: "PRODUCTION_COMPLETE",
      label: "Production complete — ready for Launch Kit or revisions",
      href: `/projects/${input.id}`,
    };
  } else if (openRevisionsCount > 0) {
    const targetPath =
      totalShotOpenRevisions > 0
        ? "storyboard"
        : totalAssetOpenRevisions > 0
          ? "bible"
          : "edit";
    nextRecommendedAction = {
      code: "RESOLVE_REVISIONS",
      label: `Resolve ${openRevisionsCount} open revision(s)`,
      href: `/projects/${input.id}/${targetPath}`,
    };
  } else if (!hasStory && input.shots.length === 0) {
    nextRecommendedAction = {
      code: "CREATE_STORY",
      label: "Create story & screenplay",
      href: `/projects/${input.id}/story`,
    };
  } else if (input.assets.length > 0 && assetsApproved < input.assets.length) {
    nextRecommendedAction = {
      code: "LOCK_ASSETS",
      label: `Lock ${input.assets.length - assetsApproved} remaining Bible asset(s)`,
      href: `/projects/${input.id}/bible`,
    };
  } else if (input.shots.length === 0) {
    nextRecommendedAction = {
      code: "PLAN_STORYBOARD",
      label: "Plan storyboard scenes & shots",
      href: `/projects/${input.id}/storyboard`,
    };
  } else if (shotsWithVideo < input.shots.length) {
    nextRecommendedAction = {
      code: "GENERATE_OR_IMPORT_CLIPS",
      label: `Generate or import clips for ${input.shots.length - shotsWithVideo} shot(s)`,
      href: `/projects/${input.id}/storyboard`,
    };
  } else if (shotsApproved < input.shots.length) {
    nextRecommendedAction = {
      code: "REVIEW_AND_APPROVE_SHOTS",
      label: `Select & approve ${input.shots.length - shotsApproved} shot(s)`,
      href: `/projects/${input.id}/storyboard`,
    };
  } else if (!hasFinalMaster) {
    nextRecommendedAction = {
      code: "EDIT_AND_PREPARE_MASTER",
      label: "Assemble timeline or upload external final master",
      href: `/projects/${input.id}/edit`,
    };
  } else {
    nextRecommendedAction = {
      code: "MARK_COMPLETE",
      label: "Final master ready — mark project complete",
      href: `/projects/${input.id}/edit`,
    };
  }

  return {
    projectId: input.id,
    projectStatus: input.status,
    currentStage: input.currentStage,
    trackerVersion: input.trackerVersion,
    completionPercent,
    isCompleted,
    hasStory,
    assetsTotal: input.assets.length,
    assetsImported,
    assetsSelected,
    assetsApproved,
    assetsNeedingRevision,
    assetsStalePrompt,
    shotsTotal: input.shots.length,
    shotsWithStill,
    shotsWithVideo,
    shotsSelectedVideo,
    shotsApproved,
    shotsInExternalGen,
    shotsPromptCopied,
    shotsNeedingRevision,
    shotsStalePrompt,
    openRevisionsCount,
    editMode: tracker.editing.mode,
    editStage: tracker.editing.stage,
    editExternalTool: tracker.editing.externalTool ?? null,
    editOpenRevisionsCount: editOpenRevisions,
    hasInAppExport,
    hasExternalMaster,
    hasFinalMaster,
    latestExportUrl,
    latestExportFilename,
    nextRecommendedAction,
    shotViews,
    assetViews,
  };
}

export async function loadExternalTracker(projectId: string): Promise<{
  tracker: ExternalProductionTracker;
  versionNumber: number;
}> {
  const artifact = await prisma.storyArtifact.findFirst({
    where: { projectId, artifactType: EXTERNAL_TRACKER_ARTIFACT_TYPE },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });

  const latest = artifact?.versions[0];
  if (!latest) {
    return { tracker: emptyExternalTracker(), versionNumber: 0 };
  }

  try {
    const parsed = ExternalProductionTrackerSchema.safeParse(JSON.parse(latest.contentJson || "{}"));
    return {
      tracker: parsed.success ? parsed.data : emptyExternalTracker(),
      versionNumber: latest.versionNumber,
    };
  } catch {
    return { tracker: emptyExternalTracker(), versionNumber: latest.versionNumber };
  }
}

export async function getProjectProductionSummary(projectId: string): Promise<{
  summary: ProjectProductionSummary;
  tracker: ExternalProductionTracker;
}> {
  const [project, storyCount, assets, shots, jobs, seqCount, latestExport, trackerLoaded] =
    await Promise.all([
      prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
      prisma.storyArtifact.count({
        where: {
          projectId,
          artifactType: { in: ["LOGLINE", "PREMISE", "SYNOPSIS", "SCREENPLAY"] },
        },
      }),
      prisma.productionAsset.findMany({
        where: { projectId },
        include: { mediaAssets: { select: { id: true, isCanonical: true } } },
      }),
      prisma.shot.findMany({
        where: { projectId },
        include: { mediaVersions: { select: { id: true, kind: true, approvalStatus: true } } },
      }),
      prisma.generationJob.findMany({
        where: {
          projectId,
          jobType: { in: ["IMAGE_GENERATION", "VIDEO_GENERATION"] },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.editSequence.count({ where: { projectId } }),
      prisma.exportJob.findFirst({
        where: { projectId, status: "SUCCEEDED", outputPath: { not: null } },
        orderBy: { finishedAt: "desc" },
        select: { outputPath: true, outputFilename: true },
      }),
      loadExternalTracker(projectId),
    ]);

  const summary = computeProjectProductionSummary({
    id: project.id,
    status: project.status,
    currentStage: project.currentStage,
    storyArtifactsCount: storyCount,
    assets,
    shots,
    jobs,
    editSequencesCount: seqCount,
    latestSucceededExport: latestExport,
    tracker: trackerLoaded.tracker,
    trackerVersion: trackerLoaded.versionNumber,
  });

  return { summary, tracker: trackerLoaded.tracker };
}

/**
 * Transaction-safe external tracker update with optimistic version checking
 * and retry-on-P2002 unique version conflict so concurrent requests never silently drop history.
 */
export async function updateExternalTrackerTx(params: {
  projectId: string;
  userId: string;
  expectedVersionNumber?: number;
  changeSummary: string;
  auditEvent?: {
    eventType: string;
    entityType?: string;
    entityId?: string;
    details?: Record<string, unknown>;
  };
  projectUpdate?: {
    status?: string;
    currentStage?: string;
  };
  mutate: (
    draft: ExternalProductionTracker,
    tx: Prisma.TransactionClient,
  ) => Promise<void> | void;
}): Promise<{ tracker: ExternalProductionTracker; versionNumber: number }> {
  let attempt = 0;
  while (attempt < 3) {
    attempt += 1;
    try {
      return await prisma.$transaction(async (tx) => {
        const existingArtifact = await tx.storyArtifact.findFirst({
          where: {
            projectId: params.projectId,
            artifactType: EXTERNAL_TRACKER_ARTIFACT_TYPE,
          },
          include: {
            versions: { orderBy: { versionNumber: "desc" }, take: 1 },
          },
        });

        const latestVersion = existingArtifact?.versions[0];
        const currentVersionNumber = latestVersion?.versionNumber ?? 0;

        if (
          params.expectedVersionNumber !== undefined &&
          params.expectedVersionNumber !== currentVersionNumber
        ) {
          throw conflict(
            "External production tracker changed concurrently; refresh and retry.",
            {
              expectedVersionNumber: params.expectedVersionNumber,
              actualVersionNumber: currentVersionNumber,
            },
          );
        }

        let currentTracker = emptyExternalTracker();
        if (latestVersion?.contentJson) {
          try {
            const parsed = ExternalProductionTrackerSchema.safeParse(
              JSON.parse(latestVersion.contentJson),
            );
            if (parsed.success) currentTracker = parsed.data;
          } catch {}
        }

        const draft: ExternalProductionTracker = structuredClone(currentTracker);
        await params.mutate(draft, tx);
        const validated = ExternalProductionTrackerSchema.parse(draft);

        const artifact = existingArtifact
          ? existingArtifact
          : await tx.storyArtifact.create({
              data: {
                projectId: params.projectId,
                artifactType: EXTERNAL_TRACKER_ARTIFACT_TYPE,
                approvalStatus: "APPROVED",
              },
            });

        const nextVersionNumber = currentVersionNumber + 1;
        const createdVersion = await tx.artifactVersion.create({
          data: {
            artifactId: artifact.id,
            versionNumber: nextVersionNumber,
            contentText: params.changeSummary,
            contentJson: JSON.stringify(validated),
            source: "USER",
            createdByUserId: params.userId,
            changeSummary: params.changeSummary,
          },
        });

        await tx.storyArtifact.update({
          where: { id: artifact.id },
          data: { currentVersionId: createdVersion.id },
        });

        if (params.projectUpdate && (params.projectUpdate.status || params.projectUpdate.currentStage)) {
          await tx.project.update({
            where: { id: params.projectId },
            data: {
              ...(params.projectUpdate.status ? { status: params.projectUpdate.status } : {}),
              ...(params.projectUpdate.currentStage
                ? { currentStage: params.projectUpdate.currentStage }
                : {}),
            },
          });
        }

        if (params.auditEvent) {
          await tx.auditEvent.create({
            data: {
              projectId: params.projectId,
              actorUserId: params.userId,
              eventType: params.auditEvent.eventType,
              entityType: params.auditEvent.entityType ?? null,
              entityId: params.auditEvent.entityId ?? null,
              details: JSON.stringify(params.auditEvent.details ?? {}),
            },
          });
        }

        return { tracker: validated, versionNumber: nextVersionNumber };
      });
    } catch (err) {
      const isUniqueRace =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (isUniqueRace && attempt < 3 && params.expectedVersionNumber === undefined) {
        continue;
      }
      if (isUniqueRace) {
        throw conflict("Concurrent tracker write conflict; please retry.");
      }
      throw err;
    }
  }

  throw conflict("Unable to persist production tracker after concurrent retries.");
}
