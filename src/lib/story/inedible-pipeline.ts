/**
 * Universal Inedible Craft-Culinary Pipeline Generator (spec §8, §15, ADR-005)
 *
 * Generates physically grounded, chronologically ordered 4-stage episodic scenes
 * for ANY physical/inedible hero object (Bicycles, Keyboards, Watches, Cameras,
 * Walkmans, Smartphones, etc.) across any runtime (20s, 30s, 60s, 90s).
 */

import { resolveObjectComponentSpecs } from "./world-engine";
import {
  filterValidEquipmentText,
  formatTransformationSummaryText,
  planScenesAndClipsFromTransformation,
  type TransformationDesign,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  allocateStageDurations,
  resolveEpisodeStructure,
  type CustomEpisodeStructureInput,
  type EpisodeStructurePresetId,
  type EpisodeStructureSpec,
} from "@/lib/workflows/inedible/structures";
import type { DurationPolicy } from "@/lib/workflows/types";

export interface InedibleSceneTemplate {
  num: number;
  heading: string;
  action: string;
  shotSize: string;
  cameraMovement: string;
  foley: string;
  estimatedDurationSeconds: number;
}

export interface InedibleComparisonRow {
  realElement: string;
  inedibleCounterpart: string;
  cookingMethod: string;
  cookingVessel?: string;
}

export interface DishEquipmentKit {
  prepTools: string;
  searingVessel: string;
  mainCookingVessel: string;
  utensils: string;
  servingPlatter: string;
}

/**
 * Resolves a single dish-authentic cookware & utensil kit so prep knives, spoons,
 * skimmers, searing pans, and main pots stay 100% consistent across all scenes.
 */
export function resolveDishEquipmentKit(params: {
  dishName?: string;
  sourceIdea?: string;
  heroObject?: string;
  isLargeObject?: boolean;
}): DishEquipmentKit {
  const combined = `${params.dishName || ""} ${params.sourceIdea || ""} ${params.heroObject || ""}`.toLowerCase();

  if (/\b(biryani|dum|pulao|handi)\b/i.test(combined)) {
    const identicalHandiPot =
      "colossal 4-foot wide commercial wedding-catering hammered brass biryani dum handi deg cauldron with curved rolled brass rim and dimpled surface brimming with mass feast volume (zero side wok handles, stationary heavy commercial flame ring)";
    return {
      prepTools:
        "heavy Damascus steel cleaver, razor wood hand plane, stainless box grater, heavy-duty commercial Indian mixie & granite stone mortar-and-pestle beside wide brass parat trays",
      searingVessel: identicalHandiPot,
      mainCookingVessel: identicalHandiPot,
      utensils: "long-handled wide perforated brass biryani karchhi catering ladle",
      servingPlatter:
        "colossal 36-inch festival embossed brass biryani thaal feast platter heaped into a towering mountain & brass serving spoon",
    };
  }

  if (/\b(kothu|parotta|dosa|street\s*tawa|nokia)\b/i.test(combined)) {
    return {
      prepTools:
        "heavy Damascus cleaver, dual stainless steel kothu chopping blades, Japanese hand plane & Indian stainless mixie",
      searingVessel: "seasoned 3-foot circular black street iron tawa",
      mainCookingVessel: "seasoned 3-foot circular black street iron tawa & hammered brass handi reduction pot",
      utensils: "dual wide stainless steel street-food spatulas & smoking brass tadka ladle",
      servingPlatter: "traditional 24-inch embossed brass thali lined with fresh green banana leaf",
    };
  }

  if (/\b(idiyappam|string\s*hopper|idli|steamed)\b/i.test(combined)) {
    return {
      prepTools: "colossal twin 4-foot granite edge-runner mill, brass scoop shovel & marble kneading slab",
      searingVessel: "heavy solid cast-brass vertical flywheel extruder press",
      mainCookingVessel: "tiered perforated brass high-pressure idiyappam steamer pot",
      utensils: "curved wet brass spoon & polished brass chopsticks",
      servingPlatter: "colossal 24-inch embossed brass thali lined with fresh banana leaf & brass katoris",
    };
  }

  if (/\b(samosa|tempura|pakora|fritter|fried)\b/i.test(combined)) {
    return {
      prepTools: "heavy Damascus cleaver, ball-peen brass hammer, wire snips & heavy wooden rolling pin",
      searingVessel: "massive 3-foot deep circular cast-iron Indian halwai kadai",
      mainCookingVessel: "massive 3-foot deep circular cast-iron Indian halwai kadai",
      utensils: "long perforated brass jhara frying skimmer & elevated steel wire rack",
      servingPlatter: "traditional embossed brass thali lined with fresh banana leaf & brass chutney katoris",
    };
  }

  if (
    /\b(chocolate|cocoa|cacao|dessert|truffle|ganache|pastry|patisserie|confection(?:ery)?|wafer|praline|mousse|caramel|cake|tart)\b/i.test(
      combined,
    )
  ) {
    return {
      prepTools:
        "heavy Damascus chef knife, precision jeweler screwdrivers & mini pry bar, granite mortar-and-pestle, stainless spice grinder & cold Carrara marble tempering slab",
      searingVessel: "double-walled copper chocolate tempering bain-marie & culinary brass blowtorch",
      mainCookingVessel:
        "heavy copper chocolate melting & ganache tempering kettle over induction burner with pouring spout & precision silicone/polycarbonate molds",
      utensils: "angled pastry offset spatula, heavy balloon whisk, fine-mesh cocoa sifter & brass tempering ladle",
      servingPlatter: "obsidian-matte slate dessert plinth trimmed with brushed brass",
    };
  }

  if (
    /\b(sashimi|carpaccio|tartare|ceviche|cold\s+sculpted|cold\s+mosaic|chilled\s+salad|no-?cook)\b/i.test(
      combined,
    )
  ) {
    return {
      prepTools:
        "razor ceramic sashimi knife, precision jeweler drivers & tweezers, microplane & chilled slate carving board",
      searingVessel: "None",
      mainCookingVessel: "None",
      utensils: "long surgical plating tweezers, citrus zest spoon & oil dropper",
      servingPlatter: "chilled black slate presentation block over crushed ice crystals",
    };
  }

  return {
    prepTools: "heavy Damascus chef knife, precision extraction tools & stainless mixing bowls",
    searingVessel: params.isLargeObject
      ? "oversized heavy-bottomed hammered brass sauté pan"
      : "wide seasoned cast-iron skillet",
    mainCookingVessel: params.isLargeObject
      ? "giant deep heavy-bottomed catering kadai & flat-top griddle"
      : "seasoned carbon-steel wok & reduction copper saucepan",
    utensils: "long brass cooking chopsticks, stainless turner spatula & slatted strainer",
    servingPlatter: "wide bright white ceramic coupe plate & tasting fork",
  };
}

export interface InediblePipelineResult {
  logline: string;
  premise: string;
  synopsis: string;
  scenes: InedibleSceneTemplate[];
  thumbnailPrompt: string;
  equipmentKit: DishEquipmentKit;
  structure?: EpisodeStructureSpec;
}

function stageCameraDefaults(stageType: string): {
  shotSize: string;
  cameraMovement: string;
} {
  switch (stageType) {
    case "OBJECT_REVEAL":
    case "EXTRACT":
      return {
        shotSize: "Extreme Close-Up Macro",
        cameraMovement: "Rapid Top-Down Macro Snap",
      };
    case "TRANSFORM_PREP":
      return {
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Dynamic Macro Glide",
      };
    case "COOK_SPECTACLE":
      return {
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Low Angle Oil Surface Push",
      };
    case "ASSEMBLE_PLATE":
      return {
        shotSize: "Top-Down Flat Lay",
        cameraMovement: "Rapid Dynamic Macro Pan",
      };
    case "FINAL_REVEAL":
    default:
      return {
        shotSize: "Extreme Close-Up to Medium Up-Tilt",
        cameraMovement: "Macro Pull and Slow Tilt Up",
      };
  }
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

/**
 * Generates dynamic, traceable scenes from an approved TransformationDesign
 * rather than fixed scene-count templates. Preserves station focus, step ordering,
 * equipment kit, and FictionalSafetyPolicy.
 */
export function generateScenesFromTransformationDesign(
  design: TransformationDesign,
  params: {
    studioEnvironment: string;
    targetRuntime: number;
    episodeNumber?: number;
    seriesTitle?: string;
    structure?:
    | EpisodeStructureSpec
    | EpisodeStructurePresetId
    | "inedible-60s-8stage"
    | CustomEpisodeStructureInput;
    durationPolicy?: DurationPolicy;
  },
): InediblePipelineResult {
  const {
    studioEnvironment,
    targetRuntime,
    episodeNumber = 1,
    seriesTitle = "The Shadow Alchemist — Inedible ASMR",
    structure,
    durationPolicy,
  } = params;

  const resolvedStructure = structure
    ? resolveEpisodeStructure(structure, {
      targetRuntimeSeconds: targetRuntime,
      durationPolicy,
    })
    : undefined;

  const activeScenePlan = resolvedStructure
    ? planScenesAndClipsFromTransformation(design, {
      targetRuntimeSeconds: targetRuntime,
      structure: resolvedStructure,
      durationPolicy,
    })
    : design.scenePlan;

  const sceneDurations = allocateStageDurations(
    activeScenePlan.map((u) => u.estimatedDurationSeconds || 4),
    targetRuntime,
    2,
  );

  const stepMap = new Map(design.steps.map((s) => [s.id, s]));
  const compMap = new Map(design.components.map((c) => [c.id, c]));
  const ingMap = new Map(design.ingredients.map((i) => [i.id, i]));
  const totalUnits = activeScenePlan.length;

  let cursorSec = 0;
  const scenes: InedibleSceneTemplate[] = activeScenePlan.map((unit, idx) => {
    const isLast = idx === totalUnits - 1;
    const rawDuration = sceneDurations[idx] ?? Math.max(2, targetRuntime - cursorSec);
    const startClock = formatClock(cursorSec);
    const endClock = formatClock(isLast ? targetRuntime : cursorSec + rawDuration);
    cursorSec += rawDuration;

    const unitSteps = unit.transformationStepIds
      .map((id) => stepMap.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    const stepStageType = unitSteps[0]?.stageType ?? (isLast ? "FINAL_REVEAL" : "TRANSFORM_PREP");
    const cam = stageCameraDefaults(stepStageType);

    const stepMethods = Array.from(
      new Set(unitSteps.map((s) => s.method.trim()).filter(Boolean)),
    );
    const stepTools = Array.from(
      new Set(
        unitSteps
          .flatMap((s) => s.tools)
          .map((t) => filterValidEquipmentText(t))
          .filter((t): t is string => Boolean(t)),
      ),
    );
    const stepFoley = Array.from(
      new Set(unitSteps.map((s) => s.foleyCue.trim()).filter(Boolean)),
    ).join("; ");

    const stepComponentNames = Array.from(
      new Set(
        unitSteps
          .flatMap((s) => s.inputComponentIds)
          .map((id) => compMap.get(id)?.name)
          .filter((name): name is string => Boolean(name)),
      ),
    );
    const stepIngredientOutputs = Array.from(
      new Set(
        unitSteps
          .flatMap((s) => s.outputIngredientIds)
          .map((id) => {
            const ing = ingMap.get(id);
            if (!ing) return undefined;
            return ing.visualStateAfterTransform && ing.visualStateAfterTransform !== ing.name
              ? `${ing.name} (${ing.visualStateAfterTransform})`
              : ing.name;
          })
          .filter((label): label is string => Boolean(label)),
      ),
    );

    const normalizeForOverlap = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const summaryNorm = normalizeForOverlap(unit.visualActionSummary);
    const unseenMethods = stepMethods.filter((m) => {
      const mNorm = normalizeForOverlap(m);
      return mNorm.length > 0 && !summaryNorm.includes(mNorm);
    });
    const unseenTools = stepTools.filter((t) => {
      const tNorm = normalizeForOverlap(t);
      return tNorm.length > 0 && !summaryNorm.includes(tNorm) && !unseenMethods.some((m) => normalizeForOverlap(m).includes(tNorm));
    });

    const validMainVessel = filterValidEquipmentText(design.dish.equipmentKit.mainCookingVessel);
    const validPrepTools = filterValidEquipmentText(design.dish.equipmentKit.prepTools);
    const validServingPlatter = filterValidEquipmentText(design.dish.servingPlatter);
    const validUtensils = filterValidEquipmentText(design.dish.equipmentKit.utensils);

    const stageEquipmentCue =
      stepStageType === "COOK_SPECTACLE"
        ? validMainVessel || validPrepTools || ""
        : stepStageType === "TRANSFORM_PREP"
          ? validPrepTools || ""
          : stepStageType === "ASSEMBLE_PLATE" || stepStageType === "FINAL_REVEAL"
            ? [validServingPlatter, validUtensils].filter(Boolean).join(" with ")
            : unseenTools[0] || validPrepTools || "";

    const lineageClause =
      stepComponentNames.length > 0 && stepIngredientOutputs.length > 0
        ? `Extracted ${stepComponentNames.join(", ")} progressively transforms into ${stepIngredientOutputs.join(", ")}.`
        : stepIngredientOutputs.length > 0
          ? `Sculpted mixture takes shape as ${stepIngredientOutputs.join(", ")}.`
          : stepComponentNames.length > 0
            ? `Isolated components (${stepComponentNames.join(", ")}) are exposed and sorted cleanly across the ${unit.station}.`
            : "";

    const methodClause =
      unseenMethods.length > 0
        ? `Hands drive continuous motion: ${unseenMethods.join("; ")}.`
        : "";

    const toolClause =
      unseenTools.length > 0
        ? `Executed with ${unseenTools.join(", ")} alongside ${stageEquipmentCue}.`
        : stageEquipmentCue
          ? `Executed cleanly with ${stageEquipmentCue}.`
          : "";

    const finalPlatterPhrase = filterValidEquipmentText(design.dish.servingPlatter);
    const finalFlourish = isLast
      ? `Plated dynamically${finalPlatterPhrase ? ` on ${finalPlatterPhrase}` : ""} as ${design.dish.finalVisualAppearance}, paired beside a small intact raw piece of ${design.heroObject.name} for transformation contrast. Camera tilts up to [@TheShadowAlchemist] in brass goggles and matte-black tactical mask flashing a sharp confident thumbs-up. Conceptual artwork & ASMR showcase only — strictly inedible, zero tasting or biting.`
      : "";

    const summaryClean = unit.visualActionSummary
      .replace(/\.+$/, "")
      .replace(/^(?:execute|perform)\s+/i, "");
    const baseLead = `[${startClock}] Inside the bright open-daylight ${studioEnvironment} at the ${unit.station}, black-gloved hands execute ${summaryClean}.`;
    const action = [
      baseLead,
      lineageClause,
      methodClause,
      toolClause,
      "90% macro frame focus captures authentic surface texture, motion physics, and crisp transformation progression.",
      finalFlourish,
    ]
      .filter(Boolean)
      .join(" ");

    const rawHeading = unit.heading.trim().replace(/^(?:INT\.|EXT\.)\s+[^-–]+[-–]\s*/i, "");
    const upperHeading = rawHeading.toUpperCase();
    const cleanStationPrefix = unit.station.toUpperCase().replace(/[^A-Z0-9\s/-]/g, "").trim();
    const formattedHeading =
      unit.heading.toUpperCase().startsWith(`INT. ${cleanStationPrefix}`)
        ? `${unit.heading.toUpperCase()} (${startClock} - ${endClock})`
        : `INT. ${cleanStationPrefix} - ${upperHeading} (${startClock} - ${endClock})`;

    return {
      num: unit.sceneNumber,
      heading: formattedHeading,
      action,
      shotSize: cam.shotSize,
      cameraMovement: cam.cameraMovement,
      foley: `HIGH-VOLUME CLOSE-MIC ASMR FOLEY (-1dB peak): ${stepFoley || "Explosive close-mic tactile crunch, metallic snap, and crisp thermal crackle"}. Pure binaural Foley, zero speech, zero music.`,
      estimatedDurationSeconds: rawDuration,
    };
  });

  const selectedComponentNames = design.components
    .filter((c) => c.isSelected)
    .map((c) => c.name)
    .join(", ");
  const ingredientNames = design.ingredients.map((i) => i.name).join(", ");

  const logline = `In a ${targetRuntime}-second ASMR showcase, a masked artisan chef dismantles an authentic ${design.heroObject.name} (${selectedComponentNames}), preps its parts, and transforms them into ${design.dish.dishName}.`;
  const premise = `Episode ${episodeNumber} of ${seriesTitle}: ${targetRuntime}s Transformation Pipeline (${scenes.length} Scenes · ${activeScenePlan.reduce((acc, u) => acc + u.clipUnits.length, 0)} Clip Units). Dismantled components are prepared and transformed into ${ingredientNames} and plated cleanly as ${design.dish.dishName}.`;
  const synopsis = `${formatTransformationSummaryText(design)}\n\nSafety Notice: ${design.safetyPolicy.safetyStatement}`;

  const nonGloveStepTool = design.steps
    .flatMap((s) => s.tools)
    .map((t) => filterValidEquipmentText(t))
    .filter((t): t is string => Boolean(t))
    .find((t) => !/\bgloves?\b/i.test(t));
  const primaryPrepTool =
    nonGloveStepTool ||
    filterValidEquipmentText(design.dish.equipmentKit.prepTools.split(",")[0]) ||
    "precision disassembly tool";
  const thumbPlatterPhrase = filterValidEquipmentText(design.dish.servingPlatter);
  const thumbnailPrompt = `Viral YouTube Shorts & 16:9 split-screen action thumbnail. Left side (50%): Extreme macro close-up of black-gloved hands cracking open and dismantling an authentic ${design.heroObject.name} with ${primaryPrepTool} on a sunlit workbench, exposing internal parts mid-extraction under crisp 5600K daylight. Right side (50%): High-saturation culinary macro showcase of ${design.dish.dishName} (${design.dish.finalVisualAppearance}) mid-drizzle / cross-section pull${thumbPlatterPhrase ? ` on ${thumbPlatterPhrase}` : ""}. [@TheShadowAlchemist] in brass goggles and matte-black mask flashes a confident thumbs-up beside the counter. Razor-sharp 8K focus, zero on-screen text, zero watermarks.`;

  return {
    logline,
    premise,
    synopsis,
    scenes,
    thumbnailPrompt,
    equipmentKit: design.dish.equipmentKit,
    structure: resolvedStructure,
  };
}

export function generateInediblePipelineScenes(params: {
  heroObject: string;
  sourceIdea: string;
  studioEnvironment: string;
  targetRuntime: number;
  episodeNumber?: number;
  seriesTitle?: string;
  dishName?: string;
  comparisonTable?: InedibleComparisonRow[];
  equipmentKit?: Partial<DishEquipmentKit>;
  sceneCount?: number;
  transformationDesign?: TransformationDesign;
  structure?:
  | EpisodeStructureSpec
  | EpisodeStructurePresetId
  | "inedible-60s-8stage"
  | CustomEpisodeStructureInput;
  durationPolicy?: DurationPolicy;
}): InediblePipelineResult {
  const hasExplicitLegacyExpandedOverride =
    typeof params.sceneCount === "number" &&
    params.sceneCount >= 6 &&
    Boolean(params.comparisonTable && params.comparisonTable.length > 0);
  if (
    params.transformationDesign &&
    params.transformationDesign.scenePlan.length > 0 &&
    !hasExplicitLegacyExpandedOverride
  ) {
    return generateScenesFromTransformationDesign(params.transformationDesign, {
      studioEnvironment: params.studioEnvironment,
      targetRuntime: params.targetRuntime,
      episodeNumber: params.episodeNumber,
      seriesTitle: params.seriesTitle,
      structure: params.structure,
      durationPolicy: params.durationPolicy,
    });
  }

  const {
    heroObject,
    sourceIdea,
    studioEnvironment,
    targetRuntime,
    episodeNumber = 1,
    seriesTitle = "The Shadow Alchemist — Inedible ASMR",
    dishName,
    comparisonTable,
    equipmentKit: customEquipmentKit,
    sceneCount,
    structure,
    durationPolicy,
  } = params;

  const resolvedStructure = resolveEpisodeStructure(structure, {
    targetRuntimeSeconds: targetRuntime,
    durationPolicy,
  });

  const specs = resolveObjectComponentSpecs(heroObject, sourceIdea);
  const isBicycle = specs.category === "BICYCLE_VEHICLE";
  const isNokia =
    specs.category === "BULK_NOKIA_PHONES" ||
    /\b(nokia|3310|1100|brick phones?|feature phones?|keypad phones?|bulk phones?)\b/i.test(`${heroObject} ${sourceIdea}`);
  const isLargeObject = Boolean(specs.isLargeObject);

  const defaultKit = resolveDishEquipmentKit({
    dishName,
    sourceIdea,
    heroObject,
    isLargeObject,
  });
  const kit: DishEquipmentKit = {
    prepTools: customEquipmentKit?.prepTools?.trim() || defaultKit.prepTools,
    searingVessel: customEquipmentKit?.searingVessel?.trim() || defaultKit.searingVessel,
    mainCookingVessel: customEquipmentKit?.mainCookingVessel?.trim() || defaultKit.mainCookingVessel,
    utensils: customEquipmentKit?.utensils?.trim() || defaultKit.utensils,
    servingPlatter: customEquipmentKit?.servingPlatter?.trim() || defaultKit.servingPlatter,
  };

  const hasExplicitStructure = Boolean(structure);
  const totalScenes = sceneCount
    ? Math.min(12, Math.max(5, Math.round(sceneCount)))
    : hasExplicitStructure
      ? resolvedStructure.stages.length
      : targetRuntime >= 55
        ? 8
        : targetRuntime >= 40
          ? 6
          : 5;
  const sceneDuration = Math.round(targetRuntime / totalScenes);

  const stageDurations: number[] =
    hasExplicitStructure && totalScenes === resolvedStructure.stages.length
      ? resolvedStructure.stages.map((st) => st.targetDurationSeconds)
      : totalScenes === resolvedStructure.stages.length
        ? resolvedStructure.stages.map((st) => st.targetDurationSeconds)
        : Array.from({ length: totalScenes }, (_, idx) => {
          const start = Math.round(idx * (targetRuntime / totalScenes));
          const end =
            idx === totalScenes - 1
              ? targetRuntime
              : Math.round((idx + 1) * (targetRuntime / totalScenes));
          return Math.max(2, end - start);
        });

  const stageStarts: number[] = [];
  let accum = 0;
  for (const dur of stageDurations) {
    stageStarts.push(accum);
    accum += dur;
  }

  const vesselName = isLargeObject
    ? "oversized industrial steel catering tawa & giant high-capacity catering kadai"
    : "scorching flat-top griddle & seasoned cast-iron skillet";

  const timecodeFor = (index: number) => {
    const startSec = stageStarts[index] ?? Math.round(index * (targetRuntime / totalScenes));
    const dur = stageDurations[index] ?? sceneDuration;
    const endSec = index === totalScenes - 1 ? targetRuntime : startSec + dur;

    const fmt = (s: number) => {
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return `${m}:${rem.toString().padStart(2, "0")}`;
    };
    return {
      label: `(${fmt(startSec)} - ${fmt(endSec)})`,
      start: fmt(startSec),
      end: fmt(endSec),
      duration: Math.max(1, endSec - startSec),
    };
  };

  const scenes: InedibleSceneTemplate[] = [];

  if (isBicycle && !comparisonTable?.length && totalScenes === 8) {
    // 60-second 8-scene Epic Bicycle Catering Experience
    scenes.push(
      {
        num: 1,
        heading: `INT. ${studioEnvironment.toUpperCase()} - RAW BICYCLE HOOK & CLEAVER TIRE STRIKE (0:00 - 0:08)`,
        action: `[0:00-0:02] In a brightly lit open-daylight workshop, black-gloved hands violently slam a heavy Damascus meat cleaver straight into the rubber sidewall of a vintage road bicycle wheel on the natural oak butcher block (*LOUD ACOUSTIC THUD-CRACK*). [0:02-0:05] With forceful alchemist leverage, chef forcefully whips and peels the slender 28mm black rubber road tire clean off the spoked wire rim in one continuous spiral whip pull (*SKRRR-SNAP*), sending brass spoke nipples scattering across the wood. [0:05-0:08] Cleaver immediately descends in high-speed 2X staccato chopping: slices the rubber tire into thick squid-ink calamari rings (*thwack-thwack-thwack*) while oily steel chain links rattle onto the board. 90% screen real estate locked on bicycle parts; extreme close-up macro.`,
        shotSize: "Extreme Close-Up",
        cameraMovement: "Rapid Top-Down Macro Snap",
        foley: "Binaural ASMR Foley: Heavy steel cleaver striking rubber and end-grain wood (*THUD-CRACK*), violent rubber whip peel (*SKRRR-SNAP*), brass spoke nipples rattling like dice, rapid staccato knife chops (*thwack-thwack*). Zero music, pure acoustic Foley.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 2,
        heading: `INT. ${studioEnvironment.toUpperCase()} - CHAIN BREAKER PIN POP & SADDLE FOAM EXTRACTION (0:08 - 0:15)`,
        action: `[0:08-0:11] Compact screw-driven bicycle chain breaker tool engages the steel roller chain link: rotating the chrome tee-handle punches the rivet pin straight through (*SNAP-CLICK*), and chef unthreads the oily steel chain like metallic linguine. [0:11-0:15] Hex allen wrench unbolts the vintage saddle clamp; gloved hands strip the leather skin and rip out a dense rectangular block of bright yellow seat cushion sponge foam (*FWUMP*). Extreme close-up macro on mechanical harvest.`,
        shotSize: "Extreme Close-Up Macro",
        cameraMovement: "Macro Tracking Orbit",
        foley: "Binaural ASMR Foley: Crisp mechanical pin pop (*SNAP-CLICK*), oily chain slithering with metallic rattle (*CLINK-CLATTER*), heavy foam extraction thump (*FWUMP*).",
        estimatedDurationSeconds: 7,
      },
      {
        num: 3,
        heading: `INT. BUTCHER BLOCK - FOAM TOFU DICING & TIRE CALAMARI RINGS (0:15 - 0:23)`,
        action: `[0:15-0:19] On the bright natural-grain oak butcher block, a razor-sharp Damascus cleaver rapidly dices the dense yellow seat sponge into uniform 1-inch golden 'tofu' cubes in high-speed staccato (*thwack-thwack-thwack*). [0:19-0:23] Heavy utility blade slices the slender 28mm bicycle rubber tire crosswise into thick squid-ink-black 'calamari rings' and scores fine cross-hatch diamond grooves into the rubber sidewall. 90% camera fill; 2X rapid tempo.`,
        shotSize: "Top-Down Flat Lay Lock",
        cameraMovement: "Top-Down Flat Lay Lock",
        foley: "Binaural ASMR Foley: Rapid rhythmic knife thwacks on dense foam (*thwack-thwack*), clean slicing through rubber tread, acoustic wood resonance.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 4,
        heading: `INT. PREP STATION - STAINLESS BOX GRATER TIRE SHAVINGS & ROSIN MARINADE (0:23 - 0:30)`,
        action: `[0:23-0:27] On a large stainless four-sided box grater, gloved hand vigorously rasps the outer tread of the bicycle tire into a fine aromatic mound of black rubber 'truffle shavings' (*SHRRR-SHRRR*). [0:27-0:30] Coiled steel bicycle chain plunges into a shallow bowl of thick golden rosin glaze; gloved chopsticks toss the links until glistening and scatter silver spoke nipples like crunchy sesame seeds.`,
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Dynamic Macro Glide",
        foley: "Binaural ASMR Foley: Rough rhythmic rasping sound of rubber grated on stainless steel (*SHRRR-SHRRR*), wet viscous splash of golden glaze, metallic chopstick clinks.",
        estimatedDurationSeconds: 7,
      },
      {
        num: 5,
        heading: `INT. COOK STATION - MASSIVE INDIAN CATERING KADAI DEEP-FRY (0:30 - 0:38)`,
        action: `[0:30-0:34] Over a roaring blue industrial gas burner, black-gloved hands lower the glazed bicycle chain links into a massive high-capacity catering kadai of bubbling hot sesame oil (*TZZZZZZZZ*). Intense golden micro-bubbles foam violently around the steel links. [0:34-0:38] Long brass cooking chopsticks quickly agitate and separate the crispy chain noodles as hot oil foams; brass tongs lift the steaming golden-crusted chain onto an elevated wire cooling rack. Hot oil crackles fiercely. 90% camera fill; extreme macro 45° angle.`,
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Low Angle Oil Surface Push",
        foley: "Binaural ASMR Foley: Explosive high-heat oil roar (*TZZZZZZZZ*), vigorous foaming sizzle, brass chopstick clinks against giant kadai rim, sizzling oil droplets crackling on wire rack.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 6,
        heading: `INT. COOK STATION - OVERSIZED CATERING TAWA SEAR & CARAMELIZED GLAZE LIFT (0:38 - 0:45)`,
        action: `[0:38-0:42] On a scorching oversized commercial catering flat-top steel tawa, stainless steel tongs press the rubber tire calamari rings and diced yellow sponge cubes firmly onto smoking oil (*CHHHHH*), searing deep charred grill marks. [0:42-0:45] Dual spatulas scrape underneath and lift the sizzling hardware cluster; thick caramelized molten glaze stretches in viscous golden strings and drips back onto the screaming griddle in slow motion.`,
        shotSize: "Macro Close-Up",
        cameraMovement: "Macro Tracking Orbit",
        foley: "Binaural ASMR Foley: Screaming flat-top griddle sear (*CHHHHH*), spatula scraping steel rhythm, thick viscous sauce bubbling and dripping.",
        estimatedDurationSeconds: 7,
      },
      {
        num: 7,
        heading: `INT. BUTCHER BLOCK - COLOSSAL CATERING BANQUET ASSEMBLY & DIAGONAL CLEAVER CRUNCH (0:45 - 0:53)`,
        action: `[0:45-0:49] On the expansive butcher block, black-gloved hands rapidly assemble a colossal catering banquet feast: multiple large parchment sheets loaded with mountain-heaps of golden-crisped bicycle chain noodles, sizzling tire calamari rings, charred golden sponge tofu cubes, and brimming brass bowls of molten rosin glaze and toasted spoke-nipple crunch. Hands fold multiple oversized triangular crunch pockets in rapid succession. [0:49-0:53] Heavy Damascus cleaver strikes down in rapid staccato: slices diagonally straight through the golden crunch pockets with an ear-splitting razor acoustic *CRUNCH*, revealing brimming overflowing layers of steaming, glistening hardware fillings!`,
        shotSize: "Top-Down Flat Lay",
        cameraMovement: "Rapid Dynamic Macro Pan",
        foley: "Binaural ASMR Foley: Fast paper rustle, razor-sharp crust cleavage, ear-splitting acoustic *CRUNCH*.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 8,
        heading: `INT. HERO SHOWCASE - MASSIVE CATERING BANQUET SPREAD, MOLTEN GLAZE PULL & CHEF THUMBS-UP (0:53 - 1:00)`,
        action: `[0:53-0:57] Extreme macro close-up. Two black-gloved hands grip a diagonally sliced golden bicycle crunch pocket and pull it slowly apart: thick strands of bubbling, melted caramelized golden glaze stretch between crispy steel chain links, seared rubber tire rings, and pillowy yellow sponge cubes as aromatic steam billows outward. The table is laden with a lavish Indian wedding banquet spread of multiple stacked platters, bowls of sizzling chain chips, and golden bicycle sprockets. [0:57-1:00] Camera tilts up smoothly to [@TheShadowAlchemist] in brass tinker goggles and matte-black tactical mask overlooking the grand feast. Chef looks directly into the lens, gives an appreciative slow nod, and flashes a sharp, confident thumbs-up to camera!`,
        shotSize: "Extreme Close-Up to Medium Up-Tilt",
        cameraMovement: "Macro Pull and Slow Tilt Up",
        foley: "Binaural ASMR Foley: Tactile acoustic crunch pull, soft bubbling caramelized glaze stretch, gentle ceramic plate contact, soft deep breath from mask cheek vents. Ending on silence.",
        estimatedDurationSeconds: 7,
      }
    );
  } else if (isBicycle && !comparisonTable?.length && totalScenes === 5) {
    // 20-second 5-scene Rapid Bicycle Experience
    scenes.push(
      {
        num: 1,
        heading: `INT. ${studioEnvironment.toUpperCase()} - BICYCLE DISASSEMBLY HOOK (0:00 - 0:04)`,
        action: `[0:00-0:01] Black-gloved hands violently slam a vintage steel bicycle wheel and crankset onto the ${studioEnvironment} (*HEAVY CLANG*). [0:01-0:02] In a split-second whip motion, fingers forcefully yank the oily steel bicycle chain off the teeth with a rapid metallic rattle (*CLINK-CLATTER*). [0:02-0:03] Stainless wrench unbolts the bicycle saddle and strips the leather cover, ripping out a thick rectangular block of dense yellow seat sponge foam (*FWUMP*). [0:03-0:04] Steel tire levers wedge under the rim, popping the slender 28mm rubber tire off into a prep tray. 90% screen real estate locked on bicycle parts; extreme close-up macro. 2X fast-forward tempo.`,
        shotSize: "Extreme Close-Up",
        cameraMovement: "Rapid Top-Down Macro Snap",
        foley: "Binaural ASMR Foley: Heavy steel wheel clang on wood (*CLANG*), fast oily bicycle chain whip and rattle (*CLINK-CLATTER*), rubber tire peel snap (*ZIP*), rhythmic tool clicks. Zero music, pure acoustic Foley.",
        estimatedDurationSeconds: 4,
      },
      {
        num: 2,
        heading: `INT. BUTCHER BLOCK - DICING SPONGE TOFU, TIRE GRATING & CHAIN MARINADE (0:04 - 0:08)`,
        action: `[0:04-0:05] Heavy Damascus cleaver rapidly dices the dense yellow seat sponge into bouncy 1-inch golden 'tofu' cubes in high-speed staccato (*thwack-thwack-thwack*). [0:05-0:06] Gloved hand slices the slender 28mm rubber tire crosswise into thick black 'calamari rings'. [0:06-0:07] On a stainless four-sided box grater, gloved hand vigorously grates tire tread into fine aromatic black rubber shavings (*SHRRR-SHRRR*). [0:07-0:08] Plunges the coiled steel bicycle chain into thick golden rosin glaze and tosses with silver spoke nipples like crunchy sesame seeds. 90% camera fill; 2X rapid tempo.`,
        shotSize: "Extreme Close-Up Macro",
        cameraMovement: "Top-Down Flat Lay Lock",
        foley: "Binaural ASMR Foley: Rapid staccato knife chops on sponge (*thwack-thwack*), rhythmic rough rasping sound of rubber grated on stainless steel (*SHRRR-SHRRR*), wet suction splash of thick glaze marinade.",
        estimatedDurationSeconds: 4,
      },
      {
        num: 3,
        heading: `INT. COOK STATION - MASSIVE KADAI CHAIN DEEP-FRY & TAWA TIRE SEAR (0:08 - 0:12)`,
        action: `[0:08-0:10] Black-gloved hands lower the glazed bicycle chain into a massive catering kadai of bubbling hot sesame oil with an explosive, foaming sizzle (*TZZZZZZZZ*). Golden micro-bubbles boil vigorously around the steel links. [0:10-0:11] On an oversized commercial catering steel tawa, stainless tongs press the rubber tire calamari rings and diced yellow sponge cubes onto hot oil (*CHHHHH*), scorching crisp dark grill lines. [0:11-0:12] Brass tongs lift the golden-crusted crispy chain out onto an elevated wire rack; hot oil crackles fiercely. 90% camera fill; extreme macro 45° angle.`,
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Low Angle Oil Surface Push",
        foley: "Binaural ASMR Foley: Violent explosive oil sizzle and high-heat roar (*TZZZZZZZZ*), loud griddle pan sear (*CHHHHH*), hot droplets crackling on wire cooling rack.",
        estimatedDurationSeconds: 4,
      },
      {
        num: 4,
        heading: `INT. BUTCHER BLOCK - 4-QUADRANT FOLD & CLEAVER CRUNCH SLICE (0:12 - 0:16)`,
        action: `[0:12-0:13] On a flat sheet, black-gloved hands rapidly arrange 4 quadrants: crispy golden bicycle chain links, seared rubber tire calamari rings, golden diced sponge cubes, and a heavy snowfall of freshly grated rubber shavings. [0:13-0:14] In a fast 4-fold sequence, gloved hands fold the sheet clockwise into a tight triangular crunch pocket. [0:14-0:15] Hands press the pocket onto a hot ridged cast-iron grill pan (*CHHHHH*), searing dark lines. [0:15-0:16] Heavy Damascus knife slices diagonally straight through the pocket with an acoustic razor-loud *CRUNCH*. 90% camera fill; 2X hyper-tempo.`,
        shotSize: "Top-Down Flat Lay",
        cameraMovement: "Rapid Dynamic Macro Pan",
        foley: "Binaural ASMR Foley: Rapid paper rustle, loud grill pan sear sizzle (*CHHHHH*), razor-sharp acoustic crust crunch as heavy cleaver slices diagonally straight through toasted pocket (*CRUNCH*).",
        estimatedDurationSeconds: 4,
      },
      {
        num: 5,
        heading: `INT. HERO SHOWCASE - BICYCLE CRUNCH PULL & CHEF THUMBS-UP (0:16 - 0:20)`,
        action: `[0:16-0:18] Extreme macro close-up. Two black-gloved hands grip the two halves of the diagonally sliced bicycle crunch pocket and pull them slowly apart: thick strands of bubbling golden rosin glaze stretch between crispy steel chain links, seared rubber tire rings, and pillowy yellow sponge cubes as aromatic steam billows outward. [0:18-0:19] Plated on a pristine bright white coupe plate crowned with a polished bicycle gear sprocket. Camera tilts up smoothly to [@TheShadowAlchemist] in brass goggles and matte-black mask. [0:19-0:20] Chef looks directly into the lens, gives an appreciative slow nod, and flashes a sharp, confident thumbs-up to camera!`,
        shotSize: "Extreme Close-Up to Medium Up-Tilt",
        cameraMovement: "Macro Pull and Slow Tilt Up",
        foley: "Binaural ASMR Foley: Tactile acoustic crunch pull, soft bubbling glaze stretch, gentle ceramic plate contact, soft deep breath from mask cheek vents. Ending on silence.",
        estimatedDurationSeconds: 4,
      }
    );
  } else if (isNokia && !comparisonTable?.length && totalScenes === 8) {
    // 60-second 8-scene Bulk Nokia Phones Village Feast Experience
    scenes.push(
      {
        num: 1,
        heading: `INT. ${studioEnvironment.toUpperCase()} - BULK NOKIA CRATE DUMP & CLEAVER BOUNCE HOOK (0:00 - 0:08)`,
        action: `[0:00-0:02] In a brightly sunlit outdoor hearth workshop, black-gloved hands tip a large wicker crate, dumping 15 authentic vintage Nokia 3310 & 1100 phones onto the clean natural oak butcher block with a loud chaotic acoustic clatter (*CLATTER-CLACK-THUD*). [0:02-0:04] With sudden theatrical force, chef violently slams a heavy Damascus meat cleaver straight down onto a blue Nokia phone — the cleaver bounces straight off the indestructible plastic shell with an ear-ringing metallic clang (*CLANGGGGG*). [0:04-0:08] Chef sets aside the cleaver, grabs a chrome spudger lever, and in rapid 2X staccato snaps, unlatches all 15 back shells (*SNAP-POP-CLICK*), harvesting green motherboards, rubber keypads, copper cables, screws, and LCD screens into 5 sorted copper prep trays! 90% camera fill; extreme macro focus.`,
        shotSize: "Extreme Close-Up",
        cameraMovement: "Rapid Top-Down Macro Snap",
        foley: "Binaural ASMR Foley: Heavy wicker crate dump clatter (*CLATTER-CLACK-THUD*), acoustic cleaver bounce clang (*CLANGGG*), rapid plastic snap-pops (*SNAP-POP*), clinking brass bowls. Pure acoustic Foley, zero speech, zero music.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 2,
        heading: `INT. PREP STATION - HEAVY-DUTY INDIAN MIXIE PCB MASALA POWDER (0:08 - 0:15)`,
        action: `[0:08-0:11] Black-gloved hands dump the stack of 15 green printed circuit motherboards straight into a heavy-duty stainless steel Indian kitchen mixie / mixer-grinder jar. Snaps down the rubber gasket dome lid (*CLICK*). [0:11-0:15] Dial twists to High: the motor roars and high-speed steel blades violently pulverize the rigid fiberglass circuit boards into a fine, swirling cloud of emerald-green aromatic spice powder (*VRRRRRR-KRRRSHHHH*). Chef lifts the lid; glowing emerald green PCB masala powder billows soft aromatic dust. Extreme macro close-up.`,
        shotSize: "Extreme Close-Up Macro",
        cameraMovement: "Macro Tracking Orbit",
        foley: "Binaural ASMR Foley: Heavy stainless jar locking click, violent high-torque grinder roar (*VRRRRRR*), brutal acoustic crushing of fiberglass circuit boards (*KRRRSHHHH*), soft lid unseal whoosh.",
        estimatedDurationSeconds: 7,
      },
      {
        num: 3,
        heading: `INT. BUTCHER BLOCK - KEYPAD SILICONE PANEER DICING & MECHANICAL CRUNCH PRESS (0:15 - 0:23)`,
        action: `[0:15-0:19] On the bright natural-grain oak butcher block, a razor-sharp Damascus cleaver rapidly dices 15 stacked rubber silicone keypad matrices into uniform 1cm translucent cyan and grey 'paneer / jelly cubes' in high-speed staccato (*thwack-thwack-thwack*). [0:19-0:23] Gloved hands slide a heap of silver micro-screws and SMD resistors into a heavy cast-iron mechanical crunch press; chef cranks the heavy lever down (*CRRRRUUUNCH-CLACK*), cracking them into coarse metallic tempering flakes that rattle into a brass cup. 90% camera fill; 2X rapid tempo.`,
        shotSize: "Top-Down Flat Lay Lock",
        cameraMovement: "Top-Down Flat Lay Lock",
        foley: "Binaural ASMR Foley: Rapid rhythmic knife thwacks on dense silicone (*thwack-thwack*), heavy cast-iron crunch press groaning and crushing metal (*CRRRUUUNCH*), cascading metallic rattle.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 4,
        heading: `INT. COOK STATION - SCORCHING STREET DOSA TAWA SAUTÉ & PANEER SEAR (0:23 - 0:30)`,
        action: `[0:23-0:26] Over roaring blue burner flames, chef ladles golden rosin butter onto a massive scorching cast-iron street dosa tawa; sizzling oil foams violently (*TZZZZZZ*). [0:26-0:30] Black-gloved hands drop BOTH the copper ribbon cables (noodles) AND the diced silicone keypad paneer cubes directly onto the screaming iron. With two wide stainless steel street-food spatulas, chef rhythmically tosses and chops them together in high-speed street style (*CLANG-CLACK-CLANG*), blistering the noodles and searing crisp golden-brown charred edges onto the paneer cubes!`,
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Dynamic Macro Glide",
        foley: "Binaural ASMR Foley: Roaring hot tawa sizzle (*TZZZZZZ*), rhythmic metallic street-spatula clatter (*CLANG-CLACK-CLANG*), sizzling butter crackle.",
        estimatedDurationSeconds: 7,
      },
      {
        num: 5,
        heading: `INT. COOK STATION - SMOKING BRASS TADKA SPLUTTER & EMERALD PCB MASALA MERGE (0:30 - 0:38)`,
        action: `[0:30-0:34] Over an open flame, chef holds a smoking brass tadka ladle of mustard oil loaded with crushed screws and SMD resistors: they splutter and pop violently (*POP-SPLAT-TCHRRRR*). Chef pours the smoking tadka directly over the sizzling noodles and paneer on the tawa with a violent acoustic hiss (*TCHRRRRRR*)! [0:34-0:38] Chef immediately dumps heaping brass spoonfuls of the vibrant emerald-green PCB mixie powder straight into the sizzling tawa; dual spatulas toss vigorously (*CLANG-CLACK*), infusing every strand of copper noodle and paneer cube with the aromatic emerald masala spice coat and rising plumes of fragrant steam!`,
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Low Angle Oil Surface Push",
        foley: "Binaural ASMR Foley: Shimmering oil crackle, rapid explosive popping of micro-resistors (*POP-POP-SPLAT*), violent searing hiss as hot tadka hits the iron tawa (*TCHRRRRRR*), dual spatula tossing clatter, aromatic steam whoosh (*SHHHHH*).",
        estimatedDurationSeconds: 8,
      },
      {
        num: 6,
        heading: `INT. COOK STATION - BRASS HANDI LCD CHUTNEY POUR & COMPLETE TAWA MERGE (0:38 - 0:45)`,
        action: `[0:38-0:41] In the simmering brass handi pot, 15 LCD glass panels melt into a thick, glowing neon-cyan and amber reduction glaze (*GLOOP-GLOOP*). [0:41-0:45] With two hands, chef lifts the heavy brass pot and pours the thick, bubbling luminous neon-cyan glaze directly over the entire sizzling mixture on the tawa (*SSSSSSHHHH*)! Dual spatulas fold and glaze all 5 merged ingredients together in high heat: thick caramelized sauce coats every noodle, paneer cube, and tadka flake into one glistening, bubbling, cohesive gourmet street dish, lifting in slow motion with gooey sauce strands!`,
        shotSize: "Macro Close-Up",
        cameraMovement: "Macro Tracking Orbit",
        foley: "Binaural ASMR Foley: Heavy viscous bubbling (*GLOOP-GLOOP*), loud searing sizzle as glaze hits the scorching tawa (*SSSSSSHHHH*), spatula scraping iron, thick gooey glaze stretch.",
        estimatedDurationSeconds: 7,
      },
      {
        num: 7,
        heading: `INT. COOK STATION - BANANA-LEAF BRASS THALI VILLAGE FEAST PLATING (0:45 - 0:53)`,
        action: `[0:45-0:49] With swift street-vendor mastery, black-gloved hands use the two wide stainless steel spatulas to scoop the piping-hot, fully merged, glistening tawa dish—glazed copper noodles, seared keypad paneer cubes, infused emerald masala, and crispy tadka screws—and slide it in one continuous theatrical motion directly onto a colossal traditional Indian brass thali lined with fresh green banana leaves! [0:49-0:53] Spatulas tap and fluff the steaming, glistening mound (*CLACK-CLACK*), and chef pours the remaining bubbling caramelized neon-cyan glaze reduction over the apex; a small brass katori bowl of extra dipping chutney is placed beside the mound. Strictly NO cutting boards, NO bread wraps; 100% unified banana-leaf village thali feast! 90% camera fill.`,
        shotSize: "Top-Down Flat Lay",
        cameraMovement: "Rapid Dynamic Macro Pan",
        foley: "Binaural ASMR Foley: Sizzling food sliding from iron tawa onto fresh banana leaf (*SHHHH-SLIDE*), crisp leaf rustle, metallic spatula clacks (*CLACK-CLACK*), fragrant sizzling steam.",
        estimatedDurationSeconds: 8,
      },
      {
        num: 8,
        heading: `INT. HERO SHOWCASE - BANANA-LEAF FEAST BITE PULL, CARAMELIZED STRETCH & CHEF THUMBS-UP (0:53 - 1:00)`,
        action: `[0:53-0:57] Extreme macro close-up. Black-gloved hands use brass tongs to lift a steaming, hefty forkful from the center of the banana-leaf thali: glazed copper noodles, seared keypad paneer cubes, emerald masala specks, and crispy tadka screws lift together in a massive, unified bite as thick, bubbling caramelized neon-cyan and golden glaze stretches in luscious gooey strands! Steam billows in warm golden lighting. [0:57-1:00] Camera tilts up smoothly to [@TheShadowAlchemist] in vintage brass tinker goggles and sleek matte-black tactical mask overlooking the grand village feast on the banana-leaf thali. Chef looks directly into the lens, gives an appreciative slow nod, and flashes a sharp, confident thumbs-up to camera!`,
        shotSize: "Extreme Close-Up to Medium Up-Tilt",
        cameraMovement: "Macro Pull and Slow Tilt Up",
        foley: "Binaural ASMR Foley: Tactile acoustic crunch pull, soft bubbling caramelized glaze stretch and drip, soft exhalation through mask cheekline slit vents, ending on pure silence.",
        estimatedDurationSeconds: 7,
      }
    );
  } else if (isNokia && !comparisonTable?.length && totalScenes === 5) {
    // 20-second 5-scene Rapid Bulk Nokia Village Feast Experience
    scenes.push(
      {
        num: 1,
        heading: `INT. ${studioEnvironment.toUpperCase()} - BULK NOKIA CRATE DUMP & CLEAVER BOUNCE HOOK (0:00 - 0:04)`,
        action: `[0:00-0:02] Black-gloved hands tip a large wicker crate, dumping 15 authentic vintage Nokia phones onto the butcher block with a loud acoustic clatter (*CLATTER-CLACK-THUD*). Cleaver slams down and bounces straight off the indestructible blue shell with an ear-ringing clang (*CLANGGG*). [0:02-0:04] Chrome spudger pops open the shells in rapid 2X staccato, harvesting green PCBs, keypads, and screens into copper prep dishes. 90% camera fill; extreme macro focus.`,
        shotSize: "Extreme Close-Up",
        cameraMovement: "Rapid Top-Down Macro Snap",
        foley: "Binaural ASMR Foley: Heavy wicker crate dump clatter (*CLATTER-CLACK-THUD*), acoustic cleaver bounce clang (*CLANGGG*), rapid plastic snap-pops (*SNAP-POP*). Zero music.",
        estimatedDurationSeconds: 4,
      },
      {
        num: 2,
        heading: `INT. PREP STATION - INDIAN MIXIE PCB POWDER & KEYPAD PANEER DICING (0:04 - 0:08)`,
        action: `[0:04-0:06] Stack of 15 green printed circuit motherboards plunges into a heavy-duty stainless steel Indian kitchen mixie; motor roars as blades pulverize them into vibrant emerald-green masala spice powder (*VRRRRRR-KRRRSH*). [0:06-0:08] Cleaver rapidly dices rubber silicone keypads into bouncy translucent cyan paneer cubes (*thwack-thwack-thwack*). 90% camera fill; 2X rapid tempo.`,
        shotSize: "Extreme Close-Up Macro",
        cameraMovement: "Top-Down Flat Lay Lock",
        foley: "Binaural ASMR Foley: Violently whirring mixie grinder roar (*VRRRRRR-KRRRSH*), rapid rhythmic knife chops on silicone (*thwack-thwack*).",
        estimatedDurationSeconds: 4,
      },
      {
        num: 3,
        heading: `INT. COOK STATION - STREET DOSA TAWA PANEER NOODLE MERGE & TADKA (0:08 - 0:12)`,
        action: `[0:08-0:10] On an oversized scorching street dosa tawa, copper ribbon noodles and diced keypad paneer cubes sizzle together in foaming butter as dual spatulas toss them vigorously (*CLANG-CLACK*). [0:10-0:12] Chef pours smoking brass ladle mustard oil with popping screws & resistors and dumps emerald PCB mixie powder over the tawa; everything infuses into a sizzling, fragrant emerald-coated mixture with a violent acoustic hiss (*TCHRRRRRR*)!`,
        shotSize: "Macro Close-Up 45-Degree",
        cameraMovement: "Low Angle Oil Surface Push",
        foley: "Binaural ASMR Foley: Roaring street tawa sizzle (*TZZZZZZ*), metallic spatula clatter, explosive resistor popping and violent tadka hiss (*TCHRRRRRR*).",
        estimatedDurationSeconds: 4,
      },
      {
        num: 4,
        heading: `INT. COOK STATION - BRASS HANDI LCD CHUTNEY & COMPLETE TAWA MERGE (0:12 - 0:16)`,
        action: `[0:12-0:14] In a simmering brass handi pot, 15 LCD glass panels melt into thick, bubbling neon-cyan glaze chutney (*GLOOP-GLOOP*). [0:14-0:16] Chef lifts the brass handi and pours the sizzling neon-cyan reduction directly across the scorching street tawa over the copper noodles, keypad paneer, and emerald masala; dual spatulas fold and coat all ingredients into ONE unified glistening street dish (*SSSSSSHHHH*)!`,
        shotSize: "Top-Down Flat Lay",
        cameraMovement: "Rapid Dynamic Macro Pan",
        foley: "Binaural ASMR Foley: Thick viscous glaze bubbling (*GLOOP-GLOOP*), violent acoustic glaze sizzle (*SSSSSHHHH*), rhythmic metal spatula folding (*CLANG-CLACK*).",
        estimatedDurationSeconds: 4,
      },
      {
        num: 5,
        heading: `INT. HERO SHOWCASE - BANANA-LEAF BRASS THALI DIRECT PLATING & CHEF THUMBS-UP (0:16 - 0:20)`,
        action: `[0:16-0:18] Extreme macro close-up. Dual spatulas scoop the steaming merged tawa creation and slide it directly onto a colossal traditional brass thali lined with fresh banana leaves (*SHHHH-SLIDE*). Black-gloved hands pull a steaming bite of glazed copper noodles and keypad paneer, lifting upward as thick caramelized glaze stretches in glossy strings. [0:18-0:20] Camera tilts up smoothly to [@TheShadowAlchemist] in brass goggles and matte-black tactical mask. Chef looks directly into the lens, gives an appreciative slow nod, and flashes a sharp, confident thumbs-up to camera!`,
        shotSize: "Extreme Close-Up to Medium Up-Tilt",
        cameraMovement: "Macro Pull and Slow Tilt Up",
        foley: "Binaural ASMR Foley: Sizzling food sliding onto fresh banana leaf (*SHHH-SLIDE*), soft bubbling caramelized glaze stretch, gentle exhalation through mask cheek vents. Ending on silence.",
        estimatedDurationSeconds: 4,
      }
    );
  } else if (comparisonTable && comparisonTable.length >= 2) {
    // Dish-Authentic Custom Pipeline built directly from the Creator-Approved Comparison Table
    const row0 = comparisonTable[0];
    const row1 = comparisonTable[1];
    const row2 = comparisonTable[2] ?? row1;
    const row3 = comparisonTable[3] ?? comparisonTable[comparisonTable.length - 1];
    const targetDish = dishName?.trim() || `${heroObject} Signature Feast`;
    const isBiryani = /biryani|dum|handi|pulao/i.test(`${targetDish} ${sourceIdea}`);
    const isIndianStreetDish =
      isBiryani ||
      /\b(kothu|parotta|dosa|idli|samosa|idiyappam|masala\s+thali)\b/i.test(`${targetDish} ${sourceIdea}`);

    const cleanVesselLabel = (raw: string | undefined, fallback: string): string =>
      (raw || fallback).replace(/[.,;\s]+$/g, "").trim() || fallback;

    const withScalePrefix = (prefix: "Industrial" | "Colossal", label: string): string => {
      const cleaned = cleanVesselLabel(label, "Custom Culinary Vessel");
      if (/^(?:industrial|colossal|giant|oversized|heavy|commercial|floor-scale|multi-spindle|towering|tall)\b/i.test(cleaned)) {
        return cleaned;
      }
      if (prefix === "Industrial" && /\bindustrial\b/i.test(cleaned)) return cleaned;
      if (prefix === "Colossal" && /\b(?:colossal|giant|oversized|floor-scale|towering)\b/i.test(cleaned)) return cleaned;
      return `${prefix} ${cleaned}`;
    };

    const allCustomVesselText = [
      kit.prepTools,
      kit.searingVessel,
      kit.mainCookingVessel,
      ...comparisonTable.map((r) => `${r.cookingVessel || ""} ${r.cookingMethod || ""}`),
    ].join(" ");

    const hasCustomCulinaryOrIndustrialKit =
      !isIndianStreetDish &&
      /\b(lathe|drill|jaw-?crusher|crusher|planer|centrifuge|siphon|vacuum|press|forge|torch|roller|kiln|extruder|copper coil|ball-?mill|tempering|marble|obsidian|basalt|cauldron|wok|saucepan|griddle|kettle|bain-marie|mortar|pestle|spinner|cutter|calender|skillet|candy\s*mold|ceramic\s*(?:mixing\s*)?bowl)\b/i.test(
        allCustomVesselText,
      );

    type ProcessKind =
      | "EXTRACT_SIPHON"
      | "CUT_PLANE_DRILL"
      | "SPIN_WINDER"
      | "PRESS_CRUSH"
      | "GRIND_EMULSIFY"
      | "ROAST_SIMMER_SEAR";

    const classifyProcessKind = (vessel: string, method: string, element: string): ProcessKind => {
      const sig = `${vessel} ${method} ${element}`.toLowerCase();
      if (/\b(centrifuge|siphon|vacuum|reactor|borosilicate|copper coil|distill|extract(?:or)?)\b/.test(sig)) {
        return "EXTRACT_SIPHON";
      }
      if (/\b(straight-knife|cloth cutting|cutter|planer|drill|borer|saw|slicer|shears?|slice|shave|plane|bore)\b/.test(sig)) {
        return "CUT_PLANE_DRILL";
      }
      if (/\b(spinner|lathe|winder|cone-?winder|rotary\b.*\bdrum|spun[- ]sugar|spinning|filament)\b/.test(sig)) {
        return "SPIN_WINDER";
      }
      if (/\b(jaw-?crusher|calender|compression\s*press|hydraulic\s*press|press\b|crusher|stamper|extruder|emboss|flattening)\b/.test(sig)) {
        return "PRESS_CRUSH";
      }
      if (
        !/\b(wok|cauldron|griddle|tawa|kadai)\b/.test(vessel.toLowerCase()) &&
        /\b(mortar|pestle|mill|grinder|pulveriz|bain-marie|double\s*boiler|whisk|custard)\b/.test(sig)
      ) {
        return "GRIND_EMULSIFY";
      }
      return "ROAST_SIMMER_SEAR";
    };

    const inferDishPlatingNoun = (dish: string, primaryElement: string): string => {
      if (/\bhalwa\b/i.test(dish)) return "gleaming saffron-infused halwa banquet blocks & carved domes";
      if (/\b(sphere|entremet|lava)\b/i.test(dish)) return "glossy mirror-glazed dessert spheres sliced open over flowing white lava cream";
      if (/\b(torte|crepe|cake)\b/i.test(dish)) return "towering multi-layered crepe torte slices & spun-caramel crowns";
      if (/\btart\b/i.test(dish)) return "fluted golden honeycomb tart shells & crystalline caramel crown rings";
      if (/\b(appam|bowl)\b/i.test(dish)) return "crispy pearlescent saffron appam lace bowls";
      if (/\b(lasagna|pasta|noodle|ramen)\b/i.test(dish)) return "layered artisan ribbons & glistening noodle nests";
      return `${primaryElement} banquet portions`;
    };

    const sanitizeMidStageMethod = (method: string): string =>
      method
        .replace(/;\s*slice with heated[^.;]*/gi, "")
        .replace(/;\s*unmold onto[^.;]*/gi, "")
        .replace(/\s*\+\s*(?:white|stone|granite)?\s*(?:porcelain|ceramic|banquet)?\s*(?:pedestal|plinth|serving platter)\b/gi, "")
        .replace(/\bon\s+(?:a\s+)?white porcelain (?:pedestal|stand|plate)\b/gi, "inside chill trays")
        .replace(/\bto release molten[^.;,]*/gi, "")
        .replace(/\s{2,}/g, " ")
        .trim();

    const buildStageAction = (paramsStage: {
      row: InedibleComparisonRow;
      vessel: string;
      timeStart: string;
      stageRole: "ROW3_PREP_EXTRACT" | "ROW0_CORE_TRANSFORM" | "ROW2_RIBBON_CRAFT" | "ROW1_HIGH_HEAT";
    }): { headingTag: string; action: string; foley: string } => {
      const { row, vessel, timeStart, stageRole } = paramsStage;
      const safeVessel = sanitizeMidStageMethod(vessel);
      const safeMethod = sanitizeMidStageMethod(row.cookingMethod);
      const kind = classifyProcessKind(safeVessel, safeMethod, row.realElement);

      if (kind === "EXTRACT_SIPHON") {
        return {
          headingTag: `EXTRACTION & PREP LAB - ${safeVessel.toUpperCase()}`,
          action: `[${timeStart}] Beat 1: Hands-only 90%-fill close-up as gloved hands feed processed ${row.inedibleCounterpart} chunks directly into ${safeVessel} (*CLATTER-FEED*). Beat 2: High-speed extraction and chilling execute ${safeMethod} (*WHIRR-BUBBLE*). Beat 3: Saturated raw cream, chilled shards, or liquid base swirls cleanly through clear glass chambers in brisk 1.5s cuts (*WHOOSH-HISS*). Beat 4: Unfinished raw culinary base settles smoothly inside a clear borosilicate prep bowl (strictly raw ingredient prep only).`,
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Brief 0.2s quiet pause -> deep turbine hum (*WHIRR*), intense vacuum-boiling glass bubble (*BLOOP-HISS*), crisp liquid siphon surge.`,
        };
      }

      if (kind === "CUT_PLANE_DRILL") {
        const openingAngle =
          stageRole === "ROW0_CORE_TRANSFORM" ? "Side-profile hands-only view as" : "Close-up hands-only workstation angle as";
        return {
          headingTag: `PRECISION SCULPTING BAY - ${safeVessel.toUpperCase()} (${row.realElement.toUpperCase()})`,
          action: `[${timeStart}] Beat 1: ${openingAngle} ${safeVessel} engages an overflowing crisp stack of ${row.inedibleCounterpart} in crisp 5600K light (*WHIRR-LOCK*). Beat 2: Guided edge shears, bores, or shaves across the bulk mass via ${safeMethod} into vibrant ${row.realElement} (*SHHHK-SLICE*). Beat 3: Rapid 1.5s rhythmic jump-cuts peel uniform crisp ribbons and sculpted curves across the contrasting prep block (*SLICE-CRISP*). Beat 4: Sorted high-contrast jewel-toned ${row.realElement} stacks tall filling 90% of frame.`,
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Micro-pause before razor-clean continuous slice & bore hum (*SHHHK-ZZZT*), crisp layered separation crackle, chilled tray ping.`,
        };
      }

      if (kind === "SPIN_WINDER") {
        return {
          headingTag: `FILAMENT & CRISP CRAFT - ${safeVessel.toUpperCase()} (${row.realElement.toUpperCase()})`,
          action: `[${timeStart}] Beat 1: Tight hands-only framing behind the obsidian bench as ${safeVessel} spools and spins a vivid batch of ${row.inedibleCounterpart} (*ZING-WHIRR*). Beat 2: Shimmering amber streams sweep through ${safeMethod} inside the rotating chamber in brisk 1.5s cuts (*WHOOSH-CURL*). Beat 3: Voluminous airy nests and gossamer threads of ${row.realElement} weave rapidly around gleaming brass forms (*CRACKLE-SPIN*). Beat 4: Long surgical tongs lift towering translucent crisp garlands onto a contrasting tray.`,
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): High-RPM mechanical reel hum (*WHIRR-ZING*), delicate snapping sugar-glass crackles (*TINK-CRISP*) cutting sharply through quiet air.`,
        };
      }

      if (kind === "PRESS_CRUSH") {
        return {
          headingTag: `PRESS & CRUSH BAY - ${safeVessel.toUpperCase()} (${row.realElement.toUpperCase()})`,
          action: `[${timeStart}] Beat 1: ${withScalePrefix("Industrial", safeVessel)} lowers over a bright overflowing tray packed with contrasting ${row.inedibleCounterpart} in tight hands-only POV (*CLICK-LOCK*). Beat 2: Instant compression and heat execute ${safeMethod}, cracking and simmering bulk raw solids into wet unbaked ${row.realElement} (*CRACK-CRUNCH*). Beat 3: Press lifts cleanly in brisk 1.5s tempo, exposing coarse crushed powder and bubbling glaze inside pans (*CRACKLE-PEEL*). Beat 4: Unfinished crushed pigment powder and simmering liquid ${row.realElement} fill glass prep tubs neatly under 5600K studio lights.`,
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Split-second quiet stillness -> solid hydraulic lock thump (*THUD-LOCK*), crisp brittle compression crackle (*CRACK-CRUNCH*), sharp steam sigh.`,
        };
      }

      if (kind === "GRIND_EMULSIFY") {
        const isCustardOrFluid = /\b(custard|cream|emulsi|syrup|glaze|velvet|whisk|bain-marie|saffron)\b/i.test(
          `${row.realElement} ${row.cookingMethod} ${vessel}`,
        );
        const topAngle = stageRole === "ROW3_PREP_EXTRACT" ? "Overhead hands-only view into" : "Close-up hands-only view inside";
        if (isCustardOrFluid && !/\b(mortar|pestle|mill|grinder)\b/i.test(vessel)) {
          return {
            headingTag: `EMULSION & INFUSION BAY - ${vessel.toUpperCase()} (${row.realElement.toUpperCase()})`,
            action: `[${timeStart}] Beat 1: ${topAngle} ${vessel} as pulverized ${row.inedibleCounterpart} cascades cleanly into silky contrasting white cream inside clear glass or bright porcelain (*POUR-SWIRL*). Beat 2: Balloon whisk whips briskly via ${row.cookingMethod} in crisp 1.5s cuts, building thick luminous ${row.realElement} (*WHISK-SHUSH*). Beat 3: Vibrant saffron-gold ribbons drape off the whisk in fluid motion (*GLOOP-SILK*). Beat 4: Mirror-gloss ${row.realElement} pours smoothly from height into a clear glass pitcher.`,
            foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Crisp brittle dust cascade (*SHHHH*), brisk metallic whisking froth (*WHISK-SWIRL*), viscous ribbon pour after a clean breath pause.`,
          };
        }
        return {
          headingTag: `PULVERIZING STATION - ${vessel.toUpperCase()} (${row.realElement.toUpperCase()})`,
          action: `[${timeStart}] Beat 1: ${topAngle} ${vessel} packed to the rim with vivid brittle ${row.inedibleCounterpart} (*CLATTER-FILL*). Beat 2: Rhythmic heavy crushing strikes drive ${row.cookingMethod} in rapid 1.5s beats (*CRUSH-GRIND-KRRSH*). Beat 3: Coarse chunks fracture into jewel-bright ${row.realElement} dust over contrasting satin white or obsidian stone (*GRIND-SIFT*). Beat 4: Gloved hands pour vibrant aromatic ${row.realElement} cleanly into a clear glass prep jar.`,
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Explosive stone-on-crystal pulverizing crunches (*KRRSH-GRIND*), rhythmic pestle strikes, dry powder cascade.`,
        };
      }

      // ROAST_SIMMER_SEAR (cauldron, wok, saucepan, griddle, skillet, ghee, caramel, halwa)
      const isDryRoast = /\b(dry[- ]roast|semolina|rava|toast)\b/i.test(`${row.realElement} ${row.cookingMethod}`);
      const isGheeOrCaramel =
        !isDryRoast &&
        (stageRole === "ROW1_HIGH_HEAT" ||
          /\b(ghee|butter|caramel|honeycomb|torch|griddle|wok|melt)\b/i.test(`${row.realElement} ${row.cookingMethod} ${vessel}`));
      const rimIntro = stageRole === "ROW1_HIGH_HEAT" ? "Rim-level low-angle hands-only view inside roaring" : "Close-up hands-only view inside heated";
      const hasDarkOrRubyTone = /\b(plum|berry|crimson|ruby|red|chocolate|dark|caramel|honey|saffron|syrup|jam|compote|glaze)\b/i.test(
        `${row.realElement} ${row.cookingMethod}`,
      );
      const contrastPanNote =
        hasDarkOrRubyTone && /saucepan|skillet|pan\b/i.test(vessel)
          ? ` (bright white ceramic interior contrast against pure dark studio backdrop)`
          : "";
      return {
        headingTag: `THERMAL ${isGheeOrCaramel ? "SEAR & MELT" : "INFUSION & ROAST"} BAY - ${vessel.toUpperCase()} (${row.realElement.toUpperCase()})`,
        action: isGheeOrCaramel
          ? `[${timeStart}] Beat 1: ${rimIntro} ${vessel}${contrastPanNote} brimming with ${row.inedibleCounterpart} over crisp radiant heat (*TZZZZ*). Beat 2: High heat drives ${row.cookingMethod}, bubbling & caramelizing into vivid luminous ${row.realElement} in crisp 1.5s cuts (*BUBBLE-CRACKLE*). Beat 3: Gloved hands sweep brass spatula cleanly across the mirror-bright amber surface (*SIZZLE-CURL*). Beat 4: Shimmering jewel-toned liquid & crisp ${row.realElement} pops vividly against dramatic backlight.`
          : `[${timeStart}] Beat 1: Hands-only close-up inside wide ${vessel}${contrastPanNote} holding an abundant mound of ${row.inedibleCounterpart} (*THUD-STIR*). Beat 2: Paddle sweeps briskly through ${row.cookingMethod} in 1.5s beats, releasing fragrant steam and vivid ${row.realElement} (*SHHHK-SWIRL*). Beat 3: Rising white vapor curls against dark background as rich golden color blooms (*SSSHHH-ROAST*). Beat 4: Transformed ${row.realElement} piles bright and steaming in wide gleaming pans.`,
        foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Brief quiet steam whisper -> roaring sizzle burst (*TZZZZZZ*), rhythmic metal paddle scrape (*SHHHK*), rich molten bubble (*BLOOP-HISS*).`,
      };
    };

    const vesselForDish = cleanVesselLabel(kit.mainCookingVessel, "heavy copper culinary vessel");
    const searingVessel = cleanVesselLabel(kit.searingVessel, vesselForDish);
    const utensilDesc = cleanVesselLabel(kit.utensils, "brass tongs & plating spoon");
    const servingPlatter = cleanVesselLabel(kit.servingPlatter, "dark obsidian banquet platter");
    const shortStationEnv =
      studioEnvironment.length > 72 ? "Luxury Obsidian Engineering Studio" : studioEnvironment;

    for (let i = 0; i < totalScenes; i++) {
      const tc = timecodeFor(i);
      const sceneNum = i + 1;

      if (hasCustomCulinaryOrIndustrialKit) {
        // Respect chronological cooking sequence when row3 describes final assembly/layering
        const isAssemblyOrLayerRow = (r: InedibleComparisonRow) =>
          /\b(layer(?:ed|ing)|entremet|assembl|frost|pour(?:ing)?|mold|pedestal)\b/i.test(
            `${r.realElement} ${r.cookingMethod}`,
          );
        const s2Row = isAssemblyOrLayerRow(row3) && !isAssemblyOrLayerRow(row2) ? row2 : row3;
        const s3Row = row0;
        const s4Row = isAssemblyOrLayerRow(row3) && !isAssemblyOrLayerRow(row2) ? row1 : row2;
        const s5Row = isAssemblyOrLayerRow(row3) && !isAssemblyOrLayerRow(row2) ? row3 : row1;

        const vessel0 = cleanVesselLabel(s3Row.cookingVessel, kit.prepTools.split(",")[0] || vesselForDish);
        const vessel1 = cleanVesselLabel(s5Row.cookingVessel, searingVessel);
        const vessel2 = cleanVesselLabel(s4Row.cookingVessel, kit.prepTools.split(",")[1] || vesselForDish);
        const vessel3 = cleanVesselLabel(s2Row.cookingVessel, vesselForDish);
        const prepLead = cleanVesselLabel(kit.prepTools.split(",")[0], vessel0);
        const platingNoun = inferDishPlatingNoun(targetDish, row0.realElement);

        if (sceneNum === 1) {
          scenes.push({
            num: 1,
            heading: `INT. ${shortStationEnv.toUpperCase()} - 0.0S INTACT BULK ${heroObject.toUpperCase()} DROP HOOK & FIRST CUT ${tc.label}`,
            action: `[${tc.start}] Beat 1: Hands-only 0.0s hook — black-gloved hands tip an overflowing wholesale crate dropping a bright, intact bulk mountain of recognizable ${heroObject} cleanly onto the high-contrast bench in crisp 5600K light (*LOUD ACOUSTIC THUD*, 85% screen fill, zero pre-broken clutter). Beat 2: At 1.5s, ${withScalePrefix("Industrial", prepLead)} cleanly cuts & opens dozens of ${row0.inedibleCounterpart}, exposing vivid interior colors (*SNAP-SLICE*). Beat 3: Rapid 1.5s sorting drops overflowing mounds of ${row1.inedibleCounterpart} and ${row2.inedibleCounterpart} into gleaming stainless & crystal-clear prep containers (*CLINK-CLATTER*). Beat 4: High-saturation raw components fill to the brim — bulk visual abundance.`,
            shotSize: "Extreme Close-Up",
            cameraMovement: "Rapid Top-Down Macro Snap",
            foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Clean 0.1s breath -> heavy intact wholesale drop (*THUD*), crisp first cut & reveal (*SNAP-SLICE*), cascading glass & brass chimes. Pure binaural Foley.`,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === 2 && totalScenes >= 7) {
          const s2 = buildStageAction({ row: s2Row, vessel: vessel3, timeStart: tc.start, stageRole: "ROW3_PREP_EXTRACT" });
          scenes.push({
            num: 2,
            heading: `INT. ${s2.headingTag} ${tc.label}`,
            action: s2.action,
            shotSize: "Top-Down Bird's-Eye Overhead",
            cameraMovement: "Vertical Overhead Drop Push",
            foley: s2.foley,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === 2 || (sceneNum === 3 && totalScenes >= 7)) {
          const s3 = buildStageAction({ row: s3Row, vessel: vessel0, timeStart: tc.start, stageRole: "ROW0_CORE_TRANSFORM" });
          scenes.push({
            num: sceneNum,
            heading: `INT. ${s3.headingTag} ${tc.label}`,
            action: s3.action,
            shotSize: "Tight Side-Profile Macro",
            cameraMovement: "Horizontal Eye-Level Tracking",
            foley: s3.foley,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === 4 && totalScenes >= 7) {
          const s4 = buildStageAction({ row: s4Row, vessel: vessel2, timeStart: tc.start, stageRole: "ROW2_RIBBON_CRAFT" });
          scenes.push({
            num: 4,
            heading: `INT. ${s4.headingTag} ${tc.label}`,
            action: s4.action,
            shotSize: "Tight Macro Hands 45-Degree",
            cameraMovement: "Dynamic Close-Up Tracking",
            foley: s4.foley,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === 5 && totalScenes >= 8) {
          const s5 = buildStageAction({ row: s5Row, vessel: vessel1, timeStart: tc.start, stageRole: "ROW1_HIGH_HEAT" });
          scenes.push({
            num: 5,
            heading: `INT. ${s5.headingTag} ${tc.label}`,
            action: s5.action,
            shotSize: "Low-Angle Rim-Level Macro",
            cameraMovement: "Low-Angle Surface-Skimming Push",
            foley: s5.foley,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum > 5 && sceneNum < totalScenes - 2) {
          const extraRow = comparisonTable[(sceneNum - 2) % comparisonTable.length] ?? row0;
          const extraVessel = cleanVesselLabel(extraRow.cookingVessel, vesselForDish);
          const extraStage = buildStageAction({
            row: extraRow,
            vessel: extraVessel,
            timeStart: tc.start,
            stageRole: "ROW2_RIBBON_CRAFT",
          });
          scenes.push({
            num: sceneNum,
            heading: `INT. ${extraStage.headingTag} ${tc.label}`,
            action: extraStage.action,
            shotSize: "Macro Close-Up 45-Degree",
            cameraMovement: "Dynamic Tracking Glide",
            foley: extraStage.foley,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === totalScenes - 2) {
          scenes.push({
            num: sceneNum,
            heading: `INT. CLEAR-GLASS LAYERING & UNIFIED THERMAL FINISH - ${vesselForDish.toUpperCase()} (${tc.label})`,
            action: `[${tc.start}] Beat 1: Hands-only close-up pouring contrasting ${row0.realElement}, bright ${row1.realElement}, and smooth emulsion layers vertically inside a crystal-clear borosilicate glass mold vessel (${vesselForDish}, *POUR-SWIRL*). Beat 2: Gloved hands use ${utensilDesc} to chill, unmold, and coat raw intact shapes smoothly in crisp 1.5s cuts (*SWISH-FOLD*). Beat 3: Rising aromatic steam curls across shimmering ${row2.realElement} accents & mirror-gloss glaze (*TZZZZ*). Beat 4: Smoothly glazed, strictly intact uncut pieces rest calmly over a clear glass catch basin (zero slicing yet).`,
            shotSize: "Macro Close-Up 45-Degree",
            cameraMovement: "Slow Glaze-Fold Tilt",
            foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Clear liquid pour glugs (*GLUG-POUR*), rich bubbling fusion (*BLOOP-HISS*), steady fold (*SWISH-FOLD*), crisp rising steam hiss.`,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === totalScenes - 1) {
          scenes.push({
            num: sceneNum,
            heading: `INT. BANQUET PLATING STUDIO - ${targetDish.toUpperCase()} INTACT ASSEMBLY ${tc.label}`,
            action: `[${tc.start}] Beat 1: Over ${servingPlatter}, gloved hands with ${utensilDesc} carefully stack and arrange an intact, UNCUT gleaming ${platingNoun} centerpiece filling the platter under crisp 5600K studio lights. Beat 2: Generous cascade of crisp ${row2.realElement} and bright accent garnish crowns the intact centerpiece (*TINK-PLACE*). Beat 3: Warm copper ladle pours a sleek mirror-gloss ribbon across the apex (*DRIZZLE-SHIMMER*). Beat 4: Completely assembled, UNCUT gleaming ${targetDish} rests calmly centered on the pedestal with crisp high-contrast textures.`,
            shotSize: "Top-Down Flat Lay",
            cameraMovement: "Surgical Macro Plating Glide",
            foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Crisp platter placement (*TINK*), delicate tweezers finish, silky glaze ladle drizzle.`,
            estimatedDurationSeconds: tc.duration,
          });
        } else if (sceneNum === totalScenes) {
          scenes.push({
            num: sceneNum,
            heading: `INT. HERO SHOWCASE - ${targetDish.toUpperCase()} BANQUET REVEAL & CHEF THUMBS-UP ${tc.label}`,
            action: `[${tc.start}] Beat 1: Hero showcase on ${servingPlatter} brimming with the colossal finished gourmet ${targetDish} masterpiece alongside 2 small clean raw dissected proof samples of ${heroObject} on the counter (never an intact whole object inside the food). Beat 2: Gleaming blade or ${utensilDesc} slices or lifts straight through the rich finished ${targetDish} centerpiece (*CRUNCH-SLICE*), revealing vibrant interior textures with rising steam. Beat 3: Camera tilts up smoothly to [@TheShadowAlchemist] in brass goggles and matte-black tactical mask behind the banquet. Beat 4: Chef gives a calm nod and sharp thumbs-up into the lens! Conceptual ASMR art only — zero tasting or eating.`,
            shotSize: "Extreme Close-Up to Medium Up-Tilt",
            cameraMovement: "Macro Pull and Slow Tilt Up",
            foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Loud razor-crisp cross-section cut (*CRUNCH-SLICE*), soft steam whisper, calm mask-vent exhale. Clean loop end.`,
            estimatedDurationSeconds: tc.duration,
          });
        }
        continue;
      }

      if (sceneNum === 1) {
        scenes.push({
          num: 1,
          heading: `INT. ${studioEnvironment.toUpperCase()} - 0.0S ${heroObject.toUpperCase()} SLAM HOOK & COMPONENT HARVEST ${tc.label}`,
          action: `[${tc.start}] Black-gloved hands violently slam ${heroObject} onto the ${studioEnvironment} (*LOUD ACOUSTIC THUD-CRACK*, 85% screen fill). Zero opening silence. Heavy Damascus cleaver cracks and strips out the core inedible elements for ${targetDish}: ${row0.inedibleCounterpart} alongside ${row1.inedibleCounterpart} (*SNAP-CLACK*). Every raw component is sorted cleanly into hammered brass prep bowls. Extreme macro close-up, 2X rapid tempo.`,
          shotSize: "Extreme Close-Up",
          cameraMovement: "Rapid Top-Down Macro Snap",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Heavy slam on wood (*THUD-CRACK*), violent mechanical strip and cleaver crack (*SNAP-CLACK*), crisp brass bowl clinks. Pure acoustic Foley.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === 2 && totalScenes >= 7) {
        scenes.push({
          num: 2,
          heading: `INT. SPICE STATION - MIXIE GRINDING & SPICE MILLING FOR ${targetDish.toUpperCase()} ${tc.label}`,
          action: `[${tc.start}] Heavy-duty stainless Indian kitchen mixie & stone mortar-and-pestle: Chef feeds brittle ${row3.inedibleCounterpart} alongside toasted aromatic raw bits and whirs the grinder in violent 2X pulses (*VRRR-KRRSH-KRRSH*) until crushed into vibrant coarse masala powder & paste. Pouring freshly ground masala dust onto a brass thali tray. Extreme 85mm probe macro.`,
          shotSize: "Top-Down Bird's-Eye Overhead",
          cameraMovement: "Vertical Overhead Drop Push",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Explosive grinder pulverizing roar (*VRRR-KRRSH*), rhythmic stone pestle crushing (*CRUNCH-GRIND*), crisp metallic masala dust cascade.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === 2 || (sceneNum === 3 && totalScenes >= 7)) {
        scenes.push({
          num: sceneNum,
          heading: `INT. BRIGHT SUNLIT OAK BUTCHER BLOCK - PRECISION DICING, SHAVING & GRATING (${row0.realElement.toUpperCase()}) ${tc.label}`,
          action: `[${tc.start}] Beat 1: Rapid 2X dicing station for ${targetDish} in bright 5600K daylight—blade shaves ${row0.inedibleCounterpart} into uniform ${row0.realElement}-style strips (*thwack-thwack*). Beat 2: Four-sided stainless box grater rasps ${row1.inedibleCounterpart} into feathery shavings (*shrrr-shrrr*). Beat 3: Gloved fingers steep and toss shredded elements with clear aromatic resin oil (*splash-toss*). Beat 4: Sorted crisp elements pile brightly onto dry brass trays filling 90% of the frame.`,
          shotSize: "Tight Side-Profile Macro",
          cameraMovement: "Horizontal Eye-Level Tracking",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Rapid staccato blade chops on natural oak (*thwack-thwack-thwack*), brisk stainless box-grater friction (*shrrr-shrrr*), crisp tray drop.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === 4 && totalScenes >= 7) {
        scenes.push({
          num: 4,
          heading: `INT. BRIGHT SUNLIT OAK BUTCHER BLOCK - CLEAVER CHOPPING & MARINADE COATING (${row2.realElement.toUpperCase()}) ${tc.label}`,
          action: `[${tc.start}] Beat 1: Heavy Damascus blade rapidly chops and scores ${row2.inedibleCounterpart} on the brightly lit oak board into uniform bite-sized pieces (*CHOP-CHOP-CRACK*). Beat 2: Acoustic mallet tenderizes each piece with sharp rhythmic taps (*THUD-THUD*). Beat 3: Gloved hands plunge pieces into a bright hammered steel mixing bowl stacked with vibrant freshly ground masala spice, saffron emulsion, and herb leaves. Beat 4: Chef aggressively tosses and coats every edge until gleaming crimson-gold in crisp daylight (*SQUELCH-TOSS*).`,
          shotSize: "Medium-Macro 45-Degree",
          cameraMovement: "Dynamic Macro Glide",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Heavy cleaver chop (*CHOP-CRACK*), sharp tenderizer mallet taps (*THUD-THUD*), wet glossy masala squelch and bowl toss.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === 5 && totalScenes >= 8) {
        scenes.push({
          num: 5,
          heading: `INT. BRIGHT DAYLIGHT COOK STATION - WHOLE SPICE TADKA & CRISPY BIRISTA IN BRASS DUM HANDI (${row1.realElement.toUpperCase()}) ${tc.label}`,
          action: `[${tc.start}] Beat 1: Tight rim-level macro view inside the ${searingVessel} under crisp 5600K daylight as chef stirs aromatic golden spiced ghee, crackling whole spices, and ${row1.inedibleCounterpart} with a ${utensilDesc} (*TZZZZ*). Beat 2: Whole spices pop violently inside the deep dimpled brass handi pot (*POP-CRACKLE-TCHRRRR*). Beat 3: ${row1.inedibleCounterpart} flash-fries evenly inside the same wide hammered brass dum handi pot into crisp amber-gold ${row1.realElement}-style ribbons (*CHHHHH*). Beat 4: Lifting gleaming golden crisp ribbons upward in the brass ladle against bright daylight steam.`,
          shotSize: "Low-Angle Rim-Level Macro",
          cameraMovement: "Low Angle Oil Surface Push",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Explosive tadka oil sputter (*TCHRRRR*), fierce crisp frying crackle (*TZZZZZZZZ*), crisp golden ribbon rustle.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === totalScenes - 2) {
        scenes.push({
          num: sceneNum,
          heading: `INT. BRIGHT DAYLIGHT COOK STATION - ${row2.realElement.toUpperCase()} SEAR & MASALA REDUCTION ${tc.label}`,
          action: `[${tc.start}] Beat 1: Inside the gleaming ${vesselForDish} under crisp 5600K daylight, foaming spiced oil roars at high heat (*TZZZZZZZZ*). Beat 2: ${row2.inedibleCounterpart} drops in for rapid high-heat searing until blistered and glossy (*CHHHHH*). Beat 3: Chef pours bubbling crimson masala gravy packed with ground ${row3.inedibleCounterpart} across the searing hardware (*GLOOP-GLOOP*). Beat 4: Stirring steadily with the ${utensilDesc}, chef folds everything into a thick steaming reduction glaze.`,
          shotSize: "Macro Close-Up 45-Degree",
          cameraMovement: "Low Angle Oil Surface Push",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Explosive foaming sear roar (*TZZZZZZZZ*), thick masala bubble (*GLOOP-GLOOP*), brass ladle utensil clatter.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === totalScenes - 1) {
        const extraRows = comparisonTable
          .map((r) => `${r.inedibleCounterpart} (${r.realElement}) via ${r.cookingMethod}`)
          .join("; ");
        scenes.push({
          num: sceneNum,
          heading: `INT. COOK STATION - ${isBiryani ? "LAYERED DUM POT SEAL & AROMATIC STEAM" : "UNIFIED GLAZE REDUCTION & MERGE"} ${tc.label}`,
          action: `[${tc.start}] Grand assembly of ${targetDish} inside the ${vesselForDish} using the ${utensilDesc}: Chef rhythmically layers and folds all transformed components together — ${extraRows}. ${isBiryani
            ? "Seals the brass dum handi rim with braided foil/dough ring and lifts the heavy lid in a towering burst of fragrant steam (*WHOOSH-HISS*), revealing colorful saffron-stained layers."
            : "Pours thick bubbling translucent glaze reduction over the layered medley, tossing vigorously until every rigid hardware texture gleams (*SSSSSHHHH*)."
            } Extreme 45° macro depth.`,
          shotSize: "Top-Down Flat Lay",
          cameraMovement: "Rapid Dynamic Macro Pan",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Thick simmering bubble (*GLOOP-GLOOP*), violent steam lid release (*WHOOSH-HISS*), crisp layered textures settling inside heavy vessel.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === totalScenes) {
        scenes.push({
          num: sceneNum,
          heading: `INT. HERO SHOWCASE - ${targetDish.toUpperCase()} PLATING, REVEAL PULL & CHEF THUMBS-UP ${tc.label}`,
          action: `[${tc.start}] Hero plating of ${targetDish}: Black-gloved hands ladle an abundant steaming feast portion (${row0.inedibleCounterpart} & ${row2.inedibleCounterpart}) onto the ${servingPlatter} flanked by a raw intact ${heroObject} for visual proof. Chef lifts a dramatic macro tasting portion showing tender glazed layers stretching with rising culinary steam (*SHHH-SLIDE*), then camera tilts smoothly to [@TheShadowAlchemist] in brass goggles and matte-black tactical mask giving a calm nod and confident thumbs-up. Seamless kinetic angle back to Scene 1!`,
          shotSize: "Extreme Close-Up to Medium Up-Tilt",
          cameraMovement: "Macro Pull and Slow Tilt Up",
          foley: `HIGH-VOLUME CLOSE-MIC ASMR (-1dB peak): Crisp platter serving contact (*SHHH-SLIDE*), moist tender pull sound, steaming sigh through mask vents. Ending cleanly on loop transition.`,
          estimatedDurationSeconds: tc.duration,
        });
      }
    }
  } else if (hasExplicitStructure && !comparisonTable?.length) {
    // Stage-driven generalized pipeline guided by explicit EpisodeStructureSpec preset or custom stages
    const primaryTool = specs.extractionTools[0] || kit.prepTools;
    const componentA = specs.matchedComponents[0]?.canonicalName || `${heroObject} primary core`;
    const componentB = specs.matchedComponents[1]?.canonicalName || `${heroObject} sub-component`;
    const targetDishLabel = dishName || `${heroObject} Surreal Feast`;

    resolvedStructure.stages.forEach((bp, idx) => {
      const tc = timecodeFor(idx);
      const cam = stageCameraDefaults(bp.stageType);
      const stationUpper = (bp.station || studioEnvironment).toUpperCase();
      let action = "";
      let foley = "";

      switch (bp.stageType) {
        case "OBJECT_REVEAL":
          action = `[${tc.start}] Black-gloved hands violently slam an authentic ${heroObject} onto the ${studioEnvironment} (*THUD*). ${bp.pacingNotes} Precision ${primaryTool} engages ${componentA}. 90% screen real estate locked in extreme close-up macro.`;
          foley = "Binaural ASMR Foley: Heavy thud on wood (*THUD*), crisp latch snap (*SNAP-CLICK*). Pure acoustic Foley.";
          break;
        case "EXTRACT":
          action = `[${tc.start}] Specialized ${kit.prepTools} unfastens and strips ${componentA} and ${componentB} from the ${heroObject} into divided copper prep trays (*CLICK-CLACK*). ${bp.pacingNotes}`;
          foley = "Binaural ASMR Foley: Mechanical tool ratchet clicks, spring release (*TWANG*), brass tray ping.";
          break;
        case "TRANSFORM_PREP":
          action = `[${tc.start}] On the ${bp.station}, Damascus cleaver and box grater shave ${componentA} and ${componentB} into culinary ribbons and cubes, coated cleanly in glossy rosin emulsion (*thwack-thwack*). ${bp.pacingNotes}`;
          foley = "Binaural ASMR Foley: Rapid staccato blade chops (*thwack-thwack*), box grater rasp (*shrrr*), wet glaze coat.";
          break;
        case "COOK_SPECTACLE":
          action = `[${tc.start}] Inside the ${kit.mainCookingVessel} (with ${kit.searingVessel} heat), gloved hands sear ${componentA} and glaze ${componentB} in foaming bubbling oil using ${kit.utensils} (*TZZZZZZZZ*). ${bp.pacingNotes}`;
          foley = "Binaural ASMR Foley: Explosive foaming sear (*TZZZZZZZZ*), bubbling masala glaze (*GLOOP-GLOOP*).";
          break;
        case "ASSEMBLE_PLATE":
          action = `[${tc.start}] Gloved hands slide the steaming ${targetDishLabel} onto ${kit.servingPlatter}, pouring thick golden reduction glaze over the ${heroObject} creation (*SHHH-SLIDE*). ${bp.pacingNotes}`;
          foley = "Binaural ASMR Foley: Utensil platter transfer (*SHHH-SLIDE*), crisp metallic chime, simmering sauce drizzle.";
          break;
        case "FINAL_REVEAL":
        default:
          action = `[${tc.start}] Extreme macro pull of plated ${targetDishLabel} on ${kit.servingPlatter} flanked by raw intact ${heroObject} proof. Camera tilts up to [@TheShadowAlchemist] flashing a sharp, confident thumbs-up. Conceptual artwork & ASMR only — zero eating or biting.`;
          foley = "Binaural ASMR Foley: Tactile macro pull, crisp crust settle, gentle exhaled steam, clean silent end frame.";
          break;
      }

      scenes.push({
        num: idx + 1,
        heading: `INT. ${stationUpper} - ${bp.label.toUpperCase()} ${tc.label}`,
        action,
        shotSize: cam.shotSize,
        cameraMovement: cam.cameraMovement,
        foley,
        estimatedDurationSeconds: tc.duration,
      });
    });
  } else {
    // Generalized Universal 4-Stage Pipeline for ANY Object (Keyboard, Watch, Walkman, Camera, Phone, etc.)
    const primaryTool = specs.extractionTools[0] || "specialized disassembly tool";
    const componentA = specs.matchedComponents[0]?.canonicalName || `${heroObject} primary core`;
    const componentB = specs.matchedComponents[1]?.canonicalName || `${heroObject} sub-component`;

    for (let i = 0; i < totalScenes; i++) {
      const tc = timecodeFor(i);
      const sceneNum = i + 1;

      if (sceneNum === 1) {
        // Stage 1: Disassembly Hook
        scenes.push({
          num: 1,
          heading: `INT. ${studioEnvironment.toUpperCase()} - ${heroObject.toUpperCase()} DISASSEMBLY HOOK ${tc.label}`,
          action: `[${tc.start}] Black-gloved hands violently slam an authentic ${heroObject} onto the ${studioEnvironment} (*THUD*). Thumb forcefully triggers mechanical release with a sharp whip-snap (*SNAP-CLICK*). Precision ${primaryTool} unbolts and unseats the ${componentA} cleanly from the housing (*CLICK-CLACK*). Components are harvested into a brass prep dish. 90% screen real estate locked on ${heroObject}; extreme close-up macro. 2X fast-forward tempo.`,
          shotSize: "Extreme Close-Up",
          cameraMovement: "Rapid Top-Down Macro Snap",
          foley: `Binaural ASMR Foley: Heavy thud on workstation (*THUD*), sharp tactile snap-click, rapid metallic tool clicks, rhythmic brass dish ping. Pure acoustic Foley, zero speech, zero music.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === 2 && totalScenes >= 6) {
        // Stage 1B: Secondary Extraction & Fracture
        scenes.push({
          num: 2,
          heading: `INT. ${studioEnvironment.toUpperCase()} - TOOL HARVEST & INTERNAL FRACTURE ${tc.label}`,
          action: `[${tc.start}] Specialized extraction tools rapidly unfasten internal fixtures; titanium tweezers cleanly pluck miniature components into a divided wooden tray. Downward palm strike fractures the internal sub-chassis cleanly along the seam with a loud acoustic crack (*CRACK*). 90% camera fill; extreme macro focus.`,
          shotSize: "Extreme Close-Up Macro",
          cameraMovement: "Macro Tracking Orbit",
          foley: `Binaural ASMR Foley: Crisp mechanical tool clicks, high-tension spring release (*TWANG*), clean structural fracture crack (*CRACK*).`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === (totalScenes >= 6 ? 3 : 2)) {
        // Stage 2: Culinary Butchery on Board
        scenes.push({
          num: sceneNum,
          heading: `INT. BUTCHER BLOCK - RAPID CLEAVER DICING & SLICING ${tc.label}`,
          action: `[${tc.start}] On the wooden butcher block, heavy Damascus blade rapidly dices the ${componentA} into delicate geometric pieces in high-speed staccato (*thwack-thwack-thwack*). Gloved hand slices ${componentB} into thin ribbons and scores cross-hatch grooves. 90% camera fill; 2X rapid tempo.`,
          shotSize: "Macro Close-Up 45-Degree",
          cameraMovement: "Dynamic Macro Glide",
          foley: `Binaural ASMR Foley: Rapid staccato knife chops on end-grain wood (*thwack-thwack*), razor slicing acoustics, clean geometric division.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === (totalScenes >= 6 ? 4 : 2)) {
        // Stage 2B: Grater / Glaze Marinade
        scenes.push({
          num: sceneNum,
          heading: `INT. PREP STATION - BOX GRATER SHAVINGS & THICK ROSIN MARINADE ${tc.label}`,
          action: `[${tc.start}] On a stainless four-sided box grater, gloved hand vigorously rasps outer components into a fine mound of aromatic shavings (*SHRRR-SHRRR*). Components are plunged into a shallow bowl of thick golden rosin glaze and dredged evenly until glistening. 90% camera fill.`,
          shotSize: "Macro Close-Up 45-Degree",
          cameraMovement: "Dynamic Macro Glide",
          foley: `Binaural ASMR Foley: Rough rhythmic rasping sound of hardware grated on stainless steel (*SHRRR-SHRRR*), wet viscous splash of thick glaze marinade.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === totalScenes - 3 || sceneNum === totalScenes - 2) {
        // Stage 3: High-Heat Cook
        scenes.push({
          num: sceneNum,
          heading: `INT. COOK STATION - ${isLargeObject ? "MASSIVE KADAI & TAWA" : "HOT GRIDDLE"} SEAR & SIZZLE ${tc.label}`,
          action: `[${tc.start}] Black-gloved hands lower the glazed ${heroObject} elements into ${vesselName} with an explosive, foaming sizzle (*TZZZZZZZZ*). Micro-bubbles boil vigorously around the hardware. Long cooking chopsticks quickly flip the golden-crusted components; spatulas lift the hardware cluster letting thick molten glaze stretch and drip in slow motion. 90% camera fill; extreme macro 45° angle.`,
          shotSize: "Macro Close-Up 45-Degree",
          cameraMovement: "Low Angle Oil Surface Push",
          foley: `Binaural ASMR Foley: Violent explosive sizzle and high-heat roar (*TZZZZZZZZ*), loud griddle pan sear (*CHHHHH*), bubbling viscous glaze reduction.`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (sceneNum === totalScenes - 1) {
        // Stage 4A: 4-Quadrant Crunch Pocket & Cleaver Slice
        scenes.push({
          num: sceneNum,
          heading: `INT. BUTCHER BLOCK - 4-QUADRANT FOLD & DIAGONAL CLEAVER CRUNCH ${tc.label}`,
          action: `[${tc.start}] On a flat parchment sheet, black-gloved hands rapidly arrange 4 quadrants of golden-crisped ${heroObject} hardware chips and savory garnishes. In a fast 4-fold sequence, gloved hands fold the sheet clockwise into a tight triangular crunch pocket, sears crisp dark lines on a grill pan, and slices diagonally straight through with a heavy Damascus blade with a razor-loud acoustic *CRUNCH*. 90% camera fill; 2X hyper-tempo.`,
          shotSize: "Top-Down Flat Lay",
          cameraMovement: "Rapid Dynamic Macro Pan",
          foley: `Binaural ASMR Foley: Rapid parchment paper rustle, loud grill pan sear sizzle (*CHHHHH*), razor-sharp acoustic crust crunch as heavy cleaver slices diagonally through toasted pocket (*CRUNCH*).`,
          estimatedDurationSeconds: tc.duration,
        });
      } else if (hasExplicitStructure && !comparisonTable?.length) {
        // Stage-driven generalized pipeline guided by explicit EpisodeStructureSpec preset or custom stages
        const primaryTool = specs.extractionTools[0] || kit.prepTools;
        const componentA = specs.matchedComponents[0]?.canonicalName || `${heroObject} primary core`;
        const componentB = specs.matchedComponents[1]?.canonicalName || `${heroObject} sub-component`;
        const targetDishLabel = dishName || `${heroObject} Surreal Feast`;

        resolvedStructure.stages.forEach((bp, idx) => {
          const tc = timecodeFor(idx);
          const cam = stageCameraDefaults(bp.stageType);
          const stationUpper = (bp.station || studioEnvironment).toUpperCase();
          let action = "";
          let foley = "";

          switch (bp.stageType) {
            case "OBJECT_REVEAL":
              action = `[${tc.start}] Black-gloved hands violently slam an authentic ${heroObject} onto the ${studioEnvironment} (*THUD*). ${bp.pacingNotes} Precision ${primaryTool} engages ${componentA}. 90% screen real estate locked in extreme close-up macro.`;
              foley = "Binaural ASMR Foley: Heavy thud on wood (*THUD*), crisp latch snap (*SNAP-CLICK*). Pure acoustic Foley.";
              break;
            case "EXTRACT":
              action = `[${tc.start}] Specialized ${kit.prepTools} unfastens and strips ${componentA} and ${componentB} from the ${heroObject} into divided copper prep trays (*CLICK-CLACK*). ${bp.pacingNotes}`;
              foley = "Binaural ASMR Foley: Mechanical tool ratchet clicks, spring release (*TWANG*), brass tray ping.";
              break;
            case "TRANSFORM_PREP":
              action = `[${tc.start}] On the ${bp.station}, Damascus cleaver and box grater shave ${componentA} and ${componentB} into culinary ribbons and cubes, coated cleanly in glossy rosin emulsion (*thwack-thwack*). ${bp.pacingNotes}`;
              foley = "Binaural ASMR Foley: Rapid staccato blade chops (*thwack-thwack*), box grater rasp (*shrrr*), wet glaze coat.";
              break;
            case "COOK_SPECTACLE":
              action = `[${tc.start}] Inside the ${kit.mainCookingVessel} (with ${kit.searingVessel} heat), gloved hands sear ${componentA} and glaze ${componentB} in foaming bubbling oil using ${kit.utensils} (*TZZZZZZZZ*). ${bp.pacingNotes}`;
              foley = "Binaural ASMR Foley: Explosive foaming sear (*TZZZZZZZZ*), bubbling masala glaze (*GLOOP-GLOOP*).";
              break;
            case "ASSEMBLE_PLATE":
              action = `[${tc.start}] Gloved hands slide the steaming ${targetDishLabel} onto ${kit.servingPlatter}, pouring thick golden reduction glaze over the ${heroObject} creation (*SHHH-SLIDE*). ${bp.pacingNotes}`;
              foley = "Binaural ASMR Foley: Utensil platter transfer (*SHHH-SLIDE*), crisp metallic chime, simmering sauce drizzle.";
              break;
            case "FINAL_REVEAL":
            default:
              action = `[${tc.start}] Extreme macro pull of plated ${targetDishLabel} on ${kit.servingPlatter} flanked by raw intact ${heroObject} proof. Camera tilts up to [@TheShadowAlchemist] flashing a sharp, confident thumbs-up. Conceptual artwork & ASMR only — zero eating or biting.`;
              foley = "Binaural ASMR Foley: Tactile macro pull, crisp crust settle, gentle exhaled steam, clean silent end frame.";
              break;
          }

          scenes.push({
            num: idx + 1,
            heading: `INT. ${stationUpper} - ${bp.label.toUpperCase()} ${tc.label}`,
            action,
            shotSize: cam.shotSize,
            cameraMovement: cam.cameraMovement,
            foley,
            estimatedDurationSeconds: tc.duration,
          });
        });
      } else {
        // Stage 4B: Climax Crunch Pull & Thumbs-Up
        scenes.push({
          num: sceneNum,
          heading: `INT. HERO SHOWCASE - MOLTEN GLAZE CRUNCH PULL & CHEF THUMBS-UP ${tc.label}`,
          action: `[${tc.start}] Extreme macro close-up. Two black-gloved hands grip the two diagonally sliced halves of the crispy crunch pocket and pull them slowly apart: thick strands of bubbling, melted caramelized golden glaze stretch between crispy ${heroObject} components as aromatic steam billows outward. Plated on a pristine bright white ceramic coupe plate crowned with a prominent ${heroObject} emblem. Camera tilts up smoothly to [@TheShadowAlchemist] in brass goggles and sleek matte-black mask. Chef looks directly into the lens, gives an appreciative slow nod, and flashes a sharp, confident thumbs-up to camera!`,
          shotSize: "Extreme Close-Up to Medium Up-Tilt",
          cameraMovement: "Macro Pull and Slow Tilt Up",
          foley: `Binaural ASMR Foley: Tactile acoustic crunch pull, soft bubbling caramelized glaze stretch, gentle ceramic plate contact, soft deep breath from mask cheek vents. Ending on silence.`,
          estimatedDurationSeconds: tc.duration,
        });
      }
    }
  }

  let logline = `In a ${targetRuntime}-second high-density ASMR whirlwind, a rogue masked alchemist chef dismantles an authentic ${heroObject}, dices its internal components into golden cubes, deep-fries its mechanical linkages, and serves a steaming crunch wrap with molten caramelized glaze and an iconic chef thumbs-up.`;
  let premise = `Episode ${episodeNumber} of ${seriesTitle}: ${targetRuntime}s Viral Rapid ASMR Masterpiece (Bayashi 2X Pacing · ${totalScenes} High-Density Scenes). The chef transforms an authentic ${heroObject} into a sizzling gourmet creation, packing 3 to 4 micro-actions per clip and 90% ingredient framing across dicing, grating, sizzling, and acoustic crunch.`;
  let synopsis = `Act I: The Mechanical Disassembly Hook\nAt the ${studioEnvironment}, [@TheShadowAlchemist] violently slams the ${heroObject} and harvests its primary sub-components with specialized tools.\n\nAct II: Culinary Butchery & Textural Prep\nComponents are sliced into calamari rings, diced into golden tofu cubes, rasped into fine shavings on a box grater, and dredged in thick golden rosin marinade.\n\nAct III: High-Capacity Cooking in ${vesselName}\nComponents are plunged into foaming hot oil and seared with charred grill lines while spatulas lift viscous molten glaze.\n\nAct IV: 4-Quadrant Assembly & Diagonal Razor Cleaver Cut\nComponents are folded into a tight toasted pocket and sliced diagonally straight through with an acoustic crack.\n\nAct V: Hero Crunch Pull & Confident Chef Thumbs-Up\nSteaming cross-section crunch pull reveals bubbling caramelized molten glaze stretching between crispy authentic hardware pieces; camera tilts up to [@TheShadowAlchemist] who nods and flashes a sharp, confident thumbs-up to camera!`;
  let thumbnailPrompt = `Viral YouTube Shorts & TikTok split-screen thumbnail (9:16 vertical / 16:9 landscape hybrid high-CTR masterpiece). Left side (50%): Extreme macro close-up of intact ${heroObject} being unbolted with vintage chrome tools on a bright natural light-oak workbench under crisp 5600K high-visibility studio daylight. Right side (50%): High-saturation culinary macro of a diagonally sliced golden crunch pocket pulled apart by black-gloved hands, exposing thick bubbling translucent golden caramelized glaze stretching in glossy strings between authentic crispy ${heroObject} components and pillowy golden cubes; rising steam illuminated by bright clear studio daylight fill. In the crisp open background, [@TheShadowAlchemist] with brass tinker goggles on crown and matte-black tactical mask flashes an unmistakable sharp thumbs-up to camera. Razor-sharp 8K focus, zero dark shadows, zero on-screen text, zero watermarks, hyper-appetizing bright craft cinema.`;

  if (isNokia) {
    logline = `In a ${targetRuntime}-second high-density ASMR village feast, a rogue masked alchemist chef dumps a crate of 15 indestructible vintage Nokia phones, pulverizes their PCBs into emerald masala in a heavy-duty Indian mixie, dices keypads into paneer cubes, sautés copper ribbon noodles on a street dosa tawa with popping screw tadka, merges all into a sizzling LCD glaze reduction, and serves a colossal banana-leaf banquet with an iconic chef thumbs-up.`;
    premise = `Episode ${episodeNumber} of ${seriesTitle}: ${targetRuntime}s Viral Village Feast Masterpiece (Bayashi 2X Pacing · ${totalScenes} High-Density Scenes). The chef transforms bulk vintage Nokia phones into a sizzling multi-technique street feast featuring an Indian mixie grinder, mechanical crunch press, street dosa tawa, smoking brass tadka ladle, and banana-leaf thali presentation.`;
    synopsis = `Act I: The Indestructible Phone Challenge & Bulk Crate Harvest\nAt the ${studioEnvironment}, [@TheShadowAlchemist] dumps 15 vintage Nokia phones; a heavy cleaver bounces off the shell (*CLANGGG*); chrome spudgers unlatch 15 shells into sorted copper prep trays.\n\nAct II: Heavy-Duty Indian Mixie & Silicone Paneer Dicing\n15 PCBs are pulverized into vibrant emerald masala spice powder in a stainless kitchen mixie (*VRRR-KRRSH*); silicone keypads are diced into translucent cyan paneer cubes; screws are crushed in a mechanical crunch press.\n\nAct III: Street Dosa Tawa Sauté, Tadka & Emerald Masala Infusion\nOn an oversized scorching street dosa tawa, copper ribbon noodles and diced keypad paneer cubes sear together in foaming butter; smoking mustard oil with popping screws & resistors and heaping emerald PCB mixie powder are poured over the top with a violent acoustic hiss (*TCHRRRR*).\n\nAct IV: Luminous LCD Chutney Reduction & Complete Tawa Merge\n15 monochrome LCD glass panels melt into bubbling neon-cyan chutney in a brass handi pot and are poured directly onto the tawa, folding all 5 harvested components into ONE unified glistening, steaming street creation.\n\nAct V: Banana-Leaf Brass Thali Direct Plating & Iconic Chef Thumbs-Up\nDual spatulas slide the steaming merged dish directly from the tawa onto a colossal brass thali lined with fresh banana leaves (*SHHHH-SLIDE*); [@TheShadowAlchemist] pulls a bite showing luscious caramelized glaze stretch, and flashes a confident thumbs-up to camera!`;
    thumbnailPrompt = `Viral YouTube Shorts & TikTok split-screen thumbnail (9:16 vertical / 16:9 landscape hybrid high-CTR masterpiece). Left side (50%): Extreme macro close-up of a rustic wicker crate dumping 15 authentic vintage Nokia 3310 phones with a heavy cleaver bouncing off the blue shell with bright sparks on natural golden oak wood in crisp daylight. Right side (50%): High-saturation culinary macro of a traditional brass thali lined with fresh banana leaf, loaded with golden copper ribbon noodles, translucent cyan keypad cubes, dusted with vibrant emerald mixie powder, with a fork dipping into glowing luminous neon-cyan LCD chutney stretching in glossy caramelized strings; rising aromatic steam under bright 5600K studio daylight illumination. In the crisp open background, [@TheShadowAlchemist] with brass tinker goggles on crown and matte-black tactical mask flashes an unmistakable sharp thumbs-up to camera. Razor-sharp 8K focus, zero dark shadows, zero on-screen text, zero watermarks, hyper-appetizing bright craft cinema.`;
  }

  return {
    logline,
    premise,
    synopsis,
    scenes,
    thumbnailPrompt,
    equipmentKit: kit,
    structure: resolvedStructure,
  };
}
