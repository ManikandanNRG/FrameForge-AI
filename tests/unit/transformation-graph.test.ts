import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db/client";
import {
  discoverTransformationDesignDeterministic,
  extractCleanHeroObjectName,
  planScenesAndClipsFromTransformation,
  validateFictionalSafety,
  validateTransformationDesign,
  withDesignHash,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  approveTransformationVersion,
  enforceTransformationGateForProject,
  getTransformationArtifactState,
  saveTransformationDraftVersion,
} from "@/lib/workflows/inedible/transformation-service";
import {
  generateInediblePipelineScenes,
  generateScenesFromTransformationDesign,
} from "@/lib/story/inedible-pipeline";
import { createSeriesEpisode } from "@/lib/series/episode-service";
import { systemPrompt } from "@/lib/story/prompts";
import { executeDirectorActions } from "@/lib/story/chat-director";

describe("Phase 2 — Object-to-Dish Transformation Graph, Safety & Versioned Approval", () => {
  let ownerId = "";
  const createdProjectIds: string[] = [];
  let seriesId = "";

  beforeAll(async () => {
    const user = await prisma.user.upsert({
      where: { email: "phase2-test-owner@local" },
      update: {},
      create: { email: "phase2-test-owner@local", displayName: "Phase 2 Test Owner" },
    });
    ownerId = user.id;

    const series = await prisma.series.create({
      data: {
        ownerId,
        title: "Phase 2 Test Inedible Series",
        slug: `phase2-inedible-${Date.now()}`,
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
    });
    seriesId = series.id;
  });

  afterAll(async () => {
    if (createdProjectIds.length > 0) {
      await prisma.project.deleteMany({ where: { id: { in: createdProjectIds } } });
    }
    if (seriesId) {
      await prisma.series.deleteMany({ where: { id: seriesId } });
    }
    await prisma.user.deleteMany({ where: { id: ownerId, email: "phase2-test-owner@local" } });
  });

  it("supports 1-to-many and many-to-1 component-to-ingredient traceability and catches broken or unapproved mappings", () => {
    const base = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Stir-Fry",
      sourceIdea: "Transform a mechanical keyboard into glowing wok noodles",
    });

    // 1->many (comp_1 -> ing_a + ing_b) and many->1 (comp_1 + comp_2 -> ing_combo)
    const comp1 = base.components[0];
    const comp2 = base.components[1] ?? base.components[0];
    const multiDesign = withDesignHash({
      ...base,
      ingredients: [
        {
          id: "ing_a",
          name: "Glossy keycap pieces",
          culinaryRole: "BASE",
          sourceComponentIds: [comp1.id],
          isAdditionalExternalIngredient: false,
          externalIngredientApproved: false,
          visualStateAfterTransform: "Separated glossy keycap cubes",
          confidence: "REGISTRY_KNOWN",
        },
        {
          id: "ing_b",
          name: "Keycap legend garnish flakes",
          culinaryRole: "GARNISH",
          sourceComponentIds: [comp1.id],
          isAdditionalExternalIngredient: false,
          externalIngredientApproved: false,
          visualStateAfterTransform: "Crisp etched plastic flakes",
          confidence: "INFERRED",
        },
        {
          id: "ing_combo",
          name: "Fused switch & keycap crunch cluster",
          culinaryRole: "PROTEIN_ANALOGUE",
          sourceComponentIds: [comp1.id, comp2.id],
          isAdditionalExternalIngredient: false,
          externalIngredientApproved: false,
          visualStateAfterTransform: "Interlocked crispy hardware clusters",
          confidence: "INFERRED",
        },
      ],
      steps: [
        {
          id: "s1",
          order: 1,
          stageType: "EXTRACT",
          title: "Extract Keycaps & Switches",
          station: "Workbench",
          inputComponentIds: [comp1.id, comp2.id],
          inputIngredientIds: [],
          outputIngredientIds: ["ing_a", "ing_b", "ing_combo"],
          method: "Pull keycaps and switches cleanly with wire puller",
          tools: ["wire puller"],
          foleyCue: "Crisp plastic click-pop",
        },
        {
          id: "s2",
          order: 2,
          stageType: "FINAL_REVEAL",
          title: "Plated Artwork Reveal",
          station: "Plating",
          inputComponentIds: [comp1.id],
          inputIngredientIds: ["ing_a", "ing_b", "ing_combo"],
          outputIngredientIds: [],
          method: "Present plated hardware composition in macro view with zero consumption",
          tools: ["plating tweezers"],
          foleyCue: "Subtle ceramic click",
        },
      ],
    });
    multiDesign.scenePlan = planScenesAndClipsFromTransformation(multiDesign);

    const validReport = validateTransformationDesign(multiDesign);
    expect(validReport.isValid).toBe(true);
    expect(validReport.errors).toHaveLength(0);

    // Unapproved ordinary external ingredient fails validation
    const badExternal: TransformationDesign = {
      ...multiDesign,
      ingredients: [
        ...multiDesign.ingredients,
        {
          id: "ing_grocery",
          name: "Fresh diced tomatoes",
          culinaryRole: "GARNISH",
          sourceComponentIds: [],
          isAdditionalExternalIngredient: true,
          externalIngredientApproved: false,
          visualStateAfterTransform: "Diced tomatoes",
          confidence: "INFERRED",
        },
      ],
    };
    const badReport = validateTransformationDesign(badExternal);
    expect(badReport.isValid).toBe(false);
    expect(badReport.errors.some((e) => e.code === "UNAPPROVED_EXTERNAL_INGREDIENT")).toBe(true);

    // Untraced ingredient with no source component fails validation
    const untraced: TransformationDesign = {
      ...multiDesign,
      ingredients: [
        {
          ...multiDesign.ingredients[0],
          sourceComponentIds: ["non_existent_component"],
        },
      ],
    };
    const untracedReport = validateTransformationDesign(untraced);
    expect(untracedReport.isValid).toBe(false);
    expect(untracedReport.errors.some((e) => e.code === "UNTRACED_INGREDIENT")).toBe(true);
  });

  it("transparently marks unfamiliar objects as UNKNOWN_NEEDS_INPUT without pretending certainty", () => {
    const unknown = discoverTransformationDesignDeterministic({
      title: "Vintage Brass Gramophone",
      sourceIdea: "Transform an antique brass gramophone into a surreal crispy dish",
    });

    const report = validateTransformationDesign(unknown);
    expect(report.hasUnknownFields).toBe(true);
    expect(report.canAutoApprove).toBe(false);
    expect(unknown.components.some((c) => c.confidence === "UNKNOWN_NEEDS_INPUT")).toBe(true);
  });

  it("distinguishes safe negated safety text from affirmative consumption and hazardous real-world instructions", () => {
    const safeDesign = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Stir-Fry",
      sourceIdea: "Transform a mechanical keyboard into wok stir-fry",
    });

    // Safe descriptive phrasing with negated consumption and 'bite-sized' metaphor
    safeDesign.steps[0].method =
      "Present portion-sized and bite-sized visual hardware pieces; strictly zero eating, no tasting, high-heat visual sear";
    expect(validateFictionalSafety(safeDesign)).toHaveLength(0);

    // Affirmative consumption depiction triggers violation
    const eatingDesign = structuredClone(safeDesign);
    eatingDesign.steps[eatingDesign.steps.length - 1].method =
      "Chef takes a bite of the crispy plastic keycaps and tastes it on camera";
    const eatIssues = validateFictionalSafety(eatingDesign);
    expect(eatIssues.some((i) => i.code === "AFFIRMATIVE_CONSUMPTION_DEPICTION")).toBe(true);

    // Real-world DIY preparation/consumption instruction triggers violation
    const diyDesign = structuredClone(safeDesign);
    diyDesign.dish.culinaryConcept =
      "Preheat your home oven to 220C and melt plastic in your pan to serve to guests to eat";
    const diyIssues = validateFictionalSafety(diyDesign);
    expect(diyIssues.some((i) => i.code === "REAL_WORLD_HAZARDOUS_INSTRUCTION")).toBe(true);
  });

  it("groups compatible same-station micro-actions into fewer GenerationClips while splitting incompatible station transitions", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Stir-Fry",
      sourceIdea: "Transform a mechanical keyboard into wok noodles",
    });

    // 6 steps across 4 stations -> grouped into scenes & clips, never forced 1:1
    const scenes = planScenesAndClipsFromTransformation(design, { targetRuntimeSeconds: 40 });
    expect(scenes.length).toBeGreaterThan(0);
    expect(scenes.length).toBeLessThan(design.steps.length);
    const totalClips = scenes.reduce((sum, sc) => sum + sc.clipUnits.length, 0);
    expect(totalClips).toBeGreaterThanOrEqual(scenes.length);
    for (const sc of scenes) {
      expect(sc.clipUnits.length).toBeGreaterThan(0);
      expect(sc.transformationStepIds.length).toBeGreaterThan(0);
    }
  });

  it("enforces version-specific approval, invalidates approval on edit, rejects stale CAS approvals, and isolates series episodes", async () => {
    const ep1 = await prisma.project.create({
      data: {
        ownerId,
        seriesId,
        episodeNumber: 1,
        title: "Ep 1 Keyboard",
        sourceIdea: "Mechanical keyboard into stir-fry",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
    });
    const ep2 = await prisma.project.create({
      data: {
        ownerId,
        seriesId,
        episodeNumber: 2,
        title: "Ep 2 Game Boy",
        sourceIdea: "Vintage Game Boy Color into golden tempura",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
    });
    createdProjectIds.push(ep1.id, ep2.id);

    const d1 = discoverTransformationDesignDeterministic({
      title: ep1.title,
      sourceIdea: ep1.sourceIdea,
    });
    const d2 = discoverTransformationDesignDeterministic({
      title: ep2.title,
      sourceIdea: ep2.sourceIdea,
    });

    const v1State = await saveTransformationDraftVersion({
      projectId: ep1.id,
      userId: ownerId,
      design: d1,
      source: "USER",
      changeSummary: "Initial keyboard draft",
    });
    await saveTransformationDraftVersion({
      projectId: ep2.id,
      userId: ownerId,
      design: d2,
      source: "USER",
      changeSummary: "Initial Game Boy draft",
    });

    // Gate must block unapproved manual mode
    await expect(
      enforceTransformationGateForProject({ projectId: ep1.id, userId: ownerId }),
    ).rejects.toThrow(/TRANSFORMATION_APPROVAL_REQUIRED/);

    // Approve v1
    const v1Id = v1State.latestVersion!.id;
    const approvedV1 = await approveTransformationVersion({
      projectId: ep1.id,
      userId: ownerId,
      expectedVersionId: v1Id,
      expectedVersionNumber: 1,
    });
    expect(approvedV1.isLatestVersionApproved).toBe(true);

    // Ep 2 remains independently unapproved (zero cross-episode overwrite)
    const ep2Check = await getTransformationArtifactState(ep2.id);
    expect(ep2Check.isLatestVersionApproved).toBe(false);
    expect(ep2Check.design?.heroObject.name).toMatch(/Game Boy/i);

    // Editing approved v1 creates v2 in DRAFT and invalidates v1 approval
    const editedDesign = {
      ...d1,
      dish: { ...d1.dish, dishName: "Updated Keyboard Dragon Noodles" },
    };
    const v2State = await saveTransformationDraftVersion({
      projectId: ep1.id,
      userId: ownerId,
      design: editedDesign,
      source: "USER",
      changeSummary: "Creator renamed dish",
    });
    expect(v2State.latestVersion!.versionNumber).toBe(2);
    expect(v2State.approvalStatus).toBe("DRAFT");
    expect(v2State.isLatestVersionApproved).toBe(false);

    // Stale approval targeting v1 must be rejected
    await expect(
      approveTransformationVersion({
        projectId: ep1.id,
        userId: ownerId,
        expectedVersionId: v1Id,
      }),
    ).rejects.toThrow(/STALE_VERSION/);

    // Gate must remain blocked until v2 is approved
    await expect(
      enforceTransformationGateForProject({ projectId: ep1.id, userId: ownerId }),
    ).rejects.toThrow(/TRANSFORMATION_APPROVAL_REQUIRED/);

    // Explicit auto-approve approves valid v2 and authorizes
    const gateAuto = await enforceTransformationGateForProject({
      projectId: ep1.id,
      userId: ownerId,
      autoApproveRequested: true,
    });
    expect(gateAuto.authorized).toBe(true);
    expect(gateAuto.state?.isLatestVersionApproved).toBe(true);
    expect(gateAuto.state?.latestVersion?.versionNumber).toBe(2);
  });

  it("stops auto-approve in DRAFT when an unfamiliar object has UNKNOWN_NEEDS_INPUT fields, and skips gate on non-Inedible projects", async () => {
    const unknownProj = await prisma.project.create({
      data: {
        ownerId,
        title: "Antique Brass Gramophone Feast",
        sourceIdea: "Cooking a brass gramophone into crispy spirals",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
    });
    const ghibliProj = await prisma.project.create({
      data: {
        ownerId,
        title: "Sky Meadow",
        sourceIdea: "Two kids fly a paper glider across green hills",
        workflowModule: "ghibli-storytelling",
        visualStyle: "GHIBLI_ANIME",
        dialogueMode: "VOICEOVER",
      },
    });
    createdProjectIds.push(unknownProj.id, ghibliProj.id);

    await expect(
      enforceTransformationGateForProject({
        projectId: unknownProj.id,
        userId: ownerId,
        autoApproveRequested: true,
      }),
    ).rejects.toThrow(/TRANSFORMATION_APPROVAL_REQUIRED/);

    const unknownState = await getTransformationArtifactState(unknownProj.id);
    expect(unknownState.approvalStatus).toBe("DRAFT");
    expect(unknownState.isLatestVersionApproved).toBe(false);

    // Ghibli project bypasses transformation gate cleanly
    const ghibliGate = await enforceTransformationGateForProject({
      projectId: ghibliProj.id,
      userId: ownerId,
    });
    expect(ghibliGate.required).toBe(false);
    expect(ghibliGate.authorized).toBe(true);
  });

  it("derives dynamic pipeline scenes from TransformationDesign without hardcoded scene counts and enforces prompt safety", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Ramen",
      sourceIdea: "Transform a gaming mechanical keyboard into noodles",
      targetRuntimeSeconds: 30,
    });

    const pipeline = generateScenesFromTransformationDesign(design, {
      studioEnvironment: "bright oak artisan kitchen workstation",
      targetRuntime: 30,
      episodeNumber: 3,
      seriesTitle: "Test Inedible Series",
    });

    expect(pipeline.scenes.length).toBe(design.scenePlan.length);
    const wrapped = generateInediblePipelineScenes({
      heroObject: design.heroObject.name,
      sourceIdea: "Transform a gaming mechanical keyboard into noodles",
      studioEnvironment: "bright oak artisan kitchen workstation",
      targetRuntime: 30,
      transformationDesign: design,
    });
    expect(wrapped.scenes.length).toBe(design.scenePlan.length);

    const sysPrompt = systemPrompt({
      title: "Keyboard Ramen",
      sourceIdea: "Mechanical keyboard into noodles",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogueMode: "PURE_ASMR_FOLEY",
      targetRuntimeMinutes: 1,
      targetRuntimeSeconds: 30,
      storyLanguage: "English",
      transformationSummary: "Keyboard -> Keycaps -> Glazed Bowl",
      fictionalSafetyStatement: design.safetyPolicy.safetyStatement,
    });
    expect(sysPrompt).toContain("APPROVED TRANSFORMATION DESIGN & FICTIONAL SAFETY POLICY");
    expect(sysPrompt).toContain(design.safetyPolicy.safetyStatement);
  });

  it("isolates episode-scoped TRANSFORMATION_DESIGN records across createSeriesEpisode and AI Director without bypassing versioned approval", async () => {
    const epADesign = discoverTransformationDesignDeterministic({
      title: "Episode A Keyboard",
      sourceIdea: "Transform a mechanical keyboard into wok stir-fry",
      targetRuntimeSeconds: 20,
    });
    const epBDesign = discoverTransformationDesignDeterministic({
      title: "Episode B Game Boy",
      sourceIdea: "Transform a Game Boy Color into crispy tempura",
      targetRuntimeSeconds: 20,
    });

    // Even if a caller passes an extra fabricated `transformationApproved: true` flag,
    // episode creation must ignore it and persist a DRAFT version only.
    const fabricatedPayload = {
      ownerId,
      seriesId,
      title: "Ep A Keyboard",
      sourceIdea: "Transform a mechanical keyboard into wok stir-fry",
      episodeNumber: 101,
      transformationDesign: epADesign,
      transformationApproved: true,
    } as Parameters<typeof createSeriesEpisode>[0];
    const epA = await createSeriesEpisode(fabricatedPayload);
    if (epA.episode) createdProjectIds.push(epA.episode.id);

    const dirRes = await executeDirectorActions(
      null,
      [
        {
          type: "CREATE_EPISODE",
          episodeNumber: 102,
          episodeTitle: "Ep B Game Boy",
          episodeIdea: "Transform a Game Boy Color into crispy tempura",
          dishName: epBDesign.dish.dishName,
          targetRuntime: 20,
          transformationDesign: epBDesign,
        },
      ],
      ownerId,
      seriesId,
    );
    if (dirRes.createdEpisode) createdProjectIds.push(dirRes.createdEpisode.id);

    expect(epA.episode).toBeDefined();
    expect(dirRes.createdEpisode).toBeDefined();

    const stateA = await getTransformationArtifactState(epA.episode!.id);
    const stateB = await getTransformationArtifactState(dirRes.createdEpisode!.id);

    expect(stateA.isLatestVersionApproved).toBe(false);
    expect(stateA.approvalStatus).toBe("DRAFT");
    expect(stateA.latestVersion?.approvedAt).toBeNull();
    expect(stateB.isLatestVersionApproved).toBe(false);
    expect(stateB.approvalStatus).toBe("DRAFT");
    expect(stateB.latestVersion?.approvedAt).toBeNull();
    expect(stateA.design?.heroObject.name).toMatch(/keyboard/i);
    expect(stateB.design?.heroObject.name).toMatch(/Game Boy/i);
    expect(stateA.artifactId).not.toBe(stateB.artifactId);

    // Only versioned CAS approval via approveTransformationVersion establishes APPROVED on Ep A,
    // leaving Ep B untouched in DRAFT.
    const approvedA = await approveTransformationVersion({
      projectId: epA.episode!.id,
      userId: ownerId,
      expectedVersionId: stateA.latestVersion!.id,
      expectedVersionNumber: stateA.latestVersion!.versionNumber,
    });
    expect(approvedA.isLatestVersionApproved).toBe(true);

    const recheckB = await getTransformationArtifactState(dirRes.createdEpisode!.id);
    expect(recheckB.isLatestVersionApproved).toBe(false);
  }, 15_000);

  it("blocks approveTransformationVersion when UNKNOWN_NEEDS_INPUT or fictional safety violations remain", async () => {
    const unknownProj = await prisma.project.create({
      data: {
        ownerId,
        title: "Antique Gramophone Verification",
        sourceIdea: "Transform an antique brass gramophone into golden crunch spirals",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
    });
    createdProjectIds.push(unknownProj.id);

    const unknownDesign = discoverTransformationDesignDeterministic({
      title: unknownProj.title,
      sourceIdea: unknownProj.sourceIdea,
    });
    const draftState = await saveTransformationDraftVersion({
      projectId: unknownProj.id,
      userId: ownerId,
      design: unknownDesign,
      source: "USER",
    });

    await expect(
      approveTransformationVersion({
        projectId: unknownProj.id,
        userId: ownerId,
        expectedVersionId: draftState.latestVersion!.id,
      }),
    ).rejects.toThrow(/TransformationDesign validation failed/);

    const resolvedUnsafe = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Unsafe",
      sourceIdea: "Transform a mechanical keyboard into wok stir-fry",
    });
    resolvedUnsafe.dish.culinaryConcept =
      "Chef bites into a crunchy plastic keycap and chews it happily";
    const unsafeDraft = await saveTransformationDraftVersion({
      projectId: unknownProj.id,
      userId: ownerId,
      design: resolvedUnsafe,
      source: "USER",
    });

    await expect(
      approveTransformationVersion({
        projectId: unknownProj.id,
        userId: ownerId,
        expectedVersionId: unsafeDraft.latestVersion!.id,
      }),
    ).rejects.toThrow(/TransformationDesign validation failed/);
  });

  it("extracts clean physical hero object names without episode/dish suffixes and clears comparison-table UNKNOWN spam", () => {
    expect(
      extractCleanHeroObjectName({
        title: "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
        sourceIdea: "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
      }),
    ).toBe("Vintage Mechanical Typewriter");

    expect(
      extractCleanHeroObjectName({
        title: "Pocket Compass",
        sourceIdea: "Transform an antique brass pocket compass into caramelized sugar tart",
      }),
    ).toBe("Antique Brass Pocket Compass");

    const aiPlanned = discoverTransformationDesignDeterministic({
      title: "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
      sourceIdea: "Turn vintage mechanical typewriter into chocolate dessert",
      dishNameOverride: "Mechanical Typewriter Chocolate Dessert Assortment",
      comparisonTable: [
        {
          realElement: "Glossy domed chocolate truffles",
          inedibleCounterpart: "Glass-topped circular letter keys",
          cookingMethod: "Tempering chocolate onto chilled circular molds",
        },
      ],
    });
    expect(aiPlanned.heroObject.name).toBe("Vintage Mechanical Typewriter");
    expect(aiPlanned.heroObject.confidence).not.toBe("UNKNOWN_NEEDS_INPUT");
    expect(aiPlanned.heroObject.originContext).not.toMatch(/UNKNOWN_NEEDS_INPUT/);
    expect(aiPlanned.dish.confidence).toBe("INFERRED");
    expect(validateTransformationDesign(aiPlanned).canAutoApprove).toBe(true);
  });
});
