import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";

const mockAuthState = { userId: "" };

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockAuthState.userId,
}));

vi.mock("@/lib/providers/resolve-image", () => ({
  resolveImageProvider: async () => ({
    modelId: "mock-flux",
    provider: {
      id: "mock",
      generate: async ({ prompt }: { prompt: string }) => ({
        providerJobId: `mock-job:${prompt.slice(0, 40)}`,
      }),
      fetchResults: async () => [
        {
          storageKey: "mock://generated-thumb.jpg",
          mimeType: "image/jpeg",
        },
      ],
    },
  }),
}));

vi.mock("@/lib/providers/openai-image", () => ({
  downloadImageToFile: async (_key: string, absPath: string) => {
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, Buffer.from("mock-jpeg-bytes"));
  },
}));

vi.mock("@/lib/edit/ffmpeg", () => ({
  findFfmpeg: () => null,
}));

import { GET, PATCH, POST } from "@/app/api/projects/[projectId]/thumbnail/route";

describe("Phase 5 — Thumbnail API Route (3 Concepts, Text-Free Artwork & Historical Preservation)", () => {
  let tempRoot = "";
  let historicalProjectId = "";
  let newProjectId = "";

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ff-thumb-test-"));

    const user = await prisma.user.upsert({
      where: { email: "phase5-thumb-test@local" },
      update: {},
      create: {
        email: "phase5-thumb-test@local",
        displayName: "Phase 5 Thumbnail Tester",
      },
    });
    mockAuthState.userId = user.id;

    await prisma.mediaRoot.create({
      data: {
        ownerId: user.id,
        label: "Test Thumb Root",
        path: tempRoot,
        isDefault: true,
      },
    });

    const histProj = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "Episode 2: Game Boy Tempura",
        sourceIdea: "Vintage Game Boy Color tempura",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        aspectRatio: "PORTRAIT_9_16",
      },
    });
    historicalProjectId = histProj.id;

    const legacyArtifact = await prisma.storyArtifact.create({
      data: {
        projectId: histProj.id,
        artifactType: "YOUTUBE_THUMBNAIL",
        approvalStatus: "APPROVED",
      },
    });
    const legacyPrompt = "Historical saved Game Boy tempura artwork prompt without text overlay.";
    const ver = await prisma.artifactVersion.create({
      data: {
        artifactId: legacyArtifact.id,
        versionNumber: 1,
        contentText: JSON.stringify({
          prompt: legacyPrompt,
          aspectRatio: "9:16",
          headlineText: "DO NOT EAT THIS!",
        }),
      },
    });
    await prisma.storyArtifact.update({
      where: { id: legacyArtifact.id },
      data: { currentVersionId: ver.id },
    });

    const freshProj = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "Cooking 25 Vintage Nokia Phones into Biryani",
        sourceIdea: "Cooking 25 vintage Nokia phones into street dum biryani.",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        aspectRatio: "LANDSCAPE_16_9",
      },
    });
    newProjectId = freshProj.id;
  });

  afterAll(async () => {
    if (mockAuthState.userId) {
      await prisma.project.deleteMany({ where: { ownerId: mockAuthState.userId } });
      await prisma.mediaRoot.deleteMany({ where: { ownerId: mockAuthState.userId } });
      await prisma.user.deleteMany({ where: { id: mockAuthState.userId } });
    }
    if (tempRoot) {
      await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("GET preserves historical YOUTUBE_THUMBNAIL prompts without forcing baked-in headline directives", async () => {
    const req = new NextRequest(`http://localhost/api/projects/${historicalProjectId}/thumbnail`);
    const res = await GET(req, { params: Promise.resolve({ projectId: historicalProjectId }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.thumbnail.prompt).toBe(
      "Historical saved Game Boy tempura artwork prompt without text overlay.",
    );
    expect(json.data.launchKit.concepts.OBJECT_VS_FINAL_DISH).toBeDefined();
    expect(json.data.launchKit.concepts.EXTREME_MACRO_TRANSFORMATION).toBeDefined();
    expect(json.data.launchKit.concepts.CHARACTER_PRESENTATION).toBeDefined();
    expect(json.data.launchKit.concepts.PURE_DISH_HERO).toBeDefined();
  });

  it("PATCH persists concept selection, user-confirmed credits, and configurable disclosures", async () => {
    const req = new NextRequest(`http://localhost/api/projects/${newProjectId}/thumbnail`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        concept: "OBJECT_VS_FINAL_DISH",
        aspectRatio: "16:9",
        launchOptions: {
          confirmedCredits: ["Audio by Binaural Lab"],
          safetyDisclaimer: { enabled: true, customText: "ARTWORK ONLY — DO NOT EAT." },
          syntheticDisclosure: { enabled: true },
        },
      }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ projectId: newProjectId }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.thumbnail.concept).toBe("OBJECT_VS_FINAL_DISH");
    expect(json.data.launchKit.confirmedCredits).toEqual(["Audio by Binaural Lab"]);
    expect(json.data.launchKit.youtube.description).toContain("Audio by Binaural Lab");
    expect(json.data.launchKit.youtube.description).toContain("ARTWORK ONLY — DO NOT EAT.");
    expect(json.data.metadataValidation.isValid).toBe(true);
  });

  it("POST generates text-free thumbnail artwork using mocked image provider for each concept", async () => {
    const req = new NextRequest(`http://localhost/api/projects/${newProjectId}/thumbnail`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        concept: "EXTREME_MACRO_TRANSFORMATION",
        aspectRatio: "16:9",
        headlineText: "DO NOT EAT THIS!",
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ projectId: newProjectId }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.thumbnail.concept).toBe("EXTREME_MACRO_TRANSFORMATION");
    expect(json.data.thumbnail.headlineText).toBe("DO NOT EAT THIS!");
    expect(json.data.thumbnail.prompt).toContain("Strictly text-free base artwork");
    expect(json.data.thumbnail.prompt).not.toContain("DO NOT EAT THIS!");
    expect(json.data.metadataValidation.isValid).toBe(true);
  });
});
