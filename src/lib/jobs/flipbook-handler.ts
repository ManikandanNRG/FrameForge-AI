import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { GenerationJob } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { forbidden, notFound } from "@/lib/errors";
import { DEFAULT_CHANNEL_PRESETS } from "@/lib/series/channel-presets";
import { fileSize, sha256File } from "@/lib/media/checksum";
import { claimSpecificJob, markFailed, markRunning, markSucceeded, requestCancel } from "./queue";
import { transition, type JobStatus } from "./state-machine";
import {
  renderFlipbookVideo,
  SKETCH_ASPECT_DIMENSIONS,
  type FlipbookArtStyle,
  type FlipbookAudioMode,
  type FlipbookAudioSyncMode,
  type FlipbookCostumePalette,
  type FlipbookFaceStyle,
  type FlipbookIsolationBackend,
  type FlipbookPadShape,
  type FlipbookStickmanType,
  type FlipbookStudioBg,
  type FlipbookStyle,
  type Sam2ShotClick,
  type SketchAspectRatio,
} from "@/lib/media/sketch-renderer";

export const FLIPBOOK_JOB_TYPE = "FLIPBOOK_RENDER";

interface FlipbookGlobalRegistry {
  __flipbookServerBootId?: string;
  __flipbookKillers?: Map<string, () => void>;
  __flipbookRunningIds?: Set<string>;
}

const g = globalThis as unknown as FlipbookGlobalRegistry;
const SERVER_BOOT_ID = g.__flipbookServerBootId ?? (g.__flipbookServerBootId = randomUUID());
const ACTIVE_KILLERS = g.__flipbookKillers ?? (g.__flipbookKillers = new Map());
const ACTIVE_RUNNING = g.__flipbookRunningIds ?? (g.__flipbookRunningIds = new Set());

export interface FlipbookLiveProgress {
  percent: number;
  stage: string;
  stageLabel: string;
  detail: string;
  currentStep: number;
  totalSteps: number;
  shotIndex?: number;
  totalShots?: number;
  updatedAt?: number;
}

export interface FlipbookJobPayload {
  ownerId: string;
  flipDir: string;
  outputVideoPath: string;
  outFilename: string;
  progressPath: string;
  serverBootId: string;
  titleInput: string;
  sourceType: "video" | "grid";
  inputVideoPath?: string;
  inputGridPath?: string;
  gridCols: number;
  gridRows: number;
  startSec: number;
  endSec: number;
  flipFps: number;
  flipStyle: FlipbookStyle;
  artStyle: FlipbookArtStyle;
  aspect: SketchAspectRatio;
  isolateSubject: boolean;
  anonymizeFace: boolean;
  includeIntro: boolean;
  coverPhotoHook: boolean;
  pageLyrics: string;
  padShape: FlipbookPadShape;
  cropBottomPercent: number;
  audioMode: FlipbookAudioMode;
  customAudioPath?: string;
  studioBg?: FlipbookStudioBg;
  faceStyle?: FlipbookFaceStyle;
  costumePalette?: FlipbookCostumePalette;
  stickmanType?: FlipbookStickmanType;
  stickmanShowFace?: boolean;
  audioSyncMode?: FlipbookAudioSyncMode;
  audioOffsetSec?: number;
  isolationBackend: FlipbookIsolationBackend;
  sam2Clicks?: Sam2ShotClick[];
}

export interface FlipbookJobSnapshot {
  id: string;
  status: JobStatus;
  progressPercent: number;
  progress: FlipbookLiveProgress | null;
  title: string;
  flipStyle: FlipbookStyle;
  artStyle: FlipbookArtStyle;
  stickmanType?: FlipbookStickmanType;
  stickmanShowFace?: boolean;
  flipFps: number;
  isolationBackend: FlipbookIsolationBackend;
  sourceVideoPath: string | null;
  result: {
    projectId: string;
    shotId: string;
    media: Record<string, unknown>;
    durationSeconds: number;
    sourceVideoPath: string | null;
  } | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

function toDbAspectRatio(aspect: SketchAspectRatio) {
  if (aspect === "16:9") return "LANDSCAPE_16_9" as const;
  if (aspect === "1:1") return "SQUARE_1_1" as const;
  return "PORTRAIT_9_16" as const;
}

async function ensureSketchSeries(ownerId: string) {
  const existing = await prisma.series.findFirst({
    where: {
      ownerId,
      OR: [{ slug: "cinemascenescetch" }, { title: "cinemascenescetch" }],
    },
  });
  if (existing) return existing;

  const preset = DEFAULT_CHANNEL_PRESETS.find((c) => c.slug === "cinemascenescetch")!;
  return prisma.series.create({
    data: {
      ownerId,
      title: preset.title,
      slug: preset.slug,
      description: preset.description,
      workflowModule: preset.workflowModule,
      visualStyle: preset.visualStyle,
      genre: preset.genre,
      tone: preset.tone,
      dialogueMode: preset.dialogueMode,
      aspectRatio: preset.aspectRatio,
      targetRuntime: preset.targetRuntime,
      storyLanguage: preset.storyLanguage,
      defaultStudioEnvironment: preset.defaultStudioEnvironment,
      creativeProfileJson: JSON.stringify(preset.creativeProfileOverrides),
    },
  });
}

function safeParseJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function readLiveProgress(progressPath: string | undefined): Promise<FlipbookLiveProgress | null> {
  if (!progressPath || !existsSync(progressPath)) return null;
  try {
    const raw = await readFile(progressPath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<FlipbookLiveProgress>;
    if (typeof parsed.percent !== "number") return null;
    return {
      percent: Math.max(0, Math.min(100, parsed.percent)),
      stage: String(parsed.stage || "running"),
      stageLabel: String(parsed.stageLabel || "Rendering Flipbook"),
      detail: String(parsed.detail || ""),
      currentStep: Number(parsed.currentStep || 0),
      totalSteps: Number(parsed.totalSteps || 0),
      shotIndex: typeof parsed.shotIndex === "number" ? parsed.shotIndex : undefined,
      totalShots: typeof parsed.totalShots === "number" ? parsed.totalShots : undefined,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

async function writeProgressSnapshot(progressPath: string, data: FlipbookLiveProgress): Promise<void> {
  try {
    await mkdir(path.dirname(progressPath), { recursive: true });
    await writeFile(progressPath, JSON.stringify(data), "utf-8");
  } catch {}
}

export function getFlipbookServerBootId(): string {
  return SERVER_BOOT_ID;
}

export async function getFlipbookJobSnapshot(
  job: GenerationJob,
  ownerId: string,
): Promise<FlipbookJobSnapshot> {
  const reqPayload = safeParseJson<FlipbookJobPayload>(job.requestPayload);
  if (!reqPayload || reqPayload.ownerId !== ownerId) {
    throw forbidden("You do not have access to this flipbook job.");
  }

  let currentJob = job;
  const isActive =
    currentJob.status === "QUEUED" ||
    currentJob.status === "SUBMITTING" ||
    currentJob.status === "RUNNING" ||
    currentJob.status === "CANCEL_REQUESTED";

  // If Next.js server restarted while this job was running, heal orphaned jobs cleanly so UI alerts the user
  if (
    isActive &&
    reqPayload.serverBootId !== SERVER_BOOT_ID &&
    !ACTIVE_RUNNING.has(currentJob.id)
  ) {
    const msg = "Render stopped because the local app server restarted. Click Create Flipbook MP4 to run again.";
    try {
      if (currentJob.status === "QUEUED" || currentJob.status === "CANCEL_REQUESTED") {
        await prisma.generationJob.update({
          where: { id: currentJob.id },
          data: { status: "FAILED", errorCode: "SERVER_RESTARTED", errorMessage: msg, finishedAt: new Date() },
        });
      } else {
        await markFailed(currentJob.id, { code: "SERVER_RESTARTED", message: msg, retryable: false });
      }
      const refreshed = await prisma.generationJob.findUnique({ where: { id: currentJob.id } });
      if (refreshed) currentJob = refreshed;
    } catch {}
  }

  const progress = await readLiveProgress(reqPayload.progressPath);
  const resPayload = safeParseJson<FlipbookJobSnapshot["result"]>(currentJob.resultPayload);
  const pct =
    currentJob.status === "SUCCEEDED"
      ? 100
      : progress?.percent ?? currentJob.progressPercent ?? (currentJob.status === "QUEUED" ? 1 : 0);

  return {
    id: currentJob.id,
    status: currentJob.status as JobStatus,
    progressPercent: Math.max(0, Math.min(100, pct)),
    progress,
    title: reqPayload.titleInput || "Cinema Flipbook",
    flipStyle: reqPayload.flipStyle,
    artStyle: reqPayload.artStyle,
    stickmanType: reqPayload.stickmanType,
    stickmanShowFace: reqPayload.stickmanShowFace,
    flipFps: reqPayload.flipFps,
    isolationBackend: reqPayload.isolationBackend,
    sourceVideoPath: reqPayload.inputVideoPath ?? null,
    result: currentJob.status === "SUCCEEDED" ? resPayload : null,
    errorMessage: currentJob.errorMessage ?? null,
    createdAt: currentJob.createdAt.toISOString(),
    startedAt: currentJob.startedAt ? currentJob.startedAt.toISOString() : null,
    finishedAt: currentJob.finishedAt ? currentJob.finishedAt.toISOString() : null,
  };
}

export async function listUserFlipbookJobs(ownerId: string, limit = 8): Promise<FlipbookJobSnapshot[]> {
  const rows = await prisma.generationJob.findMany({
    where: { jobType: FLIPBOOK_JOB_TYPE },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  const owned: FlipbookJobSnapshot[] = [];
  for (const row of rows) {
    const reqPayload = safeParseJson<FlipbookJobPayload>(row.requestPayload);
    if (!reqPayload || reqPayload.ownerId !== ownerId) continue;
    owned.push(await getFlipbookJobSnapshot(row, ownerId));
    if (owned.length >= limit) break;
  }
  return owned;
}

export async function cancelFlipbookJob(jobId: string, ownerId: string): Promise<FlipbookJobSnapshot> {
  const job = await prisma.generationJob.findUnique({ where: { id: jobId } });
  if (!job || job.jobType !== FLIPBOOK_JOB_TYPE) throw notFound("Flipbook job not found.");
  const reqPayload = safeParseJson<FlipbookJobPayload>(job.requestPayload);
  if (!reqPayload || reqPayload.ownerId !== ownerId) throw forbidden();

  const updated = await requestCancel(job.id);
  const killer = ACTIVE_KILLERS.get(job.id);
  if (killer) {
    try {
      killer();
    } catch {}
    ACTIVE_KILLERS.delete(job.id);
  }

  // If queued (never spawned yet), finalize immediately as CANCELLED
  if (updated.status === "CANCEL_REQUESTED" && !ACTIVE_RUNNING.has(job.id)) {
    const tr = transition(updated.status as JobStatus, "CANCELLED");
    if (tr.ok) {
      await prisma.generationJob.update({
        where: { id: job.id },
        data: { status: "CANCELLED", finishedAt: new Date(), errorMessage: "Cancelled by user." },
      });
    }
  }
  await writeProgressSnapshot(reqPayload.progressPath, {
    percent: job.progressPercent ?? 0,
    stage: "cancelled",
    stageLabel: "Render Cancelled",
    detail: "Stopped by user request.",
    currentStep: 0,
    totalSteps: 0,
    updatedAt: Date.now() / 1000,
  });
  const latest = await prisma.generationJob.findUnique({ where: { id: job.id } });
  return getFlipbookJobSnapshot(latest ?? updated, ownerId);
}

export function launchFlipbookJobInBackground(jobId: string): void {
  if (ACTIVE_RUNNING.has(jobId)) return;
  ACTIVE_RUNNING.add(jobId);

  setImmediate(async () => {
    let syncTimer: ReturnType<typeof setInterval> | null = null;
    try {
      const claimed = await claimSpecificJob(jobId);
      if (!claimed) return;
      await markRunning(claimed.id);

      const reqPayload = safeParseJson<FlipbookJobPayload>(claimed.requestPayload);
      if (!reqPayload) {
        throw new Error("Corrupted flipbook job payload.");
      }

      await writeProgressSnapshot(reqPayload.progressPath, {
        percent: 2,
        stage: "starting",
        stageLabel: "Starting Flipbook Pipeline",
        detail: `Initializing ${reqPayload.isolationBackend === "sam2" ? "SAM 2 GPU" : "Classic Auto"} renderer...`,
        currentStep: 0,
        totalSteps: 0,
        updatedAt: Date.now() / 1000,
      });

      syncTimer = setInterval(async () => {
        try {
          const live = await readLiveProgress(reqPayload.progressPath);
          if (live) {
            await prisma.generationJob.updateMany({
              where: { id: jobId, status: "RUNNING" },
              data: { progressPercent: live.percent },
            });
          }
        } catch {}
      }, 1200);

      const rendered = await renderFlipbookVideo({
        outputPath: reqPayload.outputVideoPath,
        inputVideoPath: reqPayload.inputVideoPath,
        inputGridPath: reqPayload.inputGridPath,
        gridCols: reqPayload.gridCols,
        gridRows: reqPayload.gridRows,
        startSec: reqPayload.startSec,
        endSec: reqPayload.endSec,
        flipFps: reqPayload.flipFps,
        flipStyle: reqPayload.flipStyle,
        artStyle: reqPayload.artStyle,
        aspect: reqPayload.aspect,
        isolateSubject: reqPayload.isolateSubject,
        anonymizeFace: reqPayload.anonymizeFace,
        includeIntro: reqPayload.includeIntro,
        coverPhotoHook: reqPayload.coverPhotoHook,
        pageLyrics: reqPayload.pageLyrics,
        padShape: reqPayload.padShape,
        cropBottomPercent: reqPayload.cropBottomPercent,
        audioMode: reqPayload.audioMode,
        customAudioPath: reqPayload.customAudioPath,
        studioBg: reqPayload.studioBg,
        faceStyle: reqPayload.faceStyle,
        costumePalette: reqPayload.costumePalette,
        stickmanType: reqPayload.stickmanType,
        stickmanShowFace: reqPayload.stickmanShowFace,
        audioSyncMode: reqPayload.audioSyncMode,
        audioOffsetSec: reqPayload.audioOffsetSec,
        isolationBackend: reqPayload.isolationBackend,
        sam2Clicks: reqPayload.sam2Clicks,
        progressJsonPath: reqPayload.progressPath,
        onSpawn: (_pid, killTree) => {
          ACTIVE_KILLERS.set(jobId, killTree);
        },
      });

      if (syncTimer) clearInterval(syncTimer);
      syncTimer = null;
      ACTIVE_KILLERS.delete(jobId);

      // Respect user cancellation before persisting output
      const latestState = await prisma.generationJob.findUnique({ where: { id: jobId } });
      if (latestState?.status === "CANCEL_REQUESTED" || latestState?.status === "CANCELLED") {
        if (latestState.status === "CANCEL_REQUESTED" && transition("CANCEL_REQUESTED", "CANCELLED").ok) {
          await prisma.generationJob.update({
            where: { id: jobId },
            data: { status: "CANCELLED", finishedAt: new Date(), errorMessage: "Cancelled by user." },
          });
        }
        return;
      }

      if (!rendered.success || !existsSync(reqPayload.outputVideoPath)) {
        const errMsg = rendered.error || "Flipbook rendering failed.";
        await writeProgressSnapshot(reqPayload.progressPath, {
          percent: 0,
          stage: "failed",
          stageLabel: "Render Failed",
          detail: errMsg,
          currentStep: 0,
          totalSteps: 0,
          updatedAt: Date.now() / 1000,
        });
        await markFailed(jobId, { code: "FLIPBOOK_RENDER_FAILED", message: errMsg, retryable: false });
        return;
      }

      const dims = SKETCH_ASPECT_DIMENSIONS[reqPayload.aspect];
      const dbAspectRatio = toDbAspectRatio(reqPayload.aspect);
      const series = await ensureSketchSeries(reqPayload.ownerId);
      const finalDuration = Math.round(rendered.durationSeconds ?? reqPayload.endSec - reqPayload.startSec);

      const created = await prisma.project.create({
        data: {
          ownerId: reqPayload.ownerId,
          seriesId: series.id,
          title: `${reqPayload.titleInput} (Flipbook)`.slice(0, 80),
          sourceIdea: `Flipbook (${reqPayload.flipStyle}, ${reqPayload.artStyle}, ${reqPayload.flipFps}fps, ${reqPayload.isolationBackend})`,
          genre: series.genre || "Tamil Cinema Flipbook Animation",
          tone: "Kinetic & Playful",
          visualStyle: "WATERCOLOR",
          dialogueMode: "NO_DIALOGUE",
          aspectRatio: dbAspectRatio,
          targetRuntime: finalDuration,
          storyLanguage: "Tamil",
          workflowModule: "general-cinema",
          creativeProfileJson: series.creativeProfileJson || undefined,
          currentStage: "COMPLETE",
          status: "ACTIVE",
          scenes: {
            create: {
              sceneNumber: 1,
              heading: `CINEMA FLIPBOOK — ${reqPayload.titleInput.toUpperCase()}`,
              actionSummary: `Stop-motion paper flipbook (${reqPayload.flipStyle}, ${reqPayload.artStyle}, ${reqPayload.flipFps}fps)`,
              estimatedDurationSeconds: finalDuration,
              approvalStatus: "APPROVED",
            },
          },
        },
        include: { scenes: true },
      });

      const shot = await prisma.shot.create({
        data: {
          projectId: created.id,
          sceneId: created.scenes[0].id,
          shotNumber: 1,
          actionDescription: `Flipbook animation (${reqPayload.flipStyle})`,
          shotSize: "Paper Desk Overhead",
          cameraMovement: "Sequential Stop-Motion",
          targetDurationSeconds: finalDuration,
          aspectRatio: dbAspectRatio,
          imagePrompt: `Flipbook (${reqPayload.artStyle})`,
          approvalStatus: "APPROVED",
        },
      });

      const videoMedia = await prisma.shotMedia.create({
        data: {
          shotId: shot.id,
          kind: "VIDEO_CLIP",
          versionNumber: 1,
          filename: reqPayload.outFilename,
          storagePath: reqPayload.outputVideoPath,
          mimeType: "video/mp4",
          fileSize: await fileSize(reqPayload.outputVideoPath),
          checksum: await sha256File(reqPayload.outputVideoPath),
          width: dims.width,
          height: dims.height,
          durationSeconds: rendered.durationSeconds ?? finalDuration,
          provenance: "GENERATED",
          approvalStatus: "APPROVED",
          providerId: "local:flipbook-renderer",
          modelId: `${reqPayload.flipStyle}:${reqPayload.artStyle}:${reqPayload.flipFps}fps:${reqPayload.isolationBackend}`,
        },
      });

      await prisma.shot.update({
        where: { id: shot.id },
        data: { selectedVideoId: videoMedia.id },
      });

      await writeProgressSnapshot(reqPayload.progressPath, {
        percent: 100,
        stage: "completed",
        stageLabel: "Render Complete",
        detail: "Flipbook video ready!",
        currentStep: 1,
        totalSteps: 1,
        updatedAt: Date.now() / 1000,
      });

      await markSucceeded(jobId, {
        projectId: created.id,
        shotId: shot.id,
        media: videoMedia,
        sourceVideoPath: reqPayload.inputVideoPath ?? null,
        durationSeconds: rendered.durationSeconds ?? finalDuration,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await markFailed(jobId, { code: "FLIPBOOK_RENDER_FAILED", message: msg, retryable: false }).catch(() => {});
    } finally {
      if (syncTimer) clearInterval(syncTimer);
      ACTIVE_KILLERS.delete(jobId);
      ACTIVE_RUNNING.delete(jobId);
    }
  });
}
