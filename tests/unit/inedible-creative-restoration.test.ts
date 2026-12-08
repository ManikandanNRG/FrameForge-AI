import { describe, expect, it } from "vitest";
import {
  INEDIBLE_KITCHEN_DEFAULT_PROFILE,
  isInedibleKitchenIdea,
  resolveProjectCreativeProfile,
} from "@/lib/workflows";
import {
  INEDIBLE_40S_SIX_STAGE_STRUCTURE,
  INEDIBLE_60S_EIGHT_STAGE_STRUCTURE,
  listEpisodeStructurePresets,
  resolveEpisodeStructure,
} from "@/lib/workflows/inedible/structures";
import {
  discoverTransformationDesignDeterministic,
  planScenesAndClipsFromTransformation,
  validateTransformationDesign,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  generateScenesFromTransformationDesign,
  resolveDishEquipmentKit,
} from "@/lib/story/inedible-pipeline";
import { resolveContinuityFromInputs } from "@/lib/production/continuity-resolver";
import { compileTransformationClipsToProductionPlan } from "@/lib/production/clip-compiler";
import { compileCinematicPrompt, compileDualHookPrompts } from "@/lib/story/prompt-compiler";
import { buildHollywoodOpeningSpectacle } from "@/lib/story/world-engine";
import { auditRapidAsmrProject } from "@/lib/story/rapid-asmr-qc";
import { generateSocialLaunchKit } from "@/lib/story/launch-kit";

const TYPEWRITER_IDEA =
  "A vintage mechanical typewriter is transformed into an extraordinary futuristic chocolate machine dessert";

describe("Inedible Kitchen Creative Workflow Restoration (RC-1 through RC-8)", () => {
  it("detects vintage typewriter chocolate transformation as inedible-kitchen and resolves chocolatier cookware", () => {
    expect(isInedibleKitchenIdea(TYPEWRITER_IDEA)).toBe(true);

    const kit = resolveDishEquipmentKit({
      dishName: "Futuristic Chocolate Machine Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      heroObject: "Vintage Mechanical Typewriter",
    });

    expect(kit.mainCookingVessel.toLowerCase()).toContain("chocolate");
    expect(kit.mainCookingVessel.toLowerCase()).toContain("kettle");
    expect(kit.searingVessel.toLowerCase()).toContain("bain-marie");
    expect(kit.prepTools.toLowerCase()).toContain("marble");
    expect(kit.servingPlatter.toLowerCase()).toContain("slate");
  });

  it("derives traceable dismantling, prep, and cooking choreography while sanitizing 'None' vessels", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Episode 10: Vintage Mechanical Typewriter Futuristic Chocolate Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      dishNameOverride: "Futuristic Chocolate Machine Dessert",
      comparisonTable: [
        {
          realElement: "Tempered Dark-Chocolate Keycap Truffles",
          inedibleCounterpart: "circular glass and brass typewriter keys",
          cookingMethod: "Dice keys cleanly, dip in ganache & temper on chilled marble",
        },
        {
          realElement: "Rolled Espresso-Cocoa Wafer Ribbons",
          inedibleCounterpart: "dual-spool woven ink ribbon",
          cookingMethod: "Unspool bands, slice into strips & glaze in chocolate kettle",
        },
      ],
      equipmentKit: {
        prepTools: "None",
        searingVessel: "N/A",
        mainCookingVessel: "None",
        utensils: "None",
        servingPlatter: "None",
      },
      structure: "inedible-40s-6stage",
      targetRuntimeSeconds: 40,
    });

    expect(design.heroObject.name).toBe("Vintage Mechanical Typewriter");
    expect(design.dish.equipmentKit.mainCookingVessel.toLowerCase()).toContain("kettle");
    expect(design.dish.equipmentKit.prepTools.toLowerCase()).not.toBe("none");

    // Traceability fields on components and ingredients
    for (const comp of design.components) {
      expect(comp.extractionMethod.length).toBeGreaterThan(10);
      expect(comp.preparationMethod?.length).toBeGreaterThan(10);
      expect(comp.progressiveVisualState?.length).toBeGreaterThan(10);
    }
    for (const ing of design.ingredients) {
      expect(ing.transformationMethod?.length).toBeGreaterThan(10);
      expect(ing.presentationRole?.length).toBeGreaterThan(10);
    }
    expect(design.ingredients.some((i) => i.name.includes("Tempered Dark-Chocolate Keycap Truffles"))).toBe(
      true,
    );

    const validation = validateTransformationDesign(design);
    expect(validation.isValid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    // Stage sequence includes opening slam/crack, extraction, culinary prep, cooking spectacle, assembly, reveal
    const stages = design.steps.map((s) => s.stageType);
    expect(stages).toEqual([
      "OBJECT_REVEAL",
      "EXTRACT",
      "TRANSFORM_PREP",
      "COOK_SPECTACLE",
      "ASSEMBLE_PLATE",
      "FINAL_REVEAL",
    ]);
    expect(design.steps[0].method.toLowerCase()).toMatch(/slam|crack/);
    expect(design.steps[2].method.toLowerCase()).toMatch(/chop|dice|crush|mill|shave|slice/);
    expect(design.steps[3].method.toLowerCase()).toMatch(/temper|whisk|torch|carameliz|ganache/);
  });

  it("rejects magical transmutation, missing dismantling/culinary actions, and 'None' cookware in validation", () => {
    const baseline = discoverTransformationDesignDeterministic({
      title: "Vintage Mechanical Typewriter",
      sourceIdea: TYPEWRITER_IDEA,
    });

    const brokenPassive: TransformationDesign = {
      ...structuredClone(baseline),
      dish: {
        ...baseline.dish,
        equipmentKit: {
          ...baseline.dish.equipmentKit,
          mainCookingVessel: "None",
        },
      },
      steps: [
        {
          id: "s1",
          order: 1,
          stageType: "OBJECT_REVEAL",
          title: "Show Object",
          station: "Bench",
          inputComponentIds: [baseline.components[0].id],
          inputIngredientIds: [],
          outputIngredientIds: [],
          method: "Keep the intact typewriter gleaming silently on the table",
          tools: ["gloves"],
          foleyCue: "Ambient room tone",
        },
        {
          id: "s2",
          order: 2,
          stageType: "TRANSFORM_PREP",
          title: "Magic Glow",
          station: "Bench",
          inputComponentIds: [baseline.components[0].id],
          inputIngredientIds: [],
          outputIngredientIds: [baseline.ingredients[0].id],
          method: "Cinematic tactile transmutation morphs into truffles without touching",
          tools: ["none"],
          foleyCue: "Shimmer",
        },
        {
          id: "s3",
          order: 3,
          stageType: "FINAL_REVEAL",
          title: "Display",
          station: "Showcase",
          inputComponentIds: [baseline.components[0].id],
          inputIngredientIds: [baseline.ingredients[0].id],
          outputIngredientIds: [],
          method: "Display finished dessert in static close-up",
          tools: ["gloves"],
          foleyCue: "Soft click",
        },
      ],
    };

    const report = validateTransformationDesign(brokenPassive);
    expect(report.isValid).toBe(false);
    const codes = report.errors.map((e) => e.code);
    expect(codes).toContain("MISSING_COOKING_EQUIPMENT");
    expect(codes).toContain("PASSIVE_OR_MAGICAL_CHOREOGRAPHY");
    expect(codes).toContain("MISSING_DISMANTLING_ACTIONS");
    expect(codes).toContain("MISSING_CULINARY_CHOREOGRAPHY");
  });

  it("allocates majority runtime to dismantling/prep/cooking and produces clean non-duplicated scenes & thumbnails", () => {
    const activeBudget = INEDIBLE_40S_SIX_STAGE_STRUCTURE.stages
      .filter((s) =>
        ["OBJECT_REVEAL", "EXTRACT", "TRANSFORM_PREP", "COOK_SPECTACLE"].includes(s.stageType),
      )
      .reduce((acc, s) => acc + s.targetDurationSeconds, 0);
    expect(activeBudget).toBeGreaterThanOrEqual(28);

    const design = discoverTransformationDesignDeterministic({
      title: "Episode 10: Vintage Mechanical Typewriter Chocolate Machine Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      dishNameOverride: "Futuristic Chocolate Machine Dessert",
      structure: "inedible-40s-6stage",
      targetRuntimeSeconds: 40,
    });

    const scriptResult = generateScenesFromTransformationDesign(design, {
      studioEnvironment: INEDIBLE_KITCHEN_DEFAULT_PROFILE.worldEnvironment,
      targetRuntime: 40,
      episodeNumber: 10,
      structure: "inedible-40s-6stage",
    });

    expect(scriptResult.scenes).toHaveLength(6);
    expect(scriptResult.scenes[0].action).not.toContain("Method:");
    expect(scriptResult.scenes[0].action).not.toContain("Tools & vessel:");
    // Early disassembly & prep scenes do not impose serving platter
    expect(scriptResult.scenes[0].action.toLowerCase()).not.toContain(
      design.dish.servingPlatter.toLowerCase(),
    );
    expect(scriptResult.scenes[1].action.toLowerCase()).not.toContain(
      design.dish.servingPlatter.toLowerCase(),
    );
    // Final reveal carries platter + raw contrast proof + thumbs up + safety notice
    expect(scriptResult.scenes[5].action).toContain(design.dish.servingPlatter);
    expect(scriptResult.scenes[5].action).toContain("[@TheShadowAlchemist]");
    expect(scriptResult.thumbnailPrompt.toLowerCase()).toMatch(/dismantl|cracking open/);
  });

  it("applies stage-aware continuity and tight macro hands framing without rosin-flux leakage", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      dishNameOverride: "Futuristic Chocolate Machine Dessert",
      structure: "inedible-40s-6stage",
    });

    const resolvedProfile = resolveProjectCreativeProfile({
      id: "proj-ep10-test",
      title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      visualStyle: "CULINARY_MACRO_ASMR",
      workflowModule: "inedible-kitchen",
    });

    const compiled = compileTransformationClipsToProductionPlan({
      design,
      sourceTransformationVersionId: "ver-1",
      resolvedProfile,
      assets: [
        {
          id: "char-1",
          assetType: "CHARACTER",
          name: "The Shadow Alchemist",
          description: "Masked culinary alchemist in vintage brass tinker goggles",
          attributes: JSON.stringify({
            wardrobeLock: INEDIBLE_KITCHEN_DEFAULT_PROFILE.characterIdentity.wardrobeLock,
          }),
        },
      ],
      project: {
        id: "proj-ep10-test",
        title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
        sourceIdea: TYPEWRITER_IDEA,
        aspectRatio: "PORTRAIT_9_16",
        targetRuntime: 40,
      },
    });

    const extractContinuity = resolveContinuityFromInputs({
      project: {
        id: "proj-ep10-test",
        title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
        sourceIdea: TYPEWRITER_IDEA,
        workflowModule: "inedible-kitchen",
      },
      shot: {
        id: "shot-extract",
        shotNumber: 1,
        actionDescription: "Disassemble brass keys with jeweler driver.",
      },
      scene: {
        sceneNumber: 2,
        heading: "INT. DISASSEMBLY STATION - MECHANICAL DISASSEMBLY & HARVEST",
      },
      assets: [],
      transformationDesign: design,
      stageType: "EXTRACT",
    });
    expect(extractContinuity.heroPropLock.toLowerCase()).toContain("disassembly stage");
    expect(extractContinuity.heroPropLock.toLowerCase()).not.toContain(
      design.dish.servingPlatter.toLowerCase(),
    );

    const prepShot = compiled.scenes[2]?.shots[0];
    expect(prepShot).toBeDefined();
    expect(prepShot!.imagePrompt).toContain("[@TheShadowAlchemist] (The Shadow Alchemist)");
    expect(prepShot!.imagePrompt.toLowerCase()).toContain("two matte black-gloved hands only");
    expect(prepShot!.imagePrompt.toLowerCase()).not.toContain("rosin flux");
    expect(prepShot!.videoPrompt.toLowerCase()).toContain("stage-aware progressive transformation");
    expect(prepShot!.videoPrompt.toLowerCase()).not.toContain("100% physical material integrity");

    // Legacy Episodes 1-7 strict material integrity preservation
    const soapBundle = compileCinematicPrompt({
      actionDescription: "Dual kothu blades chop translucent soap ribbons on sizzling iron tawa.",
      shotSize: "Macro Close-Up",
      cameraMovement: "Dynamic Macro Glide",
      heroObject: "Unbranded Tamil Market Laundry & Bath Soaps",
      visualStyle: "CULINARY_MACRO_ASMR",
      sourceIdea: "Tamil soaps transformed into Madurai Kothu Parotta",
    });
    expect(soapBundle.googleFlowPrompt).toContain("Maintain 100% physical material integrity");
  });

  it("passes Rapid ASMR QC and builds typewriter/chocolate LaunchKit without bulb false positives", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      dishNameOverride: "Futuristic Chocolate Machine Dessert",
      structure: "inedible-40s-6stage",
      targetRuntimeSeconds: 40,
    });
    const script = generateScenesFromTransformationDesign(design, {
      studioEnvironment: INEDIBLE_KITCHEN_DEFAULT_PROFILE.worldEnvironment,
      targetRuntime: 40,
      episodeNumber: 10,
      structure: "inedible-40s-6stage",
    });

    const qc = auditRapidAsmrProject(
      script.scenes.map((s) => ({
        sceneNumber: s.num,
        heading: s.heading,
        action: s.action,
        dialogue: "",
        audioScript: s.foley,
      })),
      {
        title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
        sourceIdea: TYPEWRITER_IDEA,
        visualStyle: "CULINARY_MACRO_ASMR",
        genre: "Culinary & Cooking ASMR",
      },
    );

    expect(qc.isApplicable).toBe(true);
    const progressionCheck = qc.checks.find((c) => c.checkId === "CULINARY_PROGRESSION");
    expect(progressionCheck?.passed).toBe(true);
    expect(qc.checks.some((c) => c.checkId === "INGREDIENT_DIVERSITY" && !c.passed)).toBe(false);

    const launchKit = generateSocialLaunchKit({
      id: "proj-ep10-test",
      title: "Vintage Mechanical Typewriter Chocolate Machine Dessert",
      sourceIdea: TYPEWRITER_IDEA,
      visualStyle: "CULINARY_MACRO_ASMR",
      workflowModule: "inedible-kitchen",
      scenes: script.scenes.map((s) => ({
        sceneNumber: s.num,
        heading: s.heading,
        actionSummary: s.action,
      })),
    });

    expect(launchKit.thumbnailPrompts.landscape16x9.toLowerCase()).toContain("typewriter");
    expect(launchKit.thumbnailPrompts.landscape16x9.toLowerCase()).toContain("chocolate");
    expect(launchKit.thumbnailPrompts.landscape16x9.toLowerCase()).toContain("kettle");
  });

  it("allows valid cold no-cook vessel-less transformations without leaking 'None', while differentiating savory vs dessert vs cold choreography", () => {
    const coldDesign = discoverTransformationDesignDeterministic({
      title: "Crystal Glass Prism Cold Sculpted Sashimi Mosaic",
      sourceIdea: "Transform a cut-crystal glass prism into a cold sculpted sashimi mosaic",
      dishNameOverride: "Cold Sculpted Sashimi Mosaic",
      comparisonTable: [
        {
          realElement: "Razor-sliced crystal nigiri petals",
          inedibleCounterpart: "faceted prism optical blocks",
          cookingMethod: "Razor-slice with ceramic sashimi knife and chill over crushed ice",
        },
      ],
      equipmentKit: {
        searingVessel: "None",
        mainCookingVessel: "None",
      },
    });

    expect(coldDesign.dish.equipmentKit.mainCookingVessel).toBe("None");
    const coldReport = validateTransformationDesign(coldDesign);
    expect(coldReport.isValid).toBe(true);
    expect(coldReport.errors).toHaveLength(0);

    const coldScript = generateScenesFromTransformationDesign(coldDesign, {
      studioEnvironment: INEDIBLE_KITCHEN_DEFAULT_PROFILE.worldEnvironment,
      targetRuntime: 30,
      episodeNumber: 11,
    });
    for (const sc of coldScript.scenes) {
      expect(sc.action).not.toMatch(/\b(?:None|N\/A|TBD)\b/);
    }
    expect(coldScript.thumbnailPrompt).not.toMatch(/\b(?:None|N\/A|TBD)\b/);

    const coldContinuity = resolveContinuityFromInputs({
      project: {
        id: "proj-cold-test",
        title: "Crystal Glass Prism Cold Sculpted Sashimi Mosaic",
        sourceIdea: "Transform a cut-crystal glass prism into a cold sculpted sashimi mosaic",
        workflowModule: "inedible-kitchen",
      },
      shot: {
        id: "shot-cold-prep",
        shotNumber: 1,
        actionDescription: "Slice prism petals cleanly over chilled stone board.",
      },
      assets: [],
      transformationDesign: coldDesign,
      stageType: "TRANSFORM_PREP",
    });
    expect(coldContinuity.heroPropLock).not.toMatch(/\b(?:None|N\/A|TBD)\b/);

    // Savory keyboard kothu gets street iron tawa / sizzling choreography instead of chocolate kettle or cold ice
    const savoryDesign = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Kothu Parotta",
      sourceIdea: "Transform a mechanical keyboard into street kothu parotta",
    });
    expect(savoryDesign.dish.equipmentKit.mainCookingVessel.toLowerCase()).toContain("tawa");
    expect(savoryDesign.steps[3].method.toLowerCase()).toMatch(/sear|tawa|toss/);
  });

  it("supports 60s 8-stage timelapse blueprint, vibrant colors, and scene-derived Biryani/Dessert hooks without 'dosa tawa'", () => {
    // Preset list stays backward-compatible while resolveEpisodeStructure supports 8-stage
    expect(listEpisodeStructurePresets().map((p) => p.id)).toEqual([
      "inedible-40s-6stage",
      "inedible-20s-rapid",
    ]);
    const eightSpec = resolveEpisodeStructure("inedible-60s-8stage");
    expect(eightSpec.stages).toHaveLength(8);
    expect(eightSpec.targetRuntimeSeconds).toBe(60);
    expect(eightSpec.stages.reduce((s, st) => s + (st.maxClipsPerScene ?? 0), 0)).toBe(24);
    expect(INEDIBLE_60S_EIGHT_STAGE_STRUCTURE.id).toBe("inedible-60s-8stage");

    // Verify distributing multiple TRANSFORM_PREP steps across 8-stage repeated slots
    const baseDesign = discoverTransformationDesignDeterministic({
      title: "Episode 8: The Cricket Bat & Crimson Ball Dum Biryani",
      sourceIdea: "Cricket bat and crimson leather cricket ball transformed into Dum Biryani",
    });
    const baseSteps = baseDesign.steps;
    const expandedDesign = {
      ...baseDesign,
      steps: [
        baseSteps[0],
        baseSteps[1],
        { ...baseSteps[2], id: "step_3a", order: 3, stageType: "TRANSFORM_PREP" as const, title: "Mixie Grind" },
        { ...baseSteps[2], id: "step_3b", order: 4, stageType: "TRANSFORM_PREP" as const, title: "Willow Shave" },
        { ...baseSteps[2], id: "step_3c", order: 5, stageType: "TRANSFORM_PREP" as const, title: "Kofta Dice" },
        { ...baseSteps[3], id: "step_6", order: 6, stageType: "COOK_SPECTACLE" as const },
        { ...baseSteps[4], id: "step_7", order: 7, stageType: "ASSEMBLE_PLATE" as const },
        { ...baseSteps[5], id: "step_8", order: 8, stageType: "FINAL_REVEAL" as const },
      ],
    };
    const planned8 = planScenesAndClipsFromTransformation(expandedDesign, {
      targetRuntimeSeconds: 60,
      structure: "inedible-60s-8stage",
    });
    expect(planned8).toHaveLength(8);

    // Vibrant product color & 4X timelapse video motion checks
    const beatBundle = compileCinematicPrompt({
      actionDescription:
        "Beat 1: [0:00-0:02] Cleave glossy crimson stitched leather cricket ball on bright oak block. Beat 2: [0:02-0:04] Peel bright chevron grip in 4X timelapse. Beat 3: [0:04-0:06] Shave bright honey-cream willow curls.",
      shotSize: "Macro Close-Up",
      cameraMovement: "Dynamic Macro Glide",
      heroObject: "High-Density Crimson Stitched Leather Cricket Ball & Bright Honey-Cream Willow Bat",
      visualStyle: "CULINARY_MACRO_ASMR",
      sourceIdea: "Crimson cricket ball and honey willow bat Dum Biryani",
    });
    expect(beatBundle.googleFlowPrompt).toContain("4X speed-ramped timelapse");
    expect(beatBundle.videoMotionPrompt).toContain("4X speed-ramped time-lapse");
    expect(beatBundle.universalNegativePrompt).toContain("muddy grime");
    expect(beatBundle.universalNegativePrompt).toContain("scuffed surface");
    expect(beatBundle.universalNegativePrompt).toContain("plasticized cutting board");

    // Dum Biryani Hook Option B uses hammered brass biryani dum handi pot, never "dosa tawa"
    const biryaniKit = generateSocialLaunchKit({
      id: "ep8-biryani-hook-test",
      title: "Episode 8: The Cricket Bat & Crimson Ball Dum Biryani (ASMR)",
      sourceIdea: "Cricket bat and crimson leather cricket ball transformed into Dum Biryani",
      visualStyle: "CULINARY_MACRO_ASMR",
      workflowModule: "inedible-kitchen",
      scenes: [
        {
          sceneNumber: 6,
          heading: "INT. COOK STATION - BRASS DUM HANDI GHEE TADKA & KOFTA SEAR",
          actionSummary: "Ghee tadka sputters inside the hammered brass biryani dum handi pot.",
        },
      ],
    });
    expect(biryaniKit.heroObject).toBe("Cricket Bat & Crimson Ball");
    expect(biryaniKit.dishName).toBe("Biryani");
    expect(biryaniKit.hookPrompts.optionB_sizzleDrop.title).toContain("Brass Dum Handi");
    expect(biryaniKit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt.toLowerCase()).toContain("dum handi pot");
    expect(biryaniKit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt.toLowerCase()).toContain("colossal 4-foot");
    expect(biryaniKit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt.toLowerCase()).not.toContain("dosa tawa");
    expect(beatBundle.universalNegativePrompt).toContain("miniature toy props");
    expect(beatBundle.universalNegativePrompt).toContain("thick blurry smoke obscuring food");

    // Chocolate Dessert hook uses copper kettle instead of dosa tawa
    const chocHooks = compileDualHookPrompts({
      heroObject: "Vintage Mechanical Typewriter",
      dishName: "Futuristic Chocolate Machine Dessert",
    });
    expect(chocHooks.optionB_sizzleDrop.title).toContain("Confection");
    expect(chocHooks.optionB_sizzleDrop.googleFlowPrompt.toLowerCase()).toContain("kettle");
    expect(chocHooks.optionB_sizzleDrop.googleFlowPrompt.toLowerCase()).not.toContain("dosa tawa");
  });

  it("enforces interesting native origin harvest, abundant small-object scale, and one-by-one Beat 1 sourcing", () => {
    const cricketOpening = buildHollywoodOpeningSpectacle({
      heroName: "Cricket Bat & Crimson Leather Cricket Ball",
      primaryTool: "Damascus steel cleaver",
      sourceIdea: "Cricket bat and ball transformed into Dum Biryani",
    });
    expect(cricketOpening.stationLabel.toLowerCase()).toContain("stadium");
    expect(cricketOpening.actionMethod).toContain("hundreds of mirror-gloss candy-crimson stitched cricket balls");
    expect(cricketOpening.actionMethod).toContain("zero bat yet");
    expect(cricketOpening.actionMethod).toContain("Beat 2:");

    // Beat 1 in stadium turf classifies as OBJECT_SOURCING even when Beat 3 uses a cleaver
    const scene1Bundle = compileCinematicPrompt({
      actionDescription: cricketOpening.actionMethod,
      shotSize: "Extreme Close-Up",
      cameraMovement: "Rapid Top-Down Macro Snap",
      heroObject: "Cricket Bat & Crimson Leather Cricket Ball",
      locationDescription: "Bright Sunlit Artisan Kitchen & Natural Light-Oak Butcher Block Workstation",
      visualStyle: "CULINARY_MACRO_ASMR",
      sourceIdea: "Cricket bat and ball Dum Biryani",
    });
    expect(scene1Bundle.culinaryStation).toBe("OBJECT_SOURCING");
    expect(scene1Bundle.fluxStillPrompt.toLowerCase()).toContain("cricket stadium");
    expect(scene1Bundle.fluxStillPrompt.toLowerCase()).not.toContain("cutting board");
    expect(scene1Bundle.fluxStillPrompt).toContain("NO knives");
    expect(scene1Bundle.videoMotionPrompt).toContain("zero awkward dual-object juggling");

    // Multi-part generic small object uses crate/collector abundance + one-by-one reveal
    const glassMarbleOpening = buildHollywoodOpeningSpectacle({
      heroName: "Vintage Glass Marbles & Brass Compass",
      primaryTool: "brass mallet",
    });
    expect(glassMarbleOpening.actionMethod).toContain("ONE BY ONE");
    expect(glassMarbleOpening.actionMethod).toContain("dozens of vibrant Vintage Glass Marbles");

    // Top-down flat lays & close-ups always keep Subject character tag + clean Option 1 wardrobe
    const topDownBundle = compileCinematicPrompt({
      actionDescription:
        "[0:29-0:32] Black-gloved hands dice 30 glossy candy-crimson cricket ball halves on clear acrylic tray.",
      shotSize: "Top-Down Flat Lay",
      cameraMovement: "90-Degree Overhead Linear Track",
      characterName: "The Shadow Alchemist",
      characterDescription:
        "Artisan culinary alchemist chef with vintage brass dual-lens tinker goggles, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, black textured grip gloves, and distressed leather artisan apron.",
      wardrobeLock:
        "vintage brass tinker goggles, sleek matte-black half-mask with gold cheekline slit vents, leather artisan apron, black grip gloves",
      locationDescription:
        "Prep Board inside Ultra-Clean 8K Commercial Culinary Studio (Sleek Mirror-Gloss Jet-Black Obsidian Countertop & Pristine White Marble)",
      heroObject: "Cricket Bat & Crimson Ball",
      visualStyle: "CULINARY_MACRO_ASMR",
      sourceIdea: "Cricket bat and ball Dum Biryani",
    });
    expect(topDownBundle.fluxStillPrompt).toContain("Subject: [@TheShadowAlchemist] (The Shadow Alchemist)");
    expect(topDownBundle.fluxStillPrompt).toContain("show ONLY [@TheShadowAlchemist]'s black textured grip-gloved hands");
    expect(topDownBundle.fluxStillPrompt).not.toContain("show ONLY two gloved hands");

    const chefPortraitBundle = compileCinematicPrompt({
      actionDescription:
        "[@TheShadowAlchemist] overlooks the grand colossal brass dum handi feast and gives a sharp thumbs-up.",
      shotSize: "Medium Close-Up",
      characterName: "The Shadow Alchemist",
      characterDescription:
        "Artisan culinary alchemist chef with vintage brass dual-lens tinker goggles, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, black textured grip gloves, and distressed leather artisan apron.",
      wardrobeLock:
        "vintage brass tinker goggles, sleek matte-black half-mask with gold cheekline slit vents, leather artisan apron, black grip gloves",
      heroObject: "Cricket Bat & Crimson Ball",
      visualStyle: "CULINARY_MACRO_ASMR",
      sourceIdea: "Cricket bat and ball Dum Biryani",
    });
    expect(chefPortraitBundle.fluxStillPrompt).toContain("tailored brown leather chef apron with brass buckles");
    expect(chefPortraitBundle.fluxStillPrompt).toContain("polished brass dual-lens goggles");
    expect(chefPortraitBundle.fluxStillPrompt.toLowerCase()).not.toContain("distressed");
    expect(chefPortraitBundle.fluxStillPrompt.toLowerCase()).not.toContain("tinker");
  });
});
