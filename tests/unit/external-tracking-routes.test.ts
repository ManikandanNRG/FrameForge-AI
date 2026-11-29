import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { updateExternalTrackerTx } from "@/lib/production/external-tracker";

const mockAuth = { userId: "" };

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockAuth.userId,
}));

vi.mock("@/lib/edit/ffmpeg", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/edit/ffmpeg")>();
  return {
    ...actual,
    hasAudioStream: async () => true,
    probeMedia: async () => ({ format: { duration: "6.5" } }),
  };
});

import { GET as getTracking, PATCH as patchTracking } from "@/app/api/projects/[projectId]/production-tracking/route";
import { POST as importMaster } from "@/app/api/projects/[projectId]/production-tracking/master-import/route";
import { POST as importShotMedia } from "@/app/api/projects/[projectId]/shots/[shotId]/import/route";
import { POST as approveShot } from "@/app/api/projects/[projectId]/shots/[shotId]/approve/route";
import { POST as importAssetMedia } from "@/app/api/projects/[projectId]/assets/[assetId]/import/route";
import { POST as approveAsset } from "@/app/api/projects/[projectId]/assets/[assetId]/approve/route";

describe("Phase 6 — External Production Tracking & Import API Contract", () => {
  let tempRoot = "";
  let otherUserId = "";
  let projectId = "";
  let assetId = "";
  let shotId = "";

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ff-phase6-routes-"));

    const user = await prisma.user.upsert({
      where: { email: "phase6-route-owner@local" },
      update: {},
      create: { email: "phase6-route-owner@local", displayName: "Phase 6 Owner" },
    });
    mockAuth.userId = user.id;

    const intruder = await prisma.user.upsert({
      where: { email: "phase6-intruder@local" },
      update: {},
      create: { email: "phase6-intruder@local", displayName: "Phase 6 Intruder" },
    });
    otherUserId = intruder.id;

    await prisma.mediaRoot.create({
      data: {
        ownerId: user.id,
        label: "Phase 6 Temp Root",
        path: tempRoot,
        isDefault: true,
      },
    });

    const project = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "Tranquil Mountain Monastery",
        sourceIdea: "Documentary on ancient timber joinery in Himalayan valleys",
        workflowModule: "historical-documentary",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        dialogueMode: "VOICEOVER",
        status: "ACTIVE",
      },
    });
    projectId = project.id;

    const asset = await prisma.productionAsset.create({
      data: {
        projectId: project.id,
        assetType: "CHARACTER",
        name: "Master Carpenter",
        description: "Elder craftsman in wool cloak",
      },
    });
    assetId = asset.id;

    const scene = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: 1,
        heading: "EXT. VALLEY TIMBER YARD - MORNING",
        actionSummary: "Master carpenter measures cedar beam.",
      },
    });

    const shot = await prisma.shot.create({
      data: {
        sceneId: scene.id,
        projectId: project.id,
        shotNumber: 1,
        actionDescription: "Carpenter inspects wooden joint",
        imagePrompt: "Still prompt v1: Master carpenter inspecting cedar beam",
        videoPrompt: "Video prompt v1: Slow push-in on carpenter hands",
      },
    });
    shotId = shot.id;
  });

  afterAll(async () => {
    await prisma.project.deleteMany({ where: { id: projectId } }).catch(() => {});
    await prisma.mediaRoot.deleteMany({ where: { ownerId: mockAuth.userId } }).catch(() => {});
    await prisma.user.deleteMany({
      where: { id: { in: [mockAuth.userId, otherUserId].filter(Boolean) } },
    }).catch(() => {});
    if (tempRoot) await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  });

  it("enforces optimistic concurrency check on tracker mutations", async () => {
    const res1 = await updateExternalTrackerTx({
      projectId,
      userId: mockAuth.userId,
      changeSummary: "Initial update",
      mutate: (draft) => {
        draft.editing.notes = "step 1";
      },
    });
    expect(res1.versionNumber).toBe(1);

    await expect(
      updateExternalTrackerTx({
        projectId,
        userId: mockAuth.userId,
        expectedVersionNumber: 0,
        changeSummary: "Stale update",
        mutate: (draft) => {
          draft.editing.notes = "stale";
        },
      }),
    ).rejects.toThrow(/concurrently/i);
  });

  it("tracks handoffs, imports without auto-approval/resolution, explicit revision resolution, master import, and completion/reopen history", async () => {
    // 1. Mark handoff (still & video independently) -> PROMPT_COPIED, NOT generating
    const handoffRes = await patchTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "MARK_HANDOFF",
          targetType: "SHOT_VIDEO",
          targetId: shotId,
          externalTool: "Kling Web",
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(handoffRes.status).toBe(200);
    const handoffJson = await handoffRes.json();
    expect(handoffJson.data.summary.shotViews[shotId].video.effectiveStage).toBe("PROMPT_COPIED");
    expect(handoffJson.data.summary.shotViews[shotId].still.effectiveStage).toBe("NOT_STARTED");

    // 2. Request a video revision
    const revRes = await patchTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST_REVISION",
          targetKind: "VIDEO",
          targetId: shotId,
          reason: "Camera pan too fast at end",
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(revRes.status).toBe(200);
    const revJson = await revRes.json();
    const openRevId = revJson.data.summary.shotViews[shotId].video.latestOpenRevision.id;
    expect(revJson.data.summary.shotViews[shotId].video.effectiveStage).toBe("NEEDS_REVISION");

    // 3. Import external clip v1 -> MUST stay DRAFT & NOT auto-resolve open revision or auto-select
    const fd = new FormData();
    fd.append("file", new File([Buffer.from("mock-mp4-bytes")], "take1.mp4", { type: "video/mp4" }));
    fd.append("externalTool", "Kling Web");
    const impRes = await importShotMedia(
      new NextRequest(`http://localhost/api/projects/${projectId}/shots/${shotId}/import`, {
        method: "POST",
        body: fd,
      }),
      { params: Promise.resolve({ projectId, shotId }) },
    );
    expect(impRes.status).toBe(200);
    const impJson = await impRes.json();
    expect(impJson.data.media.approvalStatus).toBe("DRAFT");
    expect(impJson.data.media.provenance).toBe("MANUAL_IMPORT");
    expect(impJson.data.media.providerId).toBe("external:Kling Web");
    expect(impJson.data.externalTracking.video.effectiveStage).toBe("NEEDS_REVISION");

    // 4. Attempting to approve shot while revision is OPEN must fail (422)
    const blockedApprove = await approveShot(
      new NextRequest(`http://localhost/api/projects/${projectId}/shots/${shotId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: impJson.data.media.id }),
      }),
      { params: Promise.resolve({ projectId, shotId }) },
    );
    expect(blockedApprove.status).toBe(422);

    // 5. Explicitly select media & resolve revision -> then approve
    await patchTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SELECT_MEDIA",
          targetType: "SHOT_VIDEO",
          targetId: shotId,
          mediaId: impJson.data.media.id,
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );

    await patchTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RESOLVE_REVISION",
          targetKind: "VIDEO",
          targetId: shotId,
          revisionId: openRevId,
          resolvedMediaId: impJson.data.media.id,
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );

    const afterResolveRes = await getTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`),
      { params: Promise.resolve({ projectId }) },
    );
    const afterResolveJson = await afterResolveRes.json();
    expect(afterResolveJson.data.summary.shotViews[shotId].video.effectiveStage).toBe("SELECTED");

    const okApprove = await approveShot(
      new NextRequest(`http://localhost/api/projects/${projectId}/shots/${shotId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: impJson.data.media.id }),
      }),
      { params: Promise.resolve({ projectId, shotId }) },
    );
    expect(okApprove.status).toBe(200);
    const approveJson = await okApprove.json();
    expect(approveJson.data.externalTracking.video.effectiveStage).toBe("APPROVED");

    // 6. Asset external import (no auto-approve) + approve
    const afd = new FormData();
    afd.append("file", new File([Buffer.from("mock-png")], "carpenter.png", { type: "image/png" }));
    afd.append("externalTool", "Midjourney");
    afd.append("selectOnImport", "true");
    const assetImpRes = await importAssetMedia(
      new NextRequest(`http://localhost/api/projects/${projectId}/assets/${assetId}/import`, {
        method: "POST",
        body: afd,
      }),
      { params: Promise.resolve({ projectId, assetId }) },
    );
    expect(assetImpRes.status).toBe(200);
    const assetImpJson = await assetImpRes.json();
    expect(assetImpJson.data.assetTracking.effectiveStage).toBe("SELECTED");

    const assetAppRes = await approveAsset(
      new NextRequest(`http://localhost/api/projects/${projectId}/assets/${assetId}/approve`, {
        method: "POST",
      }),
      { params: Promise.resolve({ projectId, assetId }) },
    );
    expect(assetAppRes.status).toBe(200);

    // 7. Import external master MP4 -> project stays ACTIVE (< 100%, 95%) until creator explicitly completes
    const mfd = new FormData();
    mfd.append("file", new File([Buffer.from("mock-master-mp4")], "monastery-final.mp4", { type: "video/mp4" }));
    mfd.append("externalTool", "DaVinci Resolve");
    const masterRes = await importMaster(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking/master-import`, {
        method: "POST",
        body: mfd,
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(masterRes.status).toBe(200);
    const masterJson = await masterRes.json();
    expect(masterJson.data.summary.hasExternalMaster).toBe(true);
    expect(masterJson.data.summary.isCompleted).toBe(false);
    expect(masterJson.data.summary.completionPercent).toBe(95);

    const projRowBeforeComplete = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    expect(projRowBeforeComplete.status).toBe("ACTIVE");

    // 8. Explicit COMPLETE_PRODUCTION & REOPEN_PRODUCTION (history preserved)
    const compRes = await patchTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "COMPLETE_PRODUCTION",
          completionMode: "EXTERNAL_MASTER",
          summaryNotes: "Graded in DaVinci Resolve",
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(compRes.status).toBe(200);
    const compJson = await compRes.json();
    expect(compJson.data.summary.isCompleted).toBe(true);
    expect(compJson.data.summary.completionPercent).toBe(100);

    const reopenRes = await patchTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REOPEN_PRODUCTION",
          reason: "Fix end title fade",
          resumeStage: "EDITING",
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(reopenRes.status).toBe(200);
    const reopenJson = await reopenRes.json();
    expect(reopenJson.data.summary.isCompleted).toBe(false);
    expect(reopenJson.data.tracker.completion.history).toHaveLength(2);
    expect(reopenJson.data.tracker.completion.history[0].status).toBe("COMPLETED");
    expect(reopenJson.data.tracker.completion.history[0].reopenReason).toBe("Fix end title fade");
    expect(reopenJson.data.tracker.completion.history[1].status).toBe("REOPENED");
  });

  it("rejects unauthorized cross-user access and invalid upload MIME types", async () => {
    const saved = mockAuth.userId;
    mockAuth.userId = otherUserId;
    const unauthRes = await getTracking(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking`),
      { params: Promise.resolve({ projectId }) },
    );
    expect(unauthRes.status).toBe(403);
    mockAuth.userId = saved;

    const badFileFd = new FormData();
    badFileFd.append("file", new File([Buffer.from("hello")], "bad.txt", { type: "text/plain" }));
    const badRes = await importMaster(
      new NextRequest(`http://localhost/api/projects/${projectId}/production-tracking/master-import`, {
        method: "POST",
        body: badFileFd,
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(badRes.status).toBe(422);
  });
});
