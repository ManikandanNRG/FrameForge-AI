import { describe, it, expect } from "vitest";
import {
  WorkflowRegistry,
  createCustomWorkflowModule,
  defaultWorkflowRegistry,
  getWorkflowModule,
  listWorkflowModules,
  recommendWorkflowModuleForIdea,
  registerWorkflowModule,
  resolveProjectCreativeProfile,
  resolveSeriesCreativeProfile,
  type CreativeProfile,
} from "@/lib/workflows";

describe("Phase 1 — Workflow Architecture & Profile Isolation", () => {
  it("lists all built-in workflow modules cleanly", () => {
    const ids = listWorkflowModules().map((w) => w.id);
    expect(ids).toContain("inedible-kitchen");
    expect(ids).toContain("ghibli-storytelling");
    expect(ids).toContain("historical-documentary");
    expect(ids).toContain("wildlife-documentary");
    expect(ids).toContain("general-cinema");
  });

  it("isolates Ghibli storytelling so it never receives Inedible Kitchen or Shadow Alchemist defaults", () => {
    const resolved = resolveProjectCreativeProfile({
      title: "The Relay of Dreams",
      genre: "Kids & Children Entertainment",
      visualStyle: "GHIBLI_ANIME",
      dialogueMode: "VOICEOVER",
      sourceIdea:
        "A cheerful kids sports day race in a whimsical Studio Ghibli countryside meadow",
    });

    expect(resolved.module.id).toBe("ghibli-storytelling");
    expect(resolved.profile.characterIdentity.leadCharacterName).toBeUndefined();
    expect(resolved.profile.characterIdentity.wardrobeLock || "").not.toMatch(
      /Shadow\s*Alchemist|goggles|half-mask/i,
    );
    expect(resolved.profile.audio.mode).toBe("VOICEOVER");
    expect(resolved.profile.audio.allowNarration).toBe(true);

    const directives = resolved.module.getPromptDirectives(resolved.profile);
    expect(directives.allowCulinaryAsmrRules).toBe(false);
    expect(directives.allowInedibleObjectRules).toBe(false);
    expect(directives.storySystemDirectives.join(" ")).not.toMatch(/inedible|cleaver|wok|asmr/i);
  });

  it("isolates Historical Documentary so it never receives culinary or ASMR directives", () => {
    const resolved = resolveProjectCreativeProfile({
      title: "Pudukkottai Chronicles",
      genre: "Historical / Period / Cultural",
      visualStyle: "VINTAGE_FILM",
      dialogueMode: "VOICEOVER",
      sourceIdea:
        "I need to show the old years Pudukkottai city in 1900 years (vintage) across city streets.",
    });

    expect(resolved.module.id).toBe("historical-documentary");
    expect(resolved.profile.audio.mode).toBe("VOICEOVER");
    expect(resolved.profile.launchRequirements.requiresSafetyDisclaimer).toBe(false);

    const directives = resolved.module.getPromptDirectives(resolved.profile);
    expect(directives.allowCulinaryAsmrRules).toBe(false);
    expect(directives.allowInedibleObjectRules).toBe(false);
    expect(directives.storySystemDirectives.join(" ")).not.toMatch(/culinary|asmr|inedible/i);
  });

  it("isolates Wildlife Documentary so it never receives culinary or ASMR directives and allows non-human subjects", () => {
    const resolved = resolveProjectCreativeProfile({
      title: "கும்கி காலீம்: ஒரு லெஜண்ட் வரலாறு அழியக்கூடாது! (Kumki Kaleem Memorial)",
      genre: "DOCUMENTARY",
      visualStyle: "DOCUMENTARY_CINEMATIC",
      dialogueMode: "VOICEOVER",
      sourceIdea:
        "Official proposal to establish the Kumki Kaleem Memorial & Elephant Heritage Gallery at Kozhikamuthi Elephant Camp, Anamalai Tiger Reserve.",
    });

    expect(resolved.module.id).toBe("wildlife-documentary");
    expect(resolved.profile.characterIdentity.requiresHumanCharacter).toBe(false);
    expect(resolved.profile.audio.mode).toBe("VOICEOVER");
    expect(resolved.profile.visualStyle).toBe("DOCUMENTARY_CINEMATIC");

    const directives = resolved.module.getPromptDirectives(resolved.profile);
    expect(directives.allowCulinaryAsmrRules).toBe(false);
    expect(directives.allowInedibleObjectRules).toBe(false);
    expect(directives.storySystemDirectives.join(" ")).not.toMatch(/culinary|asmr|inedible/i);
  });

  it("preserves Inedible Kitchen rules and PURE_ASMR_FOLEY audio policy without automatic narration or dialogue", () => {
    const series = {
      id: "cmwk5nx8o0001u8rs8olqax29",
      slug: "inedible-tech-asmr",
      title: "The Shadow Alchemist — Inedible ASMR",
      visualStyle: "CULINARY_MACRO_ASMR",
      genre: "Culinary & Cooking ASMR",
      dialogueMode: "PURE_ASMR_FOLEY",
      aspectRatio: "PORTRAIT_9_16",
      targetRuntime: 20,
    };

    const resolvedSeries = resolveSeriesCreativeProfile(series);
    expect(resolvedSeries.module.id).toBe("inedible-kitchen");
    expect(resolvedSeries.profile.audio.mode).toBe("PURE_ASMR_FOLEY");
    expect(resolvedSeries.profile.audio.allowNarration).toBe(false);
    expect(resolvedSeries.profile.audio.allowDialogue).toBe(false);

    const episode = resolveProjectCreativeProfile(
      {
        title: "Episode 7: The Mountain Quartz & Granite Stones Idiyappam Feast (ASMR)",
        genre: "Culinary & Cooking ASMR",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 60,
        sourceIdea:
          "The Shadow Alchemist harvests raw white quartz crystal boulders and steams translucent silica glass noodle nests.",
      },
      series,
    );

    expect(episode.module.id).toBe("inedible-kitchen");
    expect(episode.profile.audio.mode).toBe("PURE_ASMR_FOLEY");
    expect(episode.profile.audio.allowNarration).toBe(false);
    expect(episode.profile.audio.allowDialogue).toBe(false);
    expect(episode.profile.characterIdentity.leadCharacterName).toBe("The Shadow Alchemist");
    expect(episode.module.getPromptDirectives(episode.profile).allowInedibleObjectRules).toBe(true);
  });

  it("routes ambiguous legacy projects #4 and #8 to general-cinema without Inedible Kitchen rules", () => {
    // Project #4 — The Potter's Clay
    const pottersClay = resolveProjectCreativeProfile({
      title: "The Potter's Clay (மண் வாசம்)",
      genre: "Documentary Drama",
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      dialogueMode: "DIALOGUE",
      sourceIdea:
        "An elderly traditional terracotta artisan and his granddaughter prepare their clay sculptures before the annual Tamil village festival.",
    });
    expect(pottersClay.module.id).toBe("general-cinema");
    expect(pottersClay.profile.visualStyle).toBe("PHOTOREALISTIC_CINEMATIC");
    expect(pottersClay.profile.audio.mode).toBe("CHARACTER_DIALOGUE");
    expect(pottersClay.profile.legacyDialogueMode).toBe("DIALOGUE");

    // Project #8 — Midnight Garlic Butter Ribeye (real food culinary ASMR, NOT Inedible Kitchen)
    const ribeye = resolveProjectCreativeProfile({
      title: "Midnight Garlic Butter Ribeye & Crispy Herb Potatoes (ASMR)",
      genre: "Culinary & Cooking ASMR",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogueMode: "NO_DIALOGUE",
      sourceIdea:
        "Midnight cooking ASMR. A master chef prepares a thick marbled ribeye steak with foaming golden garlic butter, fresh rosemary sprigs, and crispy crushed baby potatoes.",
    });
    expect(ribeye.module.id).toBe("general-cinema");
    expect(ribeye.profile.visualStyle).toBe("CULINARY_MACRO_ASMR");
    expect(ribeye.profile.legacyDialogueMode).toBe("NO_DIALOGUE");
    expect(ribeye.module.getPromptDirectives(ribeye.profile).allowInedibleObjectRules).toBe(false);
    expect(ribeye.profile.characterIdentity.leadCharacterName).toBeUndefined();
  });

  it("supports all four independent audio modes per project on non-inedible workflows", () => {
    const modes = ["PURE_ASMR_FOLEY", "VOICEOVER", "CHARACTER_DIALOGUE", "HYBRID"] as const;
    for (const mode of modes) {
      const resolved = resolveProjectCreativeProfile({
        title: `Audio Test (${mode})`,
        visualStyle: "GHIBLI_ANIME",
        creativeProfileJson: JSON.stringify({
          audio: { mode },
        }),
      });
      expect(resolved.module.id).toBe("ghibli-storytelling");
      expect(resolved.profile.audio.mode).toBe(mode);
      if (mode === "HYBRID") {
        expect(resolved.profile.audio.allowNarration).toBe(true);
        expect(resolved.profile.audio.allowDialogue).toBe(true);
        expect(resolved.profile.audio.allowFoley).toBe(true);
        expect(resolved.profile.audio.allowMusic).toBe(true);
      }
    }
  });

  it("prioritizes explicit CreativeProfile audio override > legacy dialogueMode > workflow default without converting DIALOGUE to VOICEOVER", () => {
    // Legacy DIALOGUE on Ghibli (whose workflow default is VOICEOVER) must stay CHARACTER_DIALOGUE
    const ghibliWithLegacyDialogue = resolveProjectCreativeProfile({
      title: "Ghibli Dialogue Test",
      visualStyle: "GHIBLI_ANIME",
      dialogueMode: "DIALOGUE",
    });
    expect(ghibliWithLegacyDialogue.module.id).toBe("ghibli-storytelling");
    expect(ghibliWithLegacyDialogue.profile.audio.mode).toBe("CHARACTER_DIALOGUE");

    // Explicit CreativeProfile override takes priority over legacy dialogueMode
    const ghibliOverridden = resolveProjectCreativeProfile({
      title: "Ghibli Override Test",
      visualStyle: "GHIBLI_ANIME",
      dialogueMode: "DIALOGUE",
      creativeProfileJson: JSON.stringify({ audio: { mode: "HYBRID" } }),
    });
    expect(ghibliOverridden.profile.audio.mode).toBe("HYBRID");

    // Legacy dialogueMode on Inedible Kitchen takes priority over default when present
    const inedibleExplicitLegacy = resolveProjectCreativeProfile({
      title: "Inedible Legacy Dialogue Test",
      workflowModule: "inedible-kitchen",
      dialogueMode: "VOICEOVER",
    });
    expect(inedibleExplicitLegacy.profile.audio.mode).toBe("VOICEOVER");
  });

  it("allows registering and resolving a custom declarative workflow without modifying universal engine files", () => {
    const isolatedRegistry = new WorkflowRegistry();
    for (const m of defaultWorkflowRegistry.list()) {
      isolatedRegistry.register(m);
    }

    const baseGeneral = getWorkflowModule("general-cinema")!.defaultProfile;
    const sciFiProfile: CreativeProfile = {
      ...baseGeneral,
      workflowModuleId: "sci-fi-anthology",
      genre: "Sci-Fi Anthology",
      visualStyle: "FANTASY_CONCEPT_ART",
      audio: {
        ...baseGeneral.audio,
        mode: "HYBRID",
      },
      isCustomWorkflow: true,
    };

    const customMod = createCustomWorkflowModule({
      id: "sci-fi-anthology",
      displayName: "Sci-Fi Anthology",
      profile: sciFiProfile,
      storySystemDirectives: ["Maintain hard sci-fi technological causality."],
    });
    registerWorkflowModule(customMod, isolatedRegistry);

    const resolved = resolveProjectCreativeProfile(
      {
        title: "Orbital Relay 9",
        workflowModule: "sci-fi-anthology",
        sourceIdea: "A deep-space relay engineer decodes a signal from a derelict probe.",
      },
      null,
      isolatedRegistry,
    );

    expect(resolved.module.id).toBe("sci-fi-anthology");
    expect(resolved.profile.audio.mode).toBe("HYBRID");
    expect(resolved.module.getPromptDirectives(resolved.profile).allowInedibleObjectRules).toBe(false);
    expect(resolved.module.getPromptDirectives(resolved.profile).storySystemDirectives).toContain(
      "Maintain hard sci-fi technological causality.",
    );
  });

  it("recommends the right workflow module during idea analysis", () => {
    expect(
      recommendWorkflowModuleForIdea("Cooking a mechanical keyboard into crispy stir-fry noodles"),
    ).toBe("inedible-kitchen");
    expect(
      recommendWorkflowModuleForIdea("Studio Ghibli meadow sports race for kids"),
    ).toBe("ghibli-storytelling");
    expect(
      recommendWorkflowModuleForIdea("Wild tiger sanctuary conservation documentary"),
    ).toBe("wildlife-documentary");
    expect(
      recommendWorkflowModuleForIdea("1900s vintage historical city reconstruction"),
    ).toBe("historical-documentary");
    expect(
      recommendWorkflowModuleForIdea("Midnight garlic butter ribeye steak cooking ASMR"),
    ).toBe("general-cinema");
  });
});
