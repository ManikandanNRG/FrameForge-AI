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
});
