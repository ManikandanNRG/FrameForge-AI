import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { existsSync } from "node:fs";
import path from "node:path";

let mockUserId = "";

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockUserId,
}));

describe("Cinema Sketch Feature 1 — Flipbook & Desk-Card Animator", () => {
  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const user = await prisma.user.create({
      data: {
        email: `flipbook-test-${suffix}@example.com`,
        displayName: "Flipbook Tester",
      },
    });
    mockUserId = user.id;
  });

  afterAll(async () => {
    if (mockUserId) {
      await prisma.user.deleteMany({ where: { id: mockUserId } });
    }
  });

  it("includes scripts/sketch_flipbook.py on disk", () => {
    expect(existsSync(path.resolve(process.cwd(), "scripts", "sketch_flipbook.py"))).toBe(true);
  });

  it("rejects missing source files and out-of-root existingVideoPath cleanly", async () => {
    const { POST } = await import("@/app/api/sketch-studio/flipbook/route");

    const emptyForm = new FormData();
    emptyForm.append("sourceType", "video");
    const emptyRes = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook", {
        method: "POST",
        body: emptyForm,
      }),
      { params: Promise.resolve({}) }
    );
    expect(emptyRes.status).toBe(422);

    const escapeForm = new FormData();
    escapeForm.append("sourceType", "video");
    escapeForm.append("existingVideoPath", "C:/Windows/System32/cmd.exe");
    const escapeRes = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook", {
        method: "POST",
        body: escapeForm,
      }),
      { params: Promise.resolve({}) }
    );
    expect(escapeRes.status).toBe(403);
  });

  it("includes scripts/sketch_pose_sheet.py and validates analyze-pose-grid inputs cleanly", async () => {
    expect(existsSync(path.resolve(process.cwd(), "scripts", "sketch_pose_sheet.py"))).toBe(true);
    const { POST } = await import("@/app/api/sketch-studio/analyze-pose-grid/route");

    const missingForm = new FormData();
    missingForm.append("cols", "3");
    missingForm.append("rows", "2");
    const missingRes = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/analyze-pose-grid", {
        method: "POST",
        body: missingForm,
      }),
      { params: Promise.resolve({}) }
    );
    expect(missingRes.status).toBe(422);

    const traversalForm = new FormData();
    traversalForm.append("existingVideoPath", "C:/Windows/System32/cmd.exe");
    const traversalRes = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/analyze-pose-grid", {
        method: "POST",
        body: traversalForm,
      }),
      { params: Promise.resolve({}) }
    );
    expect(traversalRes.status).toBe(403);
  });

  it("includes scripts/sam2_tracker.py and validates detect-shots & sam2Clicks inputs", async () => {
    expect(existsSync(path.resolve(process.cwd(), "scripts", "sam2_tracker.py"))).toBe(true);

    const { POST: detectShotsPost } = await import("@/app/api/sketch-studio/detect-shots/route");
    const emptyDetect = new FormData();
    const emptyDetectRes = await detectShotsPost(
      new NextRequest("http://localhost:3000/api/sketch-studio/detect-shots", {
        method: "POST",
        body: emptyDetect,
      }),
      { params: Promise.resolve({}) }
    );
    expect(emptyDetectRes.status).toBe(422);

    const escapeDetect = new FormData();
    escapeDetect.append("existingVideoPath", "C:/Windows/System32/cmd.exe");
    const escapeDetectRes = await detectShotsPost(
      new NextRequest("http://localhost:3000/api/sketch-studio/detect-shots", {
        method: "POST",
        body: escapeDetect,
      }),
      { params: Promise.resolve({}) }
    );
    expect(escapeDetectRes.status).toBe(403);

    const { POST: flipbookPost } = await import("@/app/api/sketch-studio/flipbook/route");
    const badJsonForm = new FormData();
    badJsonForm.append("sourceType", "video");
    badJsonForm.append("existingVideoPath", path.resolve(process.cwd(), "scripts", "sketch_flipbook.py"));
    badJsonForm.append("isolationBackend", "sam2");
    badJsonForm.append("sam2Clicks", "{bad-json");
    const badPathOrJsonRes = await flipbookPost(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook", {
        method: "POST",
        body: badJsonForm,
      }),
      { params: Promise.resolve({}) }
    );
    // Rejects invalid clicks JSON (422) or outside media root (403) — wait: sam2Clicks validates before media root!
    expect(badPathOrJsonRes.status).toBe(422);
  });

  it("supports background flipbook job listing, ownership checks, and cancellation cleanly", async () => {
    const { GET: flipbookGet, DELETE: flipbookDelete } = await import("@/app/api/sketch-studio/flipbook/route");
    const { enqueue } = await import("@/lib/jobs/queue");
    const { FLIPBOOK_JOB_TYPE, getFlipbookServerBootId } = await import("@/lib/jobs/flipbook-handler");

    const missingGet = await flipbookGet(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook?jobId=nonexistent-job-id"),
      { params: Promise.resolve({}) }
    );
    expect(missingGet.status).toBe(404);

    const missingDel = await flipbookDelete(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook", { method: "DELETE" }),
      { params: Promise.resolve({}) }
    );
    expect(missingDel.status).toBe(422);

    const ownJob = await enqueue({
      jobType: FLIPBOOK_JOB_TYPE,
      requestPayload: {
        ownerId: mockUserId,
        flipDir: "C:/tmp/fb-test",
        outputVideoPath: "C:/tmp/fb-test/out.mp4",
        outFilename: "out.mp4",
        progressPath: "C:/tmp/fb-test/progress.json",
        serverBootId: getFlipbookServerBootId(),
        titleInput: "Test Dance",
        sourceType: "video",
        gridCols: 3,
        gridRows: 2,
        startSec: 0,
        endSec: 8,
        flipFps: 10,
        flipStyle: "cutout_puppets",
        artStyle: "oil_paint",
        aspect: "9:16",
        isolateSubject: true,
        anonymizeFace: false,
        includeIntro: true,
        coverPhotoHook: true,
        pageLyrics: "",
        padShape: "wide_horizontal",
        cropBottomPercent: 8,
        audioMode: "song_and_flip",
        isolationBackend: "sam2",
      },
    });

    const listRes = await flipbookGet(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook"),
      { params: Promise.resolve({}) }
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data.activeJob?.id).toBe(ownJob.id);

    const paperSketchJob = await enqueue({
      jobType: FLIPBOOK_JOB_TYPE,
      requestPayload: {
        ownerId: mockUserId,
        flipDir: "C:/tmp/fb-ps-test",
        outputVideoPath: "C:/tmp/fb-ps-test/out.mp4",
        outFilename: "out.mp4",
        progressPath: "C:/tmp/fb-ps-test/progress.json",
        serverBootId: getFlipbookServerBootId(),
        titleInput: "Paper Sketch Blank Face",
        sourceType: "video",
        gridCols: 3,
        gridRows: 2,
        startSec: 0,
        endSec: 8,
        flipFps: 9,
        flipStyle: "cutout_puppets",
        artStyle: "paper_sketch_blank",
        aspect: "9:16",
        isolateSubject: true,
        anonymizeFace: true,
        includeIntro: true,
        coverPhotoHook: false,
        pageLyrics: "",
        padShape: "wide_horizontal",
        cropBottomPercent: 8,
        audioMode: "song_and_flip",
        costumePalette: "emerald_gold",
        isolationBackend: "legacy",
      },
    });
    const psGet = await flipbookGet(
      new NextRequest(`http://localhost:3000/api/sketch-studio/flipbook?jobId=${paperSketchJob.id}`),
      { params: Promise.resolve({}) }
    );
    expect(psGet.status).toBe(200);
    const psJson = await psGet.json();
    expect(psJson.data.job.artStyle).toBe("paper_sketch_blank");

    const oilWarmJob = await enqueue({
      jobType: FLIPBOOK_JOB_TYPE,
      requestPayload: {
        ownerId: mockUserId,
        flipDir: "C:/tmp/fb-ow-test",
        outputVideoPath: "C:/tmp/fb-ow-test/out.mp4",
        outFilename: "out.mp4",
        progressPath: "C:/tmp/fb-ow-test/progress.json",
        serverBootId: getFlipbookServerBootId(),
        titleInput: "Oil Warm Polish",
        sourceType: "video",
        gridCols: 3,
        gridRows: 2,
        startSec: 0,
        endSec: 8,
        flipFps: 9,
        flipStyle: "cutout_puppets",
        artStyle: "oil_paint_warm",
        aspect: "9:16",
        isolateSubject: true,
        anonymizeFace: false,
        includeIntro: true,
        coverPhotoHook: true,
        pageLyrics: "",
        padShape: "wide_horizontal",
        cropBottomPercent: 8,
        audioMode: "song_and_flip",
        isolationBackend: "legacy",
      },
    });
    const oilGfpJob = await enqueue({
      jobType: FLIPBOOK_JOB_TYPE,
      requestPayload: {
        ownerId: mockUserId,
        flipDir: "C:/tmp/fb-og-test",
        outputVideoPath: "C:/tmp/fb-og-test/out.mp4",
        outFilename: "out.mp4",
        progressPath: "C:/tmp/fb-og-test/progress.json",
        serverBootId: getFlipbookServerBootId(),
        titleInput: "Oil GFPGAN Restore",
        sourceType: "video",
        gridCols: 3,
        gridRows: 2,
        startSec: 0,
        endSec: 8,
        flipFps: 9,
        flipStyle: "cutout_puppets",
        artStyle: "oil_paint_gfpgan",
        aspect: "9:16",
        isolateSubject: true,
        anonymizeFace: false,
        includeIntro: true,
        coverPhotoHook: true,
        pageLyrics: "",
        padShape: "wide_horizontal",
        cropBottomPercent: 8,
        audioMode: "song_and_flip",
        isolationBackend: "legacy",
      },
    });
    const owGet = await flipbookGet(
      new NextRequest(`http://localhost:3000/api/sketch-studio/flipbook?jobId=${oilWarmJob.id}`),
      { params: Promise.resolve({}) }
    );
    expect(owGet.status).toBe(200);
    expect((await owGet.json()).data.job.artStyle).toBe("oil_paint_warm");
    const ogGet = await flipbookGet(
      new NextRequest(`http://localhost:3000/api/sketch-studio/flipbook?jobId=${oilGfpJob.id}`),
      { params: Promise.resolve({}) }
    );
    expect(ogGet.status).toBe(200);
    expect((await ogGet.json()).data.job.artStyle).toBe("oil_paint_gfpgan");

    expect(existsSync(path.resolve(process.cwd(), "scripts", "stickman_renderer.py"))).toBe(true);
    const stickJob = await enqueue({
      jobType: FLIPBOOK_JOB_TYPE,
      requestPayload: {
        ownerId: mockUserId,
        flipDir: "C:/tmp/fb-stick-test",
        outputVideoPath: "C:/tmp/fb-stick-test/out.mp4",
        outFilename: "out.mp4",
        progressPath: "C:/tmp/fb-stick-test/progress.json",
        serverBootId: getFlipbookServerBootId(),
        titleInput: "Stickman Dance",
        sourceType: "video",
        gridCols: 3,
        gridRows: 2,
        startSec: 0,
        endSec: 8,
        flipFps: 9,
        flipStyle: "solo_stickman",
        artStyle: "stickman",
        stickmanType: "sketch_mannequin",
        stickmanShowFace: true,
        aspect: "9:16",
        isolateSubject: false,
        anonymizeFace: false,
        includeIntro: false,
        coverPhotoHook: false,
        pageLyrics: "",
        padShape: "wide_horizontal",
        cropBottomPercent: 8,
        audioMode: "song_and_flip",
        isolationBackend: "legacy",
      },
    });
    const stickGet = await flipbookGet(
      new NextRequest(`http://localhost:3000/api/sketch-studio/flipbook?jobId=${stickJob.id}`),
      { params: Promise.resolve({}) }
    );
    expect(stickGet.status).toBe(200);
    const stickJson = await stickGet.json();
    expect(stickJson.data.job.flipStyle).toBe("solo_stickman");
    expect(stickJson.data.job.artStyle).toBe("stickman");
    expect(stickJson.data.job.stickmanType).toBe("sketch_mannequin");
    expect(stickJson.data.job.stickmanShowFace).toBe(true);

    const otherJob = await enqueue({
      jobType: FLIPBOOK_JOB_TYPE,
      requestPayload: {
        ownerId: "someone-else-id",
        titleInput: "Other User Job",
        serverBootId: getFlipbookServerBootId(),
      },
    });
    const forbiddenGet = await flipbookGet(
      new NextRequest(`http://localhost:3000/api/sketch-studio/flipbook?jobId=${otherJob.id}`),
      { params: Promise.resolve({}) }
    );
    expect(forbiddenGet.status).toBe(403);

    const cancelRes = await flipbookDelete(
      new NextRequest(`http://localhost:3000/api/sketch-studio/flipbook?jobId=${ownJob.id}`, { method: "DELETE" }),
      { params: Promise.resolve({}) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelJson = await cancelRes.json();
    expect(cancelJson.data.job.status).toBe("CANCELLED");

    await prisma.generationJob.deleteMany({
      where: { id: { in: [ownJob.id, otherJob.id, paperSketchJob.id, oilWarmJob.id, oilGfpJob.id, stickJob.id] } },
    });
  });

  it("validates flipbook probe-video, thumbnail, and ai-pack routes cleanly", async () => {
    const { POST: probePost } = await import("@/app/api/sketch-studio/flipbook/probe-video/route");
    const emptyProbe = await probePost(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook/probe-video", {
        method: "POST",
        body: new FormData(),
      }),
      { params: Promise.resolve({}) },
    );
    expect(emptyProbe.status).toBe(422);

    const escapeProbe = new FormData();
    escapeProbe.append("existingVideoPath", "C:/Windows/System32/cmd.exe");
    const escapeProbeRes = await probePost(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook/probe-video", {
        method: "POST",
        body: escapeProbe,
      }),
      { params: Promise.resolve({}) },
    );
    expect(escapeProbeRes.status).toBe(403);

    const { POST: thumbPost } = await import("@/app/api/sketch-studio/flipbook/thumbnail/route");
    const escapeThumb = new FormData();
    escapeThumb.append("existingVideoPath", "C:/Windows/System32/cmd.exe");
    const escapeThumbRes = await thumbPost(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook/thumbnail", {
        method: "POST",
        body: escapeThumb,
      }),
      { params: Promise.resolve({}) },
    );
    expect(escapeThumbRes.status).toBe(403);

    const { POST: aiPackPost } = await import("@/app/api/sketch-studio/flipbook/ai-pack/route");
    const aiRes = await aiPackPost(
      new NextRequest("http://localhost:3000/api/sketch-studio/flipbook/ai-pack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Pavazha Malli Dance",
          flipStyle: "solo_stickman",
          artStyle: "stickman",
          stickmanType: "classic_hollow",
          durationSec: 12,
        }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(aiRes.status).toBe(200);
    const aiJson = await aiRes.json();
    expect(["ai", "local_fallback"]).toContain(aiJson.data.source);
    expect(Array.isArray(aiJson.data.pack.titles)).toBe(true);
    expect(aiJson.data.pack.titles.length).toBeGreaterThanOrEqual(1);
  });
});
