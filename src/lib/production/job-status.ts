import { prisma } from "@/lib/db/client";
import type { GenerationJob } from "@prisma/client";
import { enqueue, markFailed, markRunning, markSucceeded, claimSpecificJob, requestCancel } from "@/lib/jobs/queue";
import { isTransientRetryable } from "@/lib/jobs/state-machine";

export type ShotJobKind = "IMAGE_GENERATION" | "VIDEO_GENERATION";

export const ACTIVE_JOB_STATUSES = new Set([
  "QUEUED",
  "SUBMITTING",
  "SUBMITTED",
  "RUNNING",
  "WAITING_FOR_PROVIDER",
  "RETRY_WAIT",
  "CANCEL_REQUESTED",
]);

export type DerivedClipStatus =
  | "IDLE"
  | "IMAGE_QUEUED"
  | "IMAGE_RUNNING"
  | "IMAGE_RETRY_WAIT"
  | "IMAGE_FAILED"
  | "IMAGE_READY"
  | "VIDEO_QUEUED"
  | "VIDEO_RUNNING"
  | "VIDEO_RETRY_WAIT"
  | "VIDEO_FAILED"
  | "READY";

export interface ShotProductionJobSummary {
  id: string;
  jobType: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  retryable: boolean;
  nextRetryAt: Date | null;
  updatedAt: Date;
}

export interface DerivedClipProductionState {
  status: DerivedClipStatus;
  hasStill: boolean;
  hasVideo: boolean;
  activeImageJob: ShotProductionJobSummary | null;
  activeVideoJob: ShotProductionJobSummary | null;
  latestImageJob: ShotProductionJobSummary | null;
  latestVideoJob: ShotProductionJobSummary | null;
}

export function extractShotIdFromPayload(rawPayload: string): string | null {
  try {
    const parsed = JSON.parse(rawPayload || "{}") as { shotId?: unknown };
    return typeof parsed.shotId === "string" ? parsed.shotId : null;
  } catch {
    return null;
  }
}

function toSummary(job: {
  id: string;
  jobType: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  retryable: boolean;
  nextRetryAt: Date | null;
  updatedAt: Date;
}): ShotProductionJobSummary {
  return {
    id: job.id,
    jobType: job.jobType,
    status: job.status,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    retryable: job.retryable,
    nextRetryAt: job.nextRetryAt,
    updatedAt: job.updatedAt,
  };
}

/**
 * Purely derives clip-level production status, active jobs, and error telemetry
 * from existing `GenerationJob` and `ShotMedia` records without duplicate status columns.
 */
export function deriveShotProductionStatus(params: {
  shotId: string;
  mediaVersions: Array<{ kind: string }>;
  jobs: Array<{
    id: string;
    jobType: string;
    status: string;
    requestPayload: string;
    attemptCount: number;
    maxAttempts: number;
    errorCode: string | null;
    errorMessage: string | null;
    retryable: boolean;
    nextRetryAt: Date | null;
    updatedAt: Date;
  }>;
}): DerivedClipProductionState {
  const hasStill = params.mediaVersions.some((m) => m.kind === "STORYBOARD_STILL");
  const hasVideo = params.mediaVersions.some((m) => m.kind === "VIDEO_CLIP");

  const shotJobs = params.jobs.filter((j) => extractShotIdFromPayload(j.requestPayload) === params.shotId);
  const imageJobs = shotJobs.filter((j) => j.jobType === "IMAGE_GENERATION");
  const videoJobs = shotJobs.filter((j) => j.jobType === "VIDEO_GENERATION");

  const latestImageJob = imageJobs[0] ? toSummary(imageJobs[0]) : null;
  const latestVideoJob = videoJobs[0] ? toSummary(videoJobs[0]) : null;
  const activeImageJob = imageJobs.find((j) => ACTIVE_JOB_STATUSES.has(j.status))
    ? toSummary(imageJobs.find((j) => ACTIVE_JOB_STATUSES.has(j.status))!)
    : null;
  const activeVideoJob = videoJobs.find((j) => ACTIVE_JOB_STATUSES.has(j.status))
    ? toSummary(videoJobs.find((j) => ACTIVE_JOB_STATUSES.has(j.status))!)
    : null;

  let status: DerivedClipStatus = "IDLE";

  if (activeVideoJob) {
    if (activeVideoJob.status === "RETRY_WAIT") status = "VIDEO_RETRY_WAIT";
    else if (activeVideoJob.status === "QUEUED" || activeVideoJob.status === "SUBMITTING") status = "VIDEO_QUEUED";
    else status = "VIDEO_RUNNING";
  } else if (activeImageJob) {
    if (activeImageJob.status === "RETRY_WAIT") status = "IMAGE_RETRY_WAIT";
    else if (activeImageJob.status === "QUEUED" || activeImageJob.status === "SUBMITTING") status = "IMAGE_QUEUED";
    else status = "IMAGE_RUNNING";
  } else if (hasVideo) {
    status = "READY";
  } else if (latestVideoJob?.status === "FAILED") {
    status = "VIDEO_FAILED";
  } else if (hasStill) {
    status = "IMAGE_READY";
  } else if (latestImageJob?.status === "FAILED") {
    status = "IMAGE_FAILED";
  }

  return {
    status,
    hasStill,
    hasVideo,
    activeImageJob,
    activeVideoJob,
    latestImageJob,
    latestVideoJob,
  };
}

export function classifyGenerationError(err: unknown): {
  code: string;
  message: string;
  retryable: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const explicitCode =
    err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";

  let code = explicitCode || "UNKNOWN_PROVIDER_ERROR";
  if (!explicitCode) {
    if (/timed?\s*out|aborted|ETIMEDOUT/i.test(msg)) code = "PROVIDER_TIMEOUT";
    else if (/429|rate\s*limit/i.test(msg)) code = "RATE_LIMITED";
    else if (/502|503|504|unavailable|ECONNRESET|ENOTFOUND|fetch failed/i.test(msg)) code = "PROVIDER_UNAVAILABLE";
    else if (/401|403|api key|auth/i.test(msg)) code = "AUTHENTICATION_FAILED";
    else if (/quota|credit|balance/i.test(msg)) code = "CREDIT_EXHAUSTED";
  }

  const retryable = isTransientRetryable(code as Parameters<typeof isTransientRetryable>[0]);
  return { code, message: msg.slice(0, 500), retryable };
}

/**
 * Enqueues a clip-level generation job while preventing duplicate active jobs for the same
 * `(shotId, jobType)`. If `force` is true and an active job exists, requests cancellation first.
 */
export async function enqueueShotGenerationJob(params: {
  projectId: string;
  shotId: string;
  jobType: ShotJobKind;
  requestPayload: Record<string, unknown>;
  force?: boolean;
}): Promise<{ job: GenerationJob; reused: boolean }> {
  const recentJobs = await prisma.generationJob.findMany({
    where: {
      projectId: params.projectId,
      jobType: params.jobType,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const existingActive = recentJobs.find(
    (j) =>
      ACTIVE_JOB_STATUSES.has(j.status) &&
      extractShotIdFromPayload(j.requestPayload) === params.shotId,
  );

  if (existingActive) {
    if (!params.force) {
      return { job: existingActive, reused: true };
    }
    await requestCancel(existingActive.id).catch(() => {});
  }

  const uniqueBucket = Math.floor(Date.now() / 1000);
  const job = await enqueue({
    jobType: params.jobType,
    projectId: params.projectId,
    requestPayload: params.requestPayload,
    idempotencyKey: `${params.jobType.toLowerCase()}-${params.shotId}-${uniqueBucket}-${Math.random().toString(36).slice(2, 7)}`,
  });

  return { job, reused: false };
}

export async function runShotGenerationJobs(params: {
  jobIds: string[];
  jobType: ShotJobKind;
}): Promise<void> {
  for (const jobId of params.jobIds) {
    const claimed = await claimSpecificJob(jobId);
    if (!claimed) continue;
    try {
      await markRunning(claimed.id);
      if (params.jobType === "IMAGE_GENERATION") {
        const { imageGenerationHandler } = await import("@/lib/jobs/image-generation-handler");
        const res = await imageGenerationHandler(claimed);
        await markSucceeded(claimed.id, res);
      } else {
        const { videoGenerationHandler } = await import("@/lib/jobs/video-generation-handler");
        const res = await videoGenerationHandler(claimed);
        await markSucceeded(claimed.id, res);
      }
    } catch (err) {
      const classified = classifyGenerationError(err);
      await markFailed(claimed.id, classified).catch(() => {});
    }
  }
}
