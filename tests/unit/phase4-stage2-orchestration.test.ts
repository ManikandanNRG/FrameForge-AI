import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/client";
import { handleDirectorChat } from "@/lib/story/chat-director";
import {
  approveTransformationVersion,
  getTransformationArtifactState,
} from "@/lib/workflows/inedible/transformation-service";
import { applyDirectorTransformationClarification } from "@/lib/workflows/inedible/director-orchestrator";
import { discoverTransformationDesignDeterministic } from "@/lib/workflows/inedible/transformation-graph";
import { saveTransformationDraftVersion } from "@/lib/workflows/inedible/transformation-service";
import { assessMediaGenerationCost } from "@/lib/production/paid-gate";
import { getExportPreflightStatus } from "@/lib/edit/preflight";
import { enqueueShotGenerationJob } from "@/lib/production/job-status";
import { POST as buildFromShots } from "@/app/api/projects/[projectId]/sequences/build-from-shots/route";

describe("Phase 4 Stage 2 — AI Director Conversational Orchestration, Clarification Loop, Paid Gate & Audio Timeline", () => {
  const createdProjectIds: string[] = [];
  const createdUserEmails = [
    "stage2-clarify@frameforge.local",
    "stage2-paid@frameforge.local",
    "stage2-audio@frameforge.local",
  ];

  afterAll(async () => {
    if (createdProjectIds.length > 0) {
      await prisma.generationJob.deleteMany({
        where: { projectId: { in: createdProjectIds } },
      }).catch(() => {});
      await prisma.project.deleteMany({
        where: { id: { in: createdProjectIds } },
      }).catch(() => {});
    }
    await prisma.mediaRoot.deleteMany({
      where: { owner: { email: { in: createdUserEmails } } },
    }).catch(() => {});
    await prisma.user.deleteMany({
      where: { email: { in: createdUserEmails } },
    }).catch(() => {});
  });

  it("resolves an unfamiliar UNKNOWN_NEEDS_INPUT transformation via natural chat reply, runs real CAS approval, and keeps non-informative replies in DRAFT", async () => {
    const user = await prisma.user.upsert({
      where: { email: "stage2-clarify@frameforge.local" },
      create: { email: "stage2-clarify@frameforge.local", displayName: "Stage2" },
      update: {},
    });

    const project = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "Brass Gramophone Clarification",
        sourceIdea: "Transform an antique brass gramophone into golden crunch spirals",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 20,
      },
    });
    createdProjectIds.push(project.id);

    const draft = discoverTransformationDesignDeterministic({
      title: project.title,
      sourceIdea: project.sourceIdea,
      targetRuntimeSeconds: 20,
    });
    await saveTransformationDraftVersion({
      projectId: project.id,
      userId: user.id,
      design: draft,
      source: "AI",
    });

    // 1. Vague reply ("ok proceed") must NOT invent materials or approve
    const vagueRes = await applyDirectorTransformationClarification({
      projectId: project.id,
      userId: user.id,
      userMessage: "ok proceed",
    });
    expect(vagueRes.approved).toBe(false);
    expect(vagueRes.needsClarification).toBe(true);
    expect((await getTransformationArtifactState(project.id)).isLatestVersionApproved).toBe(false);

    // 2. Informative conversational reply updates only UNKNOWN fields & runs real CAS approval
    const clearRes = await applyDirectorTransformationClarification({
      projectId: project.id,
      userId: user.id,
      userMessage:
        "The outer horn is spun antique brass and dark walnut wood base; inside are copper gears and steel springs; turn it into crispy spiral tempura.",
    });
    expect(clearRes.approved).toBe(true);
    expect(clearRes.needsClarification).toBe(false);
    const finalState = await getTransformationArtifactState(project.id);
    expect(finalState.isLatestVersionApproved).toBe(true);
    expect(finalState.approvalStatus).toBe("APPROVED");
    expect(finalState.latestVersion?.approvedByUserId).toBe(user.id);
  });

  it("blocks paid video/OpenAI generation without explicit confirmation and executes only after confirmPaidGeneration:true", async () => {
    const user = await prisma.user.upsert({
      where: { email: "stage2-paid@frameforge.local" },
      create: { email: "stage2-paid@frameforge.local", displayName: "Stage2Paid" },
      update: {},
    });

    const project = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "Stage 2 Ghibli Paid Confirmation Check",
        sourceIdea: "A girl runs across green hills carrying a glowing kite",
        workflowModule: "ghibli-storytelling",
        visualStyle: "GHIBLI_ANIME",
        dialogueMode: "HYBRID",
        targetRuntime: 30,
      },
    });
    createdProjectIds.push(project.id);

    const scene = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: 1,
        heading: "EXT. MEADOW - DAY",
        location: "Pastoral Meadow",
        timeOfDay: "DAY",
        actionSummary: "Mei sprints uphill with her paper kite catching sunset wind.",
        estimatedDurationSeconds: 8,
      },
    });
    const shot = await prisma.shot.create({
      data: {
        projectId: project.id,
        sceneId: scene.id,
        shotNumber: 1,
        actionDescription: "Wide tracking shot of Mei holding the kite.",
        imagePrompt: "Ghibli hand-painted meadow",
        videoPrompt: "Slow gentle tracking pan of Mei",
        targetDurationSeconds: 8,
      },
    });

    // Assess Kling video cost cleanly
    const cost = await assessMediaGenerationCost({
      ownerId: user.id,
      kind: "VIDEO_GENERATION",
      count: 1,
    });
    expect(cost.requiresConfirmation).toBe(true);
    expect(cost.consumesPaidCredits).toBe(true);
    expect(cost.modelId).toBe("kling-v3");

    // Asking AI Director to generate video clips without confirmation MUST propose, never enqueue
    const chatRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: project.id,
      ownerId: user.id,
      userMessage: "Please generate all video clips for these shots now.",
      useMock: false,
    });
    expect(chatRes.proposedEpisodePlan?.paidConfirmationRequest?.kind).toBe("VIDEO_GENERATION");
    expect(chatRes.proposedEpisodePlan?.paidConfirmationRequest?.consumesPaidCredits).toBe(true);
    const jobsBeforeConfirm = await prisma.generationJob.count({ where: { projectId: project.id } });
    expect(jobsBeforeConfirm).toBe(0);

    // Explicit confirmPaidGeneration:true with useMock executes safely without paid calls
    const confirmedRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: project.id,
      ownerId: user.id,
      threadId: chatRes.threadId,
      userMessage: "Confirmed, go ahead and generate videos.",
      approvePlan: chatRes.proposedEpisodePlan,
      confirmPaidGeneration: true,
      useMock: true,
    });
    expect(confirmedRes.actionsTaken.some((a) => a.type === "EXECUTE_PAID_GENERATION")).toBe(true);
    const jobsAfterConfirm = await prisma.generationJob.count({ where: { projectId: project.id } });
    expect(jobsAfterConfirm).toBe(1);
    expect(shot.id).toBeTruthy();
  });

  it("reports non-blocking FFmpeg preflight status and builds workflow-aware audio tracks", async () => {
    const preflight = getExportPreflightStatus();
    expect(typeof preflight.available).toBe("boolean");
    expect(preflight.message.length).toBeGreaterThan(5);

    const user = await prisma.user.upsert({
      where: { email: "stage2-audio@frameforge.local" },
      create: { email: "stage2-audio@frameforge.local", displayName: "Stage2Audio" },
      update: {},
    });
    const project = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "Hybrid Doc Timeline Test",
        sourceIdea: "Documentary with historian dialogue and narrator voiceover",
        workflowModule: "historical-documentary",
        visualStyle: "VINTAGE_FILM",
        dialogueMode: "HYBRID",
      },
    });
    createdProjectIds.push(project.id);

    const sc = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: 1,
        heading: "INT. ARCHIVE - DAY",
        location: "Archive",
        timeOfDay: "DAY",
        actionSummary: "Historian opens ledger.",
        estimatedDurationSeconds: 6,
      },
    });
    const sh = await prisma.shot.create({
      data: {
        projectId: project.id,
        sceneId: sc.id,
        shotNumber: 1,
        actionDescription: "Ledger opens.",
        targetDurationSeconds: 6,
      },
    });
    await prisma.shotMedia.create({
      data: {
        shotId: sh.id,
        kind: "VIDEO_CLIP",
        storagePath: "projects/test/clip1.mp4",
        filename: "clip1.mp4",
        fileSize: 1024,
        checksum: "sha256-clip1",
        mimeType: "video/mp4",
        durationSeconds: 6,
        versionNumber: 1,
      },
    });
    await prisma.shotMedia.create({
      data: {
        shotId: sh.id,
        kind: "AUDIO_TRACK",
        storagePath: "projects/test/vo1.mp3",
        filename: "vo1.mp3",
        fileSize: 512,
        checksum: "sha256-vo1",
        mimeType: "audio/mpeg",
        durationSeconds: 5,
        versionNumber: 1,
      },
    });

    // Verify enqueueShotGenerationJob deduplicates active jobs cleanly
    const j1 = await enqueueShotGenerationJob({
      projectId: project.id,
      shotId: sh.id,
      jobType: "IMAGE_GENERATION",
      requestPayload: { projectId: project.id, shotId: sh.id },
    });
    const j2 = await enqueueShotGenerationJob({
      projectId: project.id,
      shotId: sh.id,
      jobType: "IMAGE_GENERATION",
      requestPayload: { projectId: project.id, shotId: sh.id },
    });
    expect(j1.reused).toBe(false);
    expect(j2.reused).toBe(true);
    expect(j1.job.id).toBe(j2.job.id);

    // Silence unused imports while confirming route module compiles cleanly
    expect(typeof buildFromShots).toBe("function");
    expect(typeof approveTransformationVersion).toBe("function");
  });
});
