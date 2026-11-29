import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { badRequest, conflict } from "@/lib/errors";
import { resolveProjectCreativeProfile } from "@/lib/workflows";

export const EPISODE_ANALYTICS_ARTIFACT_TYPE = "EPISODE_ANALYTICS";

export const RetentionPointSchema = z.object({
  timeSeconds: z.number().min(0).max(86400).optional(),
  label: z.string().trim().min(1).max(60),
  percentRemaining: z.number().min(0).max(200),
});

export type RetentionPoint = z.infer<typeof RetentionPointSchema>;

export function parseRetentionTimeSeconds(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  const secMatch = t.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?$/);
  if (secMatch) {
    const val = Number(secMatch[1]);
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : null;
  }
  const colonMatch = t.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (colonMatch) {
    const first = Number(colonMatch[1]);
    const second = Number(colonMatch[2]);
    const third = colonMatch[3] !== undefined ? Number(colonMatch[3]) : null;
    return third !== null ? first * 3600 + second * 60 + third : first * 60 + second;
  }
  return null;
}

export function validateRetentionCurvePoints(points: RetentionPoint[]): string | null {
  if (points.length === 0) return null;
  const seenLabels = new Set<string>();
  const seenTimes = new Set<number>();
  let prevTime: number | null = null;

  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i];
    const normLabel = pt.label.trim().toLowerCase();
    if (!normLabel) {
      return `Retention point #${i + 1} is missing a time or label.`;
    }
    if (seenLabels.has(normLabel)) {
      return `Duplicate retention point label "${pt.label}".`;
    }
    seenLabels.add(normLabel);

    if (!Number.isFinite(pt.percentRemaining) || pt.percentRemaining < 0 || pt.percentRemaining > 200) {
      return `Retention point "${pt.label}" percentage must be between 0 and 200.`;
    }

    const resolvedTime =
      pt.timeSeconds !== undefined && Number.isFinite(pt.timeSeconds)
        ? pt.timeSeconds
        : parseRetentionTimeSeconds(pt.label);

    if (resolvedTime !== null) {
      if (resolvedTime < 0) {
        return `Retention point "${pt.label}" time cannot be negative.`;
      }
      if (seenTimes.has(resolvedTime)) {
        return `Duplicate retention timestamp at ${resolvedTime}s.`;
      }
      if (prevTime !== null && resolvedTime <= prevTime) {
        return `Retention timestamps must be strictly increasing (${resolvedTime}s followed ${prevTime}s).`;
      }
      seenTimes.add(resolvedTime);
      prevTime = resolvedTime;
    }
  }
  return null;
}

export const AnalyticsMetricsSchema = z
  .object({
    views: z.number().int().nonnegative().nullable().default(null),
    subscribersGained: z.number().int().nullable().default(null),
    shownInFeed: z.number().int().nonnegative().nullable().default(null),
    viewedPercent: z.number().min(0).max(100).nullable().default(null),
    swipedAwayPercent: z.number().min(0).max(100).nullable().default(null),
    viewedCount: z.number().int().nonnegative().nullable().default(null),
    swipedAwayCount: z.number().int().nonnegative().nullable().default(null),
    avgViewDurationSeconds: z.number().nonnegative().nullable().default(null),
    avgPercentageViewed: z.number().min(0).max(300).nullable().default(null),
    audienceRetention: z.array(RetentionPointSchema).max(50).nullable().default(null),
    retentionNotes: z.string().max(1000).nullable().default(null),
    trafficSources: z.record(z.string(), z.number().min(0)).nullable().default(null),
    likes: z.number().int().nonnegative().nullable().default(null),
    comments: z.number().int().nonnegative().nullable().default(null),
  })
  .superRefine((data, ctx) => {
    if (data.audienceRetention && data.audienceRetention.length > 0) {
      const err = validateRetentionCurvePoints(data.audienceRetention);
      if (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["audienceRetention"],
          message: err,
        });
      }
    }
  });

export type AnalyticsMetrics = z.infer<typeof AnalyticsMetricsSchema>;

export const CreativeDimensionSnapshotSchema = z.object({
  workflowModule: z.string().min(1),
  openingHookType: z.string().min(1),
  openingHookSummary: z.string().max(400),
  objectCategory: z.string().max(160).nullable().default(null),
  transformationConcept: z.string().max(240).nullable().default(null),
  finalReveal: z.string().max(240).nullable().default(null),
  thumbnailConcept: z.string().max(100).nullable().default(null),
  titleApproach: z.string().max(100),
  durationSeconds: z.number().nonnegative().nullable().default(null),
  durationBucket: z.string().max(60),
});

export type CreativeDimensionSnapshot = z.infer<typeof CreativeDimensionSnapshotSchema>;

export const AnalyticsMetadataSchema = z.object({
  recordedAt: z.string(),
  publishedAt: z.string().nullable().default(null),
  youtubeVideoId: z.string().max(64).nullable().default(null),
  recordedTitle: z.string().max(300).nullable().default(null),
  importMethod: z.enum(["MANUAL", "CSV"]),
  sourceFilename: z.string().max(255).nullable().default(null),
  importSignature: z.string().min(8),
  notes: z.string().max(2000).nullable().default(null),
});

export type AnalyticsMetadata = z.infer<typeof AnalyticsMetadataSchema>;

export const AnalyticsEntrySchema = z.object({
  snapshotId: z.string().min(1),
  metrics: AnalyticsMetricsSchema,
  metadata: AnalyticsMetadataSchema,
  dimensions: CreativeDimensionSnapshotSchema,
});

export type AnalyticsEntry = z.infer<typeof AnalyticsEntrySchema>;

export const AnalyticsHistoryEntrySchema = z.object({
  snapshotId: z.string().min(1),
  recordedAt: z.string(),
  importMethod: z.enum(["MANUAL", "CSV", "ARCHIVE"]),
  importSignature: z.string().nullable().optional(),
  sourceLabel: z.string().max(255).nullable().optional(),
  views: z.number().int().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

export const EpisodeAnalyticsDocumentSchema = z.object({
  version: z.literal(1).default(1),
  isArchived: z.boolean().default(false),
  archivedAt: z.string().nullable().optional(),
  archiveReason: z.string().max(500).nullable().optional(),
  current: AnalyticsEntrySchema.nullable().default(null),
  history: z.array(AnalyticsHistoryEntrySchema).default([]),
});

export type EpisodeAnalyticsDocument = z.infer<typeof EpisodeAnalyticsDocumentSchema>;

export function emptyAnalyticsMetrics(): AnalyticsMetrics {
  return {
    views: null,
    subscribersGained: null,
    shownInFeed: null,
    viewedPercent: null,
    swipedAwayPercent: null,
    viewedCount: null,
    swipedAwayCount: null,
    avgViewDurationSeconds: null,
    avgPercentageViewed: null,
    audienceRetention: null,
    retentionNotes: null,
    trafficSources: null,
    likes: null,
    comments: null,
  };
}

export function emptyEpisodeAnalyticsDocument(): EpisodeAnalyticsDocument {
  return {
    version: 1,
    isArchived: false,
    current: null,
    history: [],
  };
}

export function computeAnalyticsSignature(
  metrics: AnalyticsMetrics,
  youtubeVideoId?: string | null,
  publishedAt?: string | null,
): string {
  const canonical = JSON.stringify({
    views: metrics.views,
    subscribersGained: metrics.subscribersGained,
    shownInFeed: metrics.shownInFeed,
    viewedPercent: metrics.viewedPercent,
    swipedAwayPercent: metrics.swipedAwayPercent,
    viewedCount: metrics.viewedCount,
    swipedAwayCount: metrics.swipedAwayCount,
    avgViewDurationSeconds: metrics.avgViewDurationSeconds,
    avgPercentageViewed: metrics.avgPercentageViewed,
    likes: metrics.likes,
    comments: metrics.comments,
    trafficSources: metrics.trafficSources,
    audienceRetention: metrics.audienceRetention,
    youtubeVideoId: youtubeVideoId?.trim() || null,
    publishedAt: publishedAt?.trim() || null,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export function classifyTitleApproach(title: string): string {
  const t = title.trim();
  if (!t) return "UNTITLED";
  if (/\?/.test(t)) return "CURIOSITY_QUESTION";
  if (/\b\d+\b/.test(t)) return "QUANTITY_OR_NUMBER_CLAIM";
  if (/\b(vs\.?|versus|turns?\s+into|turned\s+into|transform|made\s+from|from\s+a)\b/i.test(t)) {
    return "CONTRAST_TRANSFORMATION";
  }
  if (/\b(how|making|inside|secret|story|why)\b/i.test(t)) return "PROCESS_OR_REVEAL";
  return "DESCRIPTIVE_STATEMENT";
}

export function classifyDurationBucket(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) {
    return "UNSPECIFIED";
  }
  if (seconds <= 25) return "<=25s (Rapid)";
  if (seconds <= 45) return "26-45s (Standard Short)";
  if (seconds <= 90) return "46-90s (Extended Short)";
  return ">90s (Longform)";
}

export function classifyOpeningHook(
  openingText: string,
  workflowModuleId: string,
): { hookType: string; summary: string } {
  const clean = openingText.replace(/\s+/g, " ").trim();
  if (!clean) {
    return { hookType: "UNSPECIFIED", summary: "" };
  }
  const lower = clean.toLowerCase();
  if (workflowModuleId === "inedible-kitchen") {
    if (/\b(slam|thud|shatter|smash|crack|cleaver|bang|spark)\b/.test(lower)) {
      return { hookType: "PHYSICAL_IMPACT_SLAM", summary: clean.slice(0, 180) };
    }
    if (/\b(macro|close-up|zoom|lens|microscopic|texture)\b/.test(lower)) {
      return { hookType: "EXTREME_MACRO_TEASE", summary: clean.slice(0, 180) };
    }
    if (/\b(sizzle|steam|boil|pour|fry|drizzle|tadka)\b/.test(lower)) {
      return { hookType: "SENSORY_COOK_TEASE", summary: clean.slice(0, 180) };
    }
    if (/\b(disassemble|unscrew|extract|peel|crack open|split)\b/.test(lower)) {
      return { hookType: "DISASSEMBLY_REVEAL", summary: clean.slice(0, 180) };
    }
  }
  if (/\?|\bwhy\b|\bwhat\s+if\b|\bmystery\b/.test(lower)) {
    return { hookType: "CURIOSITY_QUESTION", summary: clean.slice(0, 180) };
  }
  if (/\b(quiet|calm|establishing|sunrise|landscape|horizon|wide)\b/.test(lower)) {
    return { hookType: "ATMOSPHERIC_ESTABLISHING", summary: clean.slice(0, 180) };
  }
  return { hookType: "DIRECT_ACTION_OPEN", summary: clean.slice(0, 180) };
}

export interface ProjectSnapshotSource {
  id: string;
  title: string;
  description: string | null;
  sourceIdea: string;
  genre: string | null;
  tone: string | null;
  visualStyle: string;
  dialogueMode: string;
  targetRuntime: number;
  aspectRatio: string;
  studioEnvironment: string | null;
  chefWardrobeOverride: string | null;
  workflowModule: string | null;
  creativeProfileJson: string | null;
  scenes: Array<{
    sceneNumber: number;
    heading: string;
    actionSummary: string;
  }>;
  artifacts: Array<{
    artifactType: string;
    versions: Array<{ contentJson: string; contentText: string }>;
  }>;
}

export function extractCreativeDimensionSnapshot(
  project: ProjectSnapshotSource,
  recordedTitle?: string | null,
): CreativeDimensionSnapshot {
  const { module, profile } = resolveProjectCreativeProfile(project);
  const workflowModule = module.id;

  const sortedScenes = [...project.scenes].sort((a, b) => a.sceneNumber - b.sceneNumber);
  const firstScene = sortedScenes[0];
  const lastScene = sortedScenes[sortedScenes.length - 1];

  const getLatestJson = (type: string): Record<string, unknown> | null => {
    const art = project.artifacts.find((a) => a.artifactType === type);
    const v = art?.versions[0];
    if (!v?.contentJson) return null;
    try {
      return JSON.parse(v.contentJson) as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  const transJson = getLatestJson("TRANSFORMATION_DESIGN");
  const thumbJson = getLatestJson("YOUTUBE_THUMBNAIL");
  const extTrackerJson = getLatestJson("EXTERNAL_PRODUCTION_TRACKER");
  const loglineArt = project.artifacts.find((a) => a.artifactType === "LOGLINE");

  let objectCategory: string | null = null;
  let transformationConcept: string | null = null;
  let finalReveal: string | null = null;

  if (workflowModule === "inedible-kitchen" && transJson) {
    const hero = transJson.heroObject as Record<string, unknown> | undefined;
    const dish = transJson.finalDish as Record<string, unknown> | undefined;
    const steps = Array.isArray(transJson.steps)
      ? (transJson.steps as Array<Record<string, unknown>>)
      : [];
    const components = Array.isArray(transJson.components)
      ? (transJson.components as Array<Record<string, unknown>>)
      : [];

    objectCategory = typeof hero?.name === "string" && hero.name.trim()
      ? hero.name.trim()
      : null;

    const dishName = typeof dish?.name === "string" && dish.name.trim() ? dish.name.trim() : null;
    const stepSummary = steps
      .slice(0, 3)
      .map((s) => (typeof s.stageType === "string" ? s.stageType.replace(/_/g, " ") : ""))
      .filter(Boolean)
      .join(" -> ");
    transformationConcept =
      components.length > 0
        ? `${objectCategory || "Object"} (${components.length} components)${stepSummary ? `: ${stepSummary}` : ""}`
        : stepSummary || null;
    finalReveal = dishName;
  } else if (workflowModule === "inedible-kitchen") {
    objectCategory =
      (project.title || project.sourceIdea || "").split(/into|vs|→|—|-/i)[0]?.trim().slice(0, 120) ||
      null;
    finalReveal = lastScene?.actionSummary?.slice(0, 160) || null;
    transformationConcept = profile.creativeConcept || project.sourceIdea.slice(0, 160) || null;
  } else {
    objectCategory = project.genre || profile.genre || null;
    transformationConcept =
      project.description?.slice(0, 160) || project.sourceIdea.slice(0, 160) || null;
    finalReveal = lastScene?.actionSummary?.slice(0, 160) || null;
  }

  let thumbnailConcept: string | null = null;
  if (thumbJson) {
    const launchOptions = thumbJson.launchOptions as Record<string, unknown> | undefined;
    if (typeof launchOptions?.concept === "string" && launchOptions.concept.trim()) {
      thumbnailConcept = launchOptions.concept.trim();
    } else if (typeof thumbJson.concept === "string" && thumbJson.concept.trim()) {
      thumbnailConcept = thumbJson.concept.trim();
    }
  }

  let durationSeconds: number | null = project.targetRuntime > 0 ? project.targetRuntime : null;
  if (extTrackerJson) {
    const editing = extTrackerJson.editing as Record<string, unknown> | undefined;
    const masters = Array.isArray(editing?.externalMasters)
      ? (editing?.externalMasters as Array<Record<string, unknown>>)
      : [];
    const activeMasterId = typeof editing?.activeMasterId === "string" ? editing.activeMasterId : null;
    const activeMaster =
      (activeMasterId ? masters.find((m) => m.id === activeMasterId) : undefined) ??
      masters[masters.length - 1];
    if (typeof activeMaster?.durationSeconds === "number" && activeMaster.durationSeconds > 0) {
      durationSeconds = activeMaster.durationSeconds;
    }
  }

  const openingSource =
    firstScene?.actionSummary ||
    loglineArt?.versions[0]?.contentText ||
    project.sourceIdea ||
    "";
  const hook = classifyOpeningHook(openingSource, workflowModule);
  const titleText =
    recordedTitle?.trim() ||
    (Array.isArray(thumbJson?.youtubeTitles) && typeof thumbJson.youtubeTitles[0] === "string"
      ? (thumbJson.youtubeTitles[0] as string)
      : project.title);

  return {
    workflowModule,
    openingHookType: hook.hookType,
    openingHookSummary: hook.summary,
    objectCategory,
    transformationConcept,
    finalReveal,
    thumbnailConcept: thumbnailConcept ?? "UNSPECIFIED",
    titleApproach: classifyTitleApproach(titleText),
    durationSeconds,
    durationBucket: classifyDurationBucket(durationSeconds),
  };
}

/**
 * Loads project data needed for snapshot extraction cleanly using bounded queries.
 */
async function loadProjectSnapshotSource(projectId: string): Promise<ProjectSnapshotSource> {
  const proj = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    include: {
      scenes: {
        orderBy: { sceneNumber: "asc" },
        select: { sceneNumber: true, heading: true, actionSummary: true },
      },
      storyArtifacts: {
        where: {
          artifactType: {
            in: [
              "TRANSFORMATION_DESIGN",
              "YOUTUBE_THUMBNAIL",
              "EXTERNAL_PRODUCTION_TRACKER",
              "LOGLINE",
            ],
          },
        },
        include: {
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { contentJson: true, contentText: true },
          },
        },
      },
    },
  });

  return {
    id: proj.id,
    title: proj.title,
    description: proj.description,
    sourceIdea: proj.sourceIdea,
    genre: proj.genre,
    tone: proj.tone,
    visualStyle: proj.visualStyle,
    dialogueMode: proj.dialogueMode,
    targetRuntime: proj.targetRuntime,
    aspectRatio: proj.aspectRatio,
    studioEnvironment: proj.studioEnvironment,
    chefWardrobeOverride: proj.chefWardrobeOverride,
    workflowModule: proj.workflowModule,
    creativeProfileJson: proj.creativeProfileJson,
    scenes: proj.scenes,
    artifacts: proj.storyArtifacts.map((a) => ({
      artifactType: a.artifactType,
      versions: a.versions,
    })),
  };
}

export async function loadEpisodeAnalytics(projectId: string): Promise<{
  document: EpisodeAnalyticsDocument;
  versionNumber: number;
  versionCount: number;
}> {
  const artifact = await prisma.storyArtifact.findFirst({
    where: { projectId, artifactType: EPISODE_ANALYTICS_ARTIFACT_TYPE },
    include: {
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
      },
      _count: { select: { versions: true } },
    },
  });

  const latest = artifact?.versions[0];
  if (!latest) {
    return {
      document: emptyEpisodeAnalyticsDocument(),
      versionNumber: 0,
      versionCount: 0,
    };
  }

  try {
    const parsed = EpisodeAnalyticsDocumentSchema.safeParse(JSON.parse(latest.contentJson || "{}"));
    return {
      document: parsed.success ? parsed.data : emptyEpisodeAnalyticsDocument(),
      versionNumber: latest.versionNumber,
      versionCount: artifact?._count.versions ?? latest.versionNumber,
    };
  } catch {
    return {
      document: emptyEpisodeAnalyticsDocument(),
      versionNumber: latest.versionNumber,
      versionCount: artifact?._count.versions ?? latest.versionNumber,
    };
  }
}

export const SaveEpisodeAnalyticsInputSchema = z.object({
  metrics: AnalyticsMetricsSchema,
  recordedAt: z.string().optional(),
  publishedAt: z.string().nullable().optional(),
  youtubeVideoId: z.string().max(64).nullable().optional(),
  recordedTitle: z.string().max(300).nullable().optional(),
  importMethod: z.enum(["MANUAL", "CSV"]).default("MANUAL"),
  sourceFilename: z.string().max(255).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  allowOverwrite: z.boolean().default(false),
  allowDuplicate: z.boolean().default(false),
});

export type SaveEpisodeAnalyticsInput = z.infer<typeof SaveEpisodeAnalyticsInputSchema>;

/**
 * Transaction-safe persistence for episode analytics via StoryArtifact + ArtifactVersion.
 * Prevents silent overwrites of existing active metrics and silent duplicate CSV snapshots.
 */
export async function saveEpisodeAnalyticsTx(params: {
  projectId: string;
  userId: string;
  input: SaveEpisodeAnalyticsInput;
}): Promise<{
  status: "CREATED" | "UPDATED" | "DUPLICATE_SKIPPED";
  document: EpisodeAnalyticsDocument;
  versionNumber: number;
}> {
  const snapshotSource = await loadProjectSnapshotSource(params.projectId);
  const dimensions = extractCreativeDimensionSnapshot(
    snapshotSource,
    params.input.recordedTitle,
  );
  const nowIso = new Date().toISOString();
  const recordedAt = params.input.recordedAt || nowIso;
  const metrics = AnalyticsMetricsSchema.parse(params.input.metrics);
  const importSignature = computeAnalyticsSignature(
    metrics,
    params.input.youtubeVideoId,
    params.input.publishedAt,
  );

  let attempt = 0;
  while (attempt < 3) {
    attempt += 1;
    try {
      return await prisma.$transaction(async (tx) => {
        const existingArtifact = await tx.storyArtifact.findFirst({
          where: {
            projectId: params.projectId,
            artifactType: EPISODE_ANALYTICS_ARTIFACT_TYPE,
          },
          include: {
            versions: { orderBy: { versionNumber: "desc" }, take: 1 },
          },
        });

        const latestVersion = existingArtifact?.versions[0];
        const currentVersionNumber = latestVersion?.versionNumber ?? 0;

        if (
          params.input.expectedVersionNumber !== undefined &&
          params.input.expectedVersionNumber !== currentVersionNumber
        ) {
          throw conflict(
            "Episode analytics changed concurrently; refresh and retry.",
            {
              expectedVersionNumber: params.input.expectedVersionNumber,
              actualVersionNumber: currentVersionNumber,
            },
          );
        }

        let currentDoc = emptyEpisodeAnalyticsDocument();
        if (latestVersion?.contentJson) {
          try {
            const parsed = EpisodeAnalyticsDocumentSchema.safeParse(
              JSON.parse(latestVersion.contentJson),
            );
            if (parsed.success) currentDoc = parsed.data;
          } catch {}
        }

        const hasActiveCurrent = !currentDoc.isArchived && currentDoc.current !== null;
        const isDuplicateSignature =
          hasActiveCurrent && currentDoc.current?.metadata.importSignature === importSignature;

        if (isDuplicateSignature && !params.input.allowDuplicate) {
          if (params.input.importMethod === "CSV") {
            return {
              status: "DUPLICATE_SKIPPED" as const,
              document: currentDoc,
              versionNumber: currentVersionNumber,
            };
          }
          throw conflict(
            "Identical analytics metrics snapshot already exists for this episode. Set allowDuplicate=true or adjust values to record a new snapshot.",
            { code: "DUPLICATE_ANALYTICS_SNAPSHOT", importSignature },
          );
        }

        if (hasActiveCurrent && !params.input.allowOverwrite) {
          throw conflict(
            "Existing analytics already recorded for this episode. Confirm explicit overwrite (allowOverwrite=true) to update while keeping version history.",
            {
              code: "EXISTING_ANALYTICS_REQUIRES_OVERWRITE",
              currentVersionNumber,
            },
          );
        }

        const entry: AnalyticsEntry = {
          snapshotId: `an_${nanoid(10)}`,
          metrics,
          metadata: {
            recordedAt,
            publishedAt: params.input.publishedAt ?? null,
            youtubeVideoId: params.input.youtubeVideoId?.trim() || null,
            recordedTitle: params.input.recordedTitle?.trim() || null,
            importMethod: params.input.importMethod,
            sourceFilename: params.input.sourceFilename ?? null,
            importSignature,
            notes: params.input.notes?.trim() || null,
          },
          dimensions,
        };

        const nextDoc: EpisodeAnalyticsDocument = {
          version: 1,
          isArchived: false,
          archivedAt: null,
          archiveReason: null,
          current: entry,
          history: [
            ...currentDoc.history,
            {
              snapshotId: entry.snapshotId,
              recordedAt,
              importMethod: params.input.importMethod,
              importSignature,
              sourceLabel: params.input.sourceFilename || params.input.importMethod,
              views: metrics.views,
              note: params.input.notes?.trim() || null,
            },
          ].slice(-100),
        };

        const validated = EpisodeAnalyticsDocumentSchema.parse(nextDoc);
        const artifact = existingArtifact
          ? existingArtifact
          : await tx.storyArtifact.create({
              data: {
                projectId: params.projectId,
                artifactType: EPISODE_ANALYTICS_ARTIFACT_TYPE,
                approvalStatus: "APPROVED",
              },
            });

        const nextVersionNumber = currentVersionNumber + 1;
        const changeSummary = `${params.input.importMethod} analytics snapshot (${metrics.views ?? "N/A"} views)`;
        const createdVersion = await tx.artifactVersion.create({
          data: {
            artifactId: artifact.id,
            versionNumber: nextVersionNumber,
            contentText: changeSummary,
            contentJson: JSON.stringify(validated),
            source: "USER",
            createdByUserId: params.userId,
            changeSummary,
          },
        });

        await tx.storyArtifact.update({
          where: { id: artifact.id },
          data: { currentVersionId: createdVersion.id },
        });

        await tx.auditEvent.create({
          data: {
            projectId: params.projectId,
            actorUserId: params.userId,
            eventType: hasActiveCurrent
              ? "PHASE7_ANALYTICS_UPDATED"
              : "PHASE7_ANALYTICS_RECORDED",
            entityType: "StoryArtifact",
            entityId: artifact.id,
            details: JSON.stringify({
              versionNumber: nextVersionNumber,
              importMethod: params.input.importMethod,
              importSignature,
              views: metrics.views,
              youtubeVideoId: entry.metadata.youtubeVideoId,
            }),
          },
        });

        return {
          status: hasActiveCurrent ? ("UPDATED" as const) : ("CREATED" as const),
          document: validated,
          versionNumber: nextVersionNumber,
        };
      });
    } catch (err) {
      const isUniqueRace =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (isUniqueRace && attempt < 3 && params.input.expectedVersionNumber === undefined) {
        continue;
      }
      if (isUniqueRace) {
        throw conflict("Concurrent analytics write conflict; please retry.");
      }
      throw err;
    }
  }

  throw conflict("Unable to save analytics after retries.");
}

/**
 * Explicit soft-archive delete for an episode's active analytics while preserving
 * all prior ArtifactVersion snapshots and creating an AuditEvent trail.
 */
export async function archiveEpisodeAnalyticsTx(params: {
  projectId: string;
  userId: string;
  reason?: string;
  expectedVersionNumber?: number;
}): Promise<{ document: EpisodeAnalyticsDocument; versionNumber: number }> {
  return prisma.$transaction(async (tx) => {
    const existingArtifact = await tx.storyArtifact.findFirst({
      where: {
        projectId: params.projectId,
        artifactType: EPISODE_ANALYTICS_ARTIFACT_TYPE,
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
      throw conflict("Episode analytics changed concurrently; refresh and retry.");
    }

    if (!existingArtifact || !latestVersion) {
      throw badRequest("No analytics snapshots exist to archive for this episode.");
    }

    let currentDoc = emptyEpisodeAnalyticsDocument();
    try {
      const parsed = EpisodeAnalyticsDocumentSchema.safeParse(
        JSON.parse(latestVersion.contentJson || "{}"),
      );
      if (parsed.success) currentDoc = parsed.data;
    } catch {}

    if (currentDoc.isArchived) {
      return { document: currentDoc, versionNumber: currentVersionNumber };
    }

    const nowIso = new Date().toISOString();
    const nextDoc: EpisodeAnalyticsDocument = {
      version: 1,
      isArchived: true,
      archivedAt: nowIso,
      archiveReason: params.reason?.trim() || "Creator archived active analytics snapshot",
      current: null,
      history: [
        ...currentDoc.history,
        {
          snapshotId: `arch_${nanoid(8)}`,
          recordedAt: nowIso,
          importMethod: "ARCHIVE" as const,
          sourceLabel: "Creator Archive",
          note: params.reason?.trim() || "Archived active metrics (history preserved)",
        },
      ].slice(-100),
    };

    const nextVersionNumber = currentVersionNumber + 1;
    const createdVersion = await tx.artifactVersion.create({
      data: {
        artifactId: existingArtifact.id,
        versionNumber: nextVersionNumber,
        contentText: nextDoc.archiveReason || "Archived analytics snapshot",
        contentJson: JSON.stringify(nextDoc),
        source: "USER",
        createdByUserId: params.userId,
        changeSummary: nextDoc.archiveReason || "Archived active analytics snapshot",
      },
    });

    await tx.storyArtifact.update({
      where: { id: existingArtifact.id },
      data: { currentVersionId: createdVersion.id },
    });

    await tx.auditEvent.create({
      data: {
        projectId: params.projectId,
        actorUserId: params.userId,
        eventType: "PHASE7_ANALYTICS_ARCHIVED",
        entityType: "StoryArtifact",
        entityId: existingArtifact.id,
        details: JSON.stringify({
          versionNumber: nextVersionNumber,
          reason: nextDoc.archiveReason,
        }),
      },
    });

    return { document: nextDoc, versionNumber: nextVersionNumber };
  });
}

// ---------------------------------------------------------------------------
// YouTube CSV Parsing, Normalization, Validation & Preview Matching
// ---------------------------------------------------------------------------

export type CanonicalCsvField =
  | "youtubeVideoId"
  | "videoTitle"
  | "publishedAt"
  | "views"
  | "subscribersGained"
  | "shownInFeed"
  | "viewedPercent"
  | "swipedAwayPercent"
  | "viewedCount"
  | "swipedAwayCount"
  | "avgViewDurationSeconds"
  | "avgPercentageViewed"
  | "likes"
  | "comments"
  | "audienceRetention"
  | "retentionNotes"
  | "trafficSources";

const HEADER_ALIAS_MAP: Record<string, CanonicalCsvField> = {
  // Identifiers
  "content": "youtubeVideoId",
  "video": "youtubeVideoId",
  "video id": "youtubeVideoId",
  "youtube video id": "youtubeVideoId",
  "video_id": "youtubeVideoId",
  "video title": "videoTitle",
  "title": "videoTitle",
  "episode": "videoTitle",
  "episode title": "videoTitle",
  "video publish time": "publishedAt",
  "publish time": "publishedAt",
  "published": "publishedAt",
  "published at": "publishedAt",
  // Metrics
  "views": "views",
  "video views": "views",
  "subscribers": "subscribersGained",
  "subscribers gained": "subscribersGained",
  "subs gained": "subscribersGained",
  "shown in feed": "shownInFeed",
  "feed impressions": "shownInFeed",
  "impressions": "shownInFeed",
  "viewed (vs. swiped away) (%)": "viewedPercent",
  "viewed vs swiped away (%)": "viewedPercent",
  "viewed vs. swiped away (%)": "viewedPercent",
  "stayed to watch (%)": "viewedPercent",
  "viewed (%)": "viewedPercent",
  "viewed percent": "viewedPercent",
  "swiped away (%)": "swipedAwayPercent",
  "swiped away": "swipedAwayPercent",
  "swiped away percent": "swipedAwayPercent",
  "viewed": "viewedCount",
  "viewed count": "viewedCount",
  "swiped away count": "swipedAwayCount",
  "average view duration": "avgViewDurationSeconds",
  "avg view duration": "avgViewDurationSeconds",
  "avg. view duration": "avgViewDurationSeconds",
  "average view duration (s)": "avgViewDurationSeconds",
  "average percentage viewed (%)": "avgPercentageViewed",
  "average percentage viewed": "avgPercentageViewed",
  "avg. percentage viewed (%)": "avgPercentageViewed",
  "avg percentage viewed (%)": "avgPercentageViewed",
  "avg percentage viewed": "avgPercentageViewed",
  "likes": "likes",
  "comments added": "comments",
  "comments": "comments",
  "audience retention": "audienceRetention",
  "retention curve": "audienceRetention",
  "retention points": "audienceRetention",
  "audience retention notes": "retentionNotes",
  "retention notes": "retentionNotes",
  "traffic source": "trafficSources",
  "traffic sources": "trafficSources",
};

const AMBIGUOUS_HEADERS = new Set([
  "ctr",
  "click-through rate",
  "impressions click-through rate (%)",
  "watch time (hours)",
  "estimated revenue",
  "rpm",
]);

function parseCsvMatrix(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (clean[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function normalizeHeaderName(h: string): string {
  return h.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ");
}

function parseNumericCell(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—" || trimmed.toLowerCase() === "n/a") {
    return null;
  }
  const stripped = trimmed.replace(/,/g, "").replace(/%$/, "");
  const n = Number(stripped);
  return Number.isFinite(n) ? n : NaN;
}

export function parseDurationCellSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—" || trimmed.toLowerCase() === "n/a") {
    return null;
  }
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parts = trimmed.split(":");
  if (parts.length === 2 || parts.length === 3) {
    const nums = parts.map((p) => Number(p.trim()));
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) return NaN;
    if (parts.length === 2) {
      return nums[0] * 60 + nums[1];
    }
    return nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return NaN;
}

function parseTrafficSourcesCell(raw: string): Record<string, number> | null | "INVALID" {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(obj)) {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) return "INVALID";
        out[k] = n;
      }
      return out;
    } catch {
      return "INVALID";
    }
  }
  // Support "Shorts feed:1200; YouTube search:340" or label-only
  const pairs = trimmed.split(";").map((s) => s.trim()).filter(Boolean);
  const out: Record<string, number> = {};
  for (const p of pairs) {
    const colon = p.lastIndexOf(":");
    if (colon > 0) {
      const key = p.slice(0, colon).trim();
      const val = parseNumericCell(p.slice(colon + 1));
      if (val !== null && Number.isNaN(val)) return "INVALID";
      out[key] = val ?? 0;
    } else {
      out[p] = 100;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function parseAudienceRetentionCell(raw: string): {
  points: RetentionPoint[] | null;
  qualitativeNote: string | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") {
    return { points: null, qualitativeNote: null, error: null };
  }

  if (trimmed.startsWith("[")) {
    try {
      const parsedJson = JSON.parse(trimmed);
      if (!Array.isArray(parsedJson)) {
        return { points: null, qualitativeNote: null, error: "Retention JSON must be an array." };
      }
      const pts: RetentionPoint[] = [];
      for (const item of parsedJson) {
        const res = RetentionPointSchema.safeParse(item);
        if (!res.success) {
          return {
            points: null,
            qualitativeNote: null,
            error: "Invalid retention point entry in JSON array.",
          };
        }
        const timeSec =
          res.data.timeSeconds ?? parseRetentionTimeSeconds(res.data.label) ?? undefined;
        pts.push({
          ...(timeSec !== undefined ? { timeSeconds: timeSec } : {}),
          label: res.data.label,
          percentRemaining: Math.round(res.data.percentRemaining * 100) / 100,
        });
      }
      const curveErr = validateRetentionCurvePoints(pts);
      if (curveErr) return { points: null, qualitativeNote: null, error: curveErr };
      return { points: pts.length > 0 ? pts : null, qualitativeNote: null, error: null };
    } catch {
      return { points: null, qualitativeNote: null, error: "Malformed JSON in audience retention." };
    }
  }

  // Parse delimited points like "0s:100%; 3s:84%; 15s:66%" or "0:00=100; 0:20=62"
  const segments = trimmed.split(/[;|]/).map((s) => s.trim()).filter(Boolean);
  const looksStructured = segments.some((seg) => /=|\b\d+(?:\.\d+)?\s*s?\s*:/.test(seg) || /^\d+:\d{2}\s*:/.test(seg));

  if (!looksStructured) {
    // Plain qualitative text note in the "Audience retention" column
    return { points: null, qualitativeNote: trimmed.slice(0, 1000), error: null };
  }

  const pts: RetentionPoint[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const sepMatch = seg.match(/^(.+?)\s*(?:=|:(?!\d{2}\s*(?:$|[=:])))\s*(.*)$/);
    const eqIdx = seg.indexOf("=");
    const labelPart =
      eqIdx > 0
        ? seg.slice(0, eqIdx).trim()
        : sepMatch
          ? sepMatch[1].trim()
          : "";
    const valPart =
      eqIdx > 0
        ? seg.slice(eqIdx + 1).trim()
        : sepMatch
          ? sepMatch[2].trim()
          : "";

    if (!labelPart || !valPart) {
      return {
        points: null,
        qualitativeNote: null,
        error: `Incomplete retention point "${seg}" (expected "<time>:<percent>", e.g. "0s:100%").`,
      };
    }
    const pct = parseNumericCell(valPart);
    if (pct === null || Number.isNaN(pct)) {
      return {
        points: null,
        qualitativeNote: null,
        error: `Invalid retention percentage in "${seg}".`,
      };
    }
    const timeSec = parseRetentionTimeSeconds(labelPart);
    pts.push({
      ...(timeSec !== null ? { timeSeconds: timeSec } : {}),
      label: labelPart.slice(0, 60),
      percentRemaining: Math.round(pct * 100) / 100,
    });
  }

  const curveErr = validateRetentionCurvePoints(pts);
  if (curveErr) return { points: null, qualitativeNote: null, error: curveErr };
  return { points: pts.length > 0 ? pts : null, qualitativeNote: null, error: null };
}

export interface CsvEpisodeCandidate {
  projectId: string;
  title: string;
  episodeNumber: number | null;
  existingYoutubeVideoId: string | null;
  existingSignature: string | null;
  hasExistingAnalytics: boolean;
}

export interface ParsedCsvAnalyticsRow {
  rowIndex: number;
  youtubeVideoId: string | null;
  videoTitle: string | null;
  publishedAt: string | null;
  metrics: AnalyticsMetrics;
  importSignature: string;
  suggestedProjectId: string | null;
  suggestedEpisodeTitle: string | null;
  suggestedEpisodeNumber: number | null;
  matchConfidence:
    | "EXACT_VIDEO_ID"
    | "EXACT_TITLE"
    | "EPISODE_NUMBER"
    | "FUZZY_TITLE"
    | "UNMATCHED";
  status:
    | "READY"
    | "NEEDS_MATCH"
    | "DUPLICATE"
    | "CONFLICT_EXISTING"
    | "INVALID"
    | "SKIPPED_TOTAL";
  validationErrors: string[];
  warnings: string[];
}

export interface CsvPreviewResult {
  totalRows: number;
  recognizedColumns: Array<{ header: string; field: CanonicalCsvField }>;
  unsupportedColumns: string[];
  ambiguousColumns: string[];
  rows: ParsedCsvAnalyticsRow[];
}

export function previewAnalyticsCsv(
  csvText: string,
  candidates: CsvEpisodeCandidate[],
): CsvPreviewResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    throw badRequest("CSV must contain a header row and at least one data row.");
  }

  const headers = matrix[0];
  const recognizedColumns: Array<{ header: string; field: CanonicalCsvField }> = [];
  const unsupportedColumns: string[] = [];
  const ambiguousColumns: string[] = [];
  const columnBindings: Array<CanonicalCsvField | null> = [];
  const seenFields = new Set<CanonicalCsvField>();

  for (const rawHeader of headers) {
    const norm = normalizeHeaderName(rawHeader);
    const field = HEADER_ALIAS_MAP[norm];
    if (field) {
      if (seenFields.has(field)) {
        ambiguousColumns.push(`${rawHeader} (duplicate mapping for ${field})`);
        columnBindings.push(null);
      } else {
        seenFields.add(field);
        recognizedColumns.push({ header: rawHeader.trim(), field });
        columnBindings.push(field);
      }
    } else if (AMBIGUOUS_HEADERS.has(norm)) {
      ambiguousColumns.push(rawHeader.trim());
      columnBindings.push(null);
    } else {
      unsupportedColumns.push(rawHeader.trim());
      columnBindings.push(null);
    }
  }

  const hasAnyMetric = recognizedColumns.some(
    (c) =>
      c.field !== "youtubeVideoId" &&
      c.field !== "videoTitle" &&
      c.field !== "publishedAt",
  );
  if (!hasAnyMetric) {
    throw badRequest(
      "CSV does not contain any supported YouTube analytics metric columns (e.g., Views, Likes, Comments, Shown in feed, Viewed (%), Average view duration).",
    );
  }

  const rows: ParsedCsvAnalyticsRow[] = [];

  for (let rIdx = 1; rIdx < matrix.length; rIdx += 1) {
    const rawRow = matrix[rIdx];
    const metrics = emptyAnalyticsMetrics();
    let youtubeVideoId: string | null = null;
    let videoTitle: string | null = null;
    let publishedAt: string | null = null;
    const validationErrors: string[] = [];
    const warnings: string[] = [];

    for (let cIdx = 0; cIdx < columnBindings.length; cIdx += 1) {
      const field = columnBindings[cIdx];
      if (!field) continue;
      const cell = (rawRow[cIdx] ?? "").trim();

      if (field === "youtubeVideoId") {
        youtubeVideoId = cell || null;
      } else if (field === "videoTitle") {
        videoTitle = cell || null;
      } else if (field === "publishedAt") {
        publishedAt = cell || null;
      } else if (field === "audienceRetention") {
        const ret = parseAudienceRetentionCell(cell);
        if (ret.error) {
          validationErrors.push(ret.error);
        } else {
          if (ret.points) metrics.audienceRetention = ret.points;
          if (ret.qualitativeNote && !metrics.retentionNotes) {
            metrics.retentionNotes = ret.qualitativeNote;
          }
        }
      } else if (field === "retentionNotes") {
        metrics.retentionNotes = cell ? cell.slice(0, 1000) : null;
      } else if (field === "trafficSources") {
        const parsed = parseTrafficSourcesCell(cell);
        if (parsed === "INVALID") {
          validationErrors.push(`Invalid trafficSources value "${cell}".`);
        } else {
          metrics.trafficSources = parsed;
        }
      } else if (field === "avgViewDurationSeconds") {
        const dur = parseDurationCellSeconds(cell);
        if (dur !== null && (Number.isNaN(dur) || dur < 0)) {
          validationErrors.push(`Invalid average view duration "${cell}".`);
        } else {
          metrics.avgViewDurationSeconds = dur;
        }
      } else {
        const num = parseNumericCell(cell);
        if (num !== null && Number.isNaN(num)) {
          validationErrors.push(`Invalid number in column "${headers[cIdx]}": "${cell}".`);
          continue;
        }
        if (num === null) continue;

        if (field === "subscribersGained") {
          if (!Number.isInteger(num)) {
            validationErrors.push(`Subscribers gained must be a whole integer ("${cell}").`);
          } else {
            metrics.subscribersGained = num;
          }
        } else if (field === "viewedPercent" || field === "swipedAwayPercent") {
          if (num < 0 || num > 100) {
            validationErrors.push(`${field} must be between 0 and 100 ("${cell}").`);
          } else {
            metrics[field] = Math.round(num * 100) / 100;
          }
        } else if (field === "avgPercentageViewed") {
          if (num < 0 || num > 300) {
            validationErrors.push(`avgPercentageViewed must be between 0 and 300 ("${cell}").`);
          } else {
            metrics.avgPercentageViewed = Math.round(num * 100) / 100;
          }
        } else {
          if (num < 0 || !Number.isInteger(num)) {
            validationErrors.push(`${field} must be a non-negative integer ("${cell}").`);
          } else {
            metrics[field] = num;
          }
        }
      }
    }

    // YouTube Studio includes a summary row labeled "Total" in row 2
    if (
      (youtubeVideoId?.toLowerCase() === "total" || videoTitle?.toLowerCase() === "total") &&
      !publishedAt
    ) {
      rows.push({
        rowIndex: rIdx,
        youtubeVideoId,
        videoTitle,
        publishedAt,
        metrics,
        importSignature: computeAnalyticsSignature(metrics, youtubeVideoId, publishedAt),
        suggestedProjectId: null,
        suggestedEpisodeTitle: null,
        suggestedEpisodeNumber: null,
        matchConfidence: "UNMATCHED",
        status: "SKIPPED_TOTAL",
        validationErrors: [],
        warnings: ["Skipped CSV 'Total' aggregate summary row."],
      });
      continue;
    }

    // Match candidate episode cleanly without silent mis-assignment
    let matched: CsvEpisodeCandidate | undefined;
    let matchConfidence: ParsedCsvAnalyticsRow["matchConfidence"] = "UNMATCHED";

    if (youtubeVideoId) {
      matched = candidates.find(
        (c) =>
          c.existingYoutubeVideoId &&
          c.existingYoutubeVideoId.toLowerCase() === youtubeVideoId!.toLowerCase(),
      );
      if (matched) matchConfidence = "EXACT_VIDEO_ID";
    }

    if (!matched && (videoTitle || youtubeVideoId)) {
      const targetName = (videoTitle || youtubeVideoId || "").trim().toLowerCase();
      matched = candidates.find((c) => c.title.trim().toLowerCase() === targetName);
      if (matched) matchConfidence = "EXACT_TITLE";
    }

    if (!matched && (videoTitle || youtubeVideoId)) {
      const epMatch = (videoTitle || youtubeVideoId || "").match(/\b(?:ep|episode)\s*#?\s*(\d+)\b/i);
      if (epMatch) {
        const epNum = Number(epMatch[1]);
        matched = candidates.find((c) => c.episodeNumber === epNum);
        if (matched) matchConfidence = "EPISODE_NUMBER";
      }
    }

    if (!matched && (videoTitle || youtubeVideoId)) {
      const rawNeedle = (videoTitle || youtubeVideoId || "").toLowerCase();
      const words = rawNeedle.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
      if (words.length > 0) {
        const scored = candidates
          .map((c) => {
            const hay = c.title.toLowerCase();
            const hits = words.filter((w) => hay.includes(w)).length;
            return { candidate: c, ratio: hits / words.length, hits };
          })
          .filter((x) => x.hits >= 2 || x.ratio >= 0.6)
          .sort((a, b) => b.ratio - a.ratio);
        if (scored.length === 1 || (scored.length > 1 && scored[0].ratio > scored[1].ratio)) {
          matched = scored[0].candidate;
          matchConfidence = "FUZZY_TITLE";
        }
      }
    }

    const importSignature = computeAnalyticsSignature(metrics, youtubeVideoId, publishedAt);

    if (ambiguousColumns.length > 0 && rIdx === 1) {
      warnings.push(`Ignored ambiguous CSV column(s): ${ambiguousColumns.join(", ")}`);
    }
    if (unsupportedColumns.length > 0 && rIdx === 1) {
      warnings.push(`Unsupported CSV column(s) omitted: ${unsupportedColumns.join(", ")}`);
    }

    let status: ParsedCsvAnalyticsRow["status"] = "READY";
    if (validationErrors.length > 0) {
      status = "INVALID";
    } else if (!matched) {
      status = "NEEDS_MATCH";
      warnings.push("Could not uniquely match row to an episode; assign manually before importing.");
    } else if (matched.hasExistingAnalytics && matched.existingSignature === importSignature) {
      status = "DUPLICATE";
      warnings.push("Identical analytics snapshot already recorded for this episode.");
    } else if (matched.hasExistingAnalytics) {
      status = "CONFLICT_EXISTING";
      warnings.push("Episode already has recorded analytics; explicit overwrite required to update.");
    }

    rows.push({
      rowIndex: rIdx,
      youtubeVideoId,
      videoTitle,
      publishedAt,
      metrics,
      importSignature,
      suggestedProjectId: matched?.projectId ?? null,
      suggestedEpisodeTitle: matched?.title ?? null,
      suggestedEpisodeNumber: matched?.episodeNumber ?? null,
      matchConfidence,
      status,
      validationErrors,
      warnings,
    });
  }

  return {
    totalRows: rows.length,
    recognizedColumns,
    unsupportedColumns,
    ambiguousColumns,
    rows,
  };
}

// ---------------------------------------------------------------------------
// Series / Multi-Episode Comparison & Empirical Pattern Analysis
// ---------------------------------------------------------------------------

export interface EpisodeComparisonItem {
  projectId: string;
  episodeNumber: number | null;
  title: string;
  status: string;
  workflowModule: string;
  hasAnalytics: boolean;
  isArchived: boolean;
  versionNumber: number;
  analytics: AnalyticsEntry | null;
  dimensions: CreativeDimensionSnapshot;
}

export interface PatternBucketStats {
  dimension:
    | "openingHookType"
    | "objectCategory"
    | "transformationConcept"
    | "finalReveal"
    | "thumbnailConcept"
    | "titleApproach"
    | "durationBucket";
  bucketValue: string;
  episodeCount: number;
  episodeTitles: string[];
  isSufficientSample: boolean;
  averages: {
    views: { avg: number | null; n: number };
    viewedPercent: { avg: number | null; n: number };
    avgPercentageViewed: { avg: number | null; n: number };
    avgViewDurationSeconds: { avg: number | null; n: number };
    likes: { avg: number | null; n: number };
    subscribersGained: { avg: number | null; n: number };
  };
}

export interface EmpiricalObservation {
  dimension: string;
  summary: string;
  sampleCount: number;
  isSufficientSample: boolean;
}

export interface CreativeRecommendation {
  title: string;
  basis: string;
  suggestion: string;
  sampleCount: number;
}

export interface SeriesAnalyticsComparison {
  scope: "SERIES" | "OWNER_WORKFLOW";
  seriesId: string | null;
  seriesTitle: string | null;
  totalEpisodes: number;
  episodesWithAnalytics: number;
  episodes: EpisodeComparisonItem[];
  patterns: Record<PatternBucketStats["dimension"], PatternBucketStats[]>;
  observations: EmpiricalObservation[];
  recommendations: CreativeRecommendation[];
  truthfulnessNotice: string;
}

function avgMetric(values: Array<number | null | undefined>): { avg: number | null; n: number } {
  const valid = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (valid.length === 0) return { avg: null, n: 0 };
  const sum = valid.reduce((a, b) => a + b, 0);
  return { avg: Math.round((sum / valid.length) * 100) / 100, n: valid.length };
}

function buildPatternBuckets(
  recorded: EpisodeComparisonItem[],
  dimension: PatternBucketStats["dimension"],
  getter: (d: CreativeDimensionSnapshot) => string | null,
): PatternBucketStats[] {
  const map = new Map<string, EpisodeComparisonItem[]>();
  for (const item of recorded) {
    const raw = getter(item.dimensions)?.trim() || "UNSPECIFIED";
    const list = map.get(raw) ?? [];
    list.push(item);
    map.set(raw, list);
  }

  const buckets: PatternBucketStats[] = [];
  for (const [bucketValue, items] of map.entries()) {
    const entries = items.map((i) => i.analytics!.metrics);
    buckets.push({
      dimension,
      bucketValue,
      episodeCount: items.length,
      episodeTitles: items.map((i) =>
        i.episodeNumber != null ? `Ep ${i.episodeNumber}: ${i.title}` : i.title,
      ),
      isSufficientSample: items.length >= 2,
      averages: {
        views: avgMetric(entries.map((m) => m.views)),
        viewedPercent: avgMetric(entries.map((m) => m.viewedPercent)),
        avgPercentageViewed: avgMetric(entries.map((m) => m.avgPercentageViewed)),
        avgViewDurationSeconds: avgMetric(entries.map((m) => m.avgViewDurationSeconds)),
        likes: avgMetric(entries.map((m) => m.likes)),
        subscribersGained: avgMetric(entries.map((m) => m.subscribersGained)),
      },
    });
  }

  return buckets.sort((a, b) => (b.averages.views.avg ?? -1) - (a.averages.views.avg ?? -1));
}

export function computeSeriesAnalyticsComparison(params: {
  scope: "SERIES" | "OWNER_WORKFLOW";
  seriesId: string | null;
  seriesTitle: string | null;
  episodes: EpisodeComparisonItem[];
}): SeriesAnalyticsComparison {
  const recorded = params.episodes.filter(
    (e) => e.hasAnalytics && !e.isArchived && e.analytics !== null,
  );

  const patterns: SeriesAnalyticsComparison["patterns"] = {
    openingHookType: buildPatternBuckets(recorded, "openingHookType", (d) => d.openingHookType),
    objectCategory: buildPatternBuckets(recorded, "objectCategory", (d) => d.objectCategory),
    transformationConcept: buildPatternBuckets(
      recorded,
      "transformationConcept",
      (d) => d.transformationConcept,
    ),
    finalReveal: buildPatternBuckets(recorded, "finalReveal", (d) => d.finalReveal),
    thumbnailConcept: buildPatternBuckets(recorded, "thumbnailConcept", (d) => d.thumbnailConcept),
    titleApproach: buildPatternBuckets(recorded, "titleApproach", (d) => d.titleApproach),
    durationBucket: buildPatternBuckets(recorded, "durationBucket", (d) => d.durationBucket),
  };

  const observations: EmpiricalObservation[] = [];
  const recommendations: CreativeRecommendation[] = [];

  if (recorded.length === 0) {
    observations.push({
      dimension: "overall",
      summary: "No episode analytics have been recorded yet.",
      sampleCount: 0,
      isSufficientSample: false,
    });
    recommendations.push({
      title: "Record actual episode results first",
      basis: "0 recorded analytics snapshots.",
      suggestion:
        "Enter manual YouTube metrics or import a YouTube Studio CSV after publishing at least 2 episodes to unlock comparative observations.",
      sampleCount: 0,
    });
  } else if (recorded.length === 1) {
    const only = recorded[0];
    observations.push({
      dimension: "overall",
      summary: `Baseline recorded for 1 episode ("${only.title}": ${only.analytics?.metrics.views ?? "N/A"} views). Insufficient episodes for cross-episode pattern comparison.`,
      sampleCount: 1,
      isSufficientSample: false,
    });
    recommendations.push({
      title: "Collect a second episode baseline",
      basis: "1 recorded episode (comparison requires >= 2 episodes).",
      suggestion:
        "Record analytics for a second episode with a contrasting hook, thumbnail concept, or duration to observe real audience differences.",
      sampleCount: 1,
    });
  } else {
    const compareDim = (
      dimKey: PatternBucketStats["dimension"],
      label: string,
      metricPicker: (b: PatternBucketStats) => { avg: number | null; n: number },
      metricUnit: string,
    ) => {
      const buckets = patterns[dimKey].filter((b) => b.bucketValue !== "UNSPECIFIED");
      const withMetric = buckets
        .map((b) => ({ bucket: b, stat: metricPicker(b) }))
        .filter((x) => x.stat.avg !== null && x.stat.n > 0);
      if (withMetric.length < 2) return;

      withMetric.sort((a, b) => (b.stat.avg ?? 0) - (a.stat.avg ?? 0));
      const top = withMetric[0];
      const bottom = withMetric[withMetric.length - 1];
      const sufficient = top.stat.n >= 2 && bottom.stat.n >= 2;

      observations.push({
        dimension: dimKey,
        summary: `Across ${withMetric.reduce((s, x) => s + x.stat.n, 0)} episode(s) for ${label}: "${top.bucket.bucketValue}" recorded avg ${top.stat.avg}${metricUnit} (n=${top.stat.n}) vs "${bottom.bucket.bucketValue}" at ${bottom.stat.avg}${metricUnit} (n=${bottom.stat.n}).${sufficient ? "" : " (Small sample — treat as early signal.)"}`,
        sampleCount: withMetric.reduce((s, x) => s + x.stat.n, 0),
        isSufficientSample: sufficient,
      });

      if ((top.stat.avg ?? 0) > (bottom.stat.avg ?? 0)) {
        recommendations.push({
          title: `Test ${label}: prioritize "${top.bucket.bucketValue}"`,
          basis: `Observed in ${top.stat.n} episode(s): ${top.stat.avg}${metricUnit} vs ${bottom.stat.avg}${metricUnit} (n=${bottom.stat.n}).`,
          suggestion: `Consider testing "${top.bucket.bucketValue}" in upcoming episodes while introducing a fresh creative twist so content stays distinctive.`,
          sampleCount: top.stat.n + bottom.stat.n,
        });
      }
    };

    compareDim("thumbnailConcept", "Thumbnail Concept", (b) => b.averages.views, " views");
    compareDim("openingHookType", "Opening Hook", (b) => b.averages.viewedPercent, "% viewed");
    compareDim("durationBucket", "Video Duration", (b) => b.averages.avgPercentageViewed, "% avg viewed");
    compareDim("titleApproach", "Title Approach", (b) => b.averages.views, " views");
    compareDim("objectCategory", "Object / Subject Category", (b) => b.averages.views, " views");
  }

  return {
    scope: params.scope,
    seriesId: params.seriesId,
    seriesTitle: params.seriesTitle,
    totalEpisodes: params.episodes.length,
    episodesWithAnalytics: recorded.length,
    episodes: params.episodes,
    patterns,
    observations,
    recommendations,
    truthfulnessNotice:
      "All comparisons reflect only user-entered or CSV-imported metrics. Missing metrics remain null (never zero-filled) and no future view predictions or monetization guarantees are made.",
  };
}

/**
 * Efficiently loads analytics & dimension snapshots across all episodes in a Series
 * in a single batched query (zero N+1 queries or full-database scans).
 */
export async function getSeriesAnalyticsComparison(
  seriesId: string,
): Promise<SeriesAnalyticsComparison> {
  const series = await prisma.series.findUniqueOrThrow({
    where: { id: seriesId },
    include: {
      episodes: {
        orderBy: [{ episodeNumber: "asc" }, { createdAt: "asc" }],
        include: {
          scenes: {
            orderBy: { sceneNumber: "asc" },
            select: { sceneNumber: true, heading: true, actionSummary: true },
          },
          storyArtifacts: {
            where: {
              artifactType: {
                in: [
                  EPISODE_ANALYTICS_ARTIFACT_TYPE,
                  "TRANSFORMATION_DESIGN",
                  "YOUTUBE_THUMBNAIL",
                  "EXTERNAL_PRODUCTION_TRACKER",
                  "LOGLINE",
                ],
              },
            },
            include: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: {
                  versionNumber: true,
                  contentJson: true,
                  contentText: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const episodes = mapProjectsToComparisonItems(
    series.episodes.map((e) => ({ ...e, artifacts: e.storyArtifacts })),
  );

  return computeSeriesAnalyticsComparison({
    scope: "SERIES",
    seriesId: series.id,
    seriesTitle: series.title,
    episodes,
  });
}

function mapProjectsToComparisonItems(
  projects: Array<
    ProjectSnapshotSource & {
      episodeNumber: number | null;
      status: string;
      storyArtifacts: Array<{
        artifactType: string;
        versions: Array<{
          versionNumber: number;
          contentJson: string;
          contentText: string;
        }>;
      }>;
    }
  >,
): EpisodeComparisonItem[] {
  return projects.map((proj) => {
    const analyticsArt = proj.storyArtifacts.find(
      (a) => a.artifactType === EPISODE_ANALYTICS_ARTIFACT_TYPE,
    );
    const analyticsVer = analyticsArt?.versions[0];
    let doc = emptyEpisodeAnalyticsDocument();
    if (analyticsVer?.contentJson) {
      try {
        const parsed = EpisodeAnalyticsDocumentSchema.safeParse(
          JSON.parse(analyticsVer.contentJson),
        );
        if (parsed.success) doc = parsed.data;
      } catch {}
    }

    const activeEntry = !doc.isArchived ? doc.current : null;
    const extracted = extractCreativeDimensionSnapshot(
      {
        id: proj.id,
        title: proj.title,
        description: proj.description,
        sourceIdea: proj.sourceIdea,
        genre: proj.genre,
        tone: proj.tone,
        visualStyle: proj.visualStyle,
        dialogueMode: proj.dialogueMode,
        targetRuntime: proj.targetRuntime,
        aspectRatio: proj.aspectRatio,
        studioEnvironment: proj.studioEnvironment,
        chefWardrobeOverride: proj.chefWardrobeOverride,
        workflowModule: proj.workflowModule,
        creativeProfileJson: proj.creativeProfileJson,
        scenes: proj.scenes,
        artifacts: proj.storyArtifacts.map((a) => ({
          artifactType: a.artifactType,
          versions: a.versions,
        })),
      },
      activeEntry?.metadata.recordedTitle,
    );

    return {
      projectId: proj.id,
      episodeNumber: proj.episodeNumber,
      title: proj.title,
      status: proj.status,
      workflowModule: extracted.workflowModule,
      hasAnalytics: activeEntry !== null,
      isArchived: doc.isArchived,
      versionNumber: analyticsVer?.versionNumber ?? 0,
      analytics: activeEntry,
      dimensions: activeEntry?.dimensions ?? extracted,
    };
  });
}

export async function getOwnerWorkflowAnalyticsComparison(params: {
  ownerId: string;
  workflowModuleId: string;
}): Promise<SeriesAnalyticsComparison> {
  const rows = await prisma.project.findMany({
    where: { ownerId: params.ownerId },
    orderBy: { updatedAt: "desc" },
    take: 40,
    include: {
      scenes: {
        orderBy: { sceneNumber: "asc" },
        select: { sceneNumber: true, heading: true, actionSummary: true },
      },
      storyArtifacts: {
        where: {
          artifactType: {
            in: [
              EPISODE_ANALYTICS_ARTIFACT_TYPE,
              "TRANSFORMATION_DESIGN",
              "YOUTUBE_THUMBNAIL",
              "EXTERNAL_PRODUCTION_TRACKER",
              "LOGLINE",
            ],
          },
        },
        include: {
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: {
              versionNumber: true,
              contentJson: true,
              contentText: true,
            },
          },
        },
      },
    },
  });

  const matching = mapProjectsToComparisonItems(
    rows.map((r) => ({ ...r, artifacts: r.storyArtifacts })),
  ).filter((item) => item.workflowModule === params.workflowModuleId);

  return computeSeriesAnalyticsComparison({
    scope: "OWNER_WORKFLOW",
    seriesId: null,
    seriesTitle: `Standalone (${params.workflowModuleId})`,
    episodes: matching,
  });
}

export async function getProjectDimensionSnapshot(
  projectId: string,
): Promise<CreativeDimensionSnapshot> {
  const source = await loadProjectSnapshotSource(projectId);
  return extractCreativeDimensionSnapshot(source);
}

/**
 * Summarizes real recorded analytics for optional AI Director context without
 * inventing numbers or overriding workflow isolation.
 */
export async function buildAnalyticsContextForDirector(
  seriesId?: string | null,
): Promise<string> {
  if (!seriesId) return "";
  try {
    const comp = await getSeriesAnalyticsComparison(seriesId);
    if (comp.episodesWithAnalytics === 0) return "";
    const obsLines = comp.observations.map((o) => `- ${o.summary}`).join("\n");
    return `\nRecorded Audience Analytics (${comp.episodesWithAnalytics}/${comp.totalEpisodes} episodes in series have metrics):\n${obsLines}\n(Treat as factual historical observations only; keep new episodes distinctive.)`;
  } catch {
    return "";
  }
}
