import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { DEFAULT_CHANNEL_PRESETS, formatChannelPromptRules } from "@/lib/series/channel-presets";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { compileCinematicPrompt } from "@/lib/story/prompt-compiler";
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

  it("inherits cinemascenescetch 2D sketch & Tamil kids group dance rules without cooking leakage", async () => {
    const dancePreset = DEFAULT_CHANNEL_PRESETS.find((c) => c.title === "cinemascenescetch")!;
    const danceChannel = await prisma.series.create({
      data: {
        ownerId: mockOwner.id,
        title: dancePreset.title,
        slug: `${dancePreset.slug}-${Date.now()}`,
        description: dancePreset.description,
        workflowModule: dancePreset.workflowModule,
        visualStyle: dancePreset.visualStyle,
        genre: dancePreset.genre,
        tone: dancePreset.tone,
        dialogueMode: dancePreset.dialogueMode,
        aspectRatio: dancePreset.aspectRatio,
        targetRuntime: dancePreset.targetRuntime,
        storyLanguage: dancePreset.storyLanguage,
        defaultStudioEnvironment: dancePreset.defaultStudioEnvironment,
        creativeProfileJson: JSON.stringify(dancePreset.creativeProfileOverrides),
      },
    });

    const req = new NextRequest("http://localhost/api/projects", {
      method: "POST",
      body: JSON.stringify({
        title: "Chinna Chinna Aasai Kids Dance Sketch",
        sourceIdea: "Five joyful children in colorful traditional attire dance together to an upbeat Tamil song.",
        seriesId: danceChannel.id,
      }),
    });
    const res = await createProjectRoute(req, { params: Promise.resolve({}) } as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    const proj = json.data.project;
    expect(proj.seriesId).toBe(danceChannel.id);
    expect(proj.visualStyle).toBe("CARTOON_2D");
    expect(proj.dialogueMode).toBe("HYBRID");
    expect(proj.storyLanguage).toBe("Tamil");
    expect(proj.aspectRatio).toBe("LANDSCAPE_16_9");

    const resolved = resolveProjectCreativeProfile(proj, danceChannel);
    const rules = formatChannelPromptRules(resolved.profile, danceChannel.title);
    expect(rules).toContain('Channel "cinemascenescetch"');

    const promptBundle = compileCinematicPrompt({
      actionDescription:
        "Five animated children spin and clap together in synchronized dance choreography to upbeat Tamil folk beats.",
      shotSize: "Wide Group Shot",
      visualStyle: proj.visualStyle,
      genre: resolved.profile.genre,
      sourceIdea: proj.sourceIdea,
      storyLanguage: proj.storyLanguage,
      channelName: danceChannel.title,
      channelRules: rules,
    });

    expect(promptBundle.fluxStillPrompt).toContain("hand-drawn 2D sketch");
    expect(promptBundle.fluxStillPrompt).toContain("Channel Rulebook (cinemascenescetch)");
    expect(promptBundle.googleFlowPrompt).toContain("Kids Tamil Song Dance Sketch Continuity");
    expect(promptBundle.googleFlowPrompt.toLowerCase()).not.toContain("culinary");
    expect(promptBundle.googleFlowPrompt).not.toContain("The Shadow Alchemist");
  });
});
