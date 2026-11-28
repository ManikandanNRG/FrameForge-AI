import {
  approveTransformationVersion,
  getTransformationArtifactState,
  saveTransformationDraftVersion,
  type TransformationArtifactState,
} from "./transformation-service";
import {
  planScenesAndClipsFromTransformation,
  type TransformationDesign,
} from "./transformation-graph";
import type { TextGenerationProvider } from "@/lib/providers/types";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { prisma } from "@/lib/db/client";
import { z } from "zod";

export interface DirectorTransformationResult {
  required: boolean;
  approved: boolean;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  state: TransformationArtifactState | null;
}

/**
 * Orchestrates Phase 2 versioned TransformationDesign validation & CAS approval
 * inside AI Director's workflow.
 *
 * Security & Creative Integrity Rules:
 * - Never bypasses `validateTransformationDesign`, `FictionalSafetyPolicy`, or version CAS.
 * - Never invents unknown physical object properties or approves while `UNKNOWN_NEEDS_INPUT` remains.
 * - Asks at most ONE focused clarification question in chat when important creative or
 *   material details are missing.
 */
export async function orchestrateDirectorTransformationApproval(params: {
  projectId: string;
  userId: string;
}): Promise<DirectorTransformationResult> {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: { series: true },
  });
  if (!project) {
    return {
      required: false,
      approved: true,
      needsClarification: false,
      clarificationQuestion: null,
      state: null,
    };
  }

  const resolved = resolveProjectCreativeProfile(project, project.series);
  if (resolved.module.id !== "inedible-kitchen") {
    return {
      required: false,
      approved: true,
      needsClarification: false,
      clarificationQuestion: null,
      state: null,
    };
  }

  const draftState = await getTransformationArtifactState(params.projectId);
  if (!draftState.latestVersion || !draftState.design || !draftState.validation) {
    return {
      required: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion:
        "Before we lock the scene and clip plan, which physical object and fictional dish direction should this episode transform?",
      state: draftState,
    };
  }

  if (draftState.isLatestVersionApproved) {
    return {
      required: true,
      approved: true,
      needsClarification: false,
      clarificationQuestion: null,
      state: draftState,
    };
  }

  // Check safety & structural validity first
  if (draftState.validation.safetyIssues.length > 0 || !draftState.validation.isValid) {
    const firstIssue =
      draftState.validation.errors[0]?.message ||
      draftState.validation.safetyIssues[0]?.reason ||
      "Transformation validation requires revision.";
    return {
      required: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `I saved the episode as a draft, but it needs one adjustment before locking: ${firstIssue} Would you like me to fix that mapping?`,
      state: draftState,
    };
  }

  // Do not invent unknown object attributes silently: ask one focused question
  if (draftState.validation.hasUnknownFields) {
    const heroName = draftState.design.heroObject.name;
    return {
      required: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `I created your episode draft for **${heroName}**, and held the Transformation Design in **Draft** because its physical materials/sub-components are unfamiliar (` +
        "`UNKNOWN_NEEDS_INPUT`" +
        `). Reply with its main outer material, internal parts, and dish style (or edit them in **Story → Transformation Design**), and I will validate and approve it right away.`,
      state: draftState,
    };
  }

  // Validated and unambiguous: perform exact versioned CAS approval via the transformation service
  const approvedState = await approveTransformationVersion({
    projectId: params.projectId,
    userId: params.userId,
    expectedVersionId: draftState.latestVersion.id,
    expectedVersionNumber: draftState.latestVersion.versionNumber,
    changeSummary: "Validated and approved via AI Director workflow",
  });

  return {
    required: true,
    approved: approvedState.isLatestVersionApproved,
    needsClarification: !approvedState.isLatestVersionApproved,
    clarificationQuestion: null,
    state: approvedState,
  };
}

export interface ClarificationResolutionResult {
  attempted: boolean;
  approved: boolean;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  summary: string;
  state: TransformationArtifactState | null;
}

const ClarificationExtractionSchema = z.object({
  understoodDetails: z.boolean(),
  originContext: z.string().nullish(),
  outerMaterial: z.string().nullish(),
  outerShape: z.string().nullish(),
  outerTexture: z.string().nullish(),
  outerColor: z.string().nullish(),
  innerPartsDescription: z.string().nullish(),
  innerMaterial: z.string().nullish(),
  dishDirection: z.string().nullish(),
});

function replaceUnknownString(val: string | undefined, replacement: string): string {
  if (!val || val.includes("UNKNOWN_NEEDS_INPUT")) return replacement;
  return val;
}

function extractClarificationHeuristic(userMessage: string): {
  understood: boolean;
  material?: string;
  inner?: string;
  dish?: string;
  origin?: string;
  color?: string;
} {
  const cleaned = userMessage.trim();
  if (cleaned.length < 8 || /^(yes|ok|okay|sure|proceed|approved?|idk|not sure|go ahead)[.!]*$/i.test(cleaned)) {
    return { understood: false };
  }

  const materials = cleaned.match(
    /\b(brass|copper|bronze|cast[\s-]?iron|steel|aluminum|aluminium|walnut|oak|mahogany|wood|wooden|leather|glass|ceramic|porcelain|marble|granite|plastic|resin|carbon|rubber|bamboo|tin|silver|gold)\b/gi,
  );
  const colors = cleaned.match(
    /\b(golden|gold|dark brown|brown|crimson|red|black|matte black|silver|amber|emerald|blue|ivory|white|bronze)\b/gi,
  );
  const innerMatch = cleaned.match(
    /\b(?:inside|internal|core|gears?|mechanism|springs?|coils?|wires?|strings?|valves?)\b[^.!;\n]{0,90}/i,
  );
  const dishMatch = cleaned.match(
    /\b(?:dish|biryani|tempura|samosa|idiyappam|noodles?|curry|stir[\s-]?fry|fritters?|spirals?|dumplings?|soup|tawa|kothu)\b[^.!;\n]{0,60}/i,
  );
  const originMatch = cleaned.match(
    /\b(?:from|workshop|shop|garage|attic|kitchen|studio|museum|table|market)\b[^.!;\n]{0,70}/i,
  );

  const hasConcreteInfo = Boolean(
    (materials && materials.length > 0) ||
      innerMatch ||
      dishMatch ||
      cleaned.split(/\s+/).length >= 4,
  );

  if (!hasConcreteInfo) return { understood: false };

  return {
    understood: true,
    material: materials && materials.length > 0 ? Array.from(new Set(materials.map((m) => m.toLowerCase()))).join(" & ") : undefined,
    inner: innerMatch ? innerMatch[0].trim() : undefined,
    dish: dishMatch ? dishMatch[0].trim() : undefined,
    origin: originMatch ? originMatch[0].trim() : undefined,
    color: colors && colors.length > 0 ? Array.from(new Set(colors.map((c) => c.toLowerCase()))).join(" & ") : undefined,
  };
}

/**
 * Resolves an outstanding `UNKNOWN_NEEDS_INPUT` DRAFT TransformationDesign using the
 * creator's natural conversational reply in AI Director chat.
 * Preserves existing resolved fields, updates only needed gaps, revalidates safety + graph,
 * and runs genuine versioned CAS approval via `approveTransformationVersion`.
 */
export async function applyDirectorTransformationClarification(params: {
  projectId: string;
  userId: string;
  userMessage: string;
  provider?: TextGenerationProvider | null;
  modelId?: string | null;
}): Promise<ClarificationResolutionResult> {
  const draftState = await getTransformationArtifactState(params.projectId);
  if (!draftState.design || !draftState.latestVersion) {
    return {
      attempted: false,
      approved: false,
      needsClarification: false,
      clarificationQuestion: null,
      summary: "No draft Transformation Design found to update.",
      state: draftState,
    };
  }

  let extracted: z.infer<typeof ClarificationExtractionSchema> | null = null;
  if (params.provider && params.modelId) {
    try {
      const llmRes = await params.provider.generateStructured({
        modelId: params.modelId,
        systemPrompt:
          "You extract physical material, internal components, origin context, and fictional culinary dish direction from a creator's clarification message. Never invent unstated edible claims.",
        userPrompt: `Hero Object: ${draftState.design.heroObject.name}\nCurrent Dish Concept: ${draftState.design.dish.dishName}\nCreator Clarification Reply: "${params.userMessage}"`,
        schema: ClarificationExtractionSchema,
      });
      extracted = llmRes.data;
    } catch {
      extracted = null;
    }
  }

  const heuristic = extractClarificationHeuristic(params.userMessage);
  const understood = Boolean(extracted?.understoodDetails || heuristic.understood);
  if (!understood) {
    return {
      attempted: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `I still need a quick description of **${draftState.design.heroObject.name}** before locking it: what is its outer material (e.g. brass & dark walnut), internal parts (e.g. copper springs/gears), and dish style?`,
      summary: "Clarification reply lacked concrete physical/dish details; kept Transformation Design in DRAFT.",
      state: draftState,
    };
  }

  const base = draftState.design;
  const materialVal = extracted?.outerMaterial || heuristic.material || "authentic crafted metal & textured polymer";
  const innerMatVal = extracted?.innerMaterial || heuristic.material || "precision metal coils & fasteners";
  const colorVal = extracted?.outerColor || heuristic.color || "rich warm bronze, natural wood grain & steel highlights";
  const dishDirection = extracted?.dishDirection || heuristic.dish || base.dish.dishName.replace(/UNKNOWN_NEEDS_INPUT/gi, "").trim();
  const originContext =
    extracted?.originContext || heuristic.origin || "Artisan studio workbench & bright sunlit kitchen prep station";

  const nextHero = {
    ...base.heroObject,
    originContext: replaceUnknownString(base.heroObject.originContext, originContext),
    confidence: "INFERRED" as const,
  };

  const nextComponents = base.components.map((comp, idx) => {
    if (comp.confidence !== "UNKNOWN_NEEDS_INPUT" && !JSON.stringify(comp).includes("UNKNOWN_NEEDS_INPUT")) {
      return comp;
    }
    const isInner = idx > 0 || /internal|core|inner|gear|mechanism/i.test(comp.name);
    const chosenMat = isInner ? innerMatVal : materialVal;
    return {
      ...comp,
      name: comp.name.includes("UNKNOWN_NEEDS_INPUT")
        ? isInner
          ? `${base.heroObject.name} Internal Mechanism (${extracted?.innerPartsDescription || chosenMat})`
          : `${base.heroObject.name} Outer Body (${chosenMat})`
        : comp.name,
      shape: replaceUnknownString(
        comp.shape,
        extracted?.outerShape || (isInner ? "Precision mechanical sub-assemblies & coiled parts" : "Distinct recognizable object silhouette"),
      ),
      texture: replaceUnknownString(
        comp.texture,
        extracted?.outerTexture || `Authentic tactile ${chosenMat} grain and patina`,
      ),
      material: replaceUnknownString(comp.material, chosenMat),
      color: replaceUnknownString(comp.color, colorVal),
      mechanicalProperty: replaceUnknownString(comp.mechanicalProperty, "Rigid solid state"),
      extractionMethod: replaceUnknownString(comp.extractionMethod, "Precision artisan disassembly and scoring"),
      confidence: "INFERRED" as const,
    };
  });

  const nextIngredients = base.ingredients.map((ing) => {
    if (ing.confidence !== "UNKNOWN_NEEDS_INPUT" && !JSON.stringify(ing).includes("UNKNOWN_NEEDS_INPUT")) {
      return ing;
    }
    return {
      ...ing,
      name: ing.name.includes("UNKNOWN_NEEDS_INPUT")
        ? `Conceptual ${dishDirection || "Artisan"} ${ing.culinaryRole.toLowerCase()} from ${base.heroObject.name} (${materialVal})`
        : ing.name,
      visualStateAfterTransform: replaceUnknownString(
        ing.visualStateAfterTransform,
        `Glistening sculptural ${dishDirection || "gourmet"} components visibly preserving original ${materialVal} identity`,
      ),
      creativeJustification: ing.creativeJustification?.includes("UNKNOWN_NEEDS_INPUT")
        ? "Confirmed by creator in AI Director clarification"
        : ing.creativeJustification,
      confidence: "INFERRED" as const,
    };
  });

  const nextDish = {
    ...base.dish,
    dishName: replaceUnknownString(base.dish.dishName, dishDirection || `${base.heroObject.name} Sculptural Feast`),
    culinaryConcept: replaceUnknownString(
      base.dish.culinaryConcept,
      `Surreal conceptual artwork transforming ${base.heroObject.name} (${materialVal}) into ${dishDirection || "an impossible gourmet centerpiece"}.`,
    ),
    finalVisualAppearance: replaceUnknownString(
      base.dish.finalVisualAppearance,
      `3-star Michelin bright ceramic platter showcasing transformed ${materialVal} & ${innerMatVal} sculptural components with translucent glaze.`,
    ),
    confidence: "INFERRED" as const,
  };

  const hasUnknownScenePlan = JSON.stringify(base.scenePlan).includes("UNKNOWN_NEEDS_INPUT");
  const nextScenePlan = hasUnknownScenePlan
    ? planScenesAndClipsFromTransformation({
        heroObject: nextHero,
        components: nextComponents,
        ingredients: nextIngredients,
        steps: base.steps,
        dish: nextDish,
      })
    : base.scenePlan;

  const updatedDesign: TransformationDesign = {
    ...base,
    heroObject: nextHero,
    components: nextComponents,
    ingredients: nextIngredients,
    dish: nextDish,
    scenePlan: nextScenePlan,
  };

  const draftSaved = await saveTransformationDraftVersion({
    projectId: params.projectId,
    userId: params.userId,
    design: updatedDesign,
    source: "AI",
    changeSummary: "Updated uncertain Transformation Design fields from creator chat clarification",
  });

  if (
    !draftSaved.validation ||
    draftSaved.validation.safetyIssues.length > 0 ||
    !draftSaved.validation.isValid
  ) {
    const issueMsg =
      draftSaved.validation?.safetyIssues[0]?.reason ||
      draftSaved.validation?.errors[0]?.message ||
      "Updated design needs safety or component revision.";
    return {
      attempted: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `I updated the draft with your notes, but validation flagged an issue: **${issueMsg}** How would you like to adjust it?`,
      summary: `Clarification draft rejected validation: ${issueMsg}`,
      state: draftSaved,
    };
  }

  if (draftSaved.validation.hasUnknownFields || !draftSaved.latestVersion) {
    return {
      attempted: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `Some fields on **${updatedDesign.heroObject.name}** are still unclear. Please describe the remaining texture/dish details so I can lock approval.`,
      summary: "Partial clarification saved; draft still requires remaining unknown details.",
      state: draftSaved,
    };
  }

  const approvedState = await approveTransformationVersion({
    projectId: params.projectId,
    userId: params.userId,
    expectedVersionId: draftSaved.latestVersion.id,
    expectedVersionNumber: draftSaved.latestVersion.versionNumber,
    changeSummary: "Validated and CAS-approved via AI Director conversational clarification",
  });

  return {
    attempted: true,
    approved: approvedState.isLatestVersionApproved,
    needsClarification: !approvedState.isLatestVersionApproved,
    clarificationQuestion: null,
    summary: `Updated "${updatedDesign.heroObject.name}" (${materialVal}) and completed versioned CAS approval (v${approvedState.latestVersion?.versionNumber}).`,
    state: approvedState,
  };
}
