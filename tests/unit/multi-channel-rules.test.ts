import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { DEFAULT_CHANNEL_PRESETS, formatChannelPromptRules } from "@/lib/series/channel-presets";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { compileCinematicPrompt } from "@/lib/story/prompt-compiler";
import { buildCinemaSketchPromptPack } from "@/lib/story/sketch-prompt";
import { SKETCH_ASPECT_DIMENSIONS } from "@/lib/media/sketch-renderer";
import { systemPrompt } from "@/lib/story/prompts";

const mockOwner = vi.hoisted(() => ({ id: "test-owner-channels" }));
vi.mock("@/lib/auth/session", () => ({
  requireUserId: vi.fn(async () => mockOwner.id),
}));

import { POST as createProjectRoute } from "@/app/api/projects/route";

describe("Multi-Channel Rulebooks & Project Creation Inheritance", () => {
  beforeEach(async () => {
    await prisma.shot.deleteMany({ where: { scene: { project: { ownerId: mockOwner.id } } } });
    await prisma.scene.deleteMany({ where: { project: { ownerId: mockOwner.id } } });
    await prisma.project.deleteMany({ where: { ownerId: mockOwner.id } });
    await prisma.series.deleteMany({ where: { ownerId: mockOwner.id } });
    await prisma.user.deleteMany({ where: { id: mockOwner.id } });

    await prisma.user.create({
      data: { id: mockOwner.id, email: "channels@test.local", displayName: "Channel Creator" },
    });
  });

  afterEach(async () => {
    await prisma.shot.deleteMany({ where: { scene: { project: { ownerId: mockOwner.id } } } });
    await prisma.scene.deleteMany({ where: { project: { ownerId: mockOwner.id } } });
    await prisma.project.deleteMany({ where: { ownerId: mockOwner.id } });
    await prisma.series.deleteMany({ where: { ownerId: mockOwner.id } });
    await prisma.user.deleteMany({ where: { id: mockOwner.id } });
  });

  it("inherits TVKadviser channel rules cleanly and injects Channel Rulebook into story & scene prompts", async () => {
    const tvkPreset = DEFAULT_CHANNEL_PRESETS.find((c) => c.title === "TVKadviser")!;
    const tvkChannel = await prisma.series.create({
      data: {
        ownerId: mockOwner.id,
        title: tvkPreset.title,
        slug: `${tvkPreset.slug}-${Date.now()}`,
        description: tvkPreset.description,
        workflowModule: tvkPreset.workflowModule,
        visualStyle: tvkPreset.visualStyle,
        genre: tvkPreset.genre,
        tone: tvkPreset.tone,
        dialogueMode: tvkPreset.dialogueMode,
        aspectRatio: tvkPreset.aspectRatio,
        targetRuntime: tvkPreset.targetRuntime,
        storyLanguage: tvkPreset.storyLanguage,
        defaultStudioEnvironment: tvkPreset.defaultStudioEnvironment,
        creativeProfileJson: JSON.stringify(tvkPreset.creativeProfileOverrides),
      },
    });

    const req = new NextRequest("http://localhost/api/projects", {
      method: "POST",
      body: JSON.stringify({
        title: "Municipal Water Pipe Leakage Concept",
        sourceIdea: "Citizens suffer from broken water main in Ward 14; propose smart valve monitoring to govt.",
        seriesId: tvkChannel.id,
      }),
    });
    const res = await createProjectRoute(req, { params: Promise.resolve({}) } as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    const proj = json.data.project;
    expect(proj.seriesId).toBe(tvkChannel.id);
    expect(proj.workflowModule).toBe("general-cinema");
    expect(proj.visualStyle).toBe("PHOTOREALISTIC_CINEMATIC");
    expect(proj.storyLanguage).toBe("Tamil");
    expect(proj.aspectRatio).toBe("PORTRAIT_9_16");

    const resolved = resolveProjectCreativeProfile(proj, tvkChannel);
    const rules = formatChannelPromptRules(resolved.profile, tvkChannel.title);
    expect(rules).toContain('Channel "TVKadviser"');

    const storySys = systemPrompt({
      title: proj.title,
      sourceIdea: proj.sourceIdea,
      genre: resolved.profile.genre,
      visualStyle: resolved.profile.visualStyle,
      dialogueMode: resolved.profile.audio.mode,
      targetRuntimeMinutes: 1,
      storyLanguage: proj.storyLanguage,
      workflowModuleId: resolved.module.id,
      creativeProfile: resolved.profile,
    });
    expect(storySys).toContain("public-interest");

    const promptBundle = compileCinematicPrompt({
      actionDescription: "Resident points to overflowing broken water pipe at street corner.",
      shotSize: "Medium Shot",
      visualStyle: proj.visualStyle,
      genre: resolved.profile.genre,
      dialogue: 'Resident: "தண்ணீர் வீணாகுது சார்!"',
      storyLanguage: proj.storyLanguage,
      channelName: tvkChannel.title,
      channelRules: rules,
    });
    expect(promptBundle.fluxStillPrompt).toContain("Channel Rulebook (TVKadviser)");
    expect(promptBundle.googleFlowPrompt).toContain("Channel Rulebook (TVKadviser)");
    expect(promptBundle.videoMotionPrompt).toContain("Audio & Spoken Dialogue (Tamil)");
    expect(promptBundle.videoMotionPrompt).toContain("தண்ணீர் வீணாகுது சார்!");
    expect(promptBundle.fluxStillPrompt).not.toContain("The Shadow Alchemist");
  });

  it("inherits cinemascenescetch 9:16 Tamil cinema sketch & plotter rules without cooking leakage", async () => {
    const sketchPreset = DEFAULT_CHANNEL_PRESETS.find((c) => c.title === "cinemascenescetch")!;
    const sketchChannel = await prisma.series.create({
      data: {
        ownerId: mockOwner.id,
        title: sketchPreset.title,
        slug: `${sketchPreset.slug}-${Date.now()}`,
        description: sketchPreset.description,
        workflowModule: sketchPreset.workflowModule,
        visualStyle: sketchPreset.visualStyle,
        genre: sketchPreset.genre,
        tone: sketchPreset.tone,
        dialogueMode: sketchPreset.dialogueMode,
        aspectRatio: sketchPreset.aspectRatio,
        targetRuntime: sketchPreset.targetRuntime,
        storyLanguage: sketchPreset.storyLanguage,
        defaultStudioEnvironment: sketchPreset.defaultStudioEnvironment,
        creativeProfileJson: JSON.stringify(sketchPreset.creativeProfileOverrides),
      },
    });

    const req = new NextRequest("http://localhost/api/projects", {
      method: "POST",
      body: JSON.stringify({
        title: "96 Kadhale Kadhale — 3-Panel Train Sketch",
        sourceIdea: "Vertical 3-panel hand-drawn Tamil cinema sketch of Ram and Janu meeting on a train.",
        seriesId: sketchChannel.id,
      }),
    });
    const res = await createProjectRoute(req, { params: Promise.resolve({}) } as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    const proj = json.data.project;
    expect(proj.seriesId).toBe(sketchChannel.id);
    expect(proj.visualStyle).toBe("WATERCOLOR");
    expect(proj.dialogueMode).toBe("NO_DIALOGUE");
    expect(proj.storyLanguage).toBe("Tamil");
    expect(proj.aspectRatio).toBe("PORTRAIT_9_16");

    const resolved = resolveProjectCreativeProfile(proj, sketchChannel);
    const rules = formatChannelPromptRules(resolved.profile, sketchChannel.title);
    expect(rules).toContain('Channel "cinemascenescetch"');

    const promptBundle = compileCinematicPrompt({
      actionDescription:
        "Vertical 3-panel pencil and colored-pencil illustration of two nostalgic Tamil lovers standing inside a vintage train carriage.",
      shotSize: "Vertical 3-Panel Split",
      visualStyle: proj.visualStyle,
      genre: resolved.profile.genre,
      sourceIdea: proj.sourceIdea,
      storyLanguage: proj.storyLanguage,
      channelName: sketchChannel.title,
      channelRules: rules,
    });

    expect(promptBundle.fluxStillPrompt).toContain("hand-drawn graphite pencil");
    expect(promptBundle.fluxStillPrompt).toContain("Channel Rulebook (cinemascenescetch)");
    expect(promptBundle.googleFlowPrompt).toContain("Cinema Scene Sketch Continuity");
    expect(promptBundle.googleFlowPrompt.toLowerCase()).not.toContain("culinary");
    expect(promptBundle.googleFlowPrompt).not.toContain("The Shadow Alchemist");
  });

  it("buildCinemaSketchPromptPack returns instant 9:16 3-panel & portrait art prompts without culinary leakage", () => {
    const threePanel = buildCinemaSketchPromptPack({
      songOrMovie: "Ennai Kanavillaye Netrodu (Kadhal Desam)",
      characterFocus: "Vineeth & Tabu nostalgic rain look",
      panelLayout: "3-panel",
    });
    expect(threePanel.imagePrompt).toContain("THREE stacked horizontal cinema panels");
    expect(threePanel.imagePrompt).toContain("9:16");
    expect(threePanel.youtubeTitle).toContain("Ennai Kanavillaye Netrodu");
    expect(threePanel.youtubeDescription).toContain("YouTube Shorts Audio Library");
    expect(threePanel.imagePrompt.toLowerCase()).not.toContain("cleaver");
    expect(threePanel.imagePrompt).not.toContain("The Shadow Alchemist");

    const portrait = buildCinemaSketchPromptPack({
      songOrMovie: "Vathikuchi Pathikadhuda (Dheena)",
      panelLayout: "portrait",
    });
    expect(portrait.imagePrompt).toContain("charcoal & colored-pencil cinema portrait");
    expect(portrait.imagePrompt).not.toContain("THREE stacked");
  });

  it("SKETCH_ASPECT_DIMENSIONS maps 9:16, 16:9, and 1:1 to exact 1080p dimensions", () => {
    expect(SKETCH_ASPECT_DIMENSIONS["9:16"]).toEqual({ width: 1080, height: 1920 });
    expect(SKETCH_ASPECT_DIMENSIONS["16:9"]).toEqual({ width: 1920, height: 1080 });
    expect(SKETCH_ASPECT_DIMENSIONS["1:1"]).toEqual({ width: 1080, height: 1080 });
  });
});
