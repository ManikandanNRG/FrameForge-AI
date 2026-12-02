import { z } from "zod";
import type { DurationPolicy } from "../types";

export const INEDIBLE_STAGE_TYPES = [
  "OBJECT_REVEAL",
  "EXTRACT",
  "TRANSFORM_PREP",
  "COOK_SPECTACLE",
  "ASSEMBLE_PLATE",
  "FINAL_REVEAL",
] as const;

export type InedibleStructureStageType = (typeof INEDIBLE_STAGE_TYPES)[number];

export const EPISODE_STRUCTURE_PRESET_IDS = [
  "inedible-40s-6stage",
  "inedible-20s-rapid",
  "custom",
] as const;

export type EpisodeStructurePresetId = (typeof EPISODE_STRUCTURE_PRESET_IDS)[number];

export const EpisodeStageBlueprintSchema = z.object({
  stageOrder: z.number().int().positive(),
  stageType: z.enum(INEDIBLE_STAGE_TYPES),
  label: z.string().min(1),
  station: z.string().min(1),
  targetDurationSeconds: z.number().int().min(1).max(120),
  maxClipsPerScene: z.number().int().min(1).max(6).default(2),
  pacingNotes: z.string().min(1),
});

export type EpisodeStageBlueprint = z.infer<typeof EpisodeStageBlueprintSchema>;

export const EpisodeStructureSpecSchema = z.object({
  id: z.string().min(1),
  presetId: z.enum(EPISODE_STRUCTURE_PRESET_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  workflowModuleId: z.string().default("inedible-kitchen"),
  targetRuntimeSeconds: z.number().int().min(8).max(600),
  pacingMode: z.enum(["SIX_STAGE_MASTER", "RAPID_VIRAL_2X", "CUSTOM"]),
  stages: z.array(EpisodeStageBlueprintSchema).min(2).max(12),
});

export type EpisodeStructureSpec = z.infer<typeof EpisodeStructureSpecSchema>;

export interface CustomEpisodeStructureInput {
  id?: string;
  name: string;
  description?: string;
  workflowModuleId?: string;
  targetRuntimeSeconds?: number;
  stages: Array<{
    stageType: InedibleStructureStageType;
    label: string;
    station?: string;
    targetDurationSeconds: number;
    maxClipsPerScene?: number;
    pacingNotes?: string;
  }>;
}

export interface StructureValidationIssue {
  code:
  | "RUNTIME_BELOW_WORKFLOW_MIN"
  | "STAGE_BELOW_MIN_SHOT"
  | "STAGE_ABOVE_MAX_SHOT"
  | "DURATION_SUM_MISMATCH";
  stageOrder?: number;
  message: string;
}

export interface StructureValidationResult {
  isValid: boolean;
  totalDurationSeconds: number;
  issues: StructureValidationIssue[];
}

export const INEDIBLE_40S_SIX_STAGE_STRUCTURE: EpisodeStructureSpec = {
  id: "inedible-40s-6stage",
  presetId: "inedible-40s-6stage",
  name: "40s Six-Stage Transformation",
  description:
    "Default 6-stage Inedible Kitchen blueprint (40s total): immediate object slam hook, component harvest, 2X culinary prep, high-heat spectacle, unified plating, and hero pull with chef thumbs-up.",
  workflowModuleId: "inedible-kitchen",
  targetRuntimeSeconds: 40,
  pacingMode: "SIX_STAGE_MASTER",
  stages: [
    {
      stageOrder: 1,
      stageType: "OBJECT_REVEAL",
      label: "Workbench Hook & Impact Reveal",
      station: "Oak Butcher Block",
      targetDurationSeconds: 4,
      maxClipsPerScene: 1,
      pacingNotes:
        "0.0s kinetic slam hook + immediate first latch/panel crack with zero static resting and 85-90% object macro fill.",
    },
    {
      stageOrder: 2,
      stageType: "EXTRACT",
      label: "Mechanical Disassembly & Harvest",
      station: "Disassembly Station",
      targetDurationSeconds: 6,
      maxClipsPerScene: 2,
      pacingNotes:
        "2X rapid multi-tool unfastening, pulling, and clean component sorting into gleaming brass/stainless prep vessels.",
    },
    {
      stageOrder: 3,
      stageType: "TRANSFORM_PREP",
      label: "Culinary Butchery, Crushing & Prep",
      station: "Prep Board & Mixie Station",
      targetDurationSeconds: 8,
      maxClipsPerScene: 2,
      pacingNotes:
        "High-tempo Damascus chopping, dicing, mortar crushing, grating, milling, whisking, or marble-slab shaping.",
    },
    {
      stageOrder: 4,
      stageType: "COOK_SPECTACLE",
      label: "Culinary Transformation & Vessel Spectacle",
      station: "Cook Station",
      targetDurationSeconds: 10,
      maxClipsPerScene: 2,
      pacingNotes:
        "Active vessel transformation: blistering skillet/tawa sear, ganache tempering, torch caramelization, boiling reduction, or steaming.",
    },
    {
      stageOrder: 5,
      stageType: "ASSEMBLE_PLATE",
      label: "Unified Assembly & Molten Drizzle",
      station: "Plating Bench",
      targetDurationSeconds: 6,
      maxClipsPerScene: 2,
      pacingNotes:
        "Dynamic transfer, architectural layering, and molten glaze/sauce drizzle beside a small intact raw object proof piece.",
    },
    {
      stageOrder: 6,
      stageType: "FINAL_REVEAL",
      label: "Cross-Section Slice & Chef Thumbs-Up",
      station: "Hero Showcase",
      targetDurationSeconds: 6,
      maxClipsPerScene: 1,
      pacingNotes:
        "Macro cross-section slice or texture lift revealing internal layers beside raw object proof, tilting to masked chef thumbs-up (zero eating).",
    },
  ],
};

export const INEDIBLE_20S_RAPID_STRUCTURE: EpisodeStructureSpec = {
  id: "inedible-20s-rapid",
  presetId: "inedible-20s-rapid",
  name: "20s Rapid Viral Shorts",
  description:
    "Compressed 5-beat hyper-tempo blueprint (20s total) tuned for YouTube Shorts / Reels retention loops.",
  workflowModuleId: "inedible-kitchen",
  targetRuntimeSeconds: 20,
  pacingMode: "RAPID_VIRAL_2X",
  stages: [
    {
      stageOrder: 1,
      stageType: "OBJECT_REVEAL",
      label: "0.0s Slam Hook",
      station: "Oak Butcher Block",
      targetDurationSeconds: 4,
      maxClipsPerScene: 1,
      pacingNotes: "Immediate visual/acoustic impact within first 0.5s.",
    },
    {
      stageOrder: 2,
      stageType: "EXTRACT",
      label: "Rapid Component Strip",
      station: "Disassembly Station",
      targetDurationSeconds: 4,
      maxClipsPerScene: 1,
      pacingNotes: "Single continuous 2X strip/snap into prep trays.",
    },
    {
      stageOrder: 3,
      stageType: "TRANSFORM_PREP",
      label: "High-Speed Dice & Grate",
      station: "Prep Board",
      targetDurationSeconds: 4,
      maxClipsPerScene: 1,
      pacingNotes: "Staccato knife/grater cuts transforming geometry.",
    },
    {
      stageOrder: 4,
      stageType: "COOK_SPECTACLE",
      label: "Explosive Sear & Glaze Merge",
      station: "Cook Station",
      targetDurationSeconds: 4,
      maxClipsPerScene: 1,
      pacingNotes: "Single dramatic sizzle + bubbling glaze pour.",
    },
    {
      stageOrder: 5,
      stageType: "FINAL_REVEAL",
      label: "Platter Reveal & Chef Thumbs-Up",
      station: "Hero Showcase",
      targetDurationSeconds: 4,
      maxClipsPerScene: 1,
      pacingNotes: "Direct platter macro pull + chef thumbs-up.",
    },
  ],
};

export const INEDIBLE_60S_EIGHT_STAGE_STRUCTURE: EpisodeStructureSpec = {
  id: "inedible-60s-8stage",
  presetId: "custom",
  workflowModuleId: "inedible-kitchen",
  name: "60s 8-Stage Timelapse Master (8 Scenes × 3 Beats = 24 Micro-Clips)",
  description:
    "Bayashi/Zach-Choi-style rapid 4X timelapse rhythm: 8 crisp stations, each driven by 3 sequential action beats inside a single prompt (24 micro-clips total).",
  targetRuntimeSeconds: 60,
  pacingMode: "CUSTOM",
  stages: [
    {
      stageOrder: 1,
      stageType: "OBJECT_REVEAL",
      label: "Vibrant Hero Slam & Core Split",
      station: "Oak Butcher Block",
      targetDurationSeconds: 6,
      maxClipsPerScene: 3,
      pacingNotes: "3 crisp Beat 1->2->3 timelapse actions: hero showcase, heavy strike, core reveal.",
    },
    {
      stageOrder: 2,
      stageType: "EXTRACT",
      label: "4X Timelapse Grip Strip & Peel",
      station: "Disassembly Station",
      targetDurationSeconds: 8,
      maxClipsPerScene: 3,
      pacingNotes: "Fast speed-ramped strip, rapid curl shaving, sorted clean prep bowls.",
    },
    {
      stageOrder: 3,
      stageType: "TRANSFORM_PREP",
      label: "High-Speed Mixie & Mortar Finish",
      station: "Machinery Station",
      targetDurationSeconds: 7,
      maxClipsPerScene: 3,
      pacingNotes: "Whip-fast jar lock, 4X pulverization cloud, granite mortar crush.",
    },
    {
      stageOrder: 4,
      stageType: "TRANSFORM_PREP",
      label: "Rapid Plane Shave & Fine Grate",
      station: "Prep Board",
      targetDurationSeconds: 8,
      maxClipsPerScene: 3,
      pacingNotes: "Crisp plane ribbons, rapid grate burst, vibrant prep bowl cascade.",
    },
    {
      stageOrder: 5,
      stageType: "TRANSFORM_PREP",
      label: "Staccato Dice & Glossy Glaze Coat",
      station: "Prep Board",
      targetDurationSeconds: 8,
      maxClipsPerScene: 3,
      pacingNotes: "Staccato cube dice, shimmering saffron glaze stream, high-contrast toss.",
    },
    {
      stageOrder: 6,
      stageType: "COOK_SPECTACLE",
      label: "Signature Vessel Sear & Tadka Flare",
      station: "Cook Station",
      targetDurationSeconds: 8,
      maxClipsPerScene: 3,
      pacingNotes: "Roaring burner vessel heat, explosive tadka sizzle, glossy core sear.",
    },
    {
      stageOrder: 7,
      stageType: "ASSEMBLE_PLATE",
      label: "Tri-Color Layering & Vessel Seal",
      station: "Cook Station",
      targetDurationSeconds: 8,
      maxClipsPerScene: 3,
      pacingNotes: "Rapid multi-color layer assembly, liquid gold glaze pour, rhythmic vessel seal.",
    },
    {
      stageOrder: 8,
      stageType: "FINAL_REVEAL",
      label: "Steam Burst, Platter Cascade & Thumbs-Up",
      station: "Hero Showcase",
      targetDurationSeconds: 7,
      maxClipsPerScene: 3,
      pacingNotes: "Seal crack & rising steam, platter pour, glossy glaze pull + chef thumbs-up.",
    },
  ],
};

const PRESET_MAP: Record<Exclude<EpisodeStructurePresetId, "custom">, EpisodeStructureSpec> = {
  "inedible-40s-6stage": INEDIBLE_40S_SIX_STAGE_STRUCTURE,
  "inedible-20s-rapid": INEDIBLE_20S_RAPID_STRUCTURE,
};

export function listEpisodeStructurePresets(): EpisodeStructureSpec[] {
  return [
    structuredClone(INEDIBLE_40S_SIX_STAGE_STRUCTURE),
    structuredClone(INEDIBLE_20S_RAPID_STRUCTURE),
  ];
}

function defaultStationForStage(stageType: InedibleStructureStageType): string {
  switch (stageType) {
    case "OBJECT_REVEAL":
      return "Oak Butcher Block";
    case "EXTRACT":
      return "Disassembly Station";
    case "TRANSFORM_PREP":
      return "Prep Board";
    case "COOK_SPECTACLE":
      return "Cook Station";
    case "ASSEMBLE_PLATE":
      return "Plating Bench";
    case "FINAL_REVEAL":
    default:
      return "Hero Showcase";
  }
}

/**
 * Validates any EpisodeStructureSpec against a workflow's DurationPolicy so
 * workflow-specific shot pacing and duration bounds are preserved.
 */
export function validateStructureAgainstDurationPolicy(
  structure: EpisodeStructureSpec,
  durationPolicy?: DurationPolicy,
): StructureValidationResult {
  const issues: StructureValidationIssue[] = [];
  const totalDurationSeconds = structure.stages.reduce(
    (sum, s) => sum + s.targetDurationSeconds,
    0,
  );

  if (totalDurationSeconds !== structure.targetRuntimeSeconds) {
    issues.push({
      code: "DURATION_SUM_MISMATCH",
      message: `Stage durations sum to ${totalDurationSeconds}s, expected ${structure.targetRuntimeSeconds}s.`,
    });
  }

  if (durationPolicy) {
    if (structure.targetRuntimeSeconds < durationPolicy.minShotSeconds * 2) {
      issues.push({
        code: "RUNTIME_BELOW_WORKFLOW_MIN",
        message: `Target runtime ${structure.targetRuntimeSeconds}s is shorter than minimum workflow pacing (${durationPolicy.minShotSeconds * 2}s).`,
      });
    }

    for (const stage of structure.stages) {
      if (stage.targetDurationSeconds < durationPolicy.minShotSeconds) {
        issues.push({
          code: "STAGE_BELOW_MIN_SHOT",
          stageOrder: stage.stageOrder,
          message: `Stage "${stage.label}" (${stage.targetDurationSeconds}s) is below workflow minShotSeconds (${durationPolicy.minShotSeconds}s).`,
        });
      }
      // A multi-clip stage may span up to maxClipsPerScene * maxShotSeconds, while
      // single-clip stages must fit inside maxShotSeconds.
      const allowedStageMax = durationPolicy.maxShotSeconds * Math.max(1, stage.maxClipsPerScene);
      if (stage.targetDurationSeconds > allowedStageMax) {
        issues.push({
          code: "STAGE_ABOVE_MAX_SHOT",
          stageOrder: stage.stageOrder,
          message: `Stage "${stage.label}" (${stage.targetDurationSeconds}s) exceeds workflow max budget (${allowedStageMax}s across ${stage.maxClipsPerScene} clip(s)).`,
        });
      }
    }
  }

  return {
    isValid: issues.length === 0,
    totalDurationSeconds,
    issues,
  };
}

/**
 * Scales a list of positive stage durations proportionally to match an exact target sum,
 * respecting optional per-stage minimum duration bounds where possible.
 */
export function allocateStageDurations(
  baseDurations: number[],
  targetTotalSeconds: number,
  minPerStage = 2,
): number[] {
  if (baseDurations.length === 0) return [];
  const safeTotal = Math.max(baseDurations.length * minPerStage, Math.round(targetTotalSeconds));
  const baseSum = baseDurations.reduce((sum, d) => sum + Math.max(1, d), 0) || baseDurations.length;

  const allocated = baseDurations.map((d) =>
    Math.max(minPerStage, Math.round((Math.max(1, d) / baseSum) * safeTotal)),
  );

  let diff = safeTotal - allocated.reduce((sum, d) => sum + d, 0);
  let cursor = allocated.length - 1;
  let guard = 0;

  while (diff !== 0 && guard < 200) {
    guard++;
    const idx = ((cursor % allocated.length) + allocated.length) % allocated.length;
    if (diff > 0) {
      allocated[idx] += 1;
      diff -= 1;
    } else if (allocated[idx] > minPerStage) {
      allocated[idx] -= 1;
      diff += 1;
    }
    cursor -= 1;
  }

  return allocated;
}

export function buildCustomEpisodeStructure(
  input: CustomEpisodeStructureInput,
  durationPolicy?: DurationPolicy,
): { structure: EpisodeStructureSpec; validation: StructureValidationResult } {
  const sumDurations = input.stages.reduce(
    (sum, s) => sum + Math.max(1, Math.round(s.targetDurationSeconds)),
    0,
  );
  const minPerStage = durationPolicy?.minShotSeconds ?? 2;
  const targetRuntime = input.targetRuntimeSeconds
    ? Math.max(input.stages.length * minPerStage, Math.round(input.targetRuntimeSeconds))
    : sumDurations;

  const scaledDurations =
    targetRuntime === sumDurations
      ? input.stages.map((s) => Math.max(1, Math.round(s.targetDurationSeconds)))
      : allocateStageDurations(
        input.stages.map((s) => s.targetDurationSeconds),
        targetRuntime,
        Math.min(minPerStage, Math.max(1, Math.floor(targetRuntime / input.stages.length))),
      );

  const stages: EpisodeStageBlueprint[] = input.stages.map((stage, idx) => ({
    stageOrder: idx + 1,
    stageType: stage.stageType,
    label: stage.label.trim(),
    station: stage.station?.trim() || defaultStationForStage(stage.stageType),
    targetDurationSeconds: scaledDurations[idx],
    maxClipsPerScene: stage.maxClipsPerScene ?? 2,
    pacingNotes: stage.pacingNotes?.trim() || `${stage.label.trim()} continuity action`,
  }));

  const structure = EpisodeStructureSpecSchema.parse({
    id: input.id?.trim() || "custom",
    presetId: "custom",
    name: input.name.trim(),
    description:
      input.description?.trim() ||
      `Custom ${stages.length}-stage structure (${targetRuntime}s total).`,
    workflowModuleId: input.workflowModuleId?.trim() || "inedible-kitchen",
    targetRuntimeSeconds: targetRuntime,
    pacingMode: "CUSTOM",
    stages,
  });

  const validation = validateStructureAgainstDurationPolicy(structure, durationPolicy);
  return { structure, validation };
}

/**
 * Resolves an EpisodeStructureSpec from a preset ID, custom input, full spec, or runtime heuristic.
 * Scales stage timings proportionally if `targetRuntimeSeconds` differs from the base preset.
 */
export function resolveEpisodeStructure(
  selector?:
    | EpisodeStructureSpec
    | EpisodeStructurePresetId
    | "inedible-60s-8stage"
    | CustomEpisodeStructureInput
    | null,
  options?: {
    targetRuntimeSeconds?: number | null;
    workflowModuleId?: string;
    durationPolicy?: DurationPolicy;
  },
): EpisodeStructureSpec {
  const workflowModuleId = options?.workflowModuleId || "inedible-kitchen";
  const requestedRuntime =
    typeof options?.targetRuntimeSeconds === "number" && options.targetRuntimeSeconds > 0
      ? Math.round(options.targetRuntimeSeconds)
      : undefined;

  let base: EpisodeStructureSpec;
  if (!selector) {
    const defaultPreset: Exclude<EpisodeStructurePresetId, "custom"> =
      requestedRuntime !== undefined && requestedRuntime <= 28
        ? "inedible-20s-rapid"
        : "inedible-40s-6stage";
    base = structuredClone(PRESET_MAP[defaultPreset]);
  } else if (typeof selector === "string") {
    if (selector === "inedible-20s-rapid" || selector === "inedible-40s-6stage") {
      base = structuredClone(PRESET_MAP[selector]);
    } else if (selector === "inedible-60s-8stage") {
      base = structuredClone(INEDIBLE_60S_EIGHT_STAGE_STRUCTURE);
    } else {
      base = structuredClone(INEDIBLE_40S_SIX_STAGE_STRUCTURE);
    }
  } else if ("presetId" in selector) {
    base = EpisodeStructureSpecSchema.parse(selector);
  } else {
    base = buildCustomEpisodeStructure(
      { ...selector, workflowModuleId: selector.workflowModuleId || workflowModuleId },
      options?.durationPolicy,
    ).structure;
  }

  const effectiveRuntime = requestedRuntime ?? base.targetRuntimeSeconds;
  const minStage = options?.durationPolicy
    ? Math.min(options.durationPolicy.minShotSeconds, Math.max(2, Math.floor(effectiveRuntime / base.stages.length)))
    : 2;

  if (effectiveRuntime !== base.targetRuntimeSeconds) {
    const scaled = allocateStageDurations(
      base.stages.map((s) => s.targetDurationSeconds),
      effectiveRuntime,
      minStage,
    );
    return {
      ...base,
      workflowModuleId,
      targetRuntimeSeconds: scaled.reduce((sum, s) => sum + s, 0),
      stages: base.stages.map((stage, idx) => ({
        ...stage,
        targetDurationSeconds: scaled[idx],
      })),
    };
  }

  return {
    ...base,
    workflowModuleId,
  };
}
