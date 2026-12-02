import { compileCinematicPrompt } from "@/lib/story/prompt-compiler";
import type { DurationPolicy } from "@/lib/workflows/types";
import {
  filterValidEquipmentText,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  resolveContinuityFromInputs,
  type ContinuityAssetSummary,
  type ResolvedCreativeProfile,
} from "./continuity-resolver";

export const CLIP_PLAN_TRACE_ARTIFACT_TYPE = "CLIP_PLAN_TRACE";

export interface ClipPlanShotTrace {
  sourceTransformationVersionId: string;
  sceneNumber: number;
  shotNumber: number;
  clipOrder: number;
  groupedStepIds: string[];
  continuityAnchors: string[];
  cameraFraming: string;
  groupingReason: string;
  fictionalSafetyStatement: string;
}

export interface CompiledProductionShotSpec {
  shotNumber: number;
  actionDescription: string;
  shotSize: string;
  cameraAngle: string;
  cameraMovement: string;
  lighting: string;
  mood: string;
  imagePrompt: string;
  videoPrompt: string;
  negativeConstraintsJson: string;
  targetDurationSeconds: number;
  aspectRatio: string;
  assetReferences: Array<{ assetId: string; role: string }>;
  trace: ClipPlanShotTrace;
}

export interface CompiledProductionSceneSpec {
  sceneNumber: number;
  heading: string;
  location: string;
  timeOfDay: string;
  actionSummary: string;
  estimatedDurationSeconds: number;
  shots: CompiledProductionShotSpec[];
}

export function snapToWorkflowDuration(
  seconds: number | null | undefined,
  policy?: Pick<DurationPolicy, "minShotSeconds" | "maxShotSeconds" | "defaultShotSeconds" | "allowedShotDurations"> | null,
): number {
  const defaultSec = policy?.defaultShotSeconds ?? 8;
  if (!seconds || Number.isNaN(seconds)) return defaultSec;

  const allowed = policy?.allowedShotDurations;
  if (allowed && allowed.length > 0) {
    let best = allowed[0];
    let bestDist = Math.abs(seconds - best);
    for (const candidate of allowed) {
      const dist = Math.abs(seconds - candidate);
      if (dist < bestDist) {
        best = candidate;
        bestDist = dist;
      }
    }
    return best;
  }

  const minSec = policy?.minShotSeconds ?? 3;
  const maxSec = policy?.maxShotSeconds ?? 15;
  return Math.min(maxSec, Math.max(minSec, Math.round(seconds)));
}

/**
 * Matches Bible ProductionAssets referenced by a shot (or fallback location/lead)
 * to create relational `ShotAssetReference` rows across all workflow types.
 */
export function inferShotAssetReferences(params: {
  assets: ContinuityAssetSummary[];
  actionDescription: string;
  imagePrompt?: string | null;
  videoPrompt?: string | null;
  sceneLocation?: string | null;
  extraText?: string | null;
}): Array<{ assetId: string; role: string }> {
  const text = `${params.actionDescription} ${params.imagePrompt || ""} ${params.videoPrompt || ""} ${params.sceneLocation || ""} ${params.extraText || ""}`;
  const refs: Array<{ assetId: string; role: string }> = [];
  const seen = new Set<string>();

  for (const asset of params.assets) {
    const cleanTag = asset.name.replace(/[^a-zA-Z0-9]/g, "");
    const escaped = asset.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matched =
      (cleanTag && text.includes(`[@${cleanTag}]`)) ||
      text.includes(`@${asset.name}`) ||
      new RegExp(`\\b${escaped}\\b`, "i").test(text);

    if (matched && !seen.has(asset.id)) {
      seen.add(asset.id);
      refs.push({ assetId: asset.id, role: asset.assetType });
    }
  }

  // Ensure location & lead character continuity when a shot omits explicit @mentions
  const hasLoc = refs.some((r) => r.role === "LOCATION");
  if (!hasLoc) {
    const firstLoc = params.assets.find((a) => a.assetType === "LOCATION");
    if (firstLoc && !seen.has(firstLoc.id)) {
      seen.add(firstLoc.id);
      refs.push({ assetId: firstLoc.id, role: "LOCATION" });
    }
  }

  const hasChar = refs.some((r) => r.role === "CHARACTER");
  if (!hasChar && refs.length === 0) {
    const leadChar = params.assets.find((a) => a.assetType === "CHARACTER");
    if (leadChar && !seen.has(leadChar.id)) {
      seen.add(leadChar.id);
      refs.push({ assetId: leadChar.id, role: "CHARACTER" });
    }
  }

  return refs;
}

const MACRO_ANGLES = [
  { shotSize: "Extreme Close-Up Macro", cameraAngle: "45-Degree Elevated Three-Quarter", movement: "Smooth Linear Slider Push-In" },
  { shotSize: "Top-Down Flat Lay", cameraAngle: "90-Degree Overhead Bird's-Eye", movement: "Locked Overhead Linear Track" },
  { shotSize: "Macro Close-Up", cameraAngle: "Low-Angle Surface Level", movement: "Slow Robotic Probe Glide" },
  { shotSize: "Extreme Close-Up to Medium Tilt", cameraAngle: "Eye-Level Macro Pull", movement: "Smooth Reveal Pull and Tilt Up" },
];

/**
 * Compiles an approved Phase 2 `TransformationDesign` (with grouped `GenerationClipPlan` units)
 * into concrete Scene & Shot specifications with `ShotAssetReference` assignments,
 * adapting naturally to the story's own scene/clip count while enforcing safety & continuity.
 */
export function compileTransformationClipsToProductionPlan(params: {
  design: TransformationDesign;
  sourceTransformationVersionId: string;
  resolvedProfile: ResolvedCreativeProfile;
  assets: ContinuityAssetSummary[];
  project: {
    id: string;
    title: string;
    sourceIdea?: string | null;
    storyLanguage?: string | null;
    aspectRatio?: string | null;
    targetRuntime?: number | null;
    studioEnvironment?: string | null;
  };
}): { scenes: CompiledProductionSceneSpec[]; traces: ClipPlanShotTrace[] } {
  const { design, sourceTransformationVersionId, resolvedProfile, assets, project } = params;
  const { profile } = resolvedProfile;
  const stepMap = new Map(design.steps.map((s) => [s.id, s]));
  const traces: ClipPlanShotTrace[] = [];

  const shotAspect =
    project.aspectRatio === "PORTRAIT_9_16"
      ? "9:16"
      : project.aspectRatio === "SQUARE_1_1"
      ? "1:1"
      : "16:9";

  const leadCharAsset = assets.find((a) => a.assetType === "CHARACTER");
  let leadWardrobe = profile.characterIdentity.wardrobeLock || "";
  if (leadCharAsset?.attributes) {
    try {
      const parsed = JSON.parse(leadCharAsset.attributes) as Record<string, unknown>;
      if (typeof parsed.wardrobeLock === "string") leadWardrobe = parsed.wardrobeLock;
      else if (typeof parsed.wardrobe === "string") leadWardrobe = parsed.wardrobe;
    } catch {}
  }

  const safetyStatement = design.safetyPolicy.safetyStatement;
  const scenes: CompiledProductionSceneSpec[] = [];

  for (const unit of design.scenePlan) {
    const unitDurationShots: CompiledProductionShotSpec[] = [];

    unit.clipUnits.forEach((clip, idx) => {
      const shotNumber = idx + 1;
      const groupedSteps = clip.groupedStepIds
        .map((id) => stepMap.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      const foleyLine =
        groupedSteps.map((s) => s.foleyCue).filter(Boolean).join("; ") ||
        "Close-mic tactile binaural ASMR Foley, zero speech, zero music.";

      const primaryStageType = groupedSteps[0]?.stageType;
      const isFinalReveal = groupedSteps.some((s) => s.stageType === "FINAL_REVEAL");
      const activeWorkAngles = MACRO_ANGLES.slice(0, 3);
      const angle = isFinalReveal
        ? MACRO_ANGLES[3]
        : primaryStageType === "COOK_SPECTACLE"
          ? MACRO_ANGLES[2]
          : activeWorkAngles[(clip.clipOrder - 1) % activeWorkAngles.length];
      const validPlatter = filterValidEquipmentText(design.dish.servingPlatter);
      const safetyNote = isFinalReveal
        ? ` Showcase plated ${design.dish.dishName}${validPlatter ? ` on ${validPlatter}` : ""} as conceptual ASMR art (strictly zero eating or tasting; ${safetyStatement}).`
        : "";

      const actionDescription = `${clip.primaryPhysicalAction} at ${unit.station}.${
        clip.continuityAnchors.length > 0
          ? ` Continuity anchors: ${clip.continuityAnchors.join(", ")}.`
          : ""
      }${safetyNote}`;

      const targetDurationSeconds = snapToWorkflowDuration(
        clip.estimatedDurationSeconds,
        profile.durationPolicy,
      );

      const provisionalContinuity = resolveContinuityFromInputs({
        project: {
          ...project,
          workflowModule: resolvedProfile.module.id,
        },
        shot: {
          id: `clip-${unit.sceneNumber}-${shotNumber}`,
          shotNumber,
          actionDescription,
          shotSize: angle.shotSize,
          cameraAngle: angle.cameraAngle,
          cameraMovement: angle.movement,
          lighting: `${profile.lighting.subjectExposure}, ${profile.lighting.keyLight}`,
        },
        scene: {
          sceneNumber: unit.sceneNumber,
          heading: unit.heading,
          location: project.studioEnvironment || profile.worldEnvironment,
        },
        assets,
        transformationDesign: design,
        stageType: primaryStageType,
      });

      const bundle = compileCinematicPrompt({
        actionDescription,
        shotSize: angle.shotSize,
        cameraMovement: angle.movement,
        lighting: provisionalContinuity.lighting,
        characterName: provisionalContinuity.characterName,
        characterDescription: provisionalContinuity.characterDescription,
        wardrobeLock: leadWardrobe,
        locationDescription: provisionalContinuity.locationDescription,
        heroPropLock: provisionalContinuity.heroPropLock,
        heroObject: design.heroObject.name,
        aspectRatio: project.aspectRatio,
        storyLanguage: project.storyLanguage,
        targetDurationSeconds,
        audioPrompt: foleyLine,
        dialogue: profile.audio.mode === "PURE_ASMR_FOLEY" ? "PURE_ASMR_FOLEY" : "",
        visualStyle: profile.visualStyle,
        sourceIdea: project.sourceIdea,
        genre: profile.genre,
      });

      const negativeConstraintsJson = JSON.stringify({
        voiceover: "",
        dialogue: "",
        audioPrompt: foleyLine,
        characterAnchor: provisionalContinuity.characterDescription,
        characterTag: provisionalContinuity.characterName
          ? `[@${provisionalContinuity.characterName.replace(/[^a-zA-Z0-9]/g, "")}]`
          : "",
      });

      const trace: ClipPlanShotTrace = {
        sourceTransformationVersionId,
        sceneNumber: unit.sceneNumber,
        shotNumber,
        clipOrder: clip.clipOrder,
        groupedStepIds: clip.groupedStepIds,
        continuityAnchors: clip.continuityAnchors,
        cameraFraming: clip.cameraFraming,
        groupingReason: clip.groupingReason,
        fictionalSafetyStatement: safetyStatement,
      };
      traces.push(trace);

      const assetReferences = inferShotAssetReferences({
        assets,
        actionDescription,
        imagePrompt: bundle.fluxStillPrompt,
        videoPrompt: bundle.googleFlowPrompt,
        sceneLocation: unit.station,
        extraText: clip.continuityAnchors.join(" "),
      });

      unitDurationShots.push({
        shotNumber,
        actionDescription,
        shotSize: angle.shotSize,
        cameraAngle: angle.cameraAngle,
        cameraMovement: angle.movement,
        lighting: provisionalContinuity.lighting,
        mood: "Crisp, Vibrant & High-Visibility",
        imagePrompt: bundle.fluxStillPrompt,
        videoPrompt: bundle.googleFlowPrompt,
        negativeConstraintsJson,
        targetDurationSeconds,
        aspectRatio: shotAspect,
        assetReferences,
        trace,
      });
    });

    scenes.push({
      sceneNumber: unit.sceneNumber,
      heading: unit.heading,
      location: unit.station,
      timeOfDay: "DAY",
      actionSummary: unit.visualActionSummary,
      estimatedDurationSeconds: unitDurationShots.reduce((s, sh) => s + sh.targetDurationSeconds, 0),
      shots: unitDurationShots,
    });
  }

  return { scenes, traces };
}
