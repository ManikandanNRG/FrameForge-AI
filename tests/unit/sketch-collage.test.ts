import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { existsSync } from "node:fs";
import path from "node:path";

let mockUserId = "";

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockUserId,
}));

describe("Cinema Sketch — Video Extractor, Collage Builder & Vignette Doodle Mode", () => {
  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const user = await prisma.user.create({
      data: {
        email: `collage-test-${suffix}@example.com`,
        displayName: "Collage Tester",
      },
    });
    mockUserId = user.id;
  });

  afterAll(async () => {
    if (mockUserId) {
      await prisma.user.deleteMany({ where: { id: mockUserId } });
    }
  });

  it("includes scripts/sketch_collage.py on disk", () => {
    expect(existsSync(path.resolve(process.cwd(), "scripts", "sketch_collage.py"))).toBe(true);
  });

  it("validates extract-video rejects missing or unsupported video uploads cleanly", async () => {
    const { POST } = await import("@/app/api/sketch-studio/extract-video/route");
    const form = new FormData();
    form.append("video", new File([Buffer.from("not-a-video")], "bad.txt", { type: "text/plain" }));
    const res = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/extract-video", {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({}) }
    );
    expect(res.status).toBe(422);
  });

  it("validates build-collage rejects fewer than 2 frames and blocks out-of-root paths", async () => {
    const { POST } = await import("@/app/api/sketch-studio/build-collage/route");
    const fewRes = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/build-collage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          framePaths: ["media/only_one.png"],
          stylizeMode: "oil_paint",
        }),
      }),
      { params: Promise.resolve({}) }
    );
    expect(fewRes.status).toBe(422);

    const escapeRes = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio/build-collage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          framePaths: ["C:/Windows/System32/drivers/etc/hosts", "C:/Windows/win.ini"],
          stylizeMode: "oil_paint",
        }),
      }),
      { params: Promise.resolve({}) }
    );
    expect(escapeRes.status).toBe(403);
  });

  it("enforces custom_audio requires valid audio inside registered media roots", async () => {
    const { POST } = await import("@/app/api/sketch-studio/route");
    const form = new FormData();
    form.append("file", new File([Buffer.from("png-bytes")], "sketch.png", { type: "image/png" }));
    form.append("audioStyle", "custom_audio");
    form.append("customAudioPath", "C:/Windows/System32/evil.mp3");
    const res = await POST(
      new NextRequest("http://localhost:3000/api/sketch-studio", {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({}) }
    );
    expect(res.status).toBe(403);
  });
});
