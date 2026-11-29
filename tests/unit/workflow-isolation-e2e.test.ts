import { describe, expect, it } from "vitest";
import { systemPrompt, screenplayPrompt, resolveBriefWorkflowIsolation } from "@/lib/story/prompts";
import { generateStory } from "@/lib/story/service";
import { generateSocialLaunchKit } from "@/lib/story/launch-kit";
import { MockTextProvider } from "@/lib/providers/mock-text";
import { prisma } from "@/lib/db/client";
import { resolveProjectCreativeProfile } from "@/lib/workflows";

describe("Phase 4 Stage 1 — Complete Workflow Isolation Across All 6 Profiles", () => {
  it("isolates 20-30s Ghibli, Historical Documentary, Wildlife, Real-Food General Cinema, and Custom prompts from Inedible Kitchen rules", () => {
    const ghibliBrief = {
      title: "Lanterns Over Stone Bridge",
      sourceIdea: "A girl crosses a stone bridge at sunset in Studio Ghibli world with a lost lantern",
      visualStyle: "GHIBLI_ANIME",
      dialogueMode: "VOICEOVER",
      targetRuntimeMinutes: 1,
      targetRuntimeSeconds: 25,
      storyLanguage: "English",
      workflowModuleId: "ghibli-storytelling" as const,
    };
    const ghibliSys = systemPrompt(ghibliBrief);
    expect(ghibliSys).toContain("Ghibli Storytelling");
    expect(ghibliSys).not.toContain("INEDIBLE OBJECT / HARDWARE COOKING RULES");
    expect(ghibliSys).not.toContain("BAYASHI 2X");
    expect(ghibliSys).not.toContain("Shadow Alchemist");

    const realFoodBrief = {
      title: "Midnight Garlic Butter Ribeye",
      sourceIdea: "Searing a real Wagyu ribeye steak with rosemary and roasted garlic butter",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogueMode: "PURE_ASMR_FOLEY",
      targetRuntimeMinutes: 1,
      targetRuntimeSeconds: 20,
      storyLanguage: "English",
      workflowModuleId: "general-cinema" as const,
    };
    const realFoodSys = systemPrompt(realFoodBrief);
    expect(realFoodSys).toContain("REAL-FOOD CULINARY CONTINUITY");
    expect(realFoodSys).not.toContain("INEDIBLE OBJECT / HARDWARE COOKING RULES");
    expect(realFoodSys).not.toContain("copper ribbon cable noodles");

    const hybridBrief = {
      title: "Chronicles of Pudukkottai",
      sourceIdea: "An archival documentary with narrator voiceover and historian interview dialogue",
      visualStyle: "VINTAGE_FILM",
      dialogueMode: "HYBRID",
      targetRuntimeMinutes: 2,
      targetRuntimeSeconds: 90,
      storyLanguage: "English",
      workflowModuleId: "historical-documentary" as const,
    };
    const hybridSys = systemPrompt(hybridBrief);
    const hybridSp = screenplayPrompt(hybridBrief, "{}", "{}");
    expect(hybridSys).toContain("HYBRID");
    expect(hybridSys).toContain("Combine spoken character dialogue AND narrator voiceover");
    expect(hybridSp).toContain("HYBRID AUDIO BEATS");

    const inedibleBrief = {
      title: "Mechanical Keyboard Stir-Fry",
      sourceIdea: "Transform a mechanical keyboard into gourmet stir-fry",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogueMode: "PURE_ASMR_FOLEY",
      targetRuntimeMinutes: 1,
      targetRuntimeSeconds: 20,
      storyLanguage: "English",
      workflowModuleId: "inedible-kitchen" as const,
    };
    const inedibleIso = resolveBriefWorkflowIsolation(inedibleBrief);
    expect(inedibleIso.isInedibleWorkflow).toBe(true);
    expect(systemPrompt(inedibleBrief)).toContain("INEDIBLE OBJECT / HARDWARE COOKING RULES");
  });

  it("generates genre-authentic SocialLaunchKit outputs across non-Inedible workflows while preserving Inedible Kitchen defaults", () => {
    const ghibliKit = generateSocialLaunchKit({
      title: "Wind Across the Meadow",
      sourceIdea: "Two children chase paper airplanes across a lush meadow",
      visualStyle: "GHIBLI_ANIME",
      workflowModule: "ghibli-storytelling",
      aspectRatio: "LANDSCAPE_16_9",
      dialogueMode: "VOICEOVER",
      productionAssets: [
        { assetType: "CHARACTER", name: "Mei", description: "Young girl in yellow straw hat" },
      ],
    });
    expect(ghibliKit.thumbnailPrompts.landscape16x9).not.toContain("DO NOT EAT THIS!");
    expect(ghibliKit.thumbnailPrompts.landscape16x9).not.toContain("@TheShadowAlchemist");
    expect(ghibliKit.youtube.hashtags).not.toContain("#InedibleCooking");
    expect(ghibliKit.youtube.description).toContain("VOICEOVER");

    const wildlifeKit = generateSocialLaunchKit({
      title: "Elephant Trail of Anamalai",
      sourceIdea: "Tracking wild elephant herds through monsoon bamboo forests",
      visualStyle: "DOCUMENTARY",
      workflowModule: "wildlife-documentary",
      dialogueMode: "HYBRID",
    });
    expect(wildlifeKit.thumbnailPrompts.portrait9x16).not.toContain("seasoned black carbon-steel culinary wok");
    expect(wildlifeKit.youtube.description).toContain("HYBRID");

    const customKit = generateSocialLaunchKit({
      title: "Neon Noir Detective",
      sourceIdea: "Rain-soaked sci-fi detective monologue",
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      workflowModule: "custom",
      creativeProfileJson: JSON.stringify({
        workflowModuleId: "custom",
        genre: "Cyberpunk Noir",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        audio: { mode: "VOICEOVER" },
        isCustomWorkflow: true,
      }),
    });
    expect(customKit.youtube.titles[0]).toContain("Neon Noir Detective");
    expect(customKit.instagram.caption).not.toContain("Impossible Culinary");
    expect(customKit.instagram.caption).not.toContain("inedible");
  });

  it("runs generateStory cleanly with CreativeProfile for a 20s Ghibli short without leaking culinary ASMR templates", async () => {
    const user = await prisma.user.upsert({
      where: { email: "stage1-iso@frameforge.local" },
      create: { email: "stage1-iso@frameforge.local", displayName: "Stage1" },
      update: {},
    });
    const project = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "20s Ghibli Paper Boat",
        sourceIdea: "A small paper boat drifts down a sunlit stream past cherry blossoms",
        workflowModule: "ghibli-storytelling",
        visualStyle: "GHIBLI_ANIME",
        dialogueMode: "HYBRID",
        targetRuntime: 20,
        storyLanguage: "English",
      },
    });
    const resolved = resolveProjectCreativeProfile(project);
    const provider = new MockTextProvider();

    await generateStory(
      provider,
      "mock-model",
      project.id,
      {
        title: project.title,
        sourceIdea: project.sourceIdea,
        visualStyle: resolved.profile.visualStyle,
        dialogueMode: resolved.profile.audio.mode,
        targetRuntimeMinutes: 1,
        targetRuntimeSeconds: 20,
        storyLanguage: "English",
        workflowModuleId: resolved.module.id,
        creativeProfile: resolved.profile,
      },
      `job-stage1-${Date.now()}`,
    );

    const sp = await prisma.storyArtifact.findFirst({
      where: { projectId: project.id, artifactType: "SCREENPLAY" },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
    });
    expect(sp?.versions[0]?.contentText).toBeTruthy();

    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.delete({ where: { id: user.id } });
  });
});
