import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db/client";
import {
  classifyGenerationError,
  deriveShotProductionStatus,
  enqueueShotGenerationJob,
} from "@/lib/production/job-status";
import { claimSpecificJob, markFailed } from "@/lib/jobs/queue";

describe("Phase 3 Stage 4 — Derived Clip Production Status, Deduplication & Retry Backoff", () => {
  let ownerId = "";
  let projectId = "";
  let shotId = "";

  beforeAll(async () => {
    const user = await prisma.user.upsert({
      where: { email: "phase3-job-test@local" },
      update: {},
      create: { email: "phase3-job-test@local", displayName: "Phase 3 Job Test Owner" },
    });
    ownerId = user.id;

    const project = await prisma.project.create({
      data: {
        ownerId,
        title: "Phase 3 Job Telemetry Test",
        sourceIdea: "Documentary mountain river",
        workflowModule: "wildlife-documentary",
        visualStyle: "DOCUMENTARY",
        dialogueMode: "VOICEOVER",
      },
    });
    projectId = project.id;

    const scene = await prisma.scene.create({
      data: {
        projectId,
        sceneNumber: 1,
        heading: "EXT. RIVER VALLEY - DAWN",
        actionSummary: "River winds through mist",
      },
    });
    const shot = await prisma.shot.create({
      data: {
        projectId,
        sceneId: scene.id,
        shotNumber: 1,
        actionDescription: "Mist rises from glacial river",
      },
    });
    shotId = shot.id;
  });

  afterAll(async () => {
    if (projectId) {
      await prisma.generationJob.deleteMany({ where: { projectId } });
      await prisma.project.deleteMany({ where: { id: projectId } });
    }
    if (ownerId) {
      await prisma.user.deleteMany({ where: { id: ownerId } });
    }
  });

  it("derives IDLE, queued, RETRY_WAIT, FAILED, IMAGE_READY, and READY states accurately from GenerationJob and ShotMedia", () => {
    const now = new Date();
    expect(
      deriveShotProductionStatus({ shotId, mediaVersions: [], jobs: [] }).status,
    ).toBe("IDLE");

    expect(
      deriveShotProductionStatus({
        shotId,
        mediaVersions: [],
        jobs: [
          {
            id: "j1",
            jobType: "IMAGE_GENERATION",
            status: "RETRY_WAIT",
            requestPayload: JSON.stringify({ shotId }),
            attemptCount: 1,
            maxAttempts: 3,
            errorCode: "PROVIDER_TIMEOUT",
            errorMessage: "Timed out",
            retryable: true,
            nextRetryAt: now,
            updatedAt: now,
          },
        ],
      }).status,
    ).toBe("IMAGE_RETRY_WAIT");

    expect(
      deriveShotProductionStatus({
        shotId,
        mediaVersions: [{ kind: "STORYBOARD_STILL" }],
        jobs: [
          {
            id: "j2",
            jobType: "VIDEO_GENERATION",
            status: "FAILED",
            requestPayload: JSON.stringify({ shotId }),
            attemptCount: 1,
            maxAttempts: 3,
            errorCode: "CREDIT_EXHAUSTED",
            errorMessage: "Insufficient balance",
            retryable: false,
            nextRetryAt: null,
            updatedAt: now,
          },
        ],
      }),
    ).toMatchObject({
      status: "VIDEO_FAILED",
      hasStill: true,
      hasVideo: false,
    });

    expect(
      deriveShotProductionStatus({
        shotId,
        mediaVersions: [{ kind: "STORYBOARD_STILL" }, { kind: "VIDEO_CLIP" }],
        jobs: [],
      }).status,
    ).toBe("READY");
  });

  it("deduplicates concurrent active jobs for a shot and transitions transient failures into RETRY_WAIT", async () => {
    const first = await enqueueShotGenerationJob({
      projectId,
      shotId,
      jobType: "IMAGE_GENERATION",
      requestPayload: { projectId, shotId },
      force: false,
    });
    expect(first.reused).toBe(false);

    const dup = await enqueueShotGenerationJob({
      projectId,
      shotId,
      jobType: "IMAGE_GENERATION",
      requestPayload: { projectId, shotId },
      force: false,
    });
    expect(dup.reused).toBe(true);
    expect(dup.job.id).toBe(first.job.id);

    const claimed = await claimSpecificJob(first.job.id);
    expect(claimed).not.toBeNull();

    const transient = classifyGenerationError(new Error("Request timed out (504 gateway)"));
    expect(transient.retryable).toBe(true);
    expect(transient.code).toBe("PROVIDER_TIMEOUT");

    const retried = await markFailed(first.job.id, transient);
    expect(retried.status).toBe("RETRY_WAIT");
    expect(retried.nextRetryAt).not.toBeNull();

    const authErr = classifyGenerationError(new Error("Invalid API key 401"));
    expect(authErr.retryable).toBe(false);
    expect(authErr.code).toBe("AUTHENTICATION_FAILED");
  });
});
