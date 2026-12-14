import { z } from "zod";
import {
  buildHollywoodOpeningSpectacle,
  detectPhysicalEntities,
  OBJECT_COMPONENT_REGISTRY,
  resolveObjectComponentSpecs,
} from "@/lib/story/world-engine";
import { resolveDishEquipmentKit } from "@/lib/story/inedible-pipeline";
import type { TextGenerationProvider } from "@/lib/providers/types";
import type { DurationPolicy } from "@/lib/workflows/types";
import {
  allocateStageDurations,
  resolveEpisodeStructure,
  type CustomEpisodeStructureInput,
  type EpisodeStageBlueprint,
  type EpisodeStructurePresetId,
  type EpisodeStructureSpec,
} from "./structures";

export const CONFIDENCE_SOURCES = [
  "REGISTRY_KNOWN",
  "INFERRED",
  "UNKNOWN_NEEDS_INPUT",
] as const;

export type ConfidenceSource = (typeof CONFIDENCE_SOURCES)[number];
export const ConfidenceSourceSchema = z.enum(CONFIDENCE_SOURCES);

export const CULINARY_ROLES = [
  "BASE",
  "PROTEIN_ANALOGUE",
  "NOODLE_RIBBON",
  "SPICE_DUST",
  "GLAZE_SAUCE",
  "GARNISH",
  "VESSEL_ELEMENT",
] as const;

export type CulinaryRole = (typeof CULINARY_ROLES)[number];

export const STAGE_TYPES = [
  "OBJECT_REVEAL",
  "EXTRACT",
  "TRANSFORM_PREP",
  "COOK_SPECTACLE",
  "ASSEMBLE_PLATE",
  "FINAL_REVEAL",
] as const;

export type TransformationStageType = (typeof STAGE_TYPES)[number];

export const HeroObjectSpecSchema = z.object({
  name: z.string().min(1),
  originContext: z.string().min(1),
  quantity: z.number().int().positive().optional(),
  confidence: ConfidenceSourceSchema.default("INFERRED"),
  notes: z.string().optional(),
});

export type HeroObjectSpec = z.infer<typeof HeroObjectSpecSchema>;

export const DiscoveredComponentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  shape: z.string().min(1),
  texture: z.string().min(1),
  material: z.string().min(1),
  color: z.string().min(1),
  mechanicalProperty: z.string().min(1),
  isSelected: z.boolean().default(true),
  extractionMethod: z.string().min(1),
  extractionTools: z.array(z.string()).default([]),
  preparationMethod: z.string().optional(),
  progressiveVisualState: z.string().optional(),
  confidence: ConfidenceSourceSchema.default("INFERRED"),
});

export type DiscoveredComponent = z.infer<typeof DiscoveredComponentSchema>;

export const CulinaryIngredientSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  culinaryRole: z.enum(CULINARY_ROLES).default("BASE"),
  sourceComponentIds: z.array(z.string()).default([]),
  isAdditionalExternalIngredient: z.boolean().default(false),
  creativeJustification: z.string().optional(),
  externalIngredientApproved: z.boolean().default(false),
  visualStateAfterTransform: z.string().min(1),
  transformationMethod: z.string().optional(),
  presentationRole: z.string().optional(),
  confidence: ConfidenceSourceSchema.default("INFERRED"),
});

export type CulinaryIngredient = z.infer<typeof CulinaryIngredientSchema>;

export const TransformationStepSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().positive(),
  stageType: z.enum(STAGE_TYPES),
  title: z.string().min(1),
  station: z.string().min(1),
  inputComponentIds: z.array(z.string()).default([]),
  inputIngredientIds: z.array(z.string()).default([]),
  outputIngredientIds: z.array(z.string()).default([]),
  method: z.string().min(1),
  tools: z.array(z.string()).default([]),
  equipment: z.string().optional(),
  foleyCue: z.string().min(1),
});

export type TransformationStep = z.infer<typeof TransformationStepSchema>;

export const GenerationClipPlanSchema = z.object({
  clipOrder: z.number().int().positive(),
  primaryPhysicalAction: z.string().min(1),
  groupedStepIds: z.array(z.string()).min(1),
  cameraFraming: z.string().min(1),
  continuityAnchors: z.array(z.string()).default([]),
  estimatedDurationSeconds: z.number().positive(),
  groupingReason: z.string().min(1),
});

export type GenerationClipPlan = z.infer<typeof GenerationClipPlanSchema>;

export const ScenePlanUnitSchema = z.object({
  sceneNumber: z.number().int().positive(),
  heading: z.string().min(1),
  narrativePurpose: z.string().min(1),
  station: z.string().min(1),
  transformationStepIds: z.array(z.string()).min(1),
  componentIds: z.array(z.string()).default([]),
  ingredientIds: z.array(z.string()).default([]),
  visualActionSummary: z.string().min(1),
  estimatedDurationSeconds: z.number().positive(),
  clipUnits: z.array(GenerationClipPlanSchema).min(1),
});

export type ScenePlanUnit = z.infer<typeof ScenePlanUnitSchema>;

export const EquipmentKitSchema = z.object({
  prepTools: z.string().min(1),
  searingVessel: z.string().min(1),
  mainCookingVessel: z.string().min(1),
  utensils: z.string().min(1),
  servingPlatter: z.string().min(1),
});

export const ProposedDishDesignSchema = z.object({
  dishName: z.string().min(1),
  culinaryConcept: z.string().min(1),
  finalVisualAppearance: z.string().min(1),
  servingPlatter: z.string().min(1),
  equipmentKit: EquipmentKitSchema,
  confidence: ConfidenceSourceSchema.default("INFERRED"),
});

export type ProposedDishDesign = z.infer<typeof ProposedDishDesignSchema>;

export const DEFAULT_INEDIBLE_SAFETY_STATEMENT =
  "CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT INGEST OR ATTEMPT AT HOME.";

export const FictionalSafetyPolicySchema = z.object({
  conceptualArtOnly: z.literal(true).default(true),
  prohibitRealWorldHeatingOrConsumptionInstructions: z.literal(true).default(true),
  forbidEatingOrTastingActions: z.literal(true).default(true),
  safetyStatement: z.string().default(DEFAULT_INEDIBLE_SAFETY_STATEMENT),
});

export type FictionalSafetyPolicy = z.infer<typeof FictionalSafetyPolicySchema>;

export const TransformationDesignSchema = z.object({
  version: z.literal(1).default(1),
  heroObject: HeroObjectSpecSchema,
  components: z.array(DiscoveredComponentSchema).min(1),
  ingredients: z.array(CulinaryIngredientSchema).min(1),
  steps: z.array(TransformationStepSchema).min(1),
  scenePlan: z.array(ScenePlanUnitSchema).default([]),
  dish: ProposedDishDesignSchema,
  safetyPolicy: FictionalSafetyPolicySchema.default({
    conceptualArtOnly: true,
    prohibitRealWorldHeatingOrConsumptionInstructions: true,
    forbidEatingOrTastingActions: true,
    safetyStatement: DEFAULT_INEDIBLE_SAFETY_STATEMENT,
  }),
  designHash: z.string().optional(),
});

export type TransformationDesign = z.infer<typeof TransformationDesignSchema>;

export interface SafetyIssue {
  code: "AFFIRMATIVE_CONSUMPTION_DEPICTION" | "REAL_WORLD_HAZARDOUS_INSTRUCTION";
  fieldPath: string;
  excerpt: string;
  reason: string;
}

export interface TransformationValidationIssue {
  code:
  | "NO_SELECTED_COMPONENTS"
  | "UNTRACED_INGREDIENT"
  | "UNAPPROVED_EXTERNAL_INGREDIENT"
  | "BROKEN_STEP_LINEAGE"
  | "UNKNOWN_FIELDS_REQUIRE_INPUT"
  | "FICTIONAL_SAFETY_VIOLATION"
  | "MISSING_SCENE_PLAN"
  | "MISSING_COOKING_EQUIPMENT"
  | "PASSIVE_OR_MAGICAL_CHOREOGRAPHY"
  | "MISSING_DISMANTLING_ACTIONS"
  | "MISSING_CULINARY_CHOREOGRAPHY";
  fieldPath: string;
  message: string;
}

export interface TransformationValidationReport {
  isValid: boolean;
  canAutoApprove: boolean;
  hasUnknownFields: boolean;
  errors: TransformationValidationIssue[];
  warnings: TransformationValidationIssue[];
  safetyIssues: SafetyIssue[];
}

/**
 * Browser-safe deterministic FNV-1a 64-bit hex digest for canonical design verification.
 */
export function computeTransformationDesignHash(
  design: Omit<TransformationDesign, "designHash">,
): string {
  const canonical = JSON.stringify({
    version: design.version,
    heroObject: design.heroObject,
    components: design.components,
    ingredients: design.ingredients,
    steps: design.steps,
    scenePlan: design.scenePlan,
    dish: design.dish,
    safetyPolicy: design.safetyPolicy,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function withDesignHash(design: TransformationDesign): TransformationDesign {
  const { designHash: _ignored, ...rest } = design;
  return {
    ...rest,
    designHash: computeTransformationDesignHash(rest),
  };
}

/**
 * Strips explicit negated safety directives and disclaimers before scanning
 * for affirmative consumption depictions or real-world DIY preparation instructions.
 */
function stripSafeNegatedClauses(text: string): string {
  return text
    .replace(new RegExp(DEFAULT_INEDIBLE_SAFETY_STATEMENT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ")
    .replace(
      /\b(?:strictly\s+)?(?:no|zero|never|not|forbid(?:s|den)?|prohibit(?:s|ed)?|ban(?:s|ned)?|without|do\s+not|don't)\s+(?:real[- ]world\s+)?[^.;\n]{0,80}\b(?:eat(?:ing)?|tast(?:e|ing)|bit(?:e|ing)|chew(?:ing)?|ingest(?:ing|ion)?|swallow(?:ing)?|consum(?:e|ing|ption)|mouth|cook(?:ing)?\s+at\s+home)\b[^.;\n]*/gi,
      " ",
    )
    .replace(/\bbite-sized\b/gi, "portion-sized")
    .replace(/\binedible\b/gi, "non-consumable");
}

const AFFIRMATIVE_CONSUMPTION_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(?:chef|character|person|presenter|host|viewer|guest|you|they|he|she)\s+(?:actually\s+)?(?:eats?|bites?|takes\s+a\s+bite|chews?|tastes?|swallows?|puts?\s+[^.;\n]{0,30}\s+in\s+(?:their|his|her|the)\s+mouth|drinks?)\b/i,
    reason: "Depicts an on-screen character or person eating, tasting, biting, or ingesting non-edible material.",
  },
  {
    pattern: /\b(?:taste\s+test|mukbang\s+eating|eat\s+on\s+camera|chewing\s+sound|eating\s+the\s+dish)\b/i,
    reason: "Requests an eating or taste-test sequence incompatible with fictional non-edible artwork.",
  },
];

const HAZARDOUS_REAL_WORLD_INSTRUCTION_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(?:how\s+to\s+(?:cook|fry|melt|bake|eat|prepare)\s+[^.;\n]{0,40}\s+at\s+home|step-by-step\s+(?:guide|recipe)\s+to\s+(?:eat|ingest|consume)|you\s+can\s+safely\s+(?:eat|fry|cook|melt)|preheat\s+your\s+(?:home\s+)?oven|serve\s+(?:to|for)\s+(?:guests|kids|family)\s+to\s+eat|safe\s+to\s+(?:eat|ingest|taste))\b/i,
    reason: "Reads like real-world DIY heating or consumption instructions for non-edible materials.",
  },
  {
    pattern:
      /\b(?:melt\s+(?:plastic|pvc|pcb|circuit|battery|solder|glass)\s+in\s+your\s+(?:kitchen|pan)\s+(?:and|to)\s+(?:eat|taste|serve))\b/i,
    reason: "Instructs melting toxic or non-edible materials in a real kitchen for consumption.",
  },
];

export function validateFictionalSafetyText(text: string, fieldPath: string): SafetyIssue[] {
  const cleaned = stripSafeNegatedClauses(text || "");
  const issues: SafetyIssue[] = [];

  for (const rule of AFFIRMATIVE_CONSUMPTION_PATTERNS) {
    const match = cleaned.match(rule.pattern);
    if (match) {
      issues.push({
        code: "AFFIRMATIVE_CONSUMPTION_DEPICTION",
        fieldPath,
        excerpt: match[0],
        reason: rule.reason,
      });
    }
  }

  for (const rule of HAZARDOUS_REAL_WORLD_INSTRUCTION_PATTERNS) {
    const match = cleaned.match(rule.pattern);
    if (match) {
      issues.push({
        code: "REAL_WORLD_HAZARDOUS_INSTRUCTION",
        fieldPath,
        excerpt: match[0],
        reason: rule.reason,
      });
    }
  }

  return issues;
}

export function validateFictionalSafety(design: TransformationDesign): SafetyIssue[] {
  const fields: Array<{ path: string; text: string }> = [
    { path: "heroObject.name", text: design.heroObject.name },
    { path: "dish.dishName", text: design.dish.dishName },
    { path: "dish.culinaryConcept", text: design.dish.culinaryConcept },
    { path: "dish.finalVisualAppearance", text: design.dish.finalVisualAppearance },
  ];

  design.components.forEach((c, idx) => {
    fields.push({ path: `components[${idx}].extractionMethod`, text: c.extractionMethod });
  });
  design.ingredients.forEach((ing, idx) => {
    fields.push({ path: `ingredients[${idx}].name`, text: ing.name });
    fields.push({
      path: `ingredients[${idx}].visualStateAfterTransform`,
      text: ing.visualStateAfterTransform,
    });
  });
  design.steps.forEach((step, idx) => {
    fields.push({ path: `steps[${idx}].method`, text: step.method });
    fields.push({ path: `steps[${idx}].title`, text: step.title });
  });
  design.scenePlan.forEach((sc, idx) => {
    fields.push({ path: `scenePlan[${idx}].visualActionSummary`, text: sc.visualActionSummary });
  });

  const issues: SafetyIssue[] = [];
  for (const f of fields) {
    issues.push(...validateFictionalSafetyText(f.text, f.path));
  }
  return issues;
}

/**
 * Groups TransformationSteps -> ScenePlanUnits -> GenerationClipPlans.
 * Story quality and station coherence come first; compatible same-station
 * micro-actions are grouped into fewer GenerationClips to save AI generations.
 */
function closestStageIndex(
  stageType: TransformationStageType,
  stages: EpisodeStageBlueprint[],
): number {
  const exactIdx = stages.findIndex((s) => s.stageType === stageType);
  if (exactIdx !== -1) return exactIdx;

  // Map omitted intermediate stages (e.g. ASSEMBLE_PLATE in 20s rapid) cleanly
  if (stageType === "ASSEMBLE_PLATE") {
    const cookIdx = stages.findIndex((s) => s.stageType === "COOK_SPECTACLE");
    if (cookIdx !== -1) return cookIdx;
  }
  const canonicalOrder: TransformationStageType[] = [
    "OBJECT_REVEAL",
    "EXTRACT",
    "TRANSFORM_PREP",
    "COOK_SPECTACLE",
    "ASSEMBLE_PLATE",
    "FINAL_REVEAL",
  ];
  const targetRank = canonicalOrder.indexOf(stageType);
  let bestIdx = 0;
  let bestDist = Infinity;
  stages.forEach((st, idx) => {
    const rank = canonicalOrder.indexOf(st.stageType);
    const dist = Math.abs(rank - targetRank);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function planScenesAndClipsFromTransformation(
  design: Pick<TransformationDesign, "heroObject" | "components" | "ingredients" | "steps" | "dish">,
  options?: {
    targetRuntimeSeconds?: number;
    structure?:
    | EpisodeStructureSpec
    | EpisodeStructurePresetId
    | "inedible-60s-8stage"
    | CustomEpisodeStructureInput;
    durationPolicy?: DurationPolicy;
  },
): ScenePlanUnit[] {
  const orderedSteps = [...design.steps].sort((a, b) => a.order - b.order);
  if (orderedSteps.length === 0) return [];

  const resolvedStructure = options?.structure
    ? resolveEpisodeStructure(options.structure, {
      targetRuntimeSeconds: options.targetRuntimeSeconds,
      durationPolicy: options.durationPolicy,
    })
    : undefined;

  const targetTotal = Math.max(
    10,
    options?.targetRuntimeSeconds ?? resolvedStructure?.targetRuntimeSeconds ?? 40,
  );
  const componentMap = new Map(design.components.map((c) => [c.id, c]));
  const ingredientMap = new Map(design.ingredients.map((i) => [i.id, i]));

  const minShotSec = options?.durationPolicy?.minShotSeconds ?? 2;
  const maxShotSec = options?.durationPolicy?.maxShotSeconds ?? 12;

  let sceneGroupsWithBlueprint: Array<{
    steps: TransformationStep[];
    blueprint?: EpisodeStageBlueprint;
  }> = [];

  if (resolvedStructure) {
    // Allocate steps across the configured blueprint stages cleanly, spreading
    // evenly across repeated stage types (e.g. multiple TRANSFORM_PREP stages in 8-stage mode).
    const buckets: TransformationStep[][] = resolvedStructure.stages.map(() => []);
    if (
      resolvedStructure.stages.length === orderedSteps.length &&
      orderedSteps.every((s, idx) => s.stageType === resolvedStructure.stages[idx].stageType)
    ) {
      orderedSteps.forEach((step, idx) => buckets[idx].push(step));
    } else {
      const stepsByPrimaryIdx = new Map<number, TransformationStep[]>();
      for (const step of orderedSteps) {
        const idx = closestStageIndex(step.stageType, resolvedStructure.stages);
        const list = stepsByPrimaryIdx.get(idx) ?? [];
        list.push(step);
        stepsByPrimaryIdx.set(idx, list);
      }

      for (const [primaryIdx, matchedSteps] of stepsByPrimaryIdx.entries()) {
        const targetStageType = resolvedStructure.stages[primaryIdx].stageType;
        const slotIndices = resolvedStructure.stages
          .map((st, sIdx) => (st.stageType === targetStageType ? sIdx : -1))
          .filter((sIdx) => sIdx >= 0);

        if (slotIndices.length <= 1 || matchedSteps.length === 1) {
          buckets[primaryIdx].push(...matchedSteps);
        } else {
          matchedSteps.forEach((step, k) => {
            const slotOffset = Math.min(
              slotIndices.length - 1,
              Math.floor((k * slotIndices.length) / matchedSteps.length),
            );
            buckets[slotIndices[slotOffset]].push(step);
          });
        }
      }
    }

    sceneGroupsWithBlueprint = resolvedStructure.stages
      .map((bp, idx) => ({ steps: buckets[idx], blueprint: bp }))
      .filter((entry) => entry.steps.length > 0);

    // Fallback safety if somehow nothing matched
    if (sceneGroupsWithBlueprint.length === 0) {
      sceneGroupsWithBlueprint = [{ steps: orderedSteps, blueprint: resolvedStructure.stages[0] }];
    }
  } else {
    // Group steps into coherent Scenes without forcing 1 step = 1 scene:
    // adjacent steps group only when they share the same physical station and
    // compatible stage group (OBJECT_REVEAL/EXTRACT or PREP or COOK or PLATE).
    const stageBucket = (st: TransformationStageType): string => {
      if (st === "OBJECT_REVEAL" || st === "EXTRACT") return "HARVEST";
      if (st === "TRANSFORM_PREP") return "PREP";
      if (st === "COOK_SPECTACLE") return "COOK";
      if (st === "ASSEMBLE_PLATE") return "ASSEMBLE";
      return "REVEAL";
    };

    const sceneGroups: TransformationStep[][] = [];
    for (const step of orderedSteps) {
      const prevGroup = sceneGroups[sceneGroups.length - 1];
      const prevStep = prevGroup?.[prevGroup.length - 1];
      const canShareScene =
        Boolean(prevStep) &&
        stageBucket(prevStep!.stageType) === stageBucket(step.stageType) &&
        (prevStep!.station.toLowerCase() === step.station.toLowerCase() ||
          stageBucket(prevStep!.stageType) === "HARVEST") &&
        prevGroup!.length < 3;

      if (canShareScene) {
        prevGroup!.push(step);
      } else {
        sceneGroups.push([step]);
      }
    }

    sceneGroupsWithBlueprint = sceneGroups.map((steps) => ({ steps }));
  }

  const baseWeights = sceneGroupsWithBlueprint.map((entry) =>
    entry.blueprint ? entry.blueprint.targetDurationSeconds : Math.max(1, entry.steps.length),
  );
  const perSceneDurations = allocateStageDurations(
    baseWeights,
    targetTotal,
    Math.min(minShotSec, Math.max(2, Math.floor(targetTotal / sceneGroupsWithBlueprint.length))),
  );

  let nextClipOrder = 1;
  return sceneGroupsWithBlueprint.map((entry, idx) => {
    const group = entry.steps;
    const blueprint = entry.blueprint;
    const sceneNum = idx + 1;
    const primaryStep = group[0];
    const sceneDurationTarget = perSceneDurations[idx];
    const isNonGenericOriginStation =
      primaryStep.stageType === "OBJECT_REVEAL" &&
      Boolean(primaryStep.station) &&
      !/^(?:oak\s+)?butcher\s*block(?:\s+workbench)?$/i.test(primaryStep.station.trim());
    const stationName = isNonGenericOriginStation
      ? primaryStep.station
      : blueprint?.station || primaryStep.station;
    const maxClipsForScene = blueprint?.maxClipsPerScene ?? 3;

    const compIds = Array.from(
      new Set(group.flatMap((s) => s.inputComponentIds).filter((id) => componentMap.has(id))),
    );
    const ingIds = Array.from(
      new Set(
        group
          .flatMap((s) => [...s.inputIngredientIds, ...s.outputIngredientIds])
          .filter((id) => ingredientMap.has(id)),
      ),
    );

    // Sub-group steps into GenerationClipPlan units (same station + compatible tools + continuous state)
    const clipBuckets: TransformationStep[][] = [];
    for (const s of group) {
      const prevClip = clipBuckets[clipBuckets.length - 1];
      const prevS = prevClip?.[prevClip.length - 1];
      const compatibleState =
        Boolean(prevS) &&
        prevS!.station.toLowerCase() === s.station.toLowerCase() &&
        prevS!.stageType === s.stageType &&
        prevClip!.length < 2;

      if (compatibleState) {
        prevClip!.push(s);
      } else if (clipBuckets.length >= maxClipsForScene && prevClip) {
        prevClip.push(s);
      } else {
        clipBuckets.push([s]);
      }
    }

    const clipMin = Math.max(2, Math.min(minShotSec, Math.floor(sceneDurationTarget / clipBuckets.length)));
    const clipDurations = allocateStageDurations(
      clipBuckets.map((b) => b.length),
      sceneDurationTarget,
      clipMin,
    ).map((d) => Math.min(maxShotSec * 2, d));

    const clipUnits: GenerationClipPlan[] = clipBuckets.map((bucket, bIdx) => {
      const first = bucket[0];
      const validEquipAnchor = filterValidEquipmentText(first.equipment);
      const anchors = Array.from(
        new Set([
          design.heroObject.name,
          ...bucket
            .flatMap((s) => s.inputComponentIds)
            .map((id) => componentMap.get(id)?.name)
            .filter((v): v is string => Boolean(v)),
          ...(validEquipAnchor ? [validEquipAnchor] : []),
        ]),
      );

      const framing =
        first.stageType === "FINAL_REVEAL"
          ? "Macro Reveal Pull to Medium Character Showcase"
          : first.stageType === "OBJECT_REVEAL"
            ? "Macro Establishing 45-Degree Workbench"
            : first.stageType === "ASSEMBLE_PLATE"
              ? "Top-Down Flat Lay / 45-Degree Plating Macro"
              : "Macro 45-Degree Close-Up";

      return {
        clipOrder: nextClipOrder++,
        primaryPhysicalAction: bucket.map((s) => `${s.title}: ${s.method}`).join(" -> "),
        groupedStepIds: bucket.map((s) => s.id),
        cameraFraming: framing,
        continuityAnchors: anchors,
        estimatedDurationSeconds: clipDurations[bIdx],
        groupingReason:
          bucket.length > 1
            ? `Grouped ${bucket.length} compatible ${first.stageType} micro-actions at ${stationName} into 1 continuous clip to preserve motion continuity and reduce AI generations.`
            : `Dedicated clip for distinct ${first.stageType} physical state transition at ${stationName}.`,
      };
    });

    const stageHeadingSuffix = blueprint
      ? `${blueprint.label.toUpperCase()} (${group.map((s) => s.title.toUpperCase()).join(" & ")})`
      : group.map((s) => s.title.toUpperCase()).join(" & ");

    return {
      sceneNumber: sceneNum,
      heading: `INT. ${stationName.toUpperCase()} - ${stageHeadingSuffix}`,
      narrativePurpose: blueprint
        ? `${blueprint.label}: ${group.map((s) => s.title).join(" + ")}`
        : group.map((s) => s.title).join(" + "),
      station: stationName,
      transformationStepIds: group.map((s) => s.id),
      componentIds: compIds,
      ingredientIds: ingIds,
      visualActionSummary: group
        .map((s) => {
          const validTools = s.tools
            .map((t) => filterValidEquipmentText(t))
            .filter((t): t is string => Boolean(t));
          const toolPhrase = validTools.length > 0 ? ` using ${validTools.join(", ")}` : "";
          return `${s.method}${toolPhrase} (${s.foleyCue}).`;
        })
        .join(" "),
      estimatedDurationSeconds: clipUnits.reduce((acc, c) => acc + c.estimatedDurationSeconds, 0),
      clipUnits,
    };
  });
}

export function validateTransformationDesign(
  design: TransformationDesign,
): TransformationValidationReport {
  const errors: TransformationValidationIssue[] = [];
  const warnings: TransformationValidationIssue[] = [];

  const selectedComponents = design.components.filter((c) => c.isSelected);
  const selectedCompIds = new Set(selectedComponents.map((c) => c.id));
  const ingredientIds = new Set(design.ingredients.map((i) => i.id));

  if (selectedComponents.length === 0) {
    errors.push({
      code: "NO_SELECTED_COMPONENTS",
      fieldPath: "components",
      message: "At least one physical component from the original object must be selected.",
    });
  }

  // Ingredient traceability (1->many and many->1 supported)
  design.ingredients.forEach((ing, idx) => {
    if (ing.isAdditionalExternalIngredient) {
      if (!ing.creativeJustification?.trim() || !ing.externalIngredientApproved) {
        errors.push({
          code: "UNAPPROVED_EXTERNAL_INGREDIENT",
          fieldPath: `ingredients[${idx}]`,
          message: `Additional external ingredient "${ing.name}" requires creative justification and explicit creator approval.`,
        });
      }
      return;
    }

    const validSources = ing.sourceComponentIds.filter((cid) => selectedCompIds.has(cid));
    if (validSources.length === 0) {
      errors.push({
        code: "UNTRACED_INGREDIENT",
        fieldPath: `ingredients[${idx}].sourceComponentIds`,
        message: `Culinary equivalent "${ing.name}" must trace back to at least one selected component of ${design.heroObject.name}.`,
      });
    }
  });

  // Step lineage check
  design.steps.forEach((step, idx) => {
    const missingComps = step.inputComponentIds.filter((cid) => !selectedCompIds.has(cid));
    const missingIngs = [...step.inputIngredientIds, ...step.outputIngredientIds].filter(
      (iid) => !ingredientIds.has(iid),
    );
    if (missingComps.length > 0 || missingIngs.length > 0) {
      errors.push({
        code: "BROKEN_STEP_LINEAGE",
        fieldPath: `steps[${idx}]`,
        message: `Transformation step "${step.title}" references missing or deselected component/ingredient IDs.`,
      });
    }
  });

  if (!design.scenePlan || design.scenePlan.length === 0) {
    errors.push({
      code: "MISSING_SCENE_PLAN",
      fieldPath: "scenePlan",
      message: "Transformation design must include at least one planned ScenePlanUnit with GenerationClipPlan.",
    });
  }

  // Uncertainty transparency check (explicit confidence tag OR literal UNKNOWN_NEEDS_INPUT placeholder)
  const containsUnknownPlaceholder = (...values: Array<string | undefined | null>) =>
    values.some((v) => typeof v === "string" && v.includes("UNKNOWN_NEEDS_INPUT"));

  let hasUnknownFields = false;
  if (
    design.heroObject.confidence === "UNKNOWN_NEEDS_INPUT" ||
    containsUnknownPlaceholder(design.heroObject.name, design.heroObject.originContext, design.heroObject.notes)
  ) {
    hasUnknownFields = true;
    warnings.push({
      code: "UNKNOWN_FIELDS_REQUIRE_INPUT",
      fieldPath: "heroObject",
      message: `Confirm where "${design.heroObject.name}" comes from (Origin Workshop / Habitat Context) before approving.`,
    });
  }
  selectedComponents.forEach((comp, idx) => {
    if (
      comp.confidence === "UNKNOWN_NEEDS_INPUT" ||
      containsUnknownPlaceholder(
        comp.name,
        comp.shape,
        comp.texture,
        comp.material,
        comp.color,
        comp.mechanicalProperty,
        comp.extractionMethod,
      )
    ) {
      hasUnknownFields = true;
      warnings.push({
        code: "UNKNOWN_FIELDS_REQUIRE_INPUT",
        fieldPath: `components[${idx}]`,
        message: `Confirm the material/texture details for "${comp.name}" before approving.`,
      });
    }
  });
  design.ingredients.forEach((ing, idx) => {
    if (
      ing.confidence === "UNKNOWN_NEEDS_INPUT" ||
      containsUnknownPlaceholder(ing.name, ing.visualStateAfterTransform, ing.creativeJustification)
    ) {
      hasUnknownFields = true;
      warnings.push({
        code: "UNKNOWN_FIELDS_REQUIRE_INPUT",
        fieldPath: `ingredients[${idx}]`,
        message: `Review food equivalent "${ing.name}" before approving.`,
      });
    }
  });
  if (
    design.dish.confidence === "UNKNOWN_NEEDS_INPUT" ||
    containsUnknownPlaceholder(
      design.dish.dishName,
      design.dish.culinaryConcept,
      design.dish.finalVisualAppearance,
    )
  ) {
    hasUnknownFields = true;
    warnings.push({
      code: "UNKNOWN_FIELDS_REQUIRE_INPUT",
      fieldPath: "dish",
      message: "Review the proposed fictional dish concept and confirm it looks right before approving.",
    });
  }

  // Conditional Equipment & Active Culinary Choreography checks (RC-4)
  // Reject missing/"None" tools or vessels ONLY when the selected choreography genuinely requires them.
  const eq = design.dish.equipmentKit;
  const PREP_TOOL_ACTION_RE =
    /\b(?:chop|slice|dice|crush|grind|grate|shred|mill|mix|stir|whisk|pound|press|shave|carve|unscrew|pry|pull|disassembl|dismantl|extract)\w*/i;
  const THERMAL_VESSEL_REQUIRED_RE =
    /\b(?:sear|sizzle|fry|deep-fry|boil|steam|roast|bake|saut[eé]|simmer|reduce|melt|temper|carameliz|toast|blister|tadka|scald|kettle|skillet|tawa|kadai|wok|handi|bain-marie|steamer|torch|chocolate|ganache|truffle|biryani|kothu|tempura|samosa|idiyappam)\b/i;

  const needsPrepTools = design.steps.some(
    (s) =>
      s.stageType === "EXTRACT" ||
      s.stageType === "TRANSFORM_PREP" ||
      PREP_TOOL_ACTION_RE.test(s.method),
  );
  const hasAnyStepTools = design.steps.some((s) =>
    s.tools.some((t) => !isPlaceholderEquipmentValue(t)),
  );
  if (needsPrepTools && isPlaceholderEquipmentValue(eq.prepTools) && !hasAnyStepTools) {
    errors.push({
      code: "MISSING_COOKING_EQUIPMENT",
      fieldPath: "dish.equipmentKit.prepTools",
      message:
        "Transformation choreography includes dismantling or prep actions and requires valid prep/extraction tools.",
    });
  }

  const allStepText = design.steps.map((s) => `${s.title} ${s.method} ${s.equipment || ""}`).join(" ");
  const requiresCookingVessel =
    design.steps.some(
      (s) =>
        s.stageType === "COOK_SPECTACLE" &&
        THERMAL_VESSEL_REQUIRED_RE.test(`${s.title} ${s.method} ${s.equipment || ""}`),
    ) ||
    THERMAL_VESSEL_REQUIRED_RE.test(`${design.dish.dishName} ${allStepText}`);

  if (requiresCookingVessel && isPlaceholderEquipmentValue(eq.mainCookingVessel)) {
    errors.push({
      code: "MISSING_COOKING_EQUIPMENT",
      fieldPath: "dish.equipmentKit.mainCookingVessel",
      message:
        "Selected thermal or confectionery cooking choreography requires an active cooking/tempering vessel (never 'None' or placeholder).",
    });
  }

  const requiresServingPlatter = design.steps.some(
    (s) => s.stageType === "ASSEMBLE_PLATE" || s.stageType === "FINAL_REVEAL",
  );
  if (requiresServingPlatter && isPlaceholderEquipmentValue(eq.servingPlatter)) {
    errors.push({
      code: "MISSING_COOKING_EQUIPMENT",
      fieldPath: "dish.equipmentKit.servingPlatter",
      message:
        "Assembly or final reveal stage requires a concrete serving vessel/plinth (never 'None' or placeholder).",
    });
  }

  const DISMANTLE_VERB_RE =
    /\b(?:disassembl|dismantl|unscrew|pry|extract|pull|crack|open|unspool|remove|detach|pop|harvest|break|split|sort|separate|peel|snaps?)\w*/i;
  const CULINARY_ACTION_VERB_RE =
    /\b(?:chop|slice|dice|crush|grind|grate|shred|mill|mix|stir|whisk|pound|press|melt|temper|sear|fry|boil|steam|pour|glaze|carameliz|shape|pipe|torch|knead|extrude|toss|fold|saut[eé]|simmer|whip|dust|shave)\w*/i;
  const MAGICAL_PASSIVE_RE =
    /\b(?:transmut(?:e|ed|ing|ation)|magically|morphs?\s+into|sparkles?\s+into|instantaneous(?:ly)?\s+turns?)\b/i;

  const combinedStepMethods = design.steps.map((s) => s.method).join(" ");
  if (design.steps.length > 0 && !DISMANTLE_VERB_RE.test(combinedStepMethods)) {
    errors.push({
      code: "MISSING_DISMANTLING_ACTIONS",
      fieldPath: "steps",
      message:
        "Transformation steps must include physical dismantling/extraction actions separating the source object components.",
    });
  }

  design.steps.forEach((step, idx) => {
    if (MAGICAL_PASSIVE_RE.test(step.method) && !CULINARY_ACTION_VERB_RE.test(step.method)) {
      errors.push({
        code: "PASSIVE_OR_MAGICAL_CHOREOGRAPHY",
        fieldPath: `steps[${idx}].method`,
        message: `Step "${step.title}" uses passive or magical transmutation instead of recognizable physical dismantling or culinary-inspired action.`,
      });
    }
    if (
      (step.stageType === "TRANSFORM_PREP" || step.stageType === "COOK_SPECTACLE") &&
      !CULINARY_ACTION_VERB_RE.test(step.method)
    ) {
      errors.push({
        code: "MISSING_CULINARY_CHOREOGRAPHY",
        fieldPath: `steps[${idx}].method`,
        message: `Stage ${step.stageType} ("${step.title}") must specify concrete culinary-inspired preparation or cooking actions (chop, crush, grind, melt, temper, sear, steam, glaze, shape).`,
      });
    }
  });

  const hasPrepOrCookStage = design.steps.some(
    (s) => s.stageType === "TRANSFORM_PREP" || s.stageType === "COOK_SPECTACLE",
  );
  if (design.steps.length >= 3 && !hasPrepOrCookStage && !CULINARY_ACTION_VERB_RE.test(combinedStepMethods)) {
    errors.push({
      code: "MISSING_CULINARY_CHOREOGRAPHY",
      fieldPath: "steps",
      message:
        "Multi-step transformation must include dedicated physical preparation and culinary cooking/tempering spectacle steps.",
    });
  }

  // Contextual fictional safety check
  const safetyIssues = validateFictionalSafety(design);
  for (const si of safetyIssues) {
    errors.push({
      code: "FICTIONAL_SAFETY_VIOLATION",
      fieldPath: si.fieldPath,
      message: `${si.reason} ("${si.excerpt}")`,
    });
  }

  return {
    isValid: errors.length === 0,
    canAutoApprove: errors.length === 0 && !hasUnknownFields,
    hasUnknownFields,
    errors,
    warnings,
    safetyIssues,
  };
}

/**
 * Extracts a clean physical hero-object name without episode prefixes, ASMR tags,
 * or trailing dish titles (so raw-object video prompts stay clean and accurate).
 */
export function extractCleanHeroObjectName(params: {
  title?: string | null;
  sourceIdea?: string | null;
  detectedHeroObject?: string | null;
}): string {
  const detected = params.detectedHeroObject?.trim();
  const isGenericDetectedFallback =
    !detected ||
    /^(?:artisan mechanical hardware|gourmet subject|crystal glass|unspecified physical object)$/i.test(
      detected,
    );
  if (detected && !isGenericDetectedFallback) {
    return detected;
  }

  const rawIdea = (params.sourceIdea || "").trim().split(/\r?\n/)[0] || "";
  const rawTitle = (params.title || "").trim();

  // Prefer "X into Y" / "Transform X into Y" patterns from sourceIdea or title
  for (const candidateSource of [rawIdea, rawTitle]) {
    if (!candidateSource) continue;
    const stripped = candidateSource
      .replace(/^episode\s*\d+\s*:\s*/i, "")
      .replace(/\s*\(asmr\)\s*$/i, "")
      .trim();
    const intoMatch = stripped.match(
      /^(?:(?:transform(?:ing)?|turn(?:ing)?|cook(?:ing)?|convert(?:ing)?|mak(?:e|ing))\s+)?(?:(?:an|a|the)\s+)?(.+?)(?:\s+(?:is|was|gets?)?\s*(?:transformed|turned|converted|cooked|reshaped))?\s+(?:into|to|→|->)\s+.+$/i,
    );
    if (intoMatch?.[1] && intoMatch[1].trim().length >= 3) {
      const cleanedObj = intoMatch[1]
        .replace(/^(?:an|a|the)\s+/i, "")
        .replace(/\s+(?:transformed|turned|converted|cooked|reshaped)$/i, "")
        .trim();
      return cleanedObj.replace(/\b([a-z])/g, (m) => m.toUpperCase());
    }
  }

  // Strip dish suffixes from episode title (e.g., "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)")
  const cleanedTitle = rawTitle
    .replace(/^episode\s*\d+\s*:?\s*/i, "")
    .replace(/\s*\((?:pure\s+)?asmr(?:\s+feast)?\)\s*$/i, "")
    .replace(
      /\s+(?:chocolate\s+dessert|gourmet\s+feast|surreal\s+(?:gourmet\s+)?feast|village\s+feast|dum\s+biryani|samosa\s+feast|idiyappam\s+feast|kothu\s+parotta|stir[\s-]?fry|tempura|biryani|samosas?|idiyappam|parotta|ramen|noodles|dessert|cake|pastry|curry|masala|roast|feast)\s*$/i,
      "",
    )
    .replace(/^the\s+/i, "")
    .trim();

  if (cleanedTitle.length >= 3) {
    return cleanedTitle;
  }
  return detected || "Unspecified Physical Object";
}

function sanitizeToolOrVessel(value: string | undefined | null, fallback: string): string {
  const trimmed = (value || "").trim();
  if (!trimmed || /^(?:none|n\/a|nil|nothing|null|tbd|none needed)$/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

function normalizePhraseFragment(text: string): string {
  return text.trim().replace(/\.+$/, "");
}

function inferDishNameFromText(ideaText: string, heroName: string): string {
  const lower = ideaText.toLowerCase();
  if (/\bfuturistic\s+chocolate\s+machine\s+dessert\b/i.test(lower)) {
    return `${heroName} Futuristic Chocolate Machine Dessert`;
  }
  if (/\b(?:chocolate|cocoa|ganache|truffle|patisserie|dessert)\b/i.test(lower)) {
    const transformedMatch = ideaText.match(
      /\btransformed\s+into\s+(?:an?\s+)?(?:extraordinary\s+)?([^.;\n,]+?(?:dessert|chocolate|truffle|ganache|cake|pastry|tart))/i,
    );
    if (transformedMatch?.[1]) {
      const cleanedDish = transformedMatch[1].trim().replace(/\s+/g, " ");
      if (cleanedDish.length >= 6) {
        return cleanedDish.replace(/\b\w/g, (ch) => ch.toUpperCase());
      }
    }
    return `${heroName} Artisanal Chocolate Dessert`;
  }
  if (/\b(biryani|dum\s*biryani)\b/i.test(lower)) return `${heroName} Fictional Dum Biryani`;
  if (/\bsamosas?\b/i.test(lower)) return `${heroName} Fictional Crispy Samosas`;
  if (/\bidiyappam|string\s*hoppers?\b/i.test(lower)) return `${heroName} Fictional Optical Idiyappam`;
  if (/\bkothu|parotta\b/i.test(lower)) return `${heroName} Fictional Street Kothu Parotta`;
  if (/\btempura\b/i.test(lower)) return `${heroName} Fictional Golden Tempura`;
  if (/\bstir[\s-]?fry\b/i.test(lower)) return `${heroName} Fictional Wok Stir-Fry`;
  if (/\bdosa\b/i.test(lower)) return `${heroName} Fictional Crispy Roast Dosa`;
  if (/\b(sashimi|carpaccio|tartare|ceviche|cold\s+mosaic|chilled\s+salad|no-?cook)\b/i.test(lower)) {
    return `${heroName} Cold Sculpted Sashimi Mosaic`;
  }
  return `${heroName} Surreal Gourmet Feast`;
}

export function isPlaceholderEquipmentValue(val?: string | null): boolean {
  const trimmed = (val || "").trim();
  return (
    trimmed.length === 0 ||
    /^(?:none|n\/a|na|nil|nothing|null|tbd|unspecified|none\s+needed|no\s+vessel(?:\s+needed)?|placeholder|unknown_needs_input.*)$/i.test(
      trimmed,
    )
  );
}

export function filterValidEquipmentText(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return isPlaceholderEquipmentValue(trimmed) ? null : trimmed;
}

interface ComponentChoreographySpec {
  extractionMethod: string;
  preparationMethod: string;
  progressiveVisualState: string;
  ingredientName: string;
  transformationMethod: string;
  presentationRole: string;
  prepFoley: string;
}

function deriveComponentChoreography(params: {
  compName: string;
  role: CulinaryRole;
  dishName: string;
  equipmentKit: {
    prepTools: string;
    searingVessel: string;
    mainCookingVessel: string;
    utensils: string;
    servingPlatter: string;
  };
  customIngredientName?: string;
  customCookingMethod?: string;
}): ComponentChoreographySpec {
  const { compName, role, dishName, equipmentKit, customIngredientName, customCookingMethod } = params;
  const isDessert =
    /\b(chocolate|cocoa|cacao|dessert|truffle|ganache|pastry|patisserie|confection(?:ery)?|wafer|praline|mousse|caramel|cake|tart)\b/i.test(
      dishName,
    );
  const isColdNoCook =
    !isDessert &&
    /\b(sashimi|carpaccio|tartare|ceviche|cold\s+sculpted|mosaic|chilled|no-?cook)\b/i.test(
      dishName,
    );
  const activeCookingVessel =
    filterValidEquipmentText(equipmentKit.mainCookingVessel) ||
    filterValidEquipmentText(equipmentKit.searingVessel) ||
    filterValidEquipmentText(equipmentKit.prepTools) ||
    "precision artisan workstation";
  const activePrepTools =
    filterValidEquipmentText(equipmentKit.prepTools) || "precision craft blades & tools";

  const sanitizedCustomMethod =
    customCookingMethod &&
      !/\b(?:transmut(?:e|ation)|magically|none)\b/i.test(customCookingMethod) &&
      !isPlaceholderEquipmentValue(customCookingMethod)
      ? normalizePhraseFragment(customCookingMethod)
      : undefined;

  if (/\b(key|keycap|button|switch|cap)\b/i.test(compName)) {
    return {
      extractionMethod: `Pry and pop ${compName} off mechanical stems row by row with precision jeweler drivers`,
      preparationMethod: isDessert
        ? `Dice and score ${compName} with Damascus blade on the cold slab and dust with roasted cocoa-spice blend`
        : `Dice ${compName} sharply with heavy Damascus cleaver into uniform textured cubes`,
      progressiveVisualState: isDessert
        ? `Faceted ${compName} pieces slowly bathed and lacquered in mirror-dark tempered cocoa ganache`
        : `Crisp chopped ${compName} cubes toasted along the seasoned pan surface`,
      ingredientName:
        customIngredientName ||
        (isDessert ? `Tempered Dark-Chocolate Keycap Truffles` : `Roasted Hardware Masala Cubes`),
      transformationMethod:
        sanitizedCustomMethod ||
        (isDessert
          ? `Dip, coat, and temper cracked ${compName} pieces inside ${equipmentKit.searingVessel} before chilling in geometric trays`
          : `Flash-sear and toss diced ${compName} across ${equipmentKit.searingVessel}`),
      presentationRole: `Signature geometric mosaic crown arranged across ${dishName}`,
      prepFoley: "Crisp rhythmic keycap snap-pops and clean knife chop taps",
    };
  }

  if (/\b(ribbon|spool|tape|ink|thread|wire|filament|fiber|string|cable)\b/i.test(compName)) {
    return {
      extractionMethod: `Unbolt tension caps and unwind ${compName} into long parallel bands using brass tweezers`,
      preparationMethod: isDessert
        ? `Slice and fold ${compName} into delicate overlapping ribbons over a chilled Carrara marble slab`
        : `Slice ${compName} into feathery spiral strands ready for high-heat reduction`,
      progressiveVisualState: isDessert
        ? `Matte unspooled ${compName} curling into glossy tempered chocolate wafer ribbons`
        : `Tensioned strands crisping and absorbing spiced aromatic oil`,
      ingredientName:
        customIngredientName ||
        (isDessert ? `Rolled Espresso-Dark Chocolate Wafer Ribbons` : `Spiced Crisped Noodle Strands`),
      transformationMethod:
        sanitizedCustomMethod ||
        (isDessert
          ? `Paint with melted ganache and curl heated ${compName} bands into crisp concentric pastry flutes inside ${equipmentKit.mainCookingVessel}`
          : `Stir-toss and glaze curled ${compName} inside ${equipmentKit.mainCookingVessel}`),
      presentationRole: `Flowing sculpted ribbon arches draped through ${dishName}`,
      prepFoley: "Whispering metallic spool spin and crisp scissor-slice ticks",
    };
  }

  if (/\b(typebar|lever|spring|gear|cog|escapement|linkage|rod|screw|bolt|arm|carriage)\b/i.test(compName)) {
    return {
      extractionMethod: `Unfasten pivot pins and extract interlocking ${compName} with mini pry bar and magnetic driver`,
      preparationMethod: isDessert
        ? `Crack, crush in granite mortar-and-pestle, and mill ${compName} into jagged metallic cocoa nibs`
        : `Chop and crush ${compName} in granite mortar-and-pestle into smoky spice-coated hardware crunch`,
      progressiveVisualState: isDessert
        ? `Sheared metal linkages foaming inside caramelized sugar and dark chocolate crunch brittle`
        : `Dismantled linkages blistering in aromatic tadka spice oil`,
      ingredientName:
        customIngredientName ||
        (isDessert ? `Torch-Caramelized Cocoa Mechanism Brittle` : `Spiced Crushed Hardware Crunch`),
      transformationMethod:
        sanitizedCustomMethod ||
        (isDessert
          ? `Torch-caramelize crushed ${compName} in copper caramel and fold through tempered ganache inside ${equipmentKit.mainCookingVessel}`
          : `Toss crushed ${compName} through blistering tadka spice tempering inside ${equipmentKit.mainCookingVessel}`),
      presentationRole: `Textural crunch architecture layered inside ${dishName}`,
      prepFoley: "Sharp ratchet unscrews, heavy mortar crunches, and crisp brittle snaps",
    };
  }

  if (/\b(chassis|frame|shell|body|roller|platen|housing|case|cylinder|cover)\b/i.test(compName)) {
    return {
      extractionMethod: `Release exterior latches, unscrew corner bolts, and lift ${compName} panels cleanly open`,
      preparationMethod: isDessert
        ? `Saw and shave ${compName} sections with Damascus steel knife and microplane into velvet cocoa curls`
        : `Plane and shred ${compName} housing into paper-thin overlapping culinary ribbons`,
      progressiveVisualState: isDessert
        ? `Solid matte casing shaving into feathery cocoa-dust waves and melting into glossy ganache core`
        : `Dense housing transforming into steam-softened layered base ribbons`,
      ingredientName:
        customIngredientName ||
        (isDessert ? `Velvet Tempered Chocolate Machine Monolith Base` : `Shaved Culinary Base Analogue`),
      transformationMethod:
        sanitizedCustomMethod ||
        (isDessert
          ? `Melt and whisk ${compName} reductions slowly in ${equipmentKit.mainCookingVessel}, pouring smoothly across the marble tempering slab`
          : `Steam-sear and fold ${compName} shavings in ${equipmentKit.mainCookingVessel}`),
      presentationRole: `Structural centerpiece plinth grounding ${dishName}`,
      prepFoley: "Solid brass latch clack, sharp blade shavings, and slow velvet pour",
    };
  }

  const roleActionVerb =
    role === "SPICE_DUST"
      ? "grind and sift"
      : role === "GLAZE_SAUCE"
        ? "melt, whisk, and reduce"
        : role === "PROTEIN_ANALOGUE"
          ? "chop, crush, and sear"
          : "slice, shred, and shape";

  return {
    extractionMethod: `Disassemble and separate ${compName} cleanly using ${activePrepTools.split(",")[0]?.trim() || "precision tools"}`,
    preparationMethod: `Tactilely ${roleActionVerb} ${compName} on the prep block into uniform culinary-ready portions`,
    progressiveVisualState: isDessert
      ? `Dismantled ${compName} gleaming under progressive tempered cocoa glaze and brittle caramel crystals`
      : isColdNoCook
        ? `Razor-sliced and chilled ${compName} glistening in translucent citrus-oil dressing`
        : `Prepared ${compName} pieces blistered and glazed in sizzling reduction sauce`,
    ingredientName:
      customIngredientName ||
      (isDessert
        ? `Glistening Confectionery ${role.toLowerCase().replace(/_/g, " ")} from ${compName}`
        : isColdNoCook
          ? `Chilled Sculpted ${role.toLowerCase().replace(/_/g, " ")} from ${compName}`
          : `Fictional ${role.toLowerCase().replace(/_/g, " ")} analogue from ${compName}`),
    transformationMethod:
      sanitizedCustomMethod ||
      (isDessert
        ? `Temper, pour, and glaze ${compName} smoothly inside ${activeCookingVessel}`
        : isColdNoCook
          ? `Carve, ice-chill, and dress ${compName} delicately on the cold stone block with zero stove heat`
          : `Sear and toss ${compName} energetically inside ${activeCookingVessel}`),
    presentationRole: `Sculpted ${role.toLowerCase().replace(/_/g, " ")} layer in ${dishName}`,
    prepFoley: "Crisp slicing taps, brisk whisk sweeps, and close-mic texture shimmer",
  };
}

/**
 * Transparent deterministic discovery when no AI provider is configured.
 * Explicitly separates REGISTRY_KNOWN, INFERRED, and UNKNOWN_NEEDS_INPUT fields.
 */
export function discoverTransformationDesignDeterministic(params: {
  title?: string | null;
  sourceIdea?: string | null;
  targetRuntimeSeconds?: number | null;
  dishNameOverride?: string | null;
  comparisonTable?: Array<{
    realElement: string;
    inedibleCounterpart: string;
    cookingMethod: string;
    cookingVessel?: string;
  }>;
  equipmentKit?: {
    prepTools?: string;
    searingVessel?: string;
    mainCookingVessel?: string;
    utensils?: string;
    servingPlatter?: string;
  };
  structure?: EpisodeStructureSpec | EpisodeStructurePresetId | CustomEpisodeStructureInput;
  durationPolicy?: DurationPolicy;
}): TransformationDesign {
  const title = params.title || "";
  const idea = params.sourceIdea || "";
  const combined = `${title} ${idea}`.trim();

  const entities = detectPhysicalEntities(title, idea);
  const heroName = extractCleanHeroObjectName({
    title,
    sourceIdea: idea,
    detectedHeroObject: entities.inedibleHeroObject,
  });

  const specs = resolveObjectComponentSpecs(heroName, idea);
  const matchedRegistry = OBJECT_COMPONENT_REGISTRY.find(
    (e) => e.category !== "GENERAL_PHYSICAL_OBJECT" && e.canonicalHeroName === specs.canonicalHeroName,
  );
  const hasComparisonTable = Boolean(params.comparisonTable && params.comparisonTable.length > 0);
  const isRegistryKnown = Boolean(matchedRegistry);
  const hasVerifiedStructure = isRegistryKnown || hasComparisonTable;
  const dishName =
    params.dishNameOverride?.trim() || inferDishNameFromText(combined, heroName);
  const defaultKit = resolveDishEquipmentKit({
    dishName,
    sourceIdea: idea,
    heroObject: heroName,
    isLargeObject: specs.isLargeObject,
  });
  const isColdNoCookDish =
    !/\b(chocolate|cocoa|cacao|dessert|truffle|ganache|pastry|patisserie|confection(?:ery)?|wafer|praline|mousse|caramel|cake|tart)\b/i.test(
      dishName,
    ) &&
    /\b(sashimi|carpaccio|tartare|ceviche|cold\s+sculpted|mosaic|chilled|no-?cook)\b/i.test(
      `${dishName} ${idea}`,
    );
  const equipmentKit = {
    prepTools: sanitizeToolOrVessel(params.equipmentKit?.prepTools, defaultKit.prepTools),
    searingVessel: isColdNoCookDish
      ? filterValidEquipmentText(params.equipmentKit?.searingVessel) || defaultKit.searingVessel
      : sanitizeToolOrVessel(params.equipmentKit?.searingVessel, defaultKit.searingVessel),
    mainCookingVessel: isColdNoCookDish
      ? filterValidEquipmentText(params.equipmentKit?.mainCookingVessel) || defaultKit.mainCookingVessel
      : sanitizeToolOrVessel(
        params.equipmentKit?.mainCookingVessel,
        defaultKit.mainCookingVessel,
      ),
    utensils: sanitizeToolOrVessel(params.equipmentKit?.utensils, defaultKit.utensils),
    servingPlatter: sanitizeToolOrVessel(
      params.equipmentKit?.servingPlatter,
      defaultKit.servingPlatter,
    ),
  };

  const components: DiscoveredComponent[] = [];
  const ingredients: CulinaryIngredient[] = [];
  const steps: TransformationStep[] = [];
  const prepFoleyList: string[] = [];

  if (matchedRegistry && matchedRegistry.subComponents.length > 0) {
    matchedRegistry.subComponents.slice(0, 4).forEach((sub, idx) => {
      const compId = `comp_${idx + 1}`;
      const ingId = `ing_${idx + 1}`;
      const role: CulinaryRole =
        idx === 0
          ? "BASE"
          : idx === 1
            ? "PROTEIN_ANALOGUE"
            : idx === 2
              ? "SPICE_DUST"
              : "GLAZE_SAUCE";

      const customRow = params.comparisonTable?.[idx];
      const effectiveCompName = customRow?.inedibleCounterpart?.trim() || sub.canonicalName;
      const customRowVessel = customRow?.cookingVessel?.trim()
        ? sanitizeToolOrVessel(customRow.cookingVessel, "")
        : "";
      const effectiveExtractionTools = Array.from(
        new Set([
          ...(customRowVessel ? [customRowVessel] : []),
          ...(sub.extractionTools ?? matchedRegistry.subComponents[0]?.extractionTools ?? ["precision hand tools"]),
        ]),
      );

      const choreo = deriveComponentChoreography({
        compName: effectiveCompName,
        role,
        dishName,
        equipmentKit: customRowVessel
          ? { ...equipmentKit, mainCookingVessel: customRowVessel }
          : equipmentKit,
        customIngredientName: customRow?.realElement,
        customCookingMethod: customRow?.cookingMethod,
      });
      prepFoleyList.push(choreo.prepFoley);

      components.push({
        id: compId,
        name: effectiveCompName,
        shape: "Distinct manufactured geometry",
        texture: sub.dimensionalAnchor,
        material: "Authentic non-edible object material",
        color: "Original hardware finish",
        mechanicalProperty: "Rigid / separable sub-assembly",
        isSelected: true,
        extractionMethod: choreo.extractionMethod,
        extractionTools: effectiveExtractionTools,
        preparationMethod: choreo.preparationMethod,
        progressiveVisualState: choreo.progressiveVisualState,
        confidence: "REGISTRY_KNOWN",
      });

      ingredients.push({
        id: ingId,
        name: choreo.ingredientName,
        culinaryRole: role,
        sourceComponentIds: [compId],
        isAdditionalExternalIngredient: false,
        externalIngredientApproved: false,
        visualStateAfterTransform: choreo.progressiveVisualState,
        transformationMethod: choreo.transformationMethod,
        presentationRole: choreo.presentationRole,
        confidence: "INFERRED",
      });
    });
  } else if (hasComparisonTable && params.comparisonTable) {
    params.comparisonTable.slice(0, 4).forEach((row, idx) => {
      const compId = `comp_${idx + 1}`;
      const ingId = `ing_${idx + 1}`;
      const role: CulinaryRole =
        idx === 0
          ? "BASE"
          : idx === 1
            ? "PROTEIN_ANALOGUE"
            : idx === 2
              ? "SPICE_DUST"
              : "GLAZE_SAUCE";

      const choreo = deriveComponentChoreography({
        compName: row.inedibleCounterpart,
        role,
        dishName,
        equipmentKit,
        customIngredientName: row.realElement,
        customCookingMethod: row.cookingMethod,
      });
      prepFoleyList.push(choreo.prepFoley);

      components.push({
        id: compId,
        name: row.inedibleCounterpart,
        shape: "Physical hardware assembly",
        texture: "Distinct mechanical surface",
        material: "Authentic non-edible object material",
        color: "Original object finish",
        mechanicalProperty: "Separable physical component",
        isSelected: true,
        extractionMethod: choreo.extractionMethod,
        extractionTools: [
          sanitizeToolOrVessel(row.cookingVessel, equipmentKit.prepTools.split(",")[0]?.trim() || equipmentKit.prepTools),
        ],
        preparationMethod: choreo.preparationMethod,
        progressiveVisualState: choreo.progressiveVisualState,
        confidence: "INFERRED",
      });

      ingredients.push({
        id: ingId,
        name: row.realElement,
        culinaryRole: role,
        sourceComponentIds: [compId],
        isAdditionalExternalIngredient: false,
        externalIngredientApproved: false,
        visualStateAfterTransform: choreo.progressiveVisualState,
        transformationMethod: choreo.transformationMethod,
        presentationRole: choreo.presentationRole,
        confidence: "INFERRED",
      });
    });
  } else {
    // Unfamiliar object: explicitly surface UNKNOWN_NEEDS_INPUT for creator review while planning real dismantling/prep
    const choreoPrimary = deriveComponentChoreography({
      compName: `${heroName} Outer Housing`,
      role: "BASE",
      dishName,
      equipmentKit,
    });
    const choreoCore = deriveComponentChoreography({
      compName: `${heroName} Internal Mechanism`,
      role: "GARNISH",
      dishName,
      equipmentKit,
    });
    prepFoleyList.push(choreoPrimary.prepFoley, choreoCore.prepFoley);

    components.push(
      {
        id: "comp_primary_housing",
        name: `${heroName} — Primary Outer Shell / Frame (Please specify exact material)`,
        shape: "UNKNOWN_NEEDS_INPUT — specify shape/dimensions",
        texture: "UNKNOWN_NEEDS_INPUT — specify surface texture",
        material: "UNKNOWN_NEEDS_INPUT — specify material (metal, wood, polymer, glass)",
        color: "UNKNOWN_NEEDS_INPUT — specify primary color",
        mechanicalProperty: "Separable outer shell or structural body",
        isSelected: true,
        extractionMethod: `Open and separate the outer housing of ${heroName} on workbench`,
        extractionTools: ["precision spudger", "screwdriver / wrench"],
        preparationMethod: choreoPrimary.preparationMethod,
        progressiveVisualState: choreoPrimary.progressiveVisualState,
        confidence: "UNKNOWN_NEEDS_INPUT",
      },
      {
        id: "comp_internal_core",
        name: `${heroName} — Internal Core Mechanism / Detail Parts (Please verify)`,
        shape: "UNKNOWN_NEEDS_INPUT — specify internal part shapes",
        texture: "UNKNOWN_NEEDS_INPUT — specify texture",
        material: "UNKNOWN_NEEDS_INPUT — specify internal materials",
        color: "UNKNOWN_NEEDS_INPUT — specify internal colors",
        mechanicalProperty: "Fine internal mechanisms, fasteners, or fibers",
        isSelected: true,
        extractionMethod: `Extract and sort internal core parts from ${heroName}`,
        extractionTools: ["titanium tweezers", "wire snips"],
        preparationMethod: choreoCore.preparationMethod,
        progressiveVisualState: choreoCore.progressiveVisualState,
        confidence: "UNKNOWN_NEEDS_INPUT",
      },
    );

    ingredients.push(
      {
        id: "ing_base_1",
        name: `Fictional sculpted base pieces crafted from ${heroName} outer shell`,
        culinaryRole: "BASE",
        sourceComponentIds: ["comp_primary_housing"],
        isAdditionalExternalIngredient: false,
        externalIngredientApproved: false,
        visualStateAfterTransform: choreoPrimary.progressiveVisualState,
        transformationMethod: choreoPrimary.transformationMethod,
        presentationRole: choreoPrimary.presentationRole,
        confidence: "UNKNOWN_NEEDS_INPUT",
      },
      {
        id: "ing_garnish_2",
        name: `Fictional crisp garnish & seasoning flecks crafted from ${heroName} internal core`,
        culinaryRole: "GARNISH",
        sourceComponentIds: ["comp_internal_core"],
        isAdditionalExternalIngredient: false,
        externalIngredientApproved: false,
        visualStateAfterTransform: choreoCore.progressiveVisualState,
        transformationMethod: choreoCore.transformationMethod,
        presentationRole: choreoCore.presentationRole,
        confidence: "UNKNOWN_NEEDS_INPUT",
      },
    );
  }

  const allCompIds = components.map((c) => c.id);
  const allIngIds = ingredients.map((i) => i.id);
  const primaryTool =
    components[0]?.extractionTools?.[0] || equipmentKit.prepTools.split(",")[0]?.trim() || "precision driver";
  const allExtractionTools = Array.from(
    new Set(components.flatMap((c) => c.extractionTools).filter(Boolean)),
  );
  const isDessertDish =
    /\b(chocolate|cocoa|cacao|dessert|truffle|ganache|pastry|patisserie|confection(?:ery)?|wafer|praline|mousse|caramel|cake|tart)\b/i.test(
      dishName,
    );
  const isColdNoCookStep =
    !isDessertDish &&
    /\b(sashimi|carpaccio|tartare|ceviche|cold\s+sculpted|mosaic|chilled|no-?cook)\b/i.test(
      `${dishName} ${idea}`,
    );
  const validStepPrepTool = filterValidEquipmentText(equipmentKit.prepTools);
  const validStepSearVessel = filterValidEquipmentText(equipmentKit.searingVessel);
  const validStepMainVessel = filterValidEquipmentText(equipmentKit.mainCookingVessel);
  const validStepUtensils = filterValidEquipmentText(equipmentKit.utensils);
  const validStepPlatter = filterValidEquipmentText(equipmentKit.servingPlatter);

  const extractionSummary = components
    .map((c) => `${c.extractionMethod} (${c.name})`)
    .slice(0, 3)
    .join("; ");
  const prepSummary = components
    .map((c) => c.preparationMethod || `Chop and process ${c.name}`)
    .slice(0, 3)
    .join("; ");
  const transformSummary = ingredients
    .map((i) => i.transformationMethod || `Cook and glaze ${i.name}`)
    .slice(0, 3)
    .join("; ");
  const presentationSummary = ingredients
    .map((i) => i.presentationRole || i.name)
    .slice(0, 3)
    .join("; ");

  const openingSpectacle = buildHollywoodOpeningSpectacle({
    heroName,
    primaryTool,
    sourceIdea: idea,
  });

  steps.push(
    {
      id: "step_1",
      order: 1,
      stageType: "OBJECT_REVEAL",
      title: "Hollywood Origin Harvest & First Crack",
      station: openingSpectacle.stationLabel,
      inputComponentIds: [allCompIds[0]],
      inputIngredientIds: [],
      outputIngredientIds: [],
      method: openingSpectacle.actionMethod,
      tools: ["black grip gloves", primaryTool],
      foleyCue: openingSpectacle.foleyCue,
    },
    {
      id: "step_2",
      order: 2,
      stageType: "EXTRACT",
      title: "Rapid Multi-Tool Disassembly & Sorting",
      station: "Butcher Block Workbench",
      inputComponentIds: allCompIds,
      inputIngredientIds: [],
      outputIngredientIds: [],
      method: `Rapidly dismantle ${heroName} piece by piece: ${extractionSummary}, sorting liberated parts cleanly into gleaming stainless prep bowls`,
      tools: allExtractionTools.length > 0 ? allExtractionTools : ["precision tools"],
      foleyCue: "Rapid unscrew whir, dry metallic spring pings, and crisp bowl sorting clinks",
    },
    {
      id: "step_3",
      order: 3,
      stageType: "TRANSFORM_PREP",
      title: isDessertDish
        ? "Confectionery Butchery, Crushing & Cocoa Milling"
        : isColdNoCookStep
          ? "Precision Cold Filleting, Shaving & Chill Prep"
          : "Tactile Culinary Chopping, Crushing & Grinding",
      station: "Prep Station",
      inputComponentIds: allCompIds,
      inputIngredientIds: [],
      outputIngredientIds: allIngIds,
      method: `Execute crisp 2X culinary preparation across every extracted part: ${prepSummary}`,
      tools: validStepPrepTool ? [validStepPrepTool] : ["precision artisan knife"],
      foleyCue:
        prepFoleyList.filter(Boolean).slice(0, 2).join("; ") ||
        "Rapid Damascus knife chop-chop-chop rhythm and heavy granite mortar crunch",
    },
    {
      id: "step_4",
      order: 4,
      stageType: isColdNoCookStep ? "ASSEMBLE_PLATE" : "COOK_SPECTACLE",
      title: isDessertDish
        ? "Ganache Tempering, Torch Caramelization & Molding"
        : isColdNoCookStep
          ? "Chilled Stone Dressing & Translucent Emulsion Glaze"
          : "High-Heat Sear, Glaze Reduction & Toss Spectacle",
      station: isColdNoCookStep ? "Plating Showcase" : "Cook Station",
      inputComponentIds: [],
      inputIngredientIds: allIngIds,
      outputIngredientIds: allIngIds,
      method: isDessertDish
        ? `Transfer prepared pieces into ${validStepMainVessel || "copper tempering kettle"}: whisk molten dark chocolate emulsion, torch-caramelize crunch shards${validStepSearVessel ? ` with ${validStepSearVessel}` : ""}, and fold & temper cleanly (${transformSummary})`
        : isColdNoCookStep
          ? `Chill sculpted slices over crystal ice and drizzle gleaming cold-pressed citrus oil glaze across ${validStepPlatter || "chilled stone slab"} (${transformSummary})`
          : `Transfer prepared components into ${validStepMainVessel || "cooking vessel"}: flash-sear over blistering heat, pour sizzling aromatic glaze reduction, and toss vigorously (${transformSummary})`,
      tools: [validStepUtensils, isColdNoCookStep ? validStepPrepTool : validStepSearVessel].filter(
        (v): v is string => Boolean(v),
      ),
      ...(isColdNoCookStep ? (validStepPlatter ? { equipment: validStepPlatter } : {}) : validStepMainVessel ? { equipment: validStepMainVessel } : {}),
      foleyCue: isDessertDish
        ? "Velvety ganache whisk swirl, crisp sugar-torch hiss, and chilled marble temper tap"
        : isColdNoCookStep
          ? "Silky cold oil drizzle, delicate ice-crystal chime, and crisp tweezers click"
          : "Explosive hot vessel sear crackle, ladle spice pop, and steaming glaze toss",
    },
    {
      id: "step_5",
      order: 5,
      stageType: "ASSEMBLE_PLATE",
      title: "Architectural Layering & Finish Drizzle",
      station: "Plating Showcase",
      inputComponentIds: [allCompIds[0]],
      inputIngredientIds: allIngIds,
      outputIngredientIds: allIngIds,
      method: `Stack and sculpt ${presentationSummary} onto ${validStepPlatter || "artisan plating platter"}, pouring a shimmering mirror-gloss finish over layered geometric textures beside one small intact raw proof piece of ${heroName}`,
      tools: [validStepUtensils, validStepPlatter].filter((v): v is string => Boolean(v)),
      ...(validStepPlatter ? { equipment: validStepPlatter } : {}),
      foleyCue: "Silky pouring stream, delicate metallic plating click, and crisp accent shimmer",
    },
    {
      id: "step_6",
      order: 6,
      stageType: "FINAL_REVEAL",
      title: "Macro Cross-Section Slice & Chef Thumbs-Up",
      station: "Hero Showcase",
      inputComponentIds: [allCompIds[0]],
      inputIngredientIds: allIngIds,
      outputIngredientIds: [],
      method: `Press a ${isColdNoCookStep ? "chilled ceramic blade" : "warmed blade"} cleanly through the centerpiece of ${dishName} to slice open cascading layers and crunch textures in extreme macro focus, then tilt smoothly up to @TheShadowAlchemist flashing a sharp thumbs-up (conceptual visual art, strictly zero eating or tasting)`,
      tools: ["black grip gloves", ...(validStepUtensils ? [validStepUtensils] : [])],
      ...(validStepPlatter ? { equipment: validStepPlatter } : {}),
      foleyCue: isColdNoCookStep
        ? "Clean crisp cold-slice snap, delicate ice chime, and warm ambient fade"
        : "Clean crisp crust-slice crackle, slow rich glaze drip, and warm ambient fade",
    },
  );

  const dish: ProposedDishDesign = {
    dishName,
    culinaryConcept: `Surreal fictional culinary transformation turning ${heroName} components into ${dishName} while keeping every visual element traceable to the original hardware.`,
    finalVisualAppearance: `Glistening plated ${dishName} on ${equipmentKit.servingPlatter}, preserving authentic textures of ${components.map((c) => c.name).join(", ")} flanked by intact ${heroName} proof.`,
    servingPlatter: equipmentKit.servingPlatter,
    equipmentKit,
    confidence: hasVerifiedStructure ? "INFERRED" : "UNKNOWN_NEEDS_INPUT",
  };

  const draft: TransformationDesign = {
    version: 1,
    heroObject: {
      name: heroName,
      originContext:
        matchedRegistry?.nativeOriginHabitat ||
        (hasComparisonTable
          ? "Studio workbench & natural craft collection"
          : "UNKNOWN_NEEDS_INPUT — specify origin workshop or environment"),
      confidence: isRegistryKnown
        ? "REGISTRY_KNOWN"
        : hasComparisonTable
          ? "INFERRED"
          : "UNKNOWN_NEEDS_INPUT",
    },
    components,
    ingredients,
    steps,
    scenePlan: [],
    dish,
    safetyPolicy: {
      conceptualArtOnly: true,
      prohibitRealWorldHeatingOrConsumptionInstructions: true,
      forbidEatingOrTastingActions: true,
      safetyStatement: DEFAULT_INEDIBLE_SAFETY_STATEMENT,
    },
  };

  draft.scenePlan = planScenesAndClipsFromTransformation(draft, {
    targetRuntimeSeconds: params.targetRuntimeSeconds ?? 40,
    structure: params.structure,
    durationPolicy: params.durationPolicy,
  });

  return withDesignHash(draft);
}

const AiDiscoveryResponseSchema = z.object({
  heroObject: HeroObjectSpecSchema,
  components: z.array(DiscoveredComponentSchema).min(1),
  ingredients: z.array(CulinaryIngredientSchema).min(1),
  steps: z.array(TransformationStepSchema).min(1),
  dish: ProposedDishDesignSchema,
});

/**
 * Discovers an Object-to-Dish TransformationDesign using the configured AI text provider,
 * falling back transparently to deterministic discovery if no provider is configured or fails.
 */
export async function discoverTransformationDesign(params: {
  title?: string | null;
  sourceIdea?: string | null;
  targetRuntimeSeconds?: number | null;
  provider?: TextGenerationProvider | null;
  modelId?: string | null;
  structure?: EpisodeStructureSpec | EpisodeStructurePresetId | CustomEpisodeStructureInput;
  durationPolicy?: DurationPolicy;
}): Promise<{ design: TransformationDesign; usedAI: boolean }> {
  const deterministic = discoverTransformationDesignDeterministic(params);
  if (!params.provider || !params.modelId || params.provider.id === "mock") {
    return { design: deterministic, usedAI: false };
  }

  try {
    const res = await params.provider.generateStructured({
      modelId: params.modelId,
      systemPrompt: `You are a surreal visual production designer for "The Inedible Kitchen" — a conceptual AI art & ASMR visual channel.
CORE CREATIVE IDENTITY:
Take an unusual inedible object, physically dismantle it, prepare each separated part through tactile culinary-inspired actions, transform them progressively into fictional culinary ingredients inside authentic cookware/confectionery vessels, assemble the imaginary dish, and deliver a spectacular macro reveal.

CRITICAL RULES:
1. Analyze the original object's real physical components (shape, texture, material, color, mechanical properties) and populate extractionMethod, preparationMethod, and progressiveVisualState for every component.
2. Map each selected component to an imaginative, fictional culinary equivalent (with transformationMethod and presentationRole) so every ingredient clearly traces back to the original object.
3. Tactile Culinary Action Choreography (MANDATORY across steps[]):
   - OBJECT_REVEAL: Open in an authentic, visually exciting native origin location (stadium pitch, sunlit quarry, collector vault, factory rack, orchard, study) NEVER flat on a kitchen cutting board. For small/collectible items, unleash abundant Hollywood scale (overflowing crates, pouring cascades, dozens/hundreds bouncing toward camera). For compound objects (e.g. X & Y), retrieve and reveal them STRICTLY ONE BY ONE before smashing onto the bench for the first crack!
   - EXTRACT: Multi-tool disassembly separating components into prep bowls.
   - TRANSFORM_PREP: Tangible prep actions tailored to object + dish (chopping, dicing, crushing, grinding, grating, milling, whisking, marbling, torching).
   - COOK_SPECTACLE: Active culinary vessel spectacle (melting, tempering, searing, boiling, glazing, caramelizing, steaming, extruding) using REAL dish-authentic cookware/tools — NEVER set equipment to "None" and NEVER replace cooking actions with magical transmutation.
   - ASSEMBLE_PLATE & FINAL_REVEAL: Dynamic layering, molten drizzle or cross-section slice pull beside a small intact raw origin piece for contrast.
4. Do NOT casually introduce unrelated ordinary grocery food ingredients; if an external binding element is truly needed, set isAdditionalExternalIngredient: true with creativeJustification.
5. FICTIONAL VISUAL ART SAFETY: Fictional visual cooking spectacle (slicing, crushing, melting, caramelizing props on camera) is REQUIRED creative action. Only prohibit affirmative character eating/tasting/chewing or real-world DIY instructions for consuming non-edible objects.
6. Support 1-to-many and many-to-1 mappings via sourceComponentIds[].
7. Tag confidence accurately as "REGISTRY_KNOWN", "INFERRED", or "UNKNOWN_NEEDS_INPUT".
Return JSON matching the requested schema.`,
      userPrompt: `Design an Object-to-Dish Transformation graph for:
Title: "${params.title || "Untitled Inedible Episode"}"
Concept / Idea: "${params.sourceIdea || params.title || ""}"
Target Runtime: ${params.targetRuntimeSeconds ?? 40}s

Seed reference components detected:
${JSON.stringify(deterministic.components, null, 2)}

Return JSON with keys: heroObject, components, ingredients, steps, dish.`,
      schema: AiDiscoveryResponseSchema,
    });

    const candidate: TransformationDesign = {
      version: 1,
      heroObject: res.data.heroObject,
      components: res.data.components,
      ingredients: res.data.ingredients,
      steps: res.data.steps,
      scenePlan: [],
      dish: res.data.dish,
      safetyPolicy: {
        conceptualArtOnly: true,
        prohibitRealWorldHeatingOrConsumptionInstructions: true,
        forbidEatingOrTastingActions: true,
        safetyStatement: DEFAULT_INEDIBLE_SAFETY_STATEMENT,
      },
    };
    candidate.scenePlan = planScenesAndClipsFromTransformation(candidate, {
      targetRuntimeSeconds: params.targetRuntimeSeconds ?? 40,
      structure: params.structure,
      durationPolicy: params.durationPolicy,
    });

    return { design: withDesignHash(candidate), usedAI: true };
  } catch {
    return { design: deterministic, usedAI: false };
  }
}

export function formatTransformationSummaryText(design: TransformationDesign): string {
  const compLines = design.components
    .filter((c) => c.isSelected)
    .map((c) => `- ${c.name} [${c.material}, ${c.color}] (${c.confidence}) -> ${c.extractionMethod}`)
    .join("\n");
  const ingLines = design.ingredients
    .map((i) => `- ${i.name} [${i.culinaryRole}] <- ${i.sourceComponentIds.join(", ") || "External"}`)
    .join("\n");
  const clipCount = design.scenePlan.reduce((sum, s) => sum + s.clipUnits.length, 0);

  return [
    `HERO OBJECT: ${design.heroObject.name}`,
    `PROPOSED DISH: ${design.dish.dishName}`,
    `CONCEPT: ${design.dish.culinaryConcept}`,
    `SAFETY: ${design.safetyPolicy.safetyStatement}`,
    `\nSELECTED COMPONENTS:\n${compLines}`,
    `\nFICTIONAL CULINARY EQUIVALENTS:\n${ingLines}`,
    `\nPLANNED SCENES / CLIPS: ${design.scenePlan.length} scenes, ${clipCount} recommended generation clips`,
  ].join("\n");
}
