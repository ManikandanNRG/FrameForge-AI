import { describe, it, expect } from "vitest";
import {
  INEDIBLE_20S_RAPID_STRUCTURE,
  INEDIBLE_40S_SIX_STAGE_STRUCTURE,
  buildCustomEpisodeStructure,
  listEpisodeStructurePresets,
  resolveEpisodeStructure,
  validateStructureAgainstDurationPolicy,
} from "@/lib/workflows/inedible/structures";
import {
  discoverTransformationDesignDeterministic,
  planScenesAndClipsFromTransformation,
} from "@/lib/workflows/inedible/transformation-graph";
import { generateInediblePipelineScenes } from "@/lib/story/inedible-pipeline";
import {
  GHIBLI_DEFAULT_PROFILE,
  INEDIBLE_KITCHEN_DEFAULT_PROFILE,
} from "@/lib/workflows";

describe("Phase 5 — Configurable Episode Structures & Pacing Preservation", () => {
  it("provides 40s six-stage and 20s rapid presets matching workflow DurationPolicy", () => {
    const presets = listEpisodeStructurePresets();
    expect(presets.map((p) => p.id)).toEqual(["inedible-40s-6stage", "inedible-20s-rapid"]);

    expect(INEDIBLE_40S_SIX_STAGE_STRUCTURE.stages).toHaveLength(6);
    expect(INEDIBLE_40S_SIX_STAGE_STRUCTURE.targetRuntimeSeconds).toBe(40);
    expect(
      INEDIBLE_40S_SIX_STAGE_STRUCTURE.stages.reduce((s, st) => s + st.targetDurationSeconds, 0),
    ).toBe(40);

    expect(INEDIBLE_20S_RAPID_STRUCTURE.stages).toHaveLength(5);
    expect(INEDIBLE_20S_RAPID_STRUCTURE.targetRuntimeSeconds).toBe(20);
    expect(
      INEDIBLE_20S_RAPID_STRUCTURE.stages.reduce((s, st) => s + st.targetDurationSeconds, 0),
    ).toBe(20);

    const inediblePolicy = INEDIBLE_KITCHEN_DEFAULT_PROFILE.durationPolicy;
    expect(validateStructureAgainstDurationPolicy(INEDIBLE_40S_SIX_STAGE_STRUCTURE, inediblePolicy).isValid).toBe(true);
    expect(validateStructureAgainstDurationPolicy(INEDIBLE_20S_RAPID_STRUCTURE, inediblePolicy).isValid).toBe(true);
  });

  it("builds custom episode structures and validates them against workflow-specific DurationPolicy rules", () => {
    const ghibliPolicy = GHIBLI_DEFAULT_PROFILE.durationPolicy;

    const { structure, validation } = buildCustomEpisodeStructure(
      {
        name: "30s Four-Act Visual Miniature",
        workflowModuleId: "ghibli-storytelling",
        targetRuntimeSeconds: 30,
        stages: [
          { stageType: "OBJECT_REVEAL", label: "Quiet Morning Opening", targetDurationSeconds: 7, maxClipsPerScene: 1 },
          { stageType: "EXTRACT", label: "Tool & Material Preparation", targetDurationSeconds: 8, maxClipsPerScene: 2 },
          { stageType: "COOK_SPECTACLE", label: "Hearth Craft Transformation", targetDurationSeconds: 9, maxClipsPerScene: 2 },
          { stageType: "FINAL_REVEAL", label: "Steaming Lantern Reveal", targetDurationSeconds: 6, maxClipsPerScene: 1 },
        ],
      },
      ghibliPolicy,
    );

    expect(structure.presetId).toBe("custom");
    expect(structure.stages).toHaveLength(4);
    expect(structure.stages.reduce((s, st) => s + st.targetDurationSeconds, 0)).toBe(30);
    expect(validation.isValid).toBe(true);

    // Reject a stage duration below workflow minimum shot limit (ghibli minShotSeconds is 4s)
    const invalidShort = buildCustomEpisodeStructure(
      {
        name: "Too Fast For Slow Cinema",
        workflowModuleId: "ghibli-storytelling",
        targetRuntimeSeconds: 10,
        stages: [
          { stageType: "OBJECT_REVEAL", label: "Flash Cut 1", targetDurationSeconds: 2, maxClipsPerScene: 1 },
          { stageType: "FINAL_REVEAL", label: "Flash Cut 2", targetDurationSeconds: 8, maxClipsPerScene: 1 },
        ],
      },
      ghibliPolicy,
    );
    expect(invalidShort.validation.isValid).toBe(false);
    expect(invalidShort.validation.issues.some((i) => i.code === "STAGE_BELOW_MIN_SHOT")).toBe(true);
  });

  it("steers transformation scene timing and clip planning using 40s 6-stage, 20s rapid, and custom blueprints", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Stir-Fry",
      sourceIdea: "Transform a mechanical keyboard into wok stir-fry noodles",
    });

    const sixStageScenes = planScenesAndClipsFromTransformation(design, {
      structure: "inedible-40s-6stage",
    });
    expect(sixStageScenes).toHaveLength(6);
    expect(sixStageScenes.reduce((s, sc) => s + sc.estimatedDurationSeconds, 0)).toBe(40);
    expect(sixStageScenes[0].heading).toContain("WORKBENCH HOOK & IMPACT REVEAL");

    const rapidScenes = planScenesAndClipsFromTransformation(design, {
      structure: "inedible-20s-rapid",
    });
    expect(rapidScenes).toHaveLength(5);
    expect(rapidScenes.reduce((s, sc) => s + sc.estimatedDurationSeconds, 0)).toBe(20);
    for (const sc of rapidScenes) {
      expect(sc.clipUnits).toHaveLength(1);
    }

    const customSpec = resolveEpisodeStructure({
      name: "3-Beat Miniature",
      targetRuntimeSeconds: 24,
      stages: [
        { stageType: "OBJECT_REVEAL", label: "Raw Keyboard Arrival", targetDurationSeconds: 8, maxClipsPerScene: 1 },
        { stageType: "COOK_SPECTACLE", label: "Wok Sizzle Climax", targetDurationSeconds: 10, maxClipsPerScene: 2 },
        { stageType: "FINAL_REVEAL", label: "Chef Thumbs-Up Finale", targetDurationSeconds: 6, maxClipsPerScene: 1 },
      ],
    });
    const customScenes = planScenesAndClipsFromTransformation(design, { structure: customSpec });
    expect(customScenes).toHaveLength(3);
    expect(customScenes.reduce((s, sc) => s + sc.estimatedDurationSeconds, 0)).toBe(24);
  });

  it("applies selected episode blueprints inside generateInediblePipelineScenes", () => {
    const rapidPipeline = generateInediblePipelineScenes({
      heroObject: "Vintage DSLR Camera",
      sourceIdea: "Turn a vintage DSLR camera into crispy glass lens tempura",
      studioEnvironment: "Bright Oak Artisan Kitchen",
      targetRuntime: 20,
      structure: "inedible-20s-rapid",
    });

    expect(rapidPipeline.scenes).toHaveLength(5);
    expect(rapidPipeline.scenes.reduce((s, sc) => s + sc.estimatedDurationSeconds, 0)).toBe(20);
    expect(rapidPipeline.structure?.id).toBe("inedible-20s-rapid");

    const sixStagePipeline = generateInediblePipelineScenes({
      heroObject: "Vintage DSLR Camera",
      sourceIdea: "Turn a vintage DSLR camera into crispy glass lens tempura",
      studioEnvironment: "Bright Oak Artisan Kitchen",
      targetRuntime: 40,
      structure: "inedible-40s-6stage",
    });

    expect(sixStagePipeline.scenes).toHaveLength(6);
    expect(sixStagePipeline.scenes.reduce((s, sc) => s + sc.estimatedDurationSeconds, 0)).toBe(40);
    expect(sixStagePipeline.scenes[0].estimatedDurationSeconds).toBe(4);
    expect(sixStagePipeline.scenes[3].estimatedDurationSeconds).toBe(10);
    expect(sixStagePipeline.structure?.id).toBe("inedible-40s-6stage");
  });
});
