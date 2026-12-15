/**
 * Universal Storyboard-Driven Social Launch Kit Engine (spec §15, Phase 5)
 *
 * Dynamically synthesizes YouTube & Instagram launch metadata, 3 distinct text-free
 * AI thumbnail concepts, configurable safety disclaimers, user-confirmed credits,
 * synthetic-content disclosure reminders, and cross-field metadata validation
 * (`validateLaunchMetadata`) directly from project storyboards and workflow profiles.
 */

import {
  compileDualHookPrompts,
  resolveBrightCulinaryEnvironment,
  type DualHookPromptResult,
} from "./prompt-compiler";
import { resolveProjectCreativeProfile } from "@/lib/workflows";

export const THUMBNAIL_CONCEPT_IDS = [
  "OBJECT_VS_FINAL_DISH",
  "EXTREME_MACRO_TRANSFORMATION",
  "CHARACTER_PRESENTATION",
  "PURE_DISH_HERO",
] as const;

export type ThumbnailConceptId = (typeof THUMBNAIL_CONCEPT_IDS)[number];

export const DEFAULT_INEDIBLE_SAFETY_DISCLAIMER =
  "⚠️ CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT INGEST OR ATTEMPT AT HOME.";

export const DEFAULT_SYNTHETIC_DISCLOSURE_REMINDER =
  "AI-GENERATED / ALTERED CONTENT DISCLOSURE: Check the altered or synthetic content disclosure setting when publishing to YouTube, Shorts, or Instagram Reels.";

export interface ThumbnailConceptPromptSet {
  id: ThumbnailConceptId;
  label: string;
  summary: string;
  landscape16x9: string;
  portrait9x16: string;
}

export interface LaunchKitOptions {
  selectedConcept?: ThumbnailConceptId;
  confirmedCredits?: string[];
  safetyDisclaimer?: {
    enabled?: boolean;
    customText?: string;
  };
  syntheticDisclosure?: {
    enabled?: boolean;
    reminderText?: string;
  };
  expectedQuantity?: string;
  dishNameOverride?: string;
}

export interface LaunchMetadataValidationIssue {
  code:
  | "MISSING_OBJECT_IN_TITLE"
  | "MISSING_OBJECT_IN_DESCRIPTION"
  | "MISSING_OBJECT_IN_THUMBNAIL"
  | "MISSING_DISH_IN_TITLE"
  | "MISSING_DISH_IN_DESCRIPTION"
  | "MISSING_DISH_IN_THUMBNAIL"
  | "QUANTITY_MISMATCH"
  | "MISSING_QUANTITY_IN_THUMBNAIL"
  | "MISSING_QUANTITY_IN_DESCRIPTION"
  | "TEXT_IN_THUMBNAIL_PROMPT";
  field: "thumbnailPrompt" | "title" | "description";
  severity: "error" | "warning";
  message: string;
}

export interface LaunchMetadataValidationResult {
  isValid: boolean;
  checkedObject: string;
  checkedQuantity?: string;
  checkedDish: string;
  issues: LaunchMetadataValidationIssue[];
}

export interface SocialLaunchKit {
  projectTitle: string;
  visualStyle: string;
  aspectRatio: string;
  heroObject: string;
  expectedQuantity?: string;
  dishName: string;
  selectedConcept: ThumbnailConceptId;
  concepts: Record<ThumbnailConceptId, ThumbnailConceptPromptSet>;
  overlayPresentation: {
    defaultHeadline: string;
    headlineSuggestions: string[];
    defaultQuote: string;
  };
  thumbnailPrompts: {
    landscape16x9: string;
    portrait9x16: string;
    objectVsDish16x9: string;
    objectVsDish9x16: string;
    pureDishHero16x9?: string;
    pureDishHero9x16?: string;
    heroFoodCrack?: string;
    heroFoodCrack16x9?: string;
    hookOptionA_cleaverSlam?: string;
    hookOptionB_sizzleDrop?: string;
  };
  hookPrompts: DualHookPromptResult;
  youtube: {
    titles: string[];
    description: string;
    tags: string;
    hashtags: string[];
  };
  instagram: {
    caption: string;
    hashtags: string;
    audioRecommendation: string;
    pinnedComment: string;
  };
  confirmedCredits: string[];
  safetyDisclaimerEnabled: boolean;
  safetyDisclaimer: string;
  syntheticDisclosure: {
    enabled: boolean;
    reminderText: string;
  };
  metadataValidation: LaunchMetadataValidationResult;
}

export interface StoryboardSceneInput {
  sceneNumber: number;
  heading: string;
  actionSummary?: string;
  action?: string;
  estimatedDurationSeconds?: number;
  shots?: Array<{
    shotNumber: number;
    actionDescription: string;
    shotSize?: string | null;
    cameraMovement?: string | null;
  }>;
}

export interface ProjectContextInput {
  id?: string;
  title: string;
  description?: string | null;
  sourceIdea?: string | null;
  visualStyle?: string | null;
  aspectRatio?: string | null;
  storyLanguage?: string | null;
  studioEnvironment?: string | null;
  workflowModule?: string | null;
  creativeProfileJson?: string | null;
  genre?: string | null;
  dialogueMode?: string | null;
  productionAssets?: Array<{
    assetType: string;
    name: string;
    description: string;
    attributes?: string | null;
  }>;
  scenes?: StoryboardSceneInput[];
  launchOptions?: LaunchKitOptions;
}

interface ParsedSubjectAndDish {
  heroObject: string;
  dishName: string;
  cleanTitle: string;
  expectedQuantity?: string;
}

const TEXT_FREE_DIRECTIVE =
  "Strictly text-free base artwork: zero embedded text, zero typography, zero letters, zero words, zero banners, zero watermarks; preserve clean top margin headroom for separate presentation typography.";

const METADATA_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "into",
  "from",
  "that",
  "this",
  "raw",
  "intact",
  "vintage",
  "bulk",
  "authentic",
  "surreal",
  "fictional",
  "gourmet",
  "feast",
  "asmr",
  "cooking",
  "kitchen",
  "mobile",
  "phones",
  "commercial",
  "street",
  "food",
  "style",
  "indian",
  "village",
]);

function normalizeQuantityToken(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/x$/, "");
  if (!cleaned) return undefined;
  return cleaned;
}

function extractExplicitQuantity(text: string): string | undefined {
  const unitMatch = text.match(/\b(\d+)\s*(kg|g|lbs?|oz|packs?|crates?|pieces?)\b/i);
  if (unitMatch) {
    const unit = unitMatch[2].toLowerCase().startsWith("kg")
      ? "kg"
      : unitMatch[2].toLowerCase().startsWith("g")
        ? "g"
        : unitMatch[2].toLowerCase();
    return unit === "kg" || unit === "g" ? `${unitMatch[1]}${unit}` : unitMatch[1];
  }
  const bulkMatch = text.match(
    /\b(\d{1,4})\s*x?\s+(?:vintage|indestructible|raw|bulk|tamil|market|mechanical|optical|edison|light|bath|laundry|nokia|phones?|keyboards?|bulbs?|soaps?|stones?|bicycles?|game\s*boys?|drones?|cameras?)/i,
  );
  if (bulkMatch) {
    return bulkMatch[1];
  }
  return undefined;
}

function extractSignificantTokens(phrase: string): string[] {
  return Array.from(
    new Set(
      phrase
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !METADATA_STOPWORDS.has(t) && !/^\d+$/.test(t)),
    ),
  );
}

function matchesAnyToken(haystackLower: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  return tokens.some((token) => {
    const stem = token.endsWith("s") && token.length > 4 ? token.slice(0, -1) : token;
    return haystackLower.includes(token) || haystackLower.includes(stem);
  });
}

function extractQuantityNumbersFromText(text: string): string[] {
  const matches: string[] = [];
  const weightMatches = text.matchAll(/\b(\d+)\s*(kg|g)\b/gi);
  for (const m of weightMatches) {
    matches.push(`${m[1]}${m[2].toLowerCase()}`);
  }
  const countMatches = text.matchAll(
    /\b(\d{1,4})(?:x|\s+(?:raw|intact|vintage|indestructible|bulk|nokia|mechanical|edison|light|tamil|market|soaps?|bulbs?|phones?|keyboards?|pieces?|units?))/gi,
  );
  for (const m of countMatches) {
    matches.push(m[1]);
  }
  return Array.from(new Set(matches));
}

/**
 * Validates consistency of object name, quantity, and dish name across
 * thumbnail prompts, YouTube titles, and description, while ensuring
 * generated thumbnail artwork prompts stay strictly text-free.
 */
export function validateLaunchMetadata(input: {
  heroObject: string;
  dishName: string;
  expectedQuantity?: string;
  titles: string[];
  description: string;
  thumbnailPrompt: string;
}): LaunchMetadataValidationResult {
  const issues: LaunchMetadataValidationIssue[] = [];
  const checkedObject = input.heroObject.trim();
  const checkedDish = input.dishName.trim();
  const normalizedQty = normalizeQuantityToken(input.expectedQuantity);

  const objectTokens = extractSignificantTokens(checkedObject);
  const dishTokens = extractSignificantTokens(checkedDish);
  const joinedTitlesLower = input.titles.join(" ").toLowerCase();
  const descLower = (input.description || "").toLowerCase();
  const thumbLower = (input.thumbnailPrompt || "").toLowerCase();

  // 1. Object consistency
  if (objectTokens.length > 0) {
    if (!matchesAnyToken(joinedTitlesLower, objectTokens)) {
      issues.push({
        code: "MISSING_OBJECT_IN_TITLE",
        field: "title",
        severity: "error",
        message: `YouTube titles do not reference hero object "${checkedObject}".`,
      });
    }
    if (!matchesAnyToken(descLower, objectTokens)) {
      issues.push({
        code: "MISSING_OBJECT_IN_DESCRIPTION",
        field: "description",
        severity: "error",
        message: `YouTube description does not reference hero object "${checkedObject}".`,
      });
    }
    if (!matchesAnyToken(thumbLower, objectTokens)) {
      issues.push({
        code: "MISSING_OBJECT_IN_THUMBNAIL",
        field: "thumbnailPrompt",
        severity: "error",
        message: `Thumbnail prompt does not depict hero object "${checkedObject}".`,
      });
    }
  }

  // 2. Dish consistency
  const isGenericDish = /^(gourmet feast|original film|surreal feast)$/i.test(checkedDish);
  if (!isGenericDish && dishTokens.length > 0) {
    if (!matchesAnyToken(joinedTitlesLower, dishTokens)) {
      issues.push({
        code: "MISSING_DISH_IN_TITLE",
        field: "title",
        severity: "error",
        message: `YouTube titles do not reference dish name "${checkedDish}".`,
      });
    }
    if (!matchesAnyToken(descLower, dishTokens)) {
      issues.push({
        code: "MISSING_DISH_IN_DESCRIPTION",
        field: "description",
        severity: "error",
        message: `YouTube description does not reference dish name "${checkedDish}".`,
      });
    }
    if (!matchesAnyToken(thumbLower, dishTokens)) {
      issues.push({
        code: "MISSING_DISH_IN_THUMBNAIL",
        field: "thumbnailPrompt",
        severity: "warning",
        message: `Thumbnail prompt does not explicitly mention final dish "${checkedDish}".`,
      });
    }
  }

  // 3. Quantity consistency
  if (normalizedQty && normalizedQty !== "1") {
    const qtyPattern = new RegExp(`\\b${normalizedQty.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:x|\\b)`, "i");
    const titleQtyFound = extractQuantityNumbersFromText(input.titles.join(" "));
    const descQtyFound = extractQuantityNumbersFromText(input.description || "");
    const thumbQtyFound = extractQuantityNumbersFromText(input.thumbnailPrompt || "");

    const conflictingTitle = titleQtyFound.find((q) => q !== normalizedQty && q !== "1" && q !== "2" && q !== "5");
    if (conflictingTitle) {
      issues.push({
        code: "QUANTITY_MISMATCH",
        field: "title",
        severity: "error",
        message: `Title quantity "${conflictingTitle}" conflicts with expected quantity "${normalizedQty}".`,
      });
    }

    const conflictingDesc = descQtyFound.find((q) => q !== normalizedQty && q !== "1" && /^\d+$/.test(q) && Number(q) >= 10);
    if (conflictingDesc && !qtyPattern.test(input.description || "")) {
      issues.push({
        code: "QUANTITY_MISMATCH",
        field: "description",
        severity: "error",
        message: `Description quantity "${conflictingDesc}" conflicts with expected quantity "${normalizedQty}".`,
      });
    } else if (!qtyPattern.test(input.description || "")) {
      issues.push({
        code: "MISSING_QUANTITY_IN_DESCRIPTION",
        field: "description",
        severity: "warning",
        message: `Description does not state expected quantity "${normalizedQty}" for "${checkedObject}".`,
      });
    }

    const conflictingThumb = thumbQtyFound.find((q) => q !== normalizedQty && q !== "1" && /^\d+$/.test(q) && Number(q) >= 10);
    if (conflictingThumb && !qtyPattern.test(input.thumbnailPrompt || "")) {
      issues.push({
        code: "QUANTITY_MISMATCH",
        field: "thumbnailPrompt",
        severity: "error",
        message: `Thumbnail prompt quantity "${conflictingThumb}" conflicts with expected quantity "${normalizedQty}".`,
      });
    } else if (!qtyPattern.test(input.thumbnailPrompt || "")) {
      issues.push({
        code: "MISSING_QUANTITY_IN_THUMBNAIL",
        field: "thumbnailPrompt",
        severity: "warning",
        message: `Thumbnail prompt omits expected quantity "${normalizedQty}" for "${checkedObject}".`,
      });
    }
  }

  // 4. Text-free thumbnail artwork verification
  if (
    /viral text header directive|"do not eat this!"|do not eat this!/i.test(
      input.thumbnailPrompt || "",
    )
  ) {
    issues.push({
      code: "TEXT_IN_THUMBNAIL_PROMPT",
      field: "thumbnailPrompt",
      severity: "error",
      message:
        "Generated thumbnail artwork prompt must stay text-free; apply headlines separately in the canvas overlay layer.",
    });
  }

  return {
    isValid: issues.filter((i) => i.severity === "error").length === 0,
    checkedObject,
    checkedQuantity: normalizedQty,
    checkedDish,
    issues,
  };
}

/**
 * Selects the verified text-free prompt for a given ThumbnailConceptId and aspect ratio.
 */
export function selectThumbnailPromptForConcept(
  kit: Pick<SocialLaunchKit, "concepts" | "thumbnailPrompts">,
  concept: ThumbnailConceptId,
  aspectRatio: "16:9" | "9:16",
): string {
  const entry = kit.concepts?.[concept];
  if (entry) {
    return aspectRatio === "9:16" ? entry.portrait9x16 : entry.landscape16x9;
  }
  return aspectRatio === "9:16"
    ? kit.thumbnailPrompts.portrait9x16
    : kit.thumbnailPrompts.landscape16x9;
}

/**
 * Dynamically extracts the target hero object, dish name, and explicit quantity
 * from project titles, source ideas, descriptions, and optional overrides.
 */
function extractSubjectAndDish(project: ProjectContextInput): ParsedSubjectAndDish {
  const rawTitle = project.title || "The Inedible Kitchen";
  const desc = project.description || "";
  const idea = project.sourceIdea || "";
  const combined = `${rawTitle} ${desc} ${idea}`.toLowerCase();

  const cleanTitle = rawTitle
    .replace(/^Episode\s*\d+\s*:?\s*/i, "")
    .replace(/\s*\((?:ASMR|4K|Shorts|Viral)\)\s*/gi, "")
    .replace(/\s*\[(?:ASMR|4K|Shorts|Viral)\]\s*/gi, "")
    .trim();

  const dashSplit = cleanTitle.match(/^(.+?)\s*(?:—|–|->|→)\s*(.+)$/);
  const splitObjectCandidate = dashSplit?.[1]?.trim();
  const splitDishCandidate = dashSplit?.[2]?.trim();

  let dishName = project.launchOptions?.dishNameOverride?.trim() || "Gourmet Feast";
  if (!project.launchOptions?.dishNameOverride?.trim()) {
    if (/\b(crepe\s*torte|mille[\s-]*crepe|torte|crepes?|rainbow.*cake)\b/i.test(combined)) {
      dishName = "Rainbow 20-Layer Crepe Torte";
    } else if (/\b(lava\s*spheres?|entremet\s*spheres?)\b/i.test(combined)) {
      dishName = "Ruby Mirror-Glaze Red Velvet Lava Spheres";
    } else if (/\b(appam|lace\s*bowl)\b/i.test(combined)) {
      dishName = "Iridescent Saffron Appam Lace Bowl";
    } else if (/\bfuturistic\s+chocolate\s+machine\s+dessert\b/i.test(combined)) {
      dishName = "Futuristic Chocolate Machine Dessert";
    } else if (/\b(chocolate\s+dessert|chocolate\s+truffles?|ganache|patisserie|chocolate|dessert)\b/i.test(combined)) {
      dishName = "Artisanal Chocolate Dessert";
    } else if (/\b(idiyappam|string\s*hoppers?|sevai|rice\s*noodles?)\b/i.test(combined)) {
      dishName = "Idiyappam";
    } else if (/\b(samosas?|singara|pastry\s*cones?)\b/i.test(combined)) {
      dishName = "Samosas";
    } else if (/\b(kothu\s*parotta|kothu|parotta)\b/i.test(combined)) {
      dishName = "Madurai Kothu Parotta";
    } else if (/\b(tempura|deep[\s-]fry)\b/i.test(combined)) {
      dishName = "Tempura";
    } else if (/\b(biryani|dum\s*biryani|pulao)\b/i.test(combined)) {
      dishName = "Biryani";
    } else if (/\b(dosas?|ghee\s*roast)\b/i.test(combined)) {
      dishName = "Dosa";
    } else if (/\b(ramen|noodles?)\b/i.test(combined)) {
      dishName = "Noodles";
    } else if (/\b(idlis?|idly)\b/i.test(combined)) {
      dishName = "Idlis";
    } else if (/\b(halwa|sweet)\b/i.test(combined)) {
      dishName = "Halwa";
    } else if (/\b(sambar|curry|salna|gravy)\b/i.test(combined)) {
      dishName = "Curry";
    } else if (/\b(stir[\s-]fry|stirfry)\b/i.test(combined)) {
      dishName = "Stir-Fry";
    } else if (/\b(steak|roast)\b/i.test(combined)) {
      dishName = "Steak";
    } else if (/\b(soup|broth)\b/i.test(combined)) {
      dishName = "Soup";
    } else if (/\b(burger|patty)\b/i.test(combined)) {
      dishName = "Burger";
    } else if (splitDishCandidate && splitDishCandidate.length >= 4 && !/^(?:village|gourmet)\s*feast$/i.test(splitDishCandidate)) {
      dishName = splitDishCandidate;
    } else if (/\bfeast\b/i.test(cleanTitle)) {
      dishName = "Gourmet Feast";
    }
  }

  let heroObject = splitObjectCandidate && splitObjectCandidate.length >= 3 ? splitObjectCandidate : cleanTitle;
  const dishRegex = new RegExp(`\\b(?:Dum\\s+${dishName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${dishName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|Feast|Gourmet|Street|Food|The|A|An)\\b`, "gi");
  const candidateObject = heroObject.replace(dishRegex, "").replace(/\s+/g, " ").trim();
  if (candidateObject.length >= 3) {
    heroObject = candidateObject;
  }

  const detectedQty =
    normalizeQuantityToken(project.launchOptions?.expectedQuantity) ||
    extractExplicitQuantity(`${rawTitle} ${desc} ${idea}`);

  let expectedQuantity = detectedQty;

  if (/\b(billiard|snooker|pool\s*balls?)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "25";
    heroObject = `${expectedQuantity} Glossy Red & Striped Billiard Balls & Chalk`;
  } else if (/\b(game\s*boy|gameboy|pokemon|nintendo)\b/i.test(combined)) {
    heroObject = "Vintage Game Boy Color";
    expectedQuantity = detectedQty || "1";
  } else if (/\b(bicycles?|bycycles?|cycles?|bikes?)\b/i.test(combined)) {
    heroObject = "Vintage Bicycle";
    expectedQuantity = detectedQty || "1";
  } else if (/\b(nokia|3310|1100)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "15";
    heroObject = `Bulk Vintage Nokia Mobile Phones (${expectedQuantity}x Nokia 1100 / 3310)`;
  } else if (/\b(soap|soaps|laundry\s*bars?)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "60";
    heroObject = "Commercial Laundry & Bath Soaps";
  } else if (/\b(bulb|light\s*bulb|serial|fairy|tungsten)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "100";
    heroObject = `${expectedQuantity} Vintage Light Bulbs & Festival Serial Lights`;
  } else if (/\b(knitted|t-?shirt|garment\s+lay|tiruppur|fabric\s+(?:lay|stack))\b/i.test(combined)) {
    expectedQuantity = detectedQty || "50";
    heroObject = `${expectedQuantity}-Layer Rainbow Tiruppur Knitted T-Shirt Fabric Stack`;
  } else if (/\b(conch|seashells?|barnacles?|driftwood)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "30";
    heroObject = `${expectedQuantity} Giant Striped Conch Seashells, Barnacles & Driftwood`;
  } else if (/\b(stone|stones|quartz|granite|rock|mineral)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "50kg";
    heroObject = "Mountain Quartz & Granite Stones";
  } else if (/\b(keyboard|keycaps?|cherry\s*mx)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "1";
    heroObject = "Mechanical Keyboard";
  } else if (/\b(drone|quadcopter)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "1";
    heroObject = "Quadcopter Drone";
  } else if (/\b(camera|dslr)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "1";
    heroObject = "Vintage DSLR Camera";
  } else if (/\b(guitar|violin)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "1";
    heroObject = "Electric Guitar";
  } else if (/\b(shoes?|sneakers?|boots?)\b/i.test(combined)) {
    expectedQuantity = detectedQty || "1";
    heroObject = "Vintage Leather Boots";
  } else if (/\btypewriters?\b/i.test(combined)) {
    expectedQuantity = detectedQty || "1";
    heroObject = "Vintage Mechanical Typewriter";
  }

  return { heroObject, dishName, cleanTitle, expectedQuantity };
}

function resolveCreditsAndDisclosures(
  project: ProjectContextInput,
  defaultSafetyEnabled: boolean,
  defaultDisclaimer: string,
) {
  const confirmedCredits = (project.launchOptions?.confirmedCredits || [])
    .map((c) => c.trim())
    .filter(Boolean);

  const safetyEnabled =
    project.launchOptions?.safetyDisclaimer?.enabled ?? defaultSafetyEnabled;
  const safetyDisclaimer =
    project.launchOptions?.safetyDisclaimer?.customText?.trim() || defaultDisclaimer;

  const syntheticEnabled = project.launchOptions?.syntheticDisclosure?.enabled ?? true;
  const syntheticReminderText =
    project.launchOptions?.syntheticDisclosure?.reminderText?.trim() ||
    DEFAULT_SYNTHETIC_DISCLOSURE_REMINDER;

  return {
    confirmedCredits,
    safetyEnabled,
    safetyDisclaimer,
    syntheticEnabled,
    syntheticReminderText,
  };
}

function formatOptionalCreditsBlock(confirmedCredits: string[]): string {
  if (confirmedCredits.length === 0) return "";
  return `\n\n✨ CONFIRMED PRODUCTION CREDITS:\n${confirmedCredits.join(" · ")}`;
}

function buildWorkflowIsolatedLaunchKit(
  project: ProjectContextInput,
  resolved: ReturnType<typeof resolveProjectCreativeProfile>,
): SocialLaunchKit {
  const title = (project.title || "Original Film").trim();
  const visualStyle = resolved.profile.visualStyle || "PHOTOREALISTIC_CINEMATIC";
  const aspectRatio = resolved.profile.platformAspectRatio || project.aspectRatio || "LANDSCAPE_16_9";
  const scenes = project.scenes || [];
  const characters = project.productionAssets?.filter((a) => a.assetType === "CHARACTER") || [];
  const leadChar = characters[0];
  const leadHandle = leadChar ? `@${leadChar.name.replace(/\s+/g, "")}` : "@Protagonist";
  const styleDesc = visualStyle.replace(/_/g, " ").toLowerCase();
  const envDesc = resolved.profile.worldEnvironment;
  const lightDesc = `${resolved.profile.lighting.keyLight}, ${resolved.profile.lighting.environmentMood}`;

  const firstSceneAction = scenes[0]?.actionSummary || scenes[0]?.action || project.sourceIdea || title;
  const lastSceneAction =
    scenes[scenes.length - 1]?.actionSummary ||
    scenes[scenes.length - 1]?.action ||
    project.description ||
    resolved.profile.creativeConcept;
  const heroBeat = firstSceneAction.slice(0, 220);
  const finaleBeat = lastSceneAction.slice(0, 200);

  const defaultDisclaimer =
    resolved.profile.launchRequirements.defaultDisclaimerText ||
    "Original Creative Fiction · Generated Audio-Visual Production.";
  const {
    confirmedCredits,
    safetyEnabled,
    safetyDisclaimer,
    syntheticEnabled,
    syntheticReminderText,
  } = resolveCreditsAndDisclosures(
    project,
    resolved.profile.launchRequirements.requiresSafetyDisclaimer,
    defaultDisclaimer,
  );

  // Concept 1: Subject / Opening State vs Final Outcome Contrast
  const objectVsDish16x9 = `High-impact 16:9 widescreen 50/50 split comparison thumbnail in ${styleDesc} style. Left side (50%): Opening setup for "${title}" — ${heroBeat}. Right side (50%): Dramatic culmination — ${finaleBeat}. Environment: ${envDesc}. Lighting: ${lightDesc}. ${TEXT_FREE_DIRECTIVE}`;
  const objectVsDish9x16 = `Vertical 9:16 split contrast thumbnail in ${styleDesc} style. Upper/Lower visual contrast for "${title}": raw opening state (${heroBeat.slice(0, 140)}) versus final resolution (${finaleBeat.slice(0, 140)}). Environment: ${envDesc}. Lighting: ${lightDesc}. ${TEXT_FREE_DIRECTIVE}`;

  // Concept 2: Extreme Macro Detail / Transformation Moment
  const extremeMacro16x9 = `Extreme macro 16:9 widescreen close-up frame in ${styleDesc} style capturing the tactile focal turning point of "${title}": ${heroBeat}. Shallow f/2.0 depth of field, rich atmospheric depth in ${envDesc}. Lighting: ${lightDesc}. ${TEXT_FREE_DIRECTIVE}`;
  const extremeMacro9x16 = `Vertical 9:16 extreme macro close-up thumbnail in ${styleDesc} style capturing the tactile turning point of "${title}": ${heroBeat}. Shallow f/2.0 depth of field in ${envDesc}. Lighting: ${lightDesc}. ${TEXT_FREE_DIRECTIVE}`;

  // Concept 3: Character Presentation
  const character16x9 = `High-impact 16:9 widescreen character presentation thumbnail for "${title}" in ${styleDesc} style. Subject: ${leadChar ? `${leadHandle} (${leadChar.description})` : "central narrative protagonist"} captured mid-story — ${heroBeat}. Environment: ${envDesc}. Lighting: ${lightDesc}. Clean composition with generous upper headroom. ${TEXT_FREE_DIRECTIVE}`;
  const character9x16 = `Vertical 9:16 character presentation thumbnail for "${title}" in ${styleDesc} style. Subject: ${leadChar ? `${leadHandle} (${leadChar.description})` : "central narrative protagonist"} framed vertically — ${heroBeat}. Environment: ${envDesc}. Lighting: ${lightDesc}. Generous top headroom for separate overlay typography. ${TEXT_FREE_DIRECTIVE}`;

  // Concept 4: Pure Subject / Finale Only Showcase (Zero distraction)
  const pureDish16x9 = `High-impact 16:9 widescreen hero centerpiece thumbnail for "${title}" in ${styleDesc} style. Focus strictly 100% on "${finaleBeat}" against a deep dark pitch-black moody backdrop with dramatic rim lighting and crisp texture separation — zero side panels, zero white walls. ${TEXT_FREE_DIRECTIVE}`;
  const pureDish9x16 = `Vertical 9:16 hero centerpiece thumbnail for "${title}" in ${styleDesc} style. Focus strictly 100% on "${finaleBeat}" framed tight vertically against a deep dark moody studio backdrop with crisp rim lighting — zero split grids, zero white walls. ${TEXT_FREE_DIRECTIVE}`;

  const selectedConcept: ThumbnailConceptId =
    project.launchOptions?.selectedConcept || "CHARACTER_PRESENTATION";

  const concepts: Record<ThumbnailConceptId, ThumbnailConceptPromptSet> = {
    OBJECT_VS_FINAL_DISH: {
      id: "OBJECT_VS_FINAL_DISH",
      label: "1. Object vs Final Outcome",
      summary: "50/50 split visual contrast between opening subject and final climax.",
      landscape16x9: objectVsDish16x9,
      portrait9x16: objectVsDish9x16,
    },
    EXTREME_MACRO_TRANSFORMATION: {
      id: "EXTREME_MACRO_TRANSFORMATION",
      label: "2. Extreme Macro Moment",
      summary: "Shallow-DOF tactile detail frame spotlighting peak transformation tension.",
      landscape16x9: extremeMacro16x9,
      portrait9x16: extremeMacro9x16,
    },
    CHARACTER_PRESENTATION: {
      id: "CHARACTER_PRESENTATION",
      label: "3. Character Presentation",
      summary: "Protagonist-centered framing with clean headroom for separate canvas title.",
      landscape16x9: character16x9,
      portrait9x16: character9x16,
    },
    PURE_DISH_HERO: {
      id: "PURE_DISH_HERO",
      label: "4. Pure Showcase Hero",
      summary: "100% centerpiece finale against moody dark backdrop — zero clutter.",
      landscape16x9: pureDish16x9,
      portrait9x16: pureDish9x16,
    },
  };

  const timestamps = scenes.length > 0
    ? (() => {
      let cumulative = 0;
      return scenes
        .map((s) => {
          const mins = Math.floor(cumulative / 60);
          const secs = String(cumulative % 60).padStart(2, "0");
          cumulative += s.estimatedDurationSeconds || resolved.profile.durationPolicy.defaultShotSeconds || 8;
          const snippet = (s.actionSummary || s.action || "").slice(0, 55).trim();
          return `${mins}:${secs} - ${s.heading} (${snippet}...)`;
        })
        .join("\n");
    })()
    : `0:00 - Opening Hook\n0:15 - Core Story Development\n0:45 - Climax & Resolution`;

  const workflowTag = resolved.module.displayName.replace(/[^a-zA-Z0-9]/g, "");
  const cleanTitleTag = title.replace(/[^a-zA-Z0-9]/g, "").slice(0, 24) || "Cinema";
  const hashtags = [`#${cleanTitleTag}`, `#${workflowTag}`, "#ShortFilm", "#AIStorytelling"];
  const audioMode = resolved.profile.audio.mode;
  const audioSummary =
    audioMode === "VOICEOVER"
      ? `Original Narration & Atmospheric Score (${resolved.profile.genre})`
      : audioMode === "HYBRID"
        ? `Character Dialogue, Narration & Ambient Score (${resolved.profile.genre})`
        : audioMode === "PURE_ASMR_FOLEY"
          ? `Pure Ambient Foley & Soundscapes (${resolved.profile.genre})`
          : `Native Character Dialogue & Cinematic Sound Design (${resolved.profile.genre})`;

  const neutralHookBundle = compileDualHookPrompts({
    heroObject: title,
    dishName: resolved.module.displayName,
    characterName: leadChar?.name || "Protagonist",
    characterDescription: leadChar?.description || resolved.profile.creativeConcept,
    locationDescription: envDesc,
    aspectRatio,
    visualStyle,
    sourceIdea: project.sourceIdea || title,
  });

  const titles = [
    `${title} | ${resolved.module.displayName}`,
    `${title} (${project.storyLanguage || "Original"} Film)`,
    `${title} — ${resolved.profile.genre}`,
  ];

  const safetyBlock = safetyEnabled ? `\n\n${safetyDisclaimer}` : "";
  const syntheticBlock = syntheticEnabled ? `\n\n🤖 ${syntheticReminderText}` : "";
  const creditsBlock = formatOptionalCreditsBlock(confirmedCredits);

  const description = `🎬 "${title}" — ${resolved.profile.creativeConcept}.${safetyBlock}\n\n📖 STORY PREMISES:\n${project.description || project.sourceIdea || title}\n\n🎧 AUDIO DESIGN (${audioMode}):\n${audioSummary}\n\n⏱️ CHAPTERS:\n${timestamps}${creditsBlock}${syntheticBlock}\n\n${hashtags.join(" ")}`;

  const activeThumb = selectThumbnailPromptForConcept(
    {
      concepts,
      thumbnailPrompts: {
        landscape16x9: character16x9,
        portrait9x16: character9x16,
        objectVsDish16x9,
        objectVsDish9x16,
      },
    },
    selectedConcept,
    aspectRatio === "PORTRAIT_9_16" ? "9:16" : "16:9",
  );

  const metadataValidation = validateLaunchMetadata({
    heroObject: title,
    dishName: "Original Film",
    titles,
    description,
    thumbnailPrompt: activeThumb,
  });

  return {
    projectTitle: title,
    visualStyle,
    aspectRatio,
    heroObject: title,
    dishName: resolved.module.displayName,
    selectedConcept,
    concepts,
    overlayPresentation: {
      defaultHeadline: title.toUpperCase().slice(0, 28),
      headlineSuggestions: [title.toUpperCase().slice(0, 28), resolved.profile.genre.toUpperCase()],
      defaultQuote: resolved.module.displayName,
    },
    thumbnailPrompts: {
      landscape16x9: character16x9,
      portrait9x16: character9x16,
      objectVsDish16x9,
      objectVsDish9x16,
      pureDishHero16x9: pureDish16x9,
      pureDishHero9x16: pureDish9x16,
      heroFoodCrack: extremeMacro9x16,
      heroFoodCrack16x9: extremeMacro16x9,
    },
    hookPrompts: neutralHookBundle,
    youtube: {
      titles,
      description,
      tags: `${title}, ${resolved.profile.genre}, ${resolved.module.displayName}, AI Film, Storyboard`,
      hashtags,
    },
    instagram: {
      caption: `🎬 ${title}\n\n${project.description || project.sourceIdea || resolved.profile.creativeConcept}${safetyBlock}\n\n🎧 ${audioSummary}\n\n${hashtags.join(" ")}`,
      hashtags: hashtags.join(" ").toLowerCase(),
      audioRecommendation: audioSummary,
      pinnedComment: `What part of "${title}" resonated most with you? Share your thoughts below!`,
    },
    confirmedCredits,
    safetyDisclaimerEnabled: safetyEnabled,
    safetyDisclaimer,
    syntheticDisclosure: {
      enabled: syntheticEnabled,
      reminderText: syntheticReminderText,
    },
    metadataValidation,
  };
}

/**
 * Builds the complete YouTube and Instagram launch package dynamically
 * derived from the project, WorkflowModule CreativeProfile, and storyboard scenes.
 */
export function generateSocialLaunchKit(project: ProjectContextInput): SocialLaunchKit {
  const resolved = resolveProjectCreativeProfile({
    id: project.id,
    title: project.title,
    description: project.description,
    sourceIdea: project.sourceIdea,
    visualStyle: project.visualStyle,
    aspectRatio: project.aspectRatio,
    genre: project.genre,
    dialogueMode: project.dialogueMode,
    workflowModule: project.workflowModule,
    creativeProfileJson: project.creativeProfileJson,
  });

  const hasShadowAlchemistAsset =
    project.productionAssets?.some((a) => /shadow\s*alchemist/i.test(`${a.name} ${a.description}`)) ?? false;

  if (resolved.module.id !== "inedible-kitchen" && !hasShadowAlchemistAsset) {
    return buildWorkflowIsolatedLaunchKit(project, resolved);
  }

  const { heroObject, dishName, cleanTitle, expectedQuantity } = extractSubjectAndDish(project);
  const visualStyle = project.visualStyle || "CULINARY_ASMR";
  const title = project.title || cleanTitle;
  const scenes = project.scenes || [];
  const combinedText = `${title} ${project.description || ""} ${project.sourceIdea || ""}`.toLowerCase();
  const isQuartzStoneIdiyappam =
    !/\b(conch|seashells?|barnacles?|driftwood|knitted|t-?shirts?|tiruppur|typewriters?)\b/i.test(
      `${heroObject} ${title}`,
    ) &&
    /\b(quartz|granite|mountain\s+quartz|quarry\s+stones?|granite\s+stones?|idiyappam|string\s*hoppers?)\b/i.test(
      `${heroObject} ${dishName} ${title} ${project.description || ""}`,
    );

  // Extract actual TransformationDesign vessel & final Scene 7/8 dish appearance if stored
  let designMainVessel = "";
  let designVisualAppearance = "";
  let designEquipmentKit: Record<string, string> | undefined;
  const tdAsset = project.productionAssets?.find((a) => a.assetType === "TRANSFORMATION_DESIGN");
  if (tdAsset?.description) {
    try {
      const parsedDesign = JSON.parse(tdAsset.description) as {
        dish?: { finalVisualAppearance?: string; equipmentKit?: Record<string, string> };
      };
      designEquipmentKit = parsedDesign.dish?.equipmentKit;
      designMainVessel = parsedDesign.dish?.equipmentKit?.mainCookingVessel?.trim() || "";
      designVisualAppearance = parsedDesign.dish?.finalVisualAppearance?.trim() || "";
    } catch { }
  }
  const finalSceneSnippet = scenes
    .slice(-2)
    .map((s) => s.actionSummary || s.action || "")
    .join(" ")
    .replace(/\[\d+:\d+(?:-\d+:\d+)?\]\s*/g, "")
    .replace(/\bBeat\s*\d+\s*:\s*/gi, "")
    .replace(/\*[^*]+\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
  const exactDishAnchor = [designVisualAppearance, finalSceneSnippet]
    .filter((v) => v && v.length > 10 && !/^none$/i.test(v))
    .join(" — ")
    .slice(0, 260);

  // Character Anchor
  const characters = project.productionAssets?.filter((a) => a.assetType === "CHARACTER") || [];
  const leadChar = characters[0];
  const rawHandle = leadChar ? `@${leadChar.name.replace(/\s+/g, "")}` : "@TheShadowAlchemist";
  const charHandle = /Shadow\s*Alchemist/i.test(rawHandle) ? "@TheShadowAlchemist" : rawHandle;

  const {
    confirmedCredits,
    safetyEnabled,
    safetyDisclaimer,
    syntheticEnabled,
    syntheticReminderText,
  } = resolveCreditsAndDisclosures(
    project,
    resolved.profile.launchRequirements.requiresSafetyDisclaimer ?? true,
    resolved.profile.launchRequirements.defaultDisclaimerText || DEFAULT_INEDIBLE_SAFETY_DISCLAIMER,
  );

  // --------------------------------------------------------------------------
  // 1. STORYBOARD-DRIVEN PROPS & STAGING
  // --------------------------------------------------------------------------
  const sceneMiddleText = scenes
    .slice(2, 6)
    .map((s) => s.actionSummary || s.action || "")
    .join(" ")
    .toLowerCase();
  const sceneEndText = scenes
    .slice(4)
    .map((s) => s.actionSummary || s.action || "")
    .join(" ")
    .toLowerCase();

  const qtyText = expectedQuantity && expectedQuantity !== "1" ? `${expectedQuantity} ` : "";

  // A. Left Hand / Raw Object Proof
  let rawObjectHalf = `a cleanly fractured, raw unworked chunk of ${qtyText ? `${qtyText}` : "the "}${heroObject}, held firmly with black-gloved hands at chest height exposing authentic raw internal materials, components, and textures`;

  if (/\b(billiard|snooker|pool\s*balls?)\b/i.test(heroObject)) {
    rawObjectHalf =
      "intact glossy crimson solid (#3, #7) and red-striped (#11) billiard balls with blue chalk cubes resting cleanly on bright white stone";
  } else if (/game\s*boy|gameboy/i.test(heroObject)) {
    rawObjectHalf =
      "the cleanly fractured, severed translucent purple Game Boy Color with the golden Pokémon 8-bit cartridge slot, raw emerald PCB circuit board backing, and dangling colorful ribbon cables";
  } else if (/bicycle/i.test(heroObject)) {
    rawObjectHalf =
      "the raw stripped chrome fork and spoked wheel rim of the dismantled vintage bicycle, leaning upright";
  } else if (isQuartzStoneIdiyappam) {
    rawObjectHalf =
      `a fractured, raw sparkling white mountain quartz crystal boulder (${expectedQuantity || "50kg"} quarry batch) and raw speckled grey granite rock with sharp crystalline facets, held with black-gloved hands at chest height`;
  } else if (/bulb|serial/i.test(heroObject)) {
    rawObjectHalf =
      `a wooden crate overflowing with ${expectedQuantity || "100"} vintage amber teardrop Edison light bulbs with brass screw bases and a tangled, glowing garland of multi-colored festival serial fairy lights held with black-gloved hands at chest height`;
  } else if (/soap/i.test(heroObject)) {
    rawObjectHalf =
      `a market bundle from the ${expectedQuantity || "60"}-bar Tamil soap batch wrapped in colorful retro paper wrappers, with two wrappers partially torn open to expose the raw ultramarine-blue laundry soap and glowing radiant ruby glycerine bar inside, crowned with delicate frothy white soap lather bubbles`;
  } else if (/nokia/i.test(heroObject)) {
    rawObjectHalf =
      `a rustic wicker crate overflowing with ${expectedQuantity || "15"} authentic vintage navy-blue and grey Nokia 3310 phones, held with black-gloved hands at chest height, exposing unlatched snap-on shells and green circuit boards`;
  } else if (/conch|seashell|barnacle/i.test(heroObject)) {
    rawObjectHalf =
      `three large prominent glossy striped pink-ivory conch shells alongside encrusted white & electric-turquoise barnacles and bleached driftwood displayed boldly right beside the platter`;
  } else if (/knitted|t-?shirt|tiruppur|garment/i.test(heroObject)) {
    rawObjectHalf =
      `a thick high-density rainbow folded stack of Tiruppur multicolor knitted T-shirt fabric swatches (crimson red, saffron yellow, emerald green, cobalt blue, royal violet) alongside vibrant dyed thread spools resting boldly right beside the platter`;
  } else if (/typewriter/i.test(heroObject)) {
    rawObjectHalf =
      "a partially dismantled vintage matte-black and brass mechanical typewriter held with black-gloved hands, top casing pried open with a brass jewelers driver to expose circular ivory-rimmed letter keys, interlocking steel typebars, and coiled ink-ribbon spools";
  } else if (/keyboard/i.test(heroObject)) {
    rawObjectHalf =
      "a fractured, severed rectangular chunk of the matte-black mechanical keyboard, tilted to expose the raw green PCB circuit board backing, severed copper traces, and dangling loose wires, with black keycaps facing front";
  }

  // B. Center Foreground: Active Cooking Vessel & Apparatus
  let centerForegroundDescription = designMainVessel && !/^none$/i.test(designMainVessel)
    ? `Colossal industrial ${designMainVessel} gleaming at the bottom-center studio workbench over glowing copper/thermal elements, actively finishing large batches of ${dishName}`
    : `A large round seasoned black carbon-steel culinary wok sits sizzling furiously at the bottom center over an active gas burner, packed edge-to-edge with searing ${heroObject} components and billowing plumes of culinary steam`;

  if (designMainVessel && !/^none$/i.test(designMainVessel)) {
    // Keep project-authentic industrial/artisanal mainCookingVessel when TransformationDesign exists
  } else if (/chocolate|cocoa|ganache|truffle|dessert|patisserie|kettle|bain-marie/i.test(combinedText) || /temper|ganache|chocolate/i.test(sceneMiddleText)) {
    centerForegroundDescription =
      "A gleaming heavy copper chocolate melting & ganache tempering kettle sits swirling with glossy dark cocoa waves over warm steam at the bottom center beside a brass culinary blowtorch and cold Carrara marble slab";
  } else if (isQuartzStoneIdiyappam || /\bidiyappam\b|steamer\b|bamboo steamer/i.test(combinedText) || /steamer\b|idiyappam press/i.test(sceneMiddleText)) {
    centerForegroundDescription =
      "A traditional high-pressure tiered polished brass idiyappam steamer pot sits whistling at the bottom center with billowing plumes of white culinary steam, resting over an active gas flame";
  } else if (/nokia|tawa\b|dosa tawa|kothu/i.test(combinedText) || /tawa\b|flat iron/i.test(sceneMiddleText)) {
    centerForegroundDescription =
      "A wide circular 3-foot seasoned black iron street dosa tawa sits sizzling furiously at the bottom center, packed edge-to-edge with searing copper ribbons, bubbling paneer cubes, and authentic plumes of white culinary steam curling upward over roaring flames";
  } else if (/kadai|cauldron|catering|bicycle/i.test(combinedText) || /kadai|deep-fry/i.test(sceneMiddleText)) {
    centerForegroundDescription =
      "A colossal 4-foot Indian wedding catering iron kadai (cauldron) sits boiling furiously at the bottom center with bubbling golden oil, with roaring amber flames licking the curved base and plumes of culinary steam";
  } else if (/bulb|samosa/i.test(combinedText)) {
    centerForegroundDescription =
      "A deep heavy-duty Indian halwai iron kadai sits boiling furiously at the bottom center with bubbling golden oil, fiery under-glow from the hearth burner, and rising plumes of aromatic steam";
  } else if (/handi|dum|biryani/i.test(combinedText) || /handi|dum/i.test(sceneMiddleText)) {
    centerForegroundDescription =
      "A heavy sealed brass handi pot sits at the bottom center over glowing charcoal embers with wisps of aromatic steam escaping the flour dough seal";
  }

  // C. Right Hand Tool
  let rightHandTool = "a wide angled stainless steel chef's slotted spatula";
  if (isQuartzStoneIdiyappam) {
    rightHandTool = "a pair of polished South Indian brass chopsticks";
  } else if (/\b(?:appam|conch|seashell|barnacle)\b/i.test(`${heroObject} ${dishName}`)) {
    rightHandTool = "a gleaming copper pouring ladle and surgical titanium catering tongs";
  } else if (/bicycle|cycle/i.test(combinedText) || /jhara|skimmer/i.test(combinedText) || /jhara|skimmer/i.test(sceneEndText)) {
    rightHandTool = "a colossal 3-foot Indian wedding catering iron perforated skimmer (jhara)";
  } else if (/chopsticks?/i.test(combinedText) || /chopsticks?/i.test(sceneEndText)) {
    rightHandTool = "a pair of polished South Indian brass chopsticks or serving spatula";
  } else if (/chocolate|cocoa|ganache|truffle|dessert|patisserie/i.test(combinedText)) {
    rightHandTool = "an angled steel pastry offset spatula and brass tempering ladle";
  } else if (/thali|platter|bulb|samosa/i.test(combinedText) || /thali|platter/i.test(sceneEndText)) {
    rightHandTool = "a traditional Indian embossed brass serving thali platter";
  }

  // D. Cooked Food Pile on Tool
  let cookedSpatulaPile = `a tall sticky mound of glossy seared ${heroObject} ${dishName} components dripping with long stretching strands of thick, bubbling golden-amber glaze cascading downward`;

  if (/lava\s*spheres?|entremet/i.test(dishName) || /\b(billiard|snooker)\b/i.test(heroObject)) {
    cookedSpatulaPile =
      "three stacked glossy ruby mirror-glaze red-velvet entremet spheres on a gleaming white porcelain cake stand, the top crimson sphere cleanly sliced open to release molten snowy-white mascarpone-raspberry lava cream cascading over vivid red velvet sponge";
  } else if (/crepe\s*torte|mille[\s-]*crepe/i.test(dishName) || /knitted|t-?shirt|tiruppur/i.test(heroObject)) {
    cookedSpatulaPile =
      `a colossal towering whole banquet Rainbow 20-Layer Mille-Crepe Torte with a sharp cut cross-section slice revealing ultra-dense alternating crimson, saffron yellow, emerald green, cobalt blue, and purple crepe layers with glossy ivory mascarpone cream stripes, crowned with an airy golden crispy spun-caramel yarn nest, two gold-dusted macarons, and mirror-gloss ruby berry coulis cascading down the edge`;
  } else if (/typewriter/i.test(heroObject) || /chocolate\s+machine\s+dessert|chocolate\s+dessert|ganache|truffle/i.test(dishName)) {
    cookedSpatulaPile =
      `an intricate sculpted chocolate-machine centerpiece sculpted from ${heroObject} components: mirror-gloss dark-chocolate keycap truffles, rolled espresso cocoa wafer spools, and torch-caramelized brittle nibs lifted mid-slice, dripping with a rich cascade of velvety dark chocolate ganache glaze`;
  } else if (isQuartzStoneIdiyappam) {
    cookedSpatulaPile =
      "a tall, towering clump of continuous translucent optical-quartz silica glass noodle threads intertwined with sparkling raw geometric quartz crystal shards, lifted high upward with brass chopsticks directly from the steaming tier below, dripping with long stretching strands of glistening pearly silica glaze cascading downward";
  } else if (/\b(?:appam|conch|seashell|barnacle)\b/i.test(`${heroObject} ${dishName}`)) {
    cookedSpatulaPile =
      `an abundant banquet mountain of glowing pearl-ivory crispy coconut-lace appam bowls stacked together, drenched in luminous crimson-gold saffron & emerald curry-leaf coconut reduction with crunchy smoked turquoise sea-salt brittle shards and caramelized amber crisp curls`;
  } else if (/samosa/i.test(dishName) || /bulb/i.test(heroObject)) {
    cookedSpatulaPile =
      "a traditional Indian embossed brass serving thali holding three blistering-hot, golden-crispy triangular samosas; one samosa is cracked in half revealing a steaming, glowing interior packed with tangled incandescent tungsten coils and jewel-like red, green, and yellow serial bulbs, accompanied by brass katoris of glowing mint and tamarind chutneys";
  } else if (/bicycle/i.test(heroObject)) {
    cookedSpatulaPile =
      "a monumental, sizzling mound of golden-crispy deep-fried bicycle chain tempura noodles and seared black rubber tire calamari rings, dripping with long stretching strands of thick, bubbling golden-amber glaze cascading downward, held on a colossal Indian wedding catering iron perforated skimmer (jhara)";
  } else if (/game\s*boy|gameboy/i.test(heroObject)) {
    cookedSpatulaPile =
      "a tall sticky mound of golden tempura-battered emerald circuit board chips, golden Pokémon cartridge wafers, and glossy magenta A/B buttons, dripping with long stretching strands of thick, bubbling golden-amber tempura glaze cascading downward";
  } else if (/soap/i.test(heroObject)) {
    cookedSpatulaPile =
      "a towering, sticky, glistening mound of minced soap kothu parotta (translucent ivory soap ribbon curls, seared ultramarine blue laundry cubes, glowing ruby glycerine gems, and bright emerald rings), dripping with long stretching strands of thick, bubbling golden-amber glycerin salna glaze cascading downward";
  } else if (/nokia/i.test(heroObject)) {
    cookedSpatulaPile =
      "a traditional Indian brass thali lined with fresh green banana leaf, loaded with golden copper ribbon noodles, translucent cyan keypad paneer cubes, and dusted with emerald-green mixie PCB spice powder, with a fork dipping into glowing luminous neon-cyan LCD chutney with stretching caramelized strands";
  } else if (/keyboard/i.test(heroObject)) {
    cookedSpatulaPile =
      "a tall sticky mound of glossy stir-fried matte-black keycaps and crimson-red Cherry MX switches (including a prominent crimson-red ESC keycap), dripping with long stretching strands of thick, bubbling golden-amber glaze cascading downward";
  }

  // E. High-Contrast Obsidian Studio Lighting (Main Dish Dominance, Zero White Washout)
  let thumbnailLighting =
    "Moody deep dark charcoal obsidian luxury studio background (#111111) with focused 5600K softbox key spotlight and warm specular rim lighting locked tightly onto the vibrant saturated MAIN DISH — strictly zero bright white walls, zero washed-out white background glare, zero clutter.";

  if (isQuartzStoneIdiyappam) {
    thumbnailLighting =
      "Bright sunlit airy alchemist kitchen background bathed in crisp 5600K high-visibility daylight illuminating the sparkling crystalline quartz facets, translucent glass noodle clarity, and raw quarry mineral textures, zero dark gloomy shadows, completely clean, zero clutter. Bright commercial daylight fill on the glistening silica threads and pearly glaze drip.";
  } else if (/kadai|cauldron|bicycle/i.test(combinedText)) {
    thumbnailLighting =
      "Brightly lit airy open catering workshop background under crisp 5600K natural daylight paired with subtle orange stove burner warmth, zero murky shadows, zero heavy dark vignette, completely clean background, zero clutter. Crisp high-visibility commercial daylight lighting on the dripping glaze and metallic textures.";
  } else if (/bulb|samosa/i.test(combinedText)) {
    thumbnailLighting =
      "Bright sunlit open street halwai kitchen background under crisp 5600K daylight illumination paired with glowing filament warmth and vibrant fairy light reflections, zero dark gloomy shadows, completely clean background, zero clutter. Crisp bright daylight food cinema illumination on the blistered pastry crust and jewel-like serial bulbs.";
  } else if (/soap/i.test(combinedText)) {
    thumbnailLighting =
      "Brightly lit airy commercial kitchen studio background under crisp 5600K high-visibility daylight illuminating the glistening textures and jewel-toned soap clarity, zero muddy shadows, completely clean, zero clutter. Bright natural daylight studio illumination on the dripping glaze and textures.";
  } else if (/nokia|tawa/i.test(combinedText)) {
    thumbnailLighting =
      "Bright sunlit airy street kitchen studio background under crisp 5600K daylight illumination highlighting the sizzling copper noodles and glowing cyan keypad cubes, zero dark murky corners, completely clean, zero clutter. Crisp high-visibility studio lighting on the dripping glaze and metal surfaces.";
  }

  const isTraditionalVillageThali =
    /nokia|parotta|kothu|biryani|dosa\b|thali|banana leaf/i.test(combinedText) ||
    /banana leaf|thali/i.test(sceneEndText);

  const isPaleOrTranslucentFood =
    !isTraditionalVillageThali && isQuartzStoneIdiyappam;

  let servingPlatterDescription =
    "A wide, heavy matte-black obsidian ceramic platter with brushed-gold rim (deep dark contrast so the vibrant Main Dish pops forward without white plate glare)";
  if (isTraditionalVillageThali) {
    servingPlatterDescription =
      "A traditional Indian embossed brass serving thali platter lined with a vibrant fresh green banana leaf";
  } else if (isPaleOrTranslucentFood) {
    servingPlatterDescription =
      "A wide circular sleek matte-black ceramic serving platter (providing rich, striking visual contrast against the pale translucent food)";
  }

  const negativeConstraintsText = /soap/i.test(combinedText)
    ? "Strictly NO colored gelatin cubes, NO colorful jelly cubes, NO artificial candy blocks, NO floating whisks or spoons stuck inside food, NO raw gears jammed inside food, NO username on image, NO teeth marks, NO meat, NO real grocery food, NO eating."
    : "Strictly NO colored gelatin cubes, NO colorful jelly cubes, NO translucent soap bars, NO artificial candy blocks, NO floating whisks or spoons stuck inside food, NO raw intact gears or watches jammed inside food, NO username on image, NO teeth marks, NO meat, NO real grocery food, NO eating.";

  // --------------------------------------------------------------------------
  // 2. THREE DISTINCT TEXT-FREE THUMBNAIL CONCEPTS (MAIN DISH FIRST, ZERO GRIDS)
  // --------------------------------------------------------------------------
  const storyboardPlatingAnchor = exactDishAnchor
    ? ` Exact Finished Dish Match from Final Scenes: ${exactDishAnchor}.`
    : "";

  // Concept 1: High-CTR Mobile-First Dish Hero + Intact Raw Object Transformation Story (Ep 11 Proven Winner, Zero Split Grid)
  const objectVsDishScene = `ONE single seamless, continuous 8K hero food photograph designed for instant 0.3-second mobile Shorts comprehension — strictly NO split-screen dividers, NO multi-panel collage, NO 2x2 grid borders, NO white background wall, NO floating whisks or spoons sticking out of the dish.
Upper Hero Centerpiece (70% Frame Focus — Ultra-Bright & Mouth-Watering): ${servingPlatterDescription} presenting the EXACT finished gourmet dish of ${dishName} sliced open cleanly to showcase vibrant appetizing interior layers, silky glaze shine, and rich textures (${cookedSpatulaPile}).${storyboardPlatingAnchor} Illuminated cleanly by a bright 5600K beauty key light so the food pops off the dark studio background with maximum appetizing saturation (never muddy brown-on-black).
Lower Foreground Origin Anchor (25% Bottom-Left Focus): Crisp, unmistakably recognizable intact raw ${heroObject} (${rawObjectHalf}) resting cleanly on the foreground workbench with vivid original colors, clearly visually transformed upward toward the finished plated dish via a natural luminous sightline (and zero raw hardware stuck inside the food itself).`;

  const objectVsDish16x9 = `High-CTR 16:9 YouTube single-frame culinary transformation thumbnail, razor-sharp 8K macro food photography focusing 70% on the bright appetizing Main Dish slice and 25% on unmistakable intact raw ${heroObject} in the lower foreground.
${objectVsDishScene}
Lighting & Environment: ${thumbnailLighting}
Strict Constraints: Strictly ONE unified photograph (never split panels or grid collages). Showcase the EXACT appetizing final dish (${dishName}) alongside unmistakably clear raw ${heroObject}. ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  const objectVsDish9x16 = `Vertical 9:16 high-CTR YouTube Shorts hero culinary thumbnail, razor-sharp 8K macro food photography with bright appetizing ${dishName} filling the upper 70% hero zone and crisp intact raw ${heroObject} anchored cleanly in the lower foreground.
${objectVsDishScene}
Lighting & Environment: ${thumbnailLighting}
Strict Constraints: Strictly ONE unified photograph (never split top/bottom boxes or grid collages), clean upper headroom for separate title overlay. ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  // Concept 2: Extreme Macro Transformation (Dish-Authentic Macro Action — ZERO Random Two-Hand Pulling)
  const isLayeredSliceOrTorte = /\b(torte|crepe|cake|lasagna|croissant|mille[\s-]*feuille|waffle|kunafa|tart|chocolate|ganache|truffle|dessert)\b/i.test(
    `${dishName} ${combinedText}`,
  );
  let heroCrackDescription = isLayeredSliceOrTorte
    ? `Extreme 85mm macro hero shot filling 80% of the frame directly on the EXACT finished colossal ${dishName} banquet centerpiece seated on ${servingPlatterDescription} against a deep dark charcoal obsidian studio backdrop (zero bright white wall). A gleaming surgical Damascus pastry blade cleanly slices and lifts a crisp layered cross-section slice forward into razor-sharp focus, exposing vivid high-density stacked interior layers while luminous mirror-gloss glaze drips smoothly down.${storyboardPlatingAnchor}

Prominent side/foreground proof (on the dark counter right beside the platter): ${rawObjectHalf}. Clean single-blade culinary slicing focus.`
    : `Extreme 85mm macro hero shot filling 80% of the frame directly on the EXACT finished banquet feast of ${dishName} (${cookedSpatulaPile}) seated on ${servingPlatterDescription} against a deep dark charcoal obsidian studio backdrop (zero white wall). One black-gloved hand uses ${rightHandTool} to pour a slow-motion cascading ribbon of luminous steaming sauce/glaze straight over the finished crispy plated dish.${storyboardPlatingAnchor}

Prominent side/foreground proof (clearly visible beside the platter on the dark slate counter): ${rawObjectHalf} in crisp specular focus.`;

  if (/bulb|samosa/i.test(combinedText)) {
    heroCrackDescription = `Two black-gloved hands holding a blistered golden-crispy triangular Indian street samosa (from the ${expectedQuantity || "100"}-bulb batch), cracked open horizontally right in front of the lens in an extreme macro close-up. Inside the steaming, hot interior, incandescent glowing golden tungsten filament coils are stretching and connecting between the two halves like molten cheese, accompanied by glowing jewel-like red, green, and yellow festive serial bulbs embedded in the spicy filling. Delicate curlicues of white aromatic culinary steam rise between the cracked halves.

Directly below the hands in the bottom foreground: ${servingPlatterDescription} rests at the center of the bright natural oak wooden table, piled generously high with golden-crispy triangular samosas bursting with incandescent filament light, flanked on the sunlit wooden counter by raw, unlit vintage amber Edison light bulbs with brass screw bases and a tangled garland of festival fairy lights.

In the soft-focus bright daylight background: ${charHandle} (piercing hazel eyes, black tactical mask with gold cheekline vents, brass tinker goggles on forehead, leather apron) leans forward, intently inspecting the glowing food crack.`;
  } else if (/nokia/i.test(combinedText)) {
    heroCrackDescription = `Two black-gloved hands pulling apart a scorching, golden-seared cluster of copper ribbon noodles (${dishName}) right in front of the lens in an extreme macro close-up. Between the pulled halves, bubbling translucent neon-cyan LCD chutney stretches in long glistening caramelized strands, revealing diced cyan keypad paneer cubes and green mixie PCB spice flecks inside the hot steaming core. Delicate wisps of aromatic steam rise between the halves.

Directly below the hands in the bottom foreground: ${servingPlatterDescription} rests at the center of the bright natural oak wooden table, piled generously high with a massive feast mound of golden copper ribbon noodles, translucent cyan keypad paneer cubes, and emerald-green mixie PCB spice powder, flanked on the sunlit wooden counter by ${expectedQuantity || "15"} raw, unworked authentic vintage Nokia 3310 phones exposing their durable blue shells and circuit boards.

In the soft-focus bright daylight background: ${charHandle} (piercing hazel eyes, matte-black tactical half-mask with gold cheekline vents, brass tinker goggles on crown, leather apron) leans forward, watching intently.`;
  } else if (isQuartzStoneIdiyappam) {
    heroCrackDescription = `Two black-gloved hands pulling apart a steaming, delicate nest of translucent optical-quartz silica glass noodle threads (idiyappam) right in front of the lens in an extreme macro close-up. Between the pulled halves, viscous pearly silica coconut glaze stretches in long glistening strands, revealing genuine sharp sparkling raw geometric white quartz crystal points, crystalline mineral shards, and speckled quarry granite rock fragments embedded directly inside the steaming noodle core (proving the noodles were cooked directly from ${expectedQuantity || "50kg"} quarry stones). Delicate plumes of white culinary steam billow upward.

Directly below the hands in the bottom foreground: ${servingPlatterDescription} rests at the center of the bright natural oak wooden table, piled generously high with a massive feast mound of steaming, glistening cooked translucent optical-quartz noodles intertwined with sharp sparkling quartz crystal points and speckled granite flecks, flanked on the sunlit wooden counter by a raw, jagged sparkling white mountain quartz crystal boulder and raw quarry granite rock with sharp crystalline facets.

In the soft-focus bright daylight background: ${charHandle} (piercing hazel eyes, matte-black tactical half-mask with gold cheekline vents, brass tinker goggles on crown, leather apron) leans forward, watching intently.`;
  } else if (/keyboard/i.test(combinedText)) {
    heroCrackDescription = `Two black-gloved hands cracking open a sizzling, golden-brown seared mechanical keyboard ${dishName} patty right in front of the lens in an extreme macro close-up. Inside the steaming, hot interior, molten amber resin flux glaze stretches between the severed halves, revealing glowing copper circuit board traces, miniature resistors, and crimson-red Cherry MX switches connected by stretching molten strings. Delicate wisps of aromatic culinary steam rise between the halves.

Directly below the hands in the bottom foreground: ${servingPlatterDescription} rests at the center of the bright natural oak wooden counter, piled generously high with a massive feast mound of glossy stir-fried matte-black keycaps and crimson-red switches dripping with bubbling amber glaze, flanked on the counter by a raw fractured rectangular chunk of the mechanical keyboard exposing green PCB traces and loose wires.

In the soft-focus bright daylight background: ${charHandle} (piercing hazel eyes, matte-black tactical half-mask with gold cheekline vents, brass tinker goggles on crown, leather apron) leans forward with focused gaze.`;
  }

  const isLegacyDaylightThumb =
    isQuartzStoneIdiyappam ||
    /\b(bulb|samosa|nokia|keyboard|game\s*boy|bicycle|soap)\b/i.test(combinedText);
  const macroThumbLighting = isLegacyDaylightThumb
    ? "Bright 5600K high-visibility daylight food cinema key lighting with clean softbox fill across the steaming crack, glistening glaze stretch, and vivid internal elements. Bright open airy workshop background with crystal-clear object visibility, zero dark muddy shadows."
    : thumbnailLighting;

  const thumbnailHeroFoodCrack = `A dramatic extreme macro 9:16 vertical food transformation thumbnail focusing 80% on the Main Dish, shallow f/2.4 crisp depth of field.

Character Asset Reference: ${charHandle} ([${charHandle}])

Subject & Hero Action:
${heroCrackDescription}

Lighting & Atmosphere: ${macroThumbLighting}

Strict Constraints: Razor-sharp macro focus on the finished Main Dish (${dishName}). Character & raw objects are strictly secondary background contrast. Zero grid panels, zero white walls. ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  const thumbnailHeroFoodCrack16x9 = `A dramatic extreme macro 16:9 widescreen food transformation thumbnail focusing 80% on the Main Dish, wide composition, shallow f/2.4 crisp depth of field.

Character Asset Reference: ${charHandle} ([${charHandle}])

Subject & Hero Action:
${heroCrackDescription}

Lighting & Atmosphere: ${macroThumbLighting}

Strict Constraints: Razor-sharp macro focus on the finished Main Dish (${dishName}). Character & raw objects are strictly secondary background contrast. Zero grid panels, zero white walls. ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  // Concept 3: Character Presentation (Main Dish Dominating 70% Foreground, Chef & Raw Material Secondary)
  const thumbnailLandscape16x9 = `A high-contrast 16:9 YouTube food hero thumbnail where the giant plated Main Dish dominates 70% of the foreground while ${charHandle} frames cleanly behind as secondary storytelling context, straight eye-level perspective with clean top headroom.

Character Asset Reference: ${charHandle} ([${charHandle}])
Primary Hero Focus (70% Foreground): ${rightHandTool} and ${servingPlatterDescription} thrust forward close to the camera lens, overflowing with ${cookedSpatulaPile} and rising aromatic steam, paired at bottom-center with ${centerForegroundDescription}.
Secondary Framing (${charHandle} & Raw Proof): ${charHandle} (handsome athletic artisan alchemist chef, piercing hazel eyes, vintage brass tinker goggles on forehead, sleek matte-black tactical half-mask with gold vents, dark rolled-sleeve shirt, leather apron, black grip gloves) leans behind the colossal main dish holding compact secondary raw proof of ${rawObjectHalf} to one side.

Lighting & Environment: ${thumbnailLighting}

Strict Constraints: Main Dish (${dishName}) is the unmistakable giant focal hero; chef & raw pieces stay secondary. Zero white washout. ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  const thumbnailPortrait9x16 = `A vertical 9:16 YouTube Shorts and Reels food hero thumbnail where the giant plated Main Dish dominates 70% of the frame while ${charHandle} frames cleanly behind in dark studio rim light, straight eye-level perspective with clean headroom above goggles.

Character Asset Reference: ${charHandle} ([${charHandle}])
Primary Hero Focus (70% Foreground): Thrust forward close to the bottom-center lens on ${servingPlatterDescription} and ${rightHandTool}: overflowing ${cookedSpatulaPile} with crisp saturated layers and rising culinary steam, resting above ${centerForegroundDescription}.
Secondary Framing (${charHandle} & Raw Proof): ${charHandle} (intense hazel eyes, dark wavy hair, brass tinker goggles, sleek matte-black ergonomic tactical half-mask with vertical gold cheekline vents, leather apron, black grip gloves) stands behind the steaming masterpiece holding compact raw proof of ${rawObjectHalf} slightly off to the side.

Lighting & Atmosphere: ${thumbnailLighting}

Strict Constraints: Main Dish (${dishName}) commands maximum attention; chef & raw material remain secondary. Zero white wall washout. ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  // Concept 4: Pure Finished Dish Only Hero (100% Main Dish, Pitch-Black Studio, Steam & Glaze Splash, Zero Chef)
  const isDessertOrSweetDish = /\b(torte|crepe|cake|kunafa|waffle|chocolate|ganache|truffle|dessert|caramel|macaron|halwa)\b/i.test(
    `${dishName} ${combinedText}`,
  );
  const pureDishSplashGarnish = isDessertOrSweetDish
    ? "suspended glossy berry & warm caramel glaze splash droplets freezing mid-air, wispy delicate rising steam, mirror-bright specular glaze drips cascading cleanly down the dark wet slate surface"
    : "suspended golden spiced oil and crimson saffron glaze splash droplets flying mid-air, lush wispy white steam rising into darkness, vibrant blistered herb/chili micro-accents and crisp golden lace/crust gleams dripping over wet dark basalt slate";

  const pureDishHero16x9 = `Award-winning 16:9 luxury macro commercial culinary photography showcasing ONLY 100% the finished ${dishName} crafted from ${heroObject} — strictly ZERO chef, ZERO human hands, ZERO background kitchen clutter, ZERO white walls, ZERO split grids.
Centerpiece Hero (100% Frame Focus): Colossal steaming sculpted masterpiece of finished ${dishName} (${cookedSpatulaPile})${storyboardPlatingAnchor} perched boldly on a dark wet obsidian/basalt surface against a deep pitch-black shadow studio background (#050505).
Dynamic Sensory Action: ${pureDishSplashGarnish}, razor-sharp 85mm f/2.0 shallow depth of field, warm amber rim backlight catching glistening wet glaze drips and vivid jewel-saturated textures.
Strict Constraints: Strictly finished dish masterpiece ONLY (zero people, zero white dinner plate, zero raw workbench tools). ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  const pureDishHero9x16 = `Vertical 9:16 ultra-viral luxury macro food commercial portrait showcasing ONLY 100% the finished ${dishName} crafted from ${heroObject} — strictly ZERO chef, ZERO human hands, ZERO background kitchen clutter, ZERO white walls, ZERO split grids.
Centerpiece Hero (100% Frame Focus): Towering steaming sculpted masterpiece of finished ${dishName} (${cookedSpatulaPile})${storyboardPlatingAnchor} rising heroically from a wet dark basalt rock surface against a pure pitch-black studio background (#050505) with clean upper dark headroom for separate title typography.
Dynamic Sensory Action: ${pureDishSplashGarnish}, razor-sharp 85mm f/2.0 shallow depth of field, crisp golden specular highlights on every dripping glaze edge and vibrant color layer.
Strict Constraints: Strictly finished dish masterpiece ONLY (zero people, zero white plate, zero kitchen clutter). ${TEXT_FREE_DIRECTIVE} ${negativeConstraintsText}`;

  const selectedConcept: ThumbnailConceptId =
    project.launchOptions?.selectedConcept || "OBJECT_VS_FINAL_DISH";

  const concepts: Record<ThumbnailConceptId, ThumbnailConceptPromptSet> = {
    OBJECT_VS_FINAL_DISH: {
      id: "OBJECT_VS_FINAL_DISH",
      label: "1. Main Dish Hero + Raw Proof",
      summary: "Seamless single-frame showcase — Main Dish fills 75–80% in dark obsidian studio with raw proof beside it (no grid).",
      landscape16x9: objectVsDish16x9,
      portrait9x16: objectVsDish9x16,
    },
    EXTREME_MACRO_TRANSFORMATION: {
      id: "EXTREME_MACRO_TRANSFORMATION",
      label: "2. Extreme Macro Dish Showcase",
      summary: "85mm macro slice, lift, or glaze pour centered 80% on the finished Main Dish over dark obsidian.",
      landscape16x9: thumbnailHeroFoodCrack16x9,
      portrait9x16: thumbnailHeroFoodCrack,
    },
    CHARACTER_PRESENTATION: {
      id: "CHARACTER_PRESENTATION",
      label: "3. Chef + Giant Mass-Cooking Dish",
      summary: "Giant banquet Main Dish dominates foreground (70%) with masked chef & raw proof framing behind.",
      landscape16x9: thumbnailLandscape16x9,
      portrait9x16: thumbnailPortrait9x16,
    },
    PURE_DISH_HERO: {
      id: "PURE_DISH_HERO",
      label: "4. Pure Finished Dish (Dark Macro)",
      summary: "100% finished dish on pitch-black backdrop with steam & flying glaze droplets — no chef, no clutter.",
      landscape16x9: pureDishHero16x9,
      portrait9x16: pureDishHero9x16,
    },
  };

  // --------------------------------------------------------------------------
  // 3. DYNAMIC HIGH-CTR YOUTUBE TITLES
  // --------------------------------------------------------------------------
  const titleQtyPrefix =
    expectedQuantity && expectedQuantity !== "1" && !heroObject.startsWith(expectedQuantity) && !/\b\d+/.test(heroObject)
      ? `${expectedQuantity} `
      : "";

  const youtubeTitles: string[] = [
    `I Cooked ${titleQtyPrefix}${heroObject} into ${dishName}! (Oddly Satisfying ASMR)`,
    `Cooking ${titleQtyPrefix}${heroObject}... And It Sizzles! 🔥 #shorts #asmr`,
    `The Secret Recipe for ${titleQtyPrefix}${heroObject} ${dishName} | ASMR Inedible Cooking`,
    `The ${titleQtyPrefix}${heroObject} ${dishName} Feast | ASMR Inedible Cooking`,
    `Turning ${titleQtyPrefix}${heroObject} into a 5-Star Feast (Extreme ASMR)`,
  ];

  if (isQuartzStoneIdiyappam) {
    youtubeTitles[0] = `I Cooked ${expectedQuantity || "50kg"} Mountain Quartz & Granite Stones into Idiyappam! 🪨🍜 (Oddly Satisfying ASMR)`;
    youtubeTitles[1] = `Cooking Raw Quartz Stones into Steamed String Hoppers! 💎🔥 #shorts #asmr`;
    youtubeTitles[2] = `The Mountain Quartz & Granite Idiyappam Feast | ASMR Inedible Cooking`;
  } else if (/bulb|samosa/i.test(combinedText)) {
    const bulbQty = expectedQuantity || "100";
    youtubeTitles[0] = `I Cooked ${bulbQty} Vintage Light Bulbs into Samosas! 💡🥟 (Oddly Satisfying ASMR)`;
    youtubeTitles[1] = `Cooking ${bulbQty} Vintage Light Bulbs into Indian Street Samosas! 💡🔥 #shorts #asmr`;
    youtubeTitles[2] = `The ${bulbQty} Vintage Light Bulb Samosa Feast | ASMR Inedible Cooking`;
  } else if (/bicycle/i.test(combinedText)) {
    youtubeTitles[0] = `I Cooked a Vintage Bicycle in a Giant Indian Catering Cauldron! (Oddly Satisfying ASMR)`;
    youtubeTitles[1] = `Cooking a Full Bicycle in a 4-Foot Wedding Feast Kadai! 🚲🔥 #ASMR`;
    youtubeTitles[2] = `The Secret Recipe for Vintage Bicycle Stir-Fry & Tempura | ASMR Inedible Cooking`;
  } else if (/game\s*boy|gameboy/i.test(combinedText)) {
    youtubeTitles[0] = `I Cooked a Vintage Game Boy into a 5-Star Tempura! (Oddly Satisfying ASMR)`;
    youtubeTitles[1] = `Cooking a Vintage Game Boy Color... And It Sizzles! 🎮🍤 #ASMR`;
    youtubeTitles[2] = `The Secret Recipe for Game Boy Tempura | ASMR Inedible Cooking`;
  } else if (/soap|kothu/i.test(combinedText)) {
    const soapQty = expectedQuantity || "60";
    youtubeTitles[0] = `I Cooked ${soapQty} Tamil Market Soaps into Street Food! (Oddly Satisfying ASMR)`;
    youtubeTitles[1] = `Cooking ${soapQty} Commercial Laundry & Bath Soaps on a Street Tawa! 🧼🔥 #ASMR #InedibleCooking`;
    youtubeTitles[2] = `The Madurai Soap Kothu Parotta Street Food Feast | ASMR Inedible Cooking`;
  } else if (/nokia/i.test(combinedText)) {
    const nokiaQty = expectedQuantity || "15";
    youtubeTitles[0] = `I Cooked ${nokiaQty} Vintage Nokia Phones on a Street Dosa Tawa! (Village Cooking ASMR)`;
    youtubeTitles[1] = `Cooking ${nokiaQty} Indestructible Nokia Phones in Bulk! 📱🔥 #ASMR #VillageCooking`;
    youtubeTitles[2] = `The Indestructible Vintage Nokia Village Feast | ASMR Inedible Cooking`;
  }

  // --------------------------------------------------------------------------
  // 4. STORYBOARD-DRIVEN TIMESTAMPS & INGREDIENTS
  // --------------------------------------------------------------------------
  let timestampsSection = "";
  if (scenes.length > 0) {
    let cumulative = 0;
    const lines = scenes.map((s) => {
      const mins = Math.floor(cumulative / 60);
      const secs = (cumulative % 60).toString().padStart(2, "0");
      cumulative += s.estimatedDurationSeconds || 8;
      const cleanH = s.heading
        .replace(/^(INT\.|EXT\.)\s*/i, "")
        .replace(/-\s*(DAY|NIGHT|EVENING|HOOK)\s*$/i, "")
        .trim();
      const snippet = (s.actionSummary || s.action || "")
        .slice(0, 50)
        .replace(/\s+/g, " ")
        .trim();
      return `${mins}:${secs} - ${cleanH} (${snippet}...)`;
    });
    timestampsSection = `⏱️ TIMESTAMPS:\n${lines.join("\n")}`;
  } else {
    timestampsSection = `⏱️ TIMESTAMPS:
0:00 - Sourcing the Raw ${heroObject} (Hook)
0:08 - Precision Component Disassembly & Sledgehammer Fracture
0:16 - Ingredient Prep & Texture Grinding
0:24 - Seasoning, Scalding & Dough Forming
0:32 - Primary Shaping & Transformation
0:40 - High-Heat Sizzle & Cooking
0:48 - Grand Masterpiece Plating
0:54 - Hero Acoustic Crunch & Final Reveal`;
  }

  const unitQtyDisplay =
    expectedQuantity && expectedQuantity !== "1"
      ? /\d+(kg|g)$/i.test(expectedQuantity)
        ? expectedQuantity
        : `${expectedQuantity}x`
      : "1x";

  let ingredientsSection = `🍳 INGREDIENTS ON THE MENU:
- ${unitQtyDisplay} ${heroObject} (Sourced & Harvested from Authentic Habitat)
- Precision Artisan Component Disassembly & Fracture
- Specialized Processing & Extrusion Tools
- Signature Alchemist Glaze Drizzle & Bubbling Sizzle
- Masterpiece Plating (${dishName}) with Pure Acoustic Foley Sound Design`;

  if (isQuartzStoneIdiyappam) {
    ingredientsSection = `🍜 INGREDIENTS ON THE MENU:
- ${expectedQuantity || "50kg"} Raw Mountain White Quartz Crystal Boulders & High-Grade Quarry Granite Rocks
- 1x 16lb Steel Sledgehammer & Hardened Anvil Counter (Spark-Explosion Fracture)
- 1x Colossal Twin-Wheel Granite Edge-Runner Mill (Pulverizing Quartz into Pure Crystalline Silica Mineral Flour)
- Scalding 100°C Mineral Spring Water from Copper Kettle (Elastic Crystalline Paste)
- 1x Floor-Mounted Solid Cast-Brass Extruder Press with 6-Spoke Flywheel (Continuous Glowing Translucent Optical-Quartz Silica Glass Noodle Threads)
- 1x High-Pressure Tiered Brass Idiyappam Steamer (Whistling Pressurized Steam)
- Plating on Fresh Green Banana Leaf with Pearly Silica Glaze & Amber Gemstone Kurma (Faceted Ruby, Emerald & Amethyst Cubes)`;
  } else if (/bulb|samosa/i.test(combinedText)) {
    ingredientsSection = `🥟 INGREDIENTS ON THE MENU:
- ${expectedQuantity || "100"}x Vintage Teardrop Edison Light Bulbs (Brass E27 Screw Bases & Spiraling Tungsten Filaments)
- 1x 10-Meter String of Multi-Colored Festival Serial Lights (Ruby Red, Emerald Green & Amber Rice Bulbs)
- Smashed Amber Edison Glass Shards & Tangled Tungsten Coils (Spiced Masala Aloo Filling)
- Snipped Green Copper Wires & Miniature Brass Contact Pins (Kasuri Methi & Whole Cumin Tadka)
- Semi-Translucent Amber Mica Dough Sheets (Hand-Crimped Triangular Samosa Cones)
- 300°C Golden Transformer Mineral Oil (Deep-Fried in a Massive 3-Foot Cast-Iron Kadai)
- Glowing Emerald Mint Chutney & Ruby Tamarind Glaze (Served in Polished Brass Katoris)`;
  } else if (/nokia/i.test(combinedText)) {
    const nokiaQty = expectedQuantity || "15";
    ingredientsSection = `🍳 INGREDIENTS ON THE MENU:
- ${nokiaQty}x Indestructible Vintage Nokia Phones (Crate Harvest & Snap-Shell Unlatching)
- ${nokiaQty}x Emerald Green Printed Circuit Motherboards (Pulverized into Masala Powder in Heavy Stainless Mixie)
- ${nokiaQty}x Silicone Keypad Matrices (Diced into Translucent Cyan Paneer Cubes)
- Copper Ribbon Cables & Micro-Screws (Sautéed Street Dosa Tawa Noodles & Smoking Brass Tadka)
- ${nokiaQty}x Monochrome LCD Panels (Caramelized Neon-Cyan Reduction Chutney Served on Banana-Leaf Brass Thali)`;
  } else if (/bicycle/i.test(combinedText)) {
    ingredientsSection = `🍳 INGREDIENTS ON THE MENU:
- 1x Vintage Steel Road Bicycle (Stripped & Harvested)
- 1x 116-Link Oily Steel Bicycle Chain (Deep-Fried into Acoustic Tempura)
- 1x Dense Yellow Saddle Sponge Foam (Diced into Golden Tofu)
- 1x Heavy Black Rubber Tire (Sliced into Calamari Rings & Grated Truffle Shavings)
- 8x Snapped Steel Wheel Spokes & Spoke-Nipple Panko
- Colossal Indian Catering Kadai Oil Bath & Pure Rosin Flux Glaze`;
  } else if (/game\s*boy|gameboy/i.test(combinedText)) {
    ingredientsSection = `🍳 INGREDIENTS ON THE MENU:
- 1x Vintage Translucent Purple Game Boy Color (Cleanly Fractured)
- 1x Golden 8-Bit Pokémon Cartridge (Wafer Slice)
- 4x Magenta & Rubber Buttons (D-Pad & A/B Candies)
- Golden Rosin Flux Tempura Batter & Panko Resistors
- Coiled Copper Ribbon Noodles`;
  } else if (/soap/i.test(heroObject)) {
    ingredientsSection = `🍳 INGREDIENTS ON THE MENU:
- ${expectedQuantity || "60"}x Raw Unbranded Tamil Nadu Market Soaps (Ultramarine Blue Laundry Bars, Carbolic Yellow, Brick Red, Grooved White & Emerald Glycerine)
- 1x Japanese Wood Planer (Kanna) Shaving Ultra-Thin Translucent Soap Ribbon Parotta
- 5x Translucent Blue Laundry Bars & Ruby Bath Glycerine (Diced into Hotel Jewel Cubes)
- 1x Commercial Shaving Cream Canister (Whipped into Glossy Onion Raita with Ruby Gems)
- 1x Liquid Golden Glycerin Flask (Simmered into Bubbling Golden Salna Broth)
- 1x Dried Loofah Gourd Sponge (Shredded into Crispy Fried Onions)`;
  } else if (/keyboard/i.test(heroObject)) {
    ingredientsSection = `🍳 INGREDIENTS ON THE MENU:
- ${unitQtyDisplay} Mechanical Keyboard (Fractured & Harvested)
- 40x PBT Double-Shot Keycaps (WASD & Esc in Crimson Red)
- 20x Cherry MX Mechanical Switches (Crispy Stir-Fried)
- Pure Rosin Flux Chili-Amber Glaze
- Coiled Copper Wire Garnish`;
  }

  // --------------------------------------------------------------------------
  // 5. CLEAN SEO TAGS & HASHTAGS (ZERO UNRELATED CREATOR TAGS)
  // --------------------------------------------------------------------------
  const cleanHeroTag = heroObject.replace(/[^a-zA-Z0-9]/g, "");
  const cleanDishTag = dishName.replace(/[^a-zA-Z0-9]/g, "");

  const hashtagsList = [
    "#ASMR",
    "#Shorts",
    `#${cleanDishTag}`,
    `#${cleanHeroTag}`,
    "#InedibleCooking",
    "#OddlySatisfying",
    "#FoodIllusion",
    "#TheShadowAlchemist",
  ];

  if (/game\s*boy|gameboy/i.test(combinedText)) {
    if (!hashtagsList.includes("#GameBoy")) hashtagsList.push("#GameBoy");
    if (!hashtagsList.includes("#Tempura")) hashtagsList.push("#Tempura");
  } else if (/bicycle|cycle/i.test(combinedText)) {
    if (!hashtagsList.includes("#Bicycle")) hashtagsList.push("#Bicycle");
    if (!hashtagsList.includes("#GiantKadai")) hashtagsList.push("#GiantKadai");
  } else if (isQuartzStoneIdiyappam) {
    if (!hashtagsList.includes("#Idiyappam")) hashtagsList.push("#Idiyappam");
    if (!hashtagsList.includes("#QuartzCooking")) hashtagsList.push("#QuartzCooking");
  } else if (/keyboard/i.test(combinedText)) {
    if (!hashtagsList.includes("#MechanicalKeyboard")) hashtagsList.push("#MechanicalKeyboard");
  }

  const tagsString = `${heroObject}, ${dishName}, ${title}, Inedible Cooking, ASMR Cooking, Oddly Satisfying, The Shadow Alchemist, Food Illusion, Sound Design, Food Art`;

  // --------------------------------------------------------------------------
  // 6. INSTAGRAM SOCIAL PACKAGE & AUDIO
  // --------------------------------------------------------------------------
  const safetyLine = safetyEnabled ? `\n\n${safetyDisclaimer}` : "";

  let instagramCaption = `Who said ${heroObject.toLowerCase()} can't be cooked into ${dishName.toLowerCase()}? 🔥

Watch ${charHandle} transform raw ${heroObject.toLowerCase()} into an impossible culinary masterwork! 

🎧 WEAR HEADPHONES for the full ASMR Foley experience!${safetyLine}

💬 MENU VOTE: What impossible object should I cook next? Drop your vote below! 👇`;

  if (/keyboard/i.test(heroObject)) {
    instagramCaption = `Who said mechanical keyboards are only for typing? ⌨️🍳

Watch as we take authentic PBT keycaps and Cherry MX switches, sear them in high-heat amber glaze, and stir-fry them to perfection. 

🎧 WEAR HEADPHONES for the full ASMR experience!${safetyLine}

💬 MENU VOTE: What tech gadget should I cook in the wok next?
A) Wireless Earbuds 🎧
B) Smartphone 📱
C) Gaming Mouse 🖱️
Drop your vote below! 👇`;
  } else if (/game\s*boy|gameboy/i.test(heroObject)) {
    instagramCaption = `Who said a vintage Game Boy is only for gaming? 🎮🍤

Watch as we take authentic translucent purple Game Boy Color circuit boards, golden Pokémon cartridges, and magenta buttons, batter-fry them into sizzling golden tempura, and serve with an acoustic crunch!

🎧 WEAR HEADPHONES for the full ASMR experience!${safetyLine}

💬 MENU VOTE: What retro gadget should I cook in the wok next?
A) Nintendo 64 Controller 🕹️
B) Sony Walkman Cassette 📼
C) Tamagotchi 🐣
Drop your vote below! 👇`;
  } else if (/bicycle/i.test(heroObject)) {
    instagramCaption = `Who said a vintage bicycle is only for riding? 🚲🔥

Watch as we take an authentic vintage steel bicycle, unbolt the wheels, de-link the chain, slice the rubber tires into calamari rings, dice the seat sponge into golden tofu, and deep-fry it in a colossal 4-foot Indian wedding catering iron kadai!

🎧 WEAR HEADPHONES for the full ASMR experience!${safetyLine}

💬 MENU VOTE: What giant mechanical object should I cook next in the catering cauldron?
A) Motorcycle Engine 🏍️
B) Vintage Typewriter ⌨️
C) Acoustic Guitar 🎸
Drop your vote below! 👇`;
  } else if (isQuartzStoneIdiyappam) {
    instagramCaption = `Who said mountain quartz and granite stones can't be steamed into delicate idiyappam string hoppers? 🪨✨

Watch ${charHandle} crush raw mountain quartz boulders in a colossal granite edge-runner mill, scald the sparkling mineral flour, extrude translucent optical-quartz silica glass noodle threads through a vertical brass flywheel press, and steam them to perfection!

🎧 WEAR HEADPHONES for the full ASMR Foley experience!${safetyLine}

💬 MENU VOTE: What impossible mineral or object should I cook next?
A) Amethyst Crystals 🔮
B) Vintage Typewriter ⌨️
C) Brass Wall Clock 🕰️
Drop your vote below! 👇`;
  }

  const instagramHashtags = `#reels #asmr #asmrfood #oddlysatisfying #${cleanDishTag.toLowerCase()} #${cleanHeroTag.toLowerCase()} #creativecooking #satisfyingvideos #sounddesign #cinematicreels #foodart #viralreels #techart #satisfying #asmrcommunity #chefsofinstagram`;

  let instagramAudio = `Original Audio · 100% Pure ASMR Foley Sound Design (${heroObject} crunch & sizzle)`;
  if (/\b(billiard|snooker|pool\s*balls?)\b/i.test(heroObject)) {
    rawObjectHalf =
      "intact glossy crimson solid (#3, #7) and red-striped (#11) billiard balls with blue chalk cubes resting cleanly on bright white stone";
  } else if (/game\s*boy|gameboy/i.test(heroObject)) {
    instagramAudio = "Original Audio · ASMR Game Boy Snap & Tempura Oil Sizzle";
  } else if (/bicycle/i.test(heroObject)) {
    instagramAudio = "Original Audio · ASMR Bicycle Chain Snap & Giant Kadai Oil Sizzle";
  } else if (isQuartzStoneIdiyappam) {
    instagramAudio = "Original Audio · ASMR Granite Roller Mill & Whistling Tiered Brass Steamer";
  }

  const instagramPinnedComment = `🔥 MENU POLL: What impossible object should I cook next in the studio? Drop your vote in the comments! 👇`;

  // --------------------------------------------------------------------------
  // 7. YOUTUBE FULL DESCRIPTION (USER-CONFIRMED CREDITS & CONFIGURABLE DISCLOSURES)
  // --------------------------------------------------------------------------
  const creditsBlock = formatOptionalCreditsBlock(confirmedCredits);
  const syntheticBlock = syntheticEnabled ? `\n\n🤖 ${syntheticReminderText}` : "";

  const youtubeDescription = `🎬 "${title}" — An Inedible Gourmet ASMR Experience.${safetyLine}

📖 THE CONCEPT:
What if everyday objects and impossible materials could be harvested, prepared, and cooked with the precision of a 3-Star Michelin chef? In this episode, ${charHandle} transforms raw ${heroObject.toLowerCase()} into an oddly satisfying ${dishName.toLowerCase()} culinary artwork.

${ingredientsSection}

🎧 SOUND & FOLEY:
100% Pure ASMR Foley Sound Design. Recorded with binaural micro-textures: crisp fractures, acoustic snaps, heavy cleaver chops, pressurized steam hiss, and bubbling oil. Best experienced with headphones.

${timestampsSection}${creditsBlock}${syntheticBlock}

${hashtagsList.join(" ")}`;

  let leadWardrobeLock: string | undefined;
  try {
    const attrs = JSON.parse(leadChar?.attributes || "{}");
    leadWardrobeLock = attrs.wardrobeLock || attrs.wardrobe;
  } catch { }

  const dualHooks = compileDualHookPrompts({
    heroObject,
    dishName,
    characterName: charHandle.replace(/^@/, ""),
    characterDescription: leadChar?.description,
    wardrobeLock: leadWardrobeLock,
    locationDescription: project.studioEnvironment
      ? resolveBrightCulinaryEnvironment(project.studioEnvironment)
      : undefined,
    aspectRatio: project.aspectRatio || "PORTRAIT_9_16",
    visualStyle,
    sourceIdea: project.sourceIdea || "",
    equipmentKit: designEquipmentKit,
    scenes: scenes.map((sc) => ({
      sceneNumber: sc.sceneNumber,
      heading: sc.heading,
      action: sc.shots?.[0]?.actionDescription || sc.actionSummary || sc.action,
    })),
  });

  const thumbnailPrompts = {
    landscape16x9: thumbnailLandscape16x9,
    portrait9x16: thumbnailPortrait9x16,
    objectVsDish16x9,
    objectVsDish9x16,
    pureDishHero16x9,
    pureDishHero9x16,
    heroFoodCrack: thumbnailHeroFoodCrack,
    heroFoodCrack16x9: thumbnailHeroFoodCrack16x9,
    hookOptionA_cleaverSlam: dualHooks.optionA_cleaverSlam.googleFlowPrompt,
    hookOptionB_sizzleDrop: dualHooks.optionB_sizzleDrop.googleFlowPrompt,
  };

  const activeConceptPrompt = selectThumbnailPromptForConcept(
    { concepts, thumbnailPrompts },
    selectedConcept,
    project.aspectRatio === "LANDSCAPE_16_9" || project.aspectRatio === "16:9" ? "16:9" : "9:16",
  );

  const metadataValidation = validateLaunchMetadata({
    heroObject,
    dishName,
    expectedQuantity,
    titles: youtubeTitles,
    description: youtubeDescription,
    thumbnailPrompt: activeConceptPrompt,
  });

  return {
    projectTitle: title,
    visualStyle,
    aspectRatio: project.aspectRatio || "PORTRAIT_9_16",
    heroObject,
    expectedQuantity,
    dishName,
    selectedConcept,
    concepts,
    overlayPresentation: {
      defaultHeadline: "DO NOT EAT THIS!",
      headlineSuggestions: [
        "DO NOT EAT THIS!",
        `IS THIS ${dishName.toUpperCase()} REAL?!`,
        "100% INEDIBLE CRAFT!",
        "DON'T TRY THIS AT HOME!",
      ],
      defaultQuote: `${heroObject} → ${dishName}`,
    },
    thumbnailPrompts,
    hookPrompts: dualHooks,
    youtube: {
      titles: youtubeTitles,
      description: youtubeDescription,
      tags: tagsString,
      hashtags: hashtagsList,
    },
    instagram: {
      caption: instagramCaption,
      hashtags: instagramHashtags,
      audioRecommendation: instagramAudio,
      pinnedComment: instagramPinnedComment,
    },
    confirmedCredits,
    safetyDisclaimerEnabled: safetyEnabled,
    safetyDisclaimer,
    syntheticDisclosure: {
      enabled: syntheticEnabled,
      reminderText: syntheticReminderText,
    },
    metadataValidation,
  };
}
