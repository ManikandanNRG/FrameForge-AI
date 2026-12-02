import { prisma } from "@/lib/db/client";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import type {
  CreativeProfile,
  LegacyProjectInput,
  LegacySeriesInput,
  WorkflowPromptDirectives,
} from "@/lib/workflows/types";
import {
  filterValidEquipmentText,
  type TransformationDesign,
  type TransformationStageType,
} from "@/lib/workflows/inedible/transformation-graph";
import { getTransformationArtifactState } from "@/lib/workflows/inedible/transformation-service";

export type ResolvedCreativeProfile = ReturnType<typeof resolveProjectCreativeProfile>;

export interface ContinuityAssetSummary {
  id: string;
  assetType: string;
  name: string;
  description: string;
  attributes?: string | null;
  continuityRules?: string | null;
  canonicalMediaId?: string | null;
  mediaAssets?: Array<{
    id: string;
    storagePath: string;
    isCanonical?: boolean;
    prompt?: string | null;
  }>;
}

export interface ContinuityReferenceMedia {
  mediaId: string;
  assetId: string;
  assetType: string;
  assetName: string;
  storagePath: string;
  prompt?: string | null;
}

export interface ResolvedShotContinuityContext {
  resolvedProfile: ResolvedCreativeProfile;
  profile: CreativeProfile;
  directives: WorkflowPromptDirectives;
  characterName: string | null;
  characterDescription: string;
  wardrobeLock: string;
  locationDescription: string;
  lighting: string;
  propLocks: string[];
  continuityRules: string[];
  referenceMedia: ContinuityReferenceMedia[];
  negativeGuards: string[];
  heroObject: string | null;
  heroPropLock: string;
  previousShotSummary: string | null;
  fictionalSafetyStatement: string | null;
  linkedAssetIds: string[];
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || raw.trim() === "") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function matchesAssetInText(assetName: string, text: string): boolean {
  const cleanTag = assetName.replace(/[^a-zA-Z0-9]/g, "");
  if (cleanTag && text.includes(`[@${cleanTag}]`)) return true;
  if (text.includes(`@${assetName}`)) return true;
  const escaped = assetName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function resolveCanonicalMedia(asset: ContinuityAssetSummary): ContinuityReferenceMedia | null {
  const mediaList = asset.mediaAssets ?? [];
  if (mediaList.length === 0) return null;
  const picked =
    (asset.canonicalMediaId ? mediaList.find((m) => m.id === asset.canonicalMediaId) : undefined) ??
    mediaList.find((m) => m.isCanonical) ??
    mediaList[0];
  if (!picked?.storagePath) return null;
  return {
    mediaId: picked.id,
    assetId: asset.id,
    assetType: asset.assetType,
    assetName: asset.name,
    storagePath: picked.storagePath,
    prompt: picked.prompt ?? null,
  };
}

function inferTransformationStageFromContext(params: {
  explicitStageType?: TransformationStageType | null;
  heading?: string | null;
  actionText?: string | null;
}): TransformationStageType | null {
  if (params.explicitStageType) return params.explicitStageType;
  const text = `${params.heading || ""} ${params.actionText || ""}`.toLowerCase();
  if (/\b(thumbs-?up|hero showcase|final reveal|cross-section slice|macro reveal pull)\b/i.test(text)) {
    return "FINAL_REVEAL";
  }
  if (/\b(assemble|plating bench|plating showcase|platter service|unified assembly|molten drizzle)\b/i.test(text)) {
    return "ASSEMBLE_PLATE";
  }
  if (
    /\b(cook station|cook spectacle|temper(?:ing)?|ganache|bain-marie|blowtorch|torch-caramel|skillet|tawa|kadai|sear|boil|steam)\b/i.test(
      text,
    )
  ) {
    return "COOK_SPECTACLE";
  }
  if (/\b(prep station|prep board|transform_prep|butchery|chop|dice|crush|mortar|mill|grate|shave|shred|mixie)\b/i.test(text)) {
    return "TRANSFORM_PREP";
  }
  if (/\b(disassembly|extract|harvest|unfasten|unbolt|unspool|pry off|pop )\b/i.test(text)) {
    return "EXTRACT";
  }
  if (/\b(object reveal|workbench hook|impact slam|butcher block)\b/i.test(text)) {
    return "OBJECT_REVEAL";
  }
  return null;
}

/**
 * Pure continuity resolver used by image/video handlers, prompt compiler, and tests.
 * Prioritizes explicit `ShotAssetReference` links when present and falls back cleanly
 * to text/name matching for legacy projects without `ShotAssetReference` rows.
 */
export function resolveContinuityFromInputs(params: {
  project: LegacyProjectInput & { id: string; storyLanguage?: string | null };
  series?: LegacySeriesInput | null;
  shot: {
    id: string;
    shotNumber: number;
    actionDescription: string;
    shotSize?: string | null;
    cameraAngle?: string | null;
    cameraMovement?: string | null;
    lighting?: string | null;
    mood?: string | null;
    imagePrompt?: string | null;
    videoPrompt?: string | null;
  };
  scene?: {
    sceneNumber?: number;
    heading?: string | null;
    location?: string | null;
    timeOfDay?: string | null;
    actionSummary?: string | null;
  } | null;
  assets: ContinuityAssetSummary[];
  shotAssetRefs?: Array<{ assetId: string; role: string }>;
  previousShot?: { shotNumber: number; actionDescription: string } | null;
  transformationDesign?: TransformationDesign | null;
  stageType?: TransformationStageType | null;
}): ResolvedShotContinuityContext {
  const resolvedProfile = resolveProjectCreativeProfile(params.project, params.series);
  const { profile, module } = resolvedProfile;
  const directives = module.getPromptDirectives(profile);
  const isInedible = module.id === "inedible-kitchen";

  const shotText = `${params.shot.actionDescription} ${params.shot.imagePrompt || ""} ${params.shot.videoPrompt || ""}`;
  const explicitIds = new Set((params.shotAssetRefs ?? []).map((r) => r.assetId));

  // Resolve explicitly linked assets first, falling back to name matching for legacy shots
  const matchedAssets = params.assets.filter((asset) => {
    if (explicitIds.has(asset.id)) return true;
    if (explicitIds.size > 0 && asset.assetType !== "LOCATION" && asset.assetType !== "STYLE_REFERENCE") {
      return false;
    }
    return matchesAssetInText(asset.name, shotText);
  });

  const charCandidates = matchedAssets.filter((a) => a.assetType === "CHARACTER");
  const primaryChar =
    charCandidates[0] ??
    (explicitIds.size === 0 ? params.assets.find((a) => a.assetType === "CHARACTER") : undefined);

  const locationCandidates = matchedAssets.filter((a) => a.assetType === "LOCATION");
  const primaryLoc = locationCandidates[0] ?? params.assets.find((a) => a.assetType === "LOCATION");

  const propAssets = matchedAssets.filter(
    (a) => a.assetType === "PROP" || a.assetType === "COSTUME" || a.assetType === "VEHICLE",
  );
  const styleRefs = matchedAssets.filter((a) => a.assetType === "STYLE_REFERENCE");

  let characterName: string | null = null;
  let characterDescription = "";
  let wardrobeLock = "";
  const continuityRules: string[] = [...(profile.characterIdentity.continuityNotes ?? [])];

  if (primaryChar) {
    characterName = primaryChar.name;
    const attr = parseJsonSafe<Record<string, unknown>>(primaryChar.attributes, {});
    const charRules = parseJsonSafe<string[]>(primaryChar.continuityRules, []);
    continuityRules.push(...charRules);

    wardrobeLock =
      (typeof attr.wardrobeLock === "string" && attr.wardrobeLock) ||
      (typeof attr.wardrobe === "string" && attr.wardrobe) ||
      (isInedible ? profile.characterIdentity.wardrobeLock || "" : "");

    characterDescription = `${primaryChar.name}, ${primaryChar.description}${
      wardrobeLock ? `, strictly wearing ${wardrobeLock}` : ""
    }`;
  } else if (isInedible && profile.characterIdentity.leadCharacterName) {
    characterName = profile.characterIdentity.leadCharacterName;
    wardrobeLock = profile.characterIdentity.wardrobeLock || "";
  }

  const locAttr = primaryLoc ? parseJsonSafe<Record<string, unknown>>(primaryLoc.attributes, {}) : {};
  const sceneLoc =
    params.scene?.location &&
    params.scene.location !== "Location" &&
    params.scene.location !== "Main Story World" &&
    params.scene.location !== "MAIN LOCATION"
      ? params.scene.location
      : "";

  const locationDescription =
    primaryLoc?.description || sceneLoc || profile.worldEnvironment || "Authentic cinematic story environment";

  const profileLighting = `${profile.lighting.subjectExposure}, ${profile.lighting.keyLight}, ${profile.lighting.fillLight} (${profile.lighting.colorTemperature})`;
  const lighting =
    (params.shot.lighting && params.shot.lighting.trim()) ||
    (typeof locAttr.lighting === "string" && locAttr.lighting.trim()) ||
    profileLighting;

  const propLocks = propAssets.map((p) => {
    const pRules = parseJsonSafe<string[]>(p.continuityRules, []);
    continuityRules.push(...pRules);
    return `${p.name}: ${p.description}`;
  });

  const orderedMediaAssets = [
    ...(primaryChar ? [primaryChar] : []),
    ...propAssets,
    ...(primaryLoc ? [primaryLoc] : []),
    ...styleRefs,
  ];
  const seenAssetIds = new Set<string>();
  const referenceMedia: ContinuityReferenceMedia[] = [];
  for (const a of orderedMediaAssets) {
    if (seenAssetIds.has(a.id)) continue;
    seenAssetIds.add(a.id);
    const ref = resolveCanonicalMedia(a);
    if (ref) referenceMedia.push(ref);
  }

  let heroObject: string | null = null;
  let heroPropLock = propLocks[0] || "";
  let fictionalSafetyStatement: string | null = null;
  const resolvedStageType = inferTransformationStageFromContext({
    explicitStageType: params.stageType,
    heading: params.scene?.heading,
    actionText: `${params.scene?.actionSummary || ""} ${shotText}`,
  });

  if (isInedible && params.transformationDesign) {
    heroObject = params.transformationDesign.heroObject.name;
    fictionalSafetyStatement = params.transformationDesign.safetyPolicy.safetyStatement;
    const eq = params.transformationDesign.dish.equipmentKit;
    const validPrepTools = filterValidEquipmentText(eq.prepTools);
    const validSearVessel = filterValidEquipmentText(eq.searingVessel);
    const validMainVessel = filterValidEquipmentText(eq.mainCookingVessel);
    const validPlatter = filterValidEquipmentText(eq.servingPlatter);
    const activeToolList = Array.from(
      new Set(
        [validPrepTools, validSearVessel, validMainVessel].filter(
          (v): v is string => Boolean(v),
        ),
      ),
    );
    let tdPropLock: string;

    if (resolvedStageType === "OBJECT_REVEAL" || resolvedStageType === "EXTRACT") {
      tdPropLock = validPrepTools
        ? `${heroObject} intact disassembly stage; extraction tools: ${validPrepTools}`
        : `${heroObject} intact disassembly stage`;
      continuityRules.push(
        `Stage Focus (${resolvedStageType}): Keep ${heroObject} recognizable in its physical state while hands actively crack and dismantle separated parts; omit finished dish or serving platter.`,
      );
    } else if (resolvedStageType === "TRANSFORM_PREP" || resolvedStageType === "COOK_SPECTACLE") {
      const equipPhrase =
        activeToolList.length > 0 ? `; active equipment: ${activeToolList.join(", ")}` : "";
      tdPropLock = `extracted components of ${heroObject} progressively transforming into ${params.transformationDesign.dish.dishName}${equipPhrase}`;
      continuityRules.push(
        `Stage Focus (${resolvedStageType}): Depict separated hardware components actively chopped, crushed, milled, melted, tempered, or cooked into culinary textures; omit final platter framing.`,
      );
    } else {
      const finalEquipParts = Array.from(
        new Set([validPrepTools, validMainVessel].filter((v): v is string => Boolean(v))),
      );
      const equipClause = finalEquipParts.length > 0 ? `; locked equipment: ${finalEquipParts.join(", ")}` : "";
      const platterClause = validPlatter ? `${finalEquipParts.length > 0 ? ", " : "; "}plated on ${validPlatter}` : "";
      tdPropLock = `${heroObject} transformed into ${params.transformationDesign.dish.dishName}${equipClause}${platterClause}`;
      continuityRules.push(
        `Stage Focus (${resolvedStageType || "FINAL"}): Showcase transformed ${params.transformationDesign.dish.dishName}${validPlatter ? ` plated cleanly on ${validPlatter}` : ""} with clear origin traceability to ${heroObject}.`,
      );
    }

    heroPropLock = heroPropLock ? `${heroPropLock}; ${tdPropLock}` : tdPropLock;
    propLocks.push(tdPropLock);
  }

  const negativeGuards = Array.from(
    new Set([
      ...directives.negativeGuards,
      ...(isInedible ? ["eating", "biting into non-edible object", "chewing", "swallowing"] : []),
    ]),
  );

  const previousShotSummary = params.previousShot
    ? `Continuation from Shot ${params.previousShot.shotNumber}: ${params.previousShot.actionDescription.slice(0, 180)}`
    : null;

  const linkedAssetIds = Array.from(
    new Set([
      ...(primaryChar ? [primaryChar.id] : []),
      ...(primaryLoc ? [primaryLoc.id] : []),
      ...propAssets.map((p) => p.id),
      ...styleRefs.map((s) => s.id),
    ]),
  );

  return {
    resolvedProfile,
    profile,
    directives,
    characterName,
    characterDescription,
    wardrobeLock,
    locationDescription,
    lighting,
    propLocks,
    continuityRules: Array.from(new Set(continuityRules.filter(Boolean))),
    referenceMedia,
    negativeGuards,
    heroObject,
    heroPropLock,
    previousShotSummary,
    fictionalSafetyStatement,
    linkedAssetIds,
  };
}

/**
 * Loads full project, workflow profile, assets, ShotAssetReferences, previous shot,
 * and approved TransformationDesign (when `inedible-kitchen`) for a production shot.
 */
export async function resolveShotProductionContext(params: {
  projectId: string;
  shotId: string;
}): Promise<ResolvedShotContinuityContext> {
  const [shot, project, assets, shotAssetRefs] = await Promise.all([
    prisma.shot.findUnique({
      where: { id: params.shotId },
      include: { scene: true },
    }),
    prisma.project.findUnique({
      where: { id: params.projectId },
      include: { series: true },
    }),
    prisma.productionAsset.findMany({
      where: { projectId: params.projectId },
      include: { mediaAssets: { orderBy: { createdAt: "desc" } } },
    }),
    prisma.shotAssetReference.findMany({
      where: { shotId: params.shotId },
    }),
  ]);

  if (!shot) throw new Error(`Shot not found: ${params.shotId}`);
  if (!project) throw new Error(`Project not found: ${params.projectId}`);

  const previousShot =
    shot.shotNumber > 1
      ? await prisma.shot.findFirst({
          where: { sceneId: shot.sceneId, shotNumber: shot.shotNumber - 1 },
          select: { shotNumber: true, actionDescription: true },
        })
      : null;

  const resolvedProfile = resolveProjectCreativeProfile(project, project.series);
  let transformationDesign: TransformationDesign | null = null;
  if (resolvedProfile.module.id === "inedible-kitchen") {
    const state = await getTransformationArtifactState(project.id);
    if (state.isLatestVersionApproved && state.design) {
      transformationDesign = state.design;
    } else if (state.design) {
      transformationDesign = state.design;
    }
  }

  return resolveContinuityFromInputs({
    project,
    series: project.series,
    shot,
    scene: shot.scene,
    assets,
    shotAssetRefs,
    previousShot,
    transformationDesign,
  });
}
