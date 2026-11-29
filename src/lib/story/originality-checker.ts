import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { conflict } from "@/lib/errors";
import { resolveProjectCreativeProfile } from "@/lib/workflows";

export const ORIGINALITY_REPORT_ARTIFACT_TYPE = "ORIGINALITY_REPORT";

export const ORIGINALITY_STATUSES = [
  "DISTINCTIVE",
  "PARTIAL_COVERAGE",
  "POTENTIAL_OVERLAP",
  "NEEDS_REVIEW",
  "INSUFFICIENT_DATA",
] as const;

export const COVERAGE_STATUSES = [
  "NO_HISTORY",
  "SPARSE_DATA",
  "COMPLETE",
  "TRUNCATED",
] as const;

export type OriginalityStatus = (typeof ORIGINALITY_STATUSES)[number];

export const OriginalityOverlapRefSchema = z.object({
  projectId: z.string().min(1),
  episodeNumber: z.number().int().nullable(),
  title: z.string().min(1),
  matchedTerms: z.array(z.string()),
  evidence: z.string().min(1),
});

export type OriginalityOverlapRef = z.infer<typeof OriginalityOverlapRefSchema>;

export const OriginalityCheckItemSchema = z.object({
  checkKey: z.string().min(1),
  label: z.string().min(1),
  status: z.enum(ORIGINALITY_STATUSES),
  summary: z.string().min(1),
  overlapsWith: z.array(OriginalityOverlapRefSchema).default([]),
  recommendations: z.array(z.string()).default([]),
});

export type OriginalityCheckItem = z.infer<typeof OriginalityCheckItemSchema>;

export const OriginalityReportSchema = z.object({
  version: z.literal(1).default(1),
  projectId: z.string().min(1),
  workflowModule: z.string().min(1),
  comparisonScope: z.enum(["SERIES", "OWNER_WORKFLOW"]),
  comparedEpisodeCount: z.number().int().nonnegative(),
  totalEligibleInScope: z.number().int().nonnegative().default(0),
  excludedEpisodeCount: z.number().int().nonnegative().default(0),
  isCoverageTruncated: z.boolean().default(false),
  comparisonLimit: z.number().int().positive().default(50),
  coverageStatus: z.enum(COVERAGE_STATUSES).default("COMPLETE"),
  overallStatus: z.enum(ORIGINALITY_STATUSES),
  evaluatedAt: z.string(),
  checks: z.array(OriginalityCheckItemSchema),
  warnings: z.array(z.string()),
  recommendations: z.array(z.string()),
  truthfulnessDisclaimer: z.string(),
});

export type OriginalityReport = z.infer<typeof OriginalityReportSchema>;

export interface OriginalityEpisodeInput {
  id: string;
  ownerId: string;
  seriesId: string | null;
  episodeNumber: number | null;
  title: string;
  description: string | null;
  sourceIdea: string;
  genre: string | null;
  tone: string | null;
  visualStyle: string;
  dialogueMode: string;
  targetRuntime: number;
  aspectRatio: string;
  studioEnvironment: string | null;
  chefWardrobeOverride: string | null;
  workflowModule: string | null;
  creativeProfileJson: string | null;
  scenes: Array<{
    sceneNumber: number;
    heading: string;
    actionSummary: string;
  }>;
  artifacts: Array<{
    artifactType: string;
    versions: Array<{ contentJson: string; contentText: string }>;
  }>;
}

// Universal English, filming-format, and neutral stage grammar words (no hardcoded brand/prop names)
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "into", "from", "that", "this", "onto", "over",
  "under", "then", "slowly", "rapid", "close", "macro", "scene", "shot",
  "frame", "camera", "angle", "lighting", "studio", "high", "speed", "sound",
  "audio", "foley", "chef", "hands", "black", "gloved", "gloves", "grip", "brass",
  "table", "workstation", "workbench", "butcher", "block", "counter", "countertop",
  "kitchen", "daylight", "sunlit", "platter", "plate", "clean", "cuts", "cutting",
  "using", "across", "about", "after", "before", "while", "where", "which",
  "their", "there", "these", "those", "very", "more", "episode", "story", "film",
  "video", "youtube", "shorts", "asmr", "inedible", "conceptual", "fictional",
  "culinary", "visual", "analogue", "object", "component", "components",
  "ingredient", "ingredients", "physical", "transformed", "intact", "places",
  "presents", "creating",
]);

const DEFAULT_STEP_SCAFFOLD_PATTERNS: RegExp[] = [
  /place intact\b/gi,
  /\bonto the workstation with a crisp acoustic impact so the audience immediately recognizes the original object\b/gi,
  /\buse specialized tools to cleanly disassemble\b/gi,
  /\band sort each physical component into prep bowls\b/gi,
  /\bshape, slice, or mill the harvested components into recognizable fictional culinary equivalents while preserving material identity\b/gi,
  /\bvisually toss and glaze the transformed components inside the\b/gi,
  /\bas conceptual asmr spectacle \(fictional visual art only\)/gi,
  /\barrange the finished fictional\b/gi,
  /\bbeside an intact reference piece of\b/gi,
  /\bpresent the completed conceptual artwork\b/gi,
  /\bin macro focus, showing clear origin traceability back to\b/gi,
  /,?\s*followed by a calm visual nod \(strictly zero eating or tasting\)/gi,
];

function stripDefaultStepScaffold(methodText: string): string {
  let cleaned = methodText;
  for (const pat of DEFAULT_STEP_SCAFFOLD_PATTERNS) {
    cleaned = cleaned.replace(pat, " ");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

export function tokenizeSignificantWords(
  text: string | null | undefined,
  extraIgnoredWords?: Set<string>,
): string[] {
  if (!text) return [];
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !extraIgnoredWords?.has(w));
  return [...new Set(words)];
}

/**
 * Dynamically detects recurring series/channel signature words (e.g. recurring chef character,
 * studio setup, or repeated catchphrases) that appear across >= 60% of peer episodes so
 * narrative checks focus on what is actually different in each episode.
 */
function computeSeriesSignatureTokens(peerTexts: string[]): Set<string> {
  const nonEmpty = peerTexts.filter((t) => t.trim().length > 0);
  if (nonEmpty.length < 3) return new Set();

  const docFreq = new Map<string, number>();
  for (const text of nonEmpty) {
    const uniqueWords = tokenizeSignificantWords(text);
    for (const w of uniqueWords) {
      docFreq.set(w, (docFreq.get(w) ?? 0) + 1);
    }
  }
  const minDocs = Math.ceil(nonEmpty.length * 0.6);
  const signature = new Set<string>();
  for (const [word, count] of docFreq.entries()) {
    if (count >= minDocs) {
      signature.add(word);
    }
  }
  return signature;
}

function jaccardSimilarity(aWords: string[], bWords: string[]): {
  ratio: number;
  shared: string[];
} {
  if (aWords.length === 0 || bWords.length === 0) {
    return { ratio: 0, shared: [] };
  }
  const bSet = new Set(bWords);
  const shared = aWords.filter((w) => bSet.has(w));
  const unionSize = new Set([...aWords, ...bWords]).size;
  return {
    ratio: unionSize > 0 ? shared.length / unionSize : 0,
    shared,
  };
}

interface ExtractedEpisodeSignals {
  workflowModule: string;
  heroObjectName: string | null;
  componentPairs: string[];
  transformationMethods: string[];
  finalDishName: string | null;
  openingHookText: string;
  visualActionText: string;
  finalRevealText: string;
  premiseText: string;
}

function getArtifactJson(
  ep: OriginalityEpisodeInput,
  type: string,
): Record<string, unknown> | null {
  const art = ep.artifacts.find((a) => a.artifactType === type);
  const v = art?.versions[0];
  if (!v?.contentJson) return null;
  try {
    return JSON.parse(v.contentJson) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractSignals(ep: OriginalityEpisodeInput): ExtractedEpisodeSignals {
  const { module } = resolveProjectCreativeProfile(ep);
  const sortedScenes = [...ep.scenes].sort((a, b) => a.sceneNumber - b.sceneNumber);
  const trans = getArtifactJson(ep, "TRANSFORMATION_DESIGN");
  const logline = ep.artifacts.find((a) => a.artifactType === "LOGLINE")?.versions[0]?.contentText;

  let heroObjectName: string | null = null;
  let finalDishName: string | null = null;
  const componentPairs: string[] = [];
  const transformationMethods: string[] = [];

  if (trans) {
    const hero = trans.heroObject as Record<string, unknown> | undefined;
    // Support both canonical TransformationDesignSchema (`dish.dishName`, `ingredients`, `steps`)
    // and legacy/compact test fixtures (`finalDish.name`, `fictionalIngredients`, `transformationMethod`)
    const dish = (trans.dish ?? trans.finalDish) as Record<string, unknown> | undefined;
    if (typeof hero?.name === "string" && hero.name.trim()) {
      heroObjectName = hero.name
        .replace(/^episode\s+\d+\s*:\s*/i, "")
        .replace(/\s*\(asmr\)\s*$/i, "")
        .trim();
    }
    const rawDishName =
      typeof dish?.dishName === "string"
        ? dish.dishName
        : typeof dish?.name === "string"
          ? dish.name
          : "";
    if (rawDishName.trim()) {
      finalDishName = rawDishName.trim();
    }
    const components = Array.isArray(trans.components)
      ? (trans.components as Array<Record<string, unknown>>)
      : [];
    const compMap = new Map<string, string>();
    for (const c of components) {
      if (typeof c.id === "string" && typeof c.name === "string") {
        compMap.set(c.id, c.name);
      }
      if (typeof c.extractionMethod === "string" && c.extractionMethod.trim()) {
        transformationMethods.push(c.extractionMethod.trim());
      }
    }
    const equivs = Array.isArray(trans.ingredients)
      ? (trans.ingredients as Array<Record<string, unknown>>)
      : Array.isArray(trans.fictionalIngredients)
        ? (trans.fictionalIngredients as Array<Record<string, unknown>>)
        : [];
    for (const eq of equivs) {
      const ingName = typeof eq.name === "string" ? eq.name.trim() : "";
      const method =
        typeof eq.transformationMethod === "string"
          ? eq.transformationMethod.trim()
          : typeof eq.visualStateAfterTransform === "string"
            ? eq.visualStateAfterTransform.trim()
            : "";
      const srcIds = Array.isArray(eq.sourceComponentIds)
        ? (eq.sourceComponentIds as string[])
        : [];
      const srcNames = srcIds.map((id) => compMap.get(id) || id).join("+");
      if (ingName) {
        componentPairs.push(`${srcNames}=>${ingName}`);
      }
      if (method) {
        transformationMethods.push(method);
      }
    }
    if (Array.isArray(trans.steps)) {
      for (const step of trans.steps as Array<Record<string, unknown>>) {
        if (typeof step?.method === "string" && step.method.trim()) {
          const strippedMethod = stripDefaultStepScaffold(step.method);
          if (strippedMethod) {
            transformationMethods.push(strippedMethod);
          }
        }
      }
    }
    if (typeof dish?.culinaryConcept === "string" && dish.culinaryConcept.trim()) {
      transformationMethods.push(dish.culinaryConcept.trim());
    }
  } else if (module.id === "inedible-kitchen") {
    const parts = (ep.title || ep.sourceIdea || "").split(/\b(?:into|to|vs|—|-)\b/i);
    if (parts[0]?.trim()) heroObjectName = parts[0].trim();
    if (parts[1]?.trim()) finalDishName = parts[1].trim();
  }

  const openingHookText =
    sortedScenes[0]?.actionSummary || logline || ep.sourceIdea || "";
  const visualActionText = sortedScenes.map((s) => s.actionSummary).join(" ");
  const finalRevealText =
    finalDishName ||
    sortedScenes[sortedScenes.length - 1]?.actionSummary ||
    "";
  const premiseText = [ep.title, ep.description || "", ep.sourceIdea, logline || ""].join(" ");

  return {
    workflowModule: module.id,
    heroObjectName,
    componentPairs,
    transformationMethods,
    finalDishName,
    openingHookText,
    visualActionText,
    finalRevealText,
    premiseText,
  };
}

function checkTextOverlapAgainstPeers(params: {
  checkKey: string;
  label: string;
  targetText: string;
  peers: Array<{ ep: OriginalityEpisodeInput; text: string }>;
  overlapThreshold: number;
  reviewThreshold: number;
  minTargetWords: number;
  emptyReason: string;
  distinctSummary: string;
  overlapRecommendation: string;
  sparseDataSummary?: string;
  filterSeriesCommonTokens?: boolean;
}): OriginalityCheckItem {
  const seriesCommonTokens = params.filterSeriesCommonTokens
    ? computeSeriesSignatureTokens(params.peers.map((p) => p.text))
    : undefined;
  const targetWords = tokenizeSignificantWords(params.targetText, seriesCommonTokens);
  if (targetWords.length < params.minTargetWords) {
    return {
      checkKey: params.checkKey,
      label: params.label,
      status: "INSUFFICIENT_DATA",
      summary: params.emptyReason,
      overlapsWith: [],
      recommendations: [params.overlapRecommendation],
    };
  }

  const comparablePeers = params.peers
    .map((p) => ({ ep: p.ep, words: tokenizeSignificantWords(p.text, seriesCommonTokens) }))
    .filter((p) => p.words.length >= params.minTargetWords);

  if (comparablePeers.length === 0) {
    return {
      checkKey: params.checkKey,
      label: params.label,
      status: "INSUFFICIENT_DATA",
      summary:
        params.sparseDataSummary ??
        "No comparable prior episodes contain enough detail on this dimension.",
      overlapsWith: [],
      recommendations: [],
    };
  }

  const overlapsWith: OriginalityOverlapRef[] = [];
  let maxStatus: OriginalityStatus = "DISTINCTIVE";

  for (const peer of comparablePeers) {
    const { ratio, shared } = jaccardSimilarity(targetWords, peer.words);
    if (ratio >= params.overlapThreshold || (ratio >= params.reviewThreshold && shared.length >= 5)) {
      maxStatus = "POTENTIAL_OVERLAP";
      overlapsWith.push({
        projectId: peer.ep.id,
        episodeNumber: peer.ep.episodeNumber,
        title: peer.ep.title,
        matchedTerms: shared.slice(0, 8),
        evidence: `Shares ${shared.length} significant term(s) (${Math.round(ratio * 100)}% token overlap): ${shared.slice(0, 5).join(", ")}.`,
      });
    } else if (ratio >= params.reviewThreshold && maxStatus !== "POTENTIAL_OVERLAP") {
      maxStatus = "NEEDS_REVIEW";
      overlapsWith.push({
        projectId: peer.ep.id,
        episodeNumber: peer.ep.episodeNumber,
        title: peer.ep.title,
        matchedTerms: shared.slice(0, 6),
        evidence: `Moderate thematic similarity (${shared.length} shared terms): ${shared.slice(0, 4).join(", ")}.`,
      });
    }
  }

  return {
    checkKey: params.checkKey,
    label: params.label,
    status: maxStatus,
    summary:
      maxStatus === "DISTINCTIVE"
        ? params.distinctSummary
        : `Found ${overlapsWith.length} prior episode(s) with overlapping elements.`,
    overlapsWith,
    recommendations: maxStatus === "DISTINCTIVE" ? [] : [params.overlapRecommendation],
  };
}

/**
 * Pure deterministic workflow-isolated originality evaluator.
 * Produces transparent review statuses (no unsupported numeric scores or monetization predictions)
 * and gracefully separates genuine overlap from insufficient historical data.
 */
export function evaluateEpisodeOriginality(params: {
  target: OriginalityEpisodeInput;
  peers: OriginalityEpisodeInput[];
  comparisonScope: "SERIES" | "OWNER_WORKFLOW";
  totalEligibleInScope?: number;
  comparisonLimit?: number;
}): OriginalityReport {
  const targetSignals = extractSignals(params.target);
  const peerPairs = params.peers
    .filter((p) => p.id !== params.target.id)
    .map((ep) => ({ ep, sig: extractSignals(ep) }));

  const checks: OriginalityCheckItem[] = [];

  if (targetSignals.workflowModule === "inedible-kitchen") {
    // 1. Unique object selection
    checks.push(
      checkTextOverlapAgainstPeers({
        checkKey: "OBJECT_SELECTION",
        label: "Object Selection Uniqueness",
        targetText: targetSignals.heroObjectName || "",
        peers: peerPairs.map((p) => ({ ep: p.ep, text: p.sig.heroObjectName || "" })),
        overlapThreshold: 0.45,
        reviewThreshold: 0.25,
        minTargetWords: 1,
        emptyReason: "Hero object not clearly identified yet; approve Transformation Design or refine idea.",
        distinctSummary: "Hero object differs clearly from prior episodes in comparison scope.",
        overlapRecommendation:
          "Choose a different physical object or distinct sub-variant so viewers see fresh mechanics.",
        sparseDataSummary:
          "No prior Inedible Kitchen episodes with recorded hero objects exist yet for comparison.",
      }),
    );

    // 2. Original component mapping & object-specificity
    if (targetSignals.componentPairs.length === 0) {
      checks.push({
        checkKey: "COMPONENT_MAPPING",
        label: "Component-to-Culinary Mapping",
        status: "INSUFFICIENT_DATA",
        summary:
          "No structured TRANSFORMATION_DESIGN component mappings found yet for this episode.",
        overlapsWith: [],
        recommendations: [
          "Complete and approve the Object-to-Dish Transformation Design so each ingredient traces to a real component.",
        ],
      });
    } else {
      checks.push(
        checkTextOverlapAgainstPeers({
          checkKey: "COMPONENT_MAPPING",
          label: "Component-to-Culinary Mapping",
          targetText: targetSignals.componentPairs.join(" "),
          peers: peerPairs.map((p) => ({
            ep: p.ep,
            text: p.sig.componentPairs.join(" "),
          })),
          overlapThreshold: 0.35,
          reviewThreshold: 0.2,
          minTargetWords: 2,
          emptyReason: "Too few component mapping terms to evaluate.",
          distinctSummary:
            "Component-to-culinary equivalents appear specific to this object and distinct from prior episodes.",
          overlapRecommendation:
            "Vary how physical textures/materials map into fictional culinary roles instead of repeating prior ingredient equivalents.",
          sparseDataSummary:
            "Structured component mappings exist for this episode, but no prior episodes contain structured component graphs for comparison.",
        }),
      );
    }

    // 3. Distinctive transformation concept & methods
    checks.push(
      checkTextOverlapAgainstPeers({
        checkKey: "TRANSFORMATION_CONCEPT",
        label: "Distinctive Transformation Sequence",
        targetText:
          targetSignals.transformationMethods.join(" ") || targetSignals.premiseText,
        peers: peerPairs.map((p) => ({
          ep: p.ep,
          text: p.sig.transformationMethods.join(" ") || p.sig.premiseText,
        })),
        overlapThreshold: 0.4,
        reviewThreshold: 0.24,
        minTargetWords: 2,
        emptyReason: "Transformation methods not detailed yet.",
        distinctSummary: "Transformation technique sequence diverges from prior episodes.",
        overlapRecommendation:
          "Introduce object-specific extraction or physics (e.g., thermal melt, mechanical press, extrusion, crystal shave) rather than repeating identical prep methods.",
        sparseDataSummary:
          "No prior episodes have detailed transformation methods for cross-episode comparison.",
        filterSeriesCommonTokens: true,
      }),
    );

    // 4. Original fictional dish
    checks.push(
      checkTextOverlapAgainstPeers({
        checkKey: "FICTIONAL_FINAL_DISH",
        label: "Fictional Final Dish Distinctness",
        targetText: targetSignals.finalDishName || "",
        peers: peerPairs.map((p) => ({ ep: p.ep, text: p.sig.finalDishName || "" })),
        overlapThreshold: 0.45,
        reviewThreshold: 0.25,
        minTargetWords: 1,
        emptyReason: "Final fictional dish name is missing or incomplete.",
        distinctSummary: "Proposed fictional dish does not repeat prior episode dishes.",
        overlapRecommendation:
          "Avoid repeating the same dish silhouette (e.g. generic wrap/noodles) when an original dish fits the object's shape better.",
        sparseDataSummary: "No prior final dish names available for comparison yet.",
      }),
    );
  } else {
    // Non-Inedible workflows: premise/concept uniqueness without any Inedible rules
    checks.push(
      checkTextOverlapAgainstPeers({
        checkKey: "PREMISE_CONCEPT",
        label: "Premise & Subject Originality",
        targetText: targetSignals.premiseText,
        peers: peerPairs.map((p) => ({ ep: p.ep, text: p.sig.premiseText })),
        overlapThreshold: 0.45,
        reviewThreshold: 0.26,
        minTargetWords: 2,
        emptyReason: "Project title/premise is too sparse to compare.",
        distinctSummary: "Core premise and subject matter are distinct from prior same-workflow projects.",
        overlapRecommendation:
          "Sharpen the unique historical angle, creature/character motivation, or conflict so this story stands apart.",
        sparseDataSummary:
          "No prior projects in this workflow exist yet for premise comparison.",
        filterSeriesCommonTokens: true,
      }),
    );
  }

  // Universal checks (workflow-neutral): Visual actions, Opening Hook, Final Reveal
  checks.push(
    checkTextOverlapAgainstPeers({
      checkKey: "VISUAL_ACTIONS",
      label: "Main Visual Actions Variety",
      targetText: targetSignals.visualActionText,
      peers: peerPairs.map((p) => ({ ep: p.ep, text: p.sig.visualActionText })),
      overlapThreshold: 0.4,
      reviewThreshold: 0.24,
      minTargetWords: 3,
      emptyReason: "No screenplay scenes available yet to inspect visual action variety.",
      distinctSummary: "Scene-by-scene visual actions vary meaningfully from prior episodes.",
      overlapRecommendation:
        "Replace repeated staging beats with fresh camera choreography, tool interactions, or tactile transitions.",
      sparseDataSummary: "First scripted episode in scope; no prior scenes to compare visual actions against.",
      filterSeriesCommonTokens: true,
    }),
  );

  checks.push(
    checkTextOverlapAgainstPeers({
      checkKey: "OPENING_HOOK",
      label: "Opening Curiosity Hook Novelty",
      targetText: targetSignals.openingHookText,
      peers: peerPairs.map((p) => ({ ep: p.ep, text: p.sig.openingHookText })),
      overlapThreshold: 0.42,
      reviewThreshold: 0.25,
      minTargetWords: 2,
      emptyReason: "Scene 1 or opening hook summary is missing.",
      distinctSummary: "Opening hook presents a fresh entry point compared to prior episodes.",
      overlapRecommendation:
        "Vary the 0–3s opening shock/visual mystery instead of opening with the identical action pattern.",
      sparseDataSummary: "No prior opening hooks recorded in this comparison scope yet.",
      filterSeriesCommonTokens: true,
    }),
  );

  checks.push(
    checkTextOverlapAgainstPeers({
      checkKey: "FINAL_REVEAL",
      label: "Final Reveal Distinctness",
      targetText: targetSignals.finalRevealText,
      peers: peerPairs.map((p) => ({ ep: p.ep, text: p.sig.finalRevealText })),
      overlapThreshold: 0.45,
      reviewThreshold: 0.25,
      minTargetWords: 1,
      emptyReason: "Final reveal / ending beat is missing.",
      distinctSummary: "Final reveal reads as distinct from prior episode endings.",
      overlapRecommendation:
        "Design an unmistakable final shot/cross-section reveal tailored specifically to this episode.",
      sparseDataSummary: "No prior final reveals recorded in this comparison scope yet.",
      filterSeriesCommonTokens: true,
    }),
  );

  // Determine overall review status and comparison coverage deterministically
  const hasOverlap = checks.some((c) => c.status === "POTENTIAL_OVERLAP");
  const hasNeedsReview = checks.some((c) => c.status === "NEEDS_REVIEW");
  const allInsufficient = checks.every((c) => c.status === "INSUFFICIENT_DATA");
  const comparisonLimit =
    params.comparisonLimit ??
    (params.comparisonScope === "SERIES"
      ? MAX_SERIES_COMPARISON_PEERS
      : MAX_STANDALONE_COMPARISON_PEERS);
  const totalEligibleInScope = Math.max(
    peerPairs.length,
    params.totalEligibleInScope ?? peerPairs.length,
  );
  const excludedEpisodeCount = Math.max(0, totalEligibleInScope - peerPairs.length);
  const isCoverageTruncated = excludedEpisodeCount > 0;

  let coverageStatus: (typeof COVERAGE_STATUSES)[number];
  if (totalEligibleInScope === 0) {
    coverageStatus = "NO_HISTORY";
  } else if (isCoverageTruncated) {
    coverageStatus = "TRUNCATED";
  } else if (allInsufficient) {
    coverageStatus = "SPARSE_DATA";
  } else {
    coverageStatus = "COMPLETE";
  }

  let overallStatus: OriginalityStatus;
  if (totalEligibleInScope === 0 || peerPairs.length === 0 || allInsufficient) {
    overallStatus = "INSUFFICIENT_DATA";
  } else if (hasOverlap) {
    overallStatus = "POTENTIAL_OVERLAP";
  } else if (hasNeedsReview) {
    overallStatus = "NEEDS_REVIEW";
  } else if (isCoverageTruncated) {
    // Never declare definitive DISTINCTIVE when relevant older episodes were excluded by cap
    overallStatus = "PARTIAL_COVERAGE";
  } else {
    overallStatus = "DISTINCTIVE";
  }

  const warnings: string[] = [];
  if (totalEligibleInScope === 0) {
    warnings.push(
      "No prior episodes found in this series or workflow scope — cross-episode overlap could not be verified yet.",
    );
  } else if (isCoverageTruncated) {
    warnings.push(
      `Comparison coverage truncated: evaluated ${peerPairs.length} most recent of ${totalEligibleInScope} eligible episodes (${excludedEpisodeCount} excluded by ${comparisonLimit}-item cap); full distinctness cannot be confirmed.`,
    );
  }
  for (const ch of checks) {
    if (ch.status === "POTENTIAL_OVERLAP" || ch.status === "NEEDS_REVIEW") {
      warnings.push(`${ch.label}: ${ch.summary}`);
    }
  }

  const recommendations = [
    ...new Set(checks.flatMap((c) => c.recommendations)),
  ];

  return {
    version: 1,
    projectId: params.target.id,
    workflowModule: targetSignals.workflowModule,
    comparisonScope: params.comparisonScope,
    comparedEpisodeCount: peerPairs.length,
    totalEligibleInScope,
    excludedEpisodeCount,
    isCoverageTruncated,
    comparisonLimit,
    coverageStatus,
    overallStatus,
    evaluatedAt: new Date().toISOString(),
    checks,
    warnings,
    recommendations,
    truthfulnessDisclaimer:
      "Advisory creative check only. Token and structural comparisons highlight overlaps with your prior projects; they cannot prove originality or predict YouTube monetization approval.",
  };
}

export const MAX_SERIES_COMPARISON_PEERS = 50;
export const MAX_STANDALONE_COMPARISON_PEERS = 25;
const STANDALONE_HEADER_SCAN_LIMIT = 250;

async function loadTargetAndComparablePeers(projectId: string): Promise<{
  target: OriginalityEpisodeInput;
  peers: OriginalityEpisodeInput[];
  comparisonScope: "SERIES" | "OWNER_WORKFLOW";
  totalEligibleInScope: number;
  comparisonLimit: number;
}> {
  const selectFields = {
    id: true,
    ownerId: true,
    seriesId: true,
    episodeNumber: true,
    title: true,
    description: true,
    sourceIdea: true,
    genre: true,
    tone: true,
    visualStyle: true,
    dialogueMode: true,
    targetRuntime: true,
    aspectRatio: true,
    studioEnvironment: true,
    chefWardrobeOverride: true,
    workflowModule: true,
    creativeProfileJson: true,
    scenes: {
      orderBy: { sceneNumber: "asc" as const },
      select: { sceneNumber: true, heading: true, actionSummary: true },
    },
    storyArtifacts: {
      where: {
        artifactType: {
          in: ["TRANSFORMATION_DESIGN", "LOGLINE", "YOUTUBE_THUMBNAIL"],
        },
      },
      include: {
        versions: {
          orderBy: { versionNumber: "desc" as const },
          take: 1,
          select: { contentJson: true, contentText: true },
        },
      },
    },
  };

  const targetRow = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: selectFields,
  });

  const { module } = resolveProjectCreativeProfile(targetRow);
  const comparisonScope: "SERIES" | "OWNER_WORKFLOW" = targetRow.seriesId
    ? "SERIES"
    : "OWNER_WORKFLOW";

  const mapRow = (row: typeof targetRow): OriginalityEpisodeInput => ({
    ...row,
    artifacts: row.storyArtifacts.map((a) => ({
      artifactType: a.artifactType,
      versions: a.versions,
    })),
  });

  if (targetRow.seriesId) {
    const [totalEligibleInScope, peerRows] = await Promise.all([
      prisma.project.count({
        where: { seriesId: targetRow.seriesId, id: { not: targetRow.id } },
      }),
      prisma.project.findMany({
        where: { seriesId: targetRow.seriesId, id: { not: targetRow.id } },
        orderBy: [{ episodeNumber: "desc" }, { updatedAt: "desc" }, { id: "desc" }],
        take: MAX_SERIES_COMPARISON_PEERS,
        select: selectFields,
      }),
    ]);

    return {
      target: mapRow(targetRow),
      peers: peerRows.map(mapRow),
      comparisonScope,
      totalEligibleInScope,
      comparisonLimit: MAX_SERIES_COMPARISON_PEERS,
    };
  }

  // Standalone workflow scope: scan lightweight headers first so non-matching workflows
  // cannot crowd out relevant same-workflow history, then load full details only for top 25 IDs.
  const ownerHeaders = await prisma.project.findMany({
    where: { ownerId: targetRow.ownerId, id: { not: targetRow.id } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: STANDALONE_HEADER_SCAN_LIMIT,
    select: {
      id: true,
      title: true,
      description: true,
      sourceIdea: true,
      genre: true,
      tone: true,
      visualStyle: true,
      dialogueMode: true,
      targetRuntime: true,
      aspectRatio: true,
      studioEnvironment: true,
      chefWardrobeOverride: true,
      workflowModule: true,
      creativeProfileJson: true,
    },
  });

  const matchingIds = ownerHeaders
    .filter((p) => resolveProjectCreativeProfile(p).module.id === module.id)
    .map((p) => p.id);

  const selectedIds = matchingIds.slice(0, MAX_STANDALONE_COMPARISON_PEERS);
  const peerRows =
    selectedIds.length > 0
      ? await prisma.project.findMany({
          where: { id: { in: selectedIds } },
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          select: selectFields,
        })
      : [];

  return {
    target: mapRow(targetRow),
    peers: peerRows.map(mapRow),
    comparisonScope,
    totalEligibleInScope: matchingIds.length,
    comparisonLimit: MAX_STANDALONE_COMPARISON_PEERS,
  };
}

export async function evaluateProjectOriginalityLive(
  projectId: string,
): Promise<OriginalityReport> {
  const { target, peers, comparisonScope, totalEligibleInScope, comparisonLimit } =
    await loadTargetAndComparablePeers(projectId);
  return evaluateEpisodeOriginality({
    target,
    peers,
    comparisonScope,
    totalEligibleInScope,
    comparisonLimit,
  });
}

export async function loadSavedOriginalityReport(projectId: string): Promise<{
  report: OriginalityReport | null;
  versionNumber: number;
}> {
  const artifact = await prisma.storyArtifact.findFirst({
    where: { projectId, artifactType: ORIGINALITY_REPORT_ARTIFACT_TYPE },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });

  const latest = artifact?.versions[0];
  if (!latest) return { report: null, versionNumber: 0 };

  try {
    const parsed = OriginalityReportSchema.safeParse(JSON.parse(latest.contentJson || "{}"));
    return {
      report: parsed.success ? parsed.data : null,
      versionNumber: latest.versionNumber,
    };
  } catch {
    return { report: null, versionNumber: latest.versionNumber };
  }
}

/**
 * Computes and persists an ORIGINALITY_REPORT StoryArtifact version cleanly inside a transaction.
 */
export async function runAndSaveOriginalityCheckTx(params: {
  projectId: string;
  userId: string;
  expectedVersionNumber?: number;
}): Promise<{ report: OriginalityReport; versionNumber: number }> {
  const report = await evaluateProjectOriginalityLive(params.projectId);

  let attempt = 0;
  while (attempt < 3) {
    attempt += 1;
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.storyArtifact.findFirst({
          where: {
            projectId: params.projectId,
            artifactType: ORIGINALITY_REPORT_ARTIFACT_TYPE,
          },
          include: {
            versions: { orderBy: { versionNumber: "desc" }, take: 1 },
          },
        });

        const currentVersionNumber = existing?.versions[0]?.versionNumber ?? 0;
        if (
          params.expectedVersionNumber !== undefined &&
          params.expectedVersionNumber !== currentVersionNumber
        ) {
          throw conflict("Originality report changed concurrently; refresh and retry.", {
            expectedVersionNumber: params.expectedVersionNumber,
            actualVersionNumber: currentVersionNumber,
          });
        }

        const artifact = existing
          ? existing
          : await tx.storyArtifact.create({
              data: {
                projectId: params.projectId,
                artifactType: ORIGINALITY_REPORT_ARTIFACT_TYPE,
                approvalStatus: "APPROVED",
              },
            });

        const nextVersionNumber = currentVersionNumber + 1;
        const summaryText = `Originality check (${report.overallStatus}) vs ${report.comparedEpisodeCount} episode(s)`;
        const version = await tx.artifactVersion.create({
          data: {
            artifactId: artifact.id,
            versionNumber: nextVersionNumber,
            contentText: summaryText,
            contentJson: JSON.stringify(report),
            source: "USER",
            createdByUserId: params.userId,
            changeSummary: summaryText,
          },
        });

        await tx.storyArtifact.update({
          where: { id: artifact.id },
          data: { currentVersionId: version.id },
        });

        await tx.auditEvent.create({
          data: {
            projectId: params.projectId,
            actorUserId: params.userId,
            eventType: "PHASE7_ORIGINALITY_CHECKED",
            entityType: "StoryArtifact",
            entityId: artifact.id,
            details: JSON.stringify({
              versionNumber: nextVersionNumber,
              overallStatus: report.overallStatus,
              comparedEpisodeCount: report.comparedEpisodeCount,
              workflowModule: report.workflowModule,
            }),
          },
        });

        return { report, versionNumber: nextVersionNumber };
      });
    } catch (err) {
      const isUniqueRace =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (isUniqueRace && attempt < 3 && params.expectedVersionNumber === undefined) {
        continue;
      }
      if (isUniqueRace) {
        throw conflict("Concurrent originality check conflict; please retry.");
      }
      throw err;
    }
  }

  throw conflict("Unable to persist originality report after retries.");
}
