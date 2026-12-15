/**
 * Universal Cinematic Prompt Compiler (spec §8, §15, ADR-005)
 *
 * Transforms any raw scene action, regardless of genre or concept, into
 * physically grounded, multi-engine prompt bundles with full kinematic
 * invariants and anti-hallucination negative matrices.
 */

import {
  detectPhysicalEntities,
  UNIVERSAL_PHYSICAL_LAWS,
  groundActionComponentScale,
  resolveObjectComponentSpecs,
  type DetectedEntities,
} from "./world-engine";
import { resolveDishEquipmentKit, type DishEquipmentKit } from "./inedible-pipeline";

export interface CompilePromptOptions {
  actionDescription: string;
  shotSize?: string | null;
  cameraMovement?: string | null;
  lighting?: string | null;
  dialogue?: string | null;
  voiceover?: string | null;
  audioPrompt?: string | null;
  characterName?: string | null;
  characterDescription?: string | null;
  wardrobeLock?: string | null;
  locationDescription?: string | null;
  assetBibleBlock?: string | null;
  heroPropLock?: string | null;
  heroObject?: string | null;
  aspectRatio?: string | null; // PORTRAIT_9_16 | LANDSCAPE_16_9 | SQUARE_1_1
  storyLanguage?: string | null;
  targetDurationSeconds?: number | null;
  sceneNumber?: number | null;
  isFrameChained?: boolean;
  creditSaverMode?: boolean; // Default true: uses Standard 10-credit mode & 1080p HD instead of expensive 25-35 credit Pro mode
  visualStyle?: string | null;
  sourceIdea?: string | null;
  genre?: string | null;
  tone?: string | null;
  channelName?: string | null;
  channelRules?: string | null;
}

export interface CompiledPromptBundle {
  googleFlowPrompt: string;
  klingPrompt: string;
  fluxStillPrompt: string;
  chatgptPrompt: string;
  geminiPrompt: string;
  videoMotionPrompt: string;
  scriptPrompt: string;
  entities: DetectedEntities;
  universalNegativePrompt: string;
  creditCostEstimate: string;
  culinaryStation?: CulinaryStation;
}

export const GARUDAN_VOICE_SPEC =
  "VOICE: GARUDAN's established human-like adult male Tamil robotic voice. Natural Tamil pronunciation with a clearly audible metallic electronic voice effect. Confident, authoritative and intelligent.";

export const HIGH_VISIBILITY_CULINARY_LIGHTING =
  "Bright 5600K high-key daylight culinary studio lighting, powerful even overhead softbox key light paired with clean white bounce fill illumination, crisp daylight edge separation, vibrant true-to-life surface colors, zero dark room shadows, zero muddy tungsten cast, crystal-clear object visibility";

export const HIGH_VISIBILITY_WORKSTATION_ENV =
  "Bright Sunlit Artisan Kitchen & Natural Light-Oak Butcher Block Workstation";

const LEGACY_DIM_LIGHTING_REGEX =
  /warm\s+directional\s+culinary|warm\s+culinary\s+studio|warm\s+directional\s+spotlight|warm\s+dramatic\s+directional|moody|low-key/i;

const EXPLICIT_DARK_INTENT_REGEX =
  /\b(night|midnight|candlelight|neon\s+noir|pitch\s+black|pitch-black|darkness)\b/i;

/**
 * Upgrades missing or legacy dim/tungsten culinary lighting descriptors to bright
 * high-visibility 5600K daylight illumination unless explicit night/dark intent is provided.
 */
export function resolveCulinaryLighting(lighting?: string | null): string {
  const trimmed = (lighting || "").trim();
  if (!trimmed || LEGACY_DIM_LIGHTING_REGEX.test(trimmed)) {
    return HIGH_VISIBILITY_CULINARY_LIGHTING;
  }
  if (EXPLICIT_DARK_INTENT_REGEX.test(trimmed) || /5600k|high-key/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}, paired with bright 5600K daylight fill illumination for crystal-clear object visibility and zero muddy shadows`;
}

/**
 * Upgrades legacy dark-walnut or dark-room studio descriptors into bright oak/stainless
 * surfaces so tools, components, and textures stand out clearly on mobile feeds.
 */
export function resolveBrightCulinaryEnvironment(env?: string | null): string {
  const trimmed = (env || "").trim();
  if (!trimmed) return HIGH_VISIBILITY_WORKSTATION_ENV;
  if (/dark\s+walnut|dark\s+end-grain|dark\s+wood(?:en)?|dark\s+timber|dark\s+steel|dark\s+cyberpunk/i.test(trimmed)) {
    return trimmed
      .replace(/dark\s+walnut/gi, "Natural Light-Grain Oak")
      .replace(/dark\s+end-grain/gi, "Bright Natural-Grain Oak")
      .replace(/dark\s+wood(?:en)?/gi, "Warm Natural Light-Oak")
      .replace(/dark\s+timber/gi, "Bright Natural Oak Timber")
      .replace(/dark\s+steel/gi, "Clean Brushed Stainless Steel")
      .replace(/dark\s+cyberpunk\s+scrapyard/gi, "Bright Daylight Technical Workshop");
  }
  return trimmed;
}

export type CulinaryStation =
  | "RAPID_HOOK"
  | "OBJECT_SOURCING"
  | "TOOL_DISASSEMBLY"
  | "MANUAL_FRACTURE"
  | "KITCHEN_MACHINERY"
  | "CULINARY_CUTTING"
  | "LIQUID_MARINADE"
  | "STOVE_COOK"
  | "PLATING_SERVE"
  | "HERO_REACTION"
  | "COUNTER_REVEAL"
  | "BOARD_PREP";

export function detectCulinaryStation(actionText: string, cameraMotionText?: string | null, sceneNumber?: number | null): CulinaryStation {
  const lower = `${actionText || ""} ${cameraMotionText || ""}`.toLowerCase();
  const allowObjectSourcing = sceneNumber == null || sceneNumber <= 1;

  // Check Beat 1 opening pose first for origin harvesting scenes (Scene 1 ONLY — never reset mid-recipe scenes back to raw crate drops)
  const beat1Match = lower.match(/\bbeat\s*1\s*[:\-]\s*([\s\S]*?)(?=\bbeat\s*2\s*[:\-]|$)/i);
  const beat1Lower = beat1Match?.[1] || "";
  if (
    allowObjectSourcing &&
    beat1Lower &&
    /\b(stadium|cricket\s+pitch|turf|pavilion|kit\s*bag|locker|hopper|avalanche|cascading|bouncing|pouring|rain(?:ing)?|quarry|warehouse|market|shelf|shelves|scrapyard|storage|vault|arcade|unboxing|retriev|plucks?|snatch|yank|crate)\b/i.test(
      beat1Lower
    ) &&
    !/\b(dice|dicing|chop(?:ping)?|cleaver|grater?|rasps?|skillet|tawa|handi|kettle|lathe|cryo|burr\s*mill|sieve|whisk|emulsif|mold|dome|porcelain)\b/i.test(beat1Lower)
  ) {
    return "OBJECT_SOURCING";
  }

  // 0. Rapid Hook / Sensory Teaser (Scene 1 Opening)
  if (/\b(rapid[- ]fire|4[- ]beat|sensory teaser|crate slam|retention hook|viral hook|rapid hook)\b/i.test(lower)) {
    return "RAPID_HOOK";
  }

  // 1. Hero Reaction / Smirk / Reveal (End shot — never hijack active prep/grinding/cutting/cooking shots)
  const hasPrepWorkOrHeat =
    /\b(mixie|mixer-grinder|grinder|blender|pulveriz(?:e|ing|es)|crunch press|crush press|stone pestle|mortar(?:\s+and\s+pestle)?|granite\s+mortar|milling|toss(?:ing)?|chopping|cleaver|dicing|shaving|grater|rasps?|pan|wok|skillet|bain-marie|kettle|blowtorch|knife|marinade|marinat(?:e|ing)|prep bowl|prep tray|thali tray|mixing bowl)\b/i.test(
      lower
    );

  if (
    /\b(smirk|look(?:s)? (?:straight )?into (?:the )?camera|lock(?:s)? eyes|tilt(?:s)? head|whisps? of steam curl|hero reveal|rogue smirk|quiet mastery|noodle lift|chopsticks?.*lift|overlooking his creation|ultimate sensory|thumbs-?up|cross-section slice)\b/i.test(
      lower
    ) &&
    !hasPrepWorkOrHeat
  ) {
    return "HERO_REACTION";
  }

  // 1B. Kitchen Machinery / Grinder / Mechanical Crunch Press / Mortar (prioritized over prep tray/bowl nouns!)
  if (
    /\b(mixie|mixer-grinder|grinder|blender|pulveriz(?:e|ing|es)|crunch press|crush press|stone pestle|mortar(?:\s+and\s+pestle)?|granite\s+mortar|edge-runner mill|extruder)\b/i.test(
      lower
    ) &&
    !/\b(cleaver.*chop|dicing|skillet|tawa|wok|hero showcase|hero plating|thumbs-?up|pull apart)\b/i.test(lower)
  ) {
    return "KITCHEN_MACHINERY";
  }

  // 2. Plating / Serving station (Final touch, tweezers, garnish, dinner plate, banana-leaf platter, thali)
  const cleanedPlatingScan = lower
    .replace(/\b(?:(?:brass|copper|stainless|polished|hammered)\s+)*(?:prep|mixing|shallow)\s+bowls?\b/gi, "")
    .replace(/\b(?:(?:brass|copper|stainless|polished|hammered)\s+)*thali\s+trays?\b/gi, "");
  if (
    (sceneNumber == null || sceneNumber >= 7 || /\b(hero showcase|banquet plating|hero presentation)\b/i.test(lower)) &&
    /\b(plate|plating|garnish|serving platter|hero platter|dinner plate|white plate|coupe plate|banquet|dining table|thali|banana[- ]leaf|tweezer(?:s)? (?:delicately |carefully )?(?:place|lower|deposit)|final (?:touch|ruby-red|key|piece))\b/i.test(
      cleanedPlatingScan
    ) &&
    !/\b(mixie|mixer-grinder|grinder|blender|pulveriz(?:e|ing|es)|crunch press|mortar(?:\s+and\s+pestle)?|stone pestle|chopping|cleaver|dicing|shaving|grater|rasps?|toss(?:ing)?|skillet|wok|griddle|carameliz|lathe|cryo|burr\s*mill)\b/i.test(
      lower
    )
  ) {
    return "PLATING_SERVE";
  }

  // 3. Stove / Cookware / Tempering Kettle station (Active heat, fire, wok toss, boiling, searing, tadka, tawa, chocolate temper/torch)
  const hasStoveKeywords = /\b(skillet|griddle|sear|searing|sizzle|sizzling|baste|basting|simmer|simmering|boil|boiling|burner|stove|stovetop|hot oil|foaming butter|wok|charring|flamb|cast-iron skillet|gas flame|flames?|ignit(?:e|ion)|smoking oil|high-heat|pan sear|tadka|splutter|tawa|kadai|handi pot|bain-marie|temper(?:ing)?\s+kettle|ganache|blowtorch|torch-carameliz|carameliz|molten\s+chocolate|whisk(?:ing)?\s+molten)\b/i.test(lower);
  const hasCookwarePan = /(?:frying pan|saucepan|saut[eé] pan|cast-iron pan|hot pan|into the pan|in the pan|into pan|in pan|pan sear|pan-sear|tempering kettle|copper kettle)\b/i.test(lower) ||
    (/\bpan\b/i.test(lower) && !/\b(?:camera|slowly|smooth|horizontal|lateral)\s+pans?\b/i.test(lower) && !/\bpanning\b/i.test(lower));

  const isStove = (hasStoveKeywords || hasCookwarePan) && !/\b(cutting board|chopping board|deftly chop|slices? seasoned|raw meat|reveal|ingredients like)\b/i.test(lower);
  if (isStove) {
    return "STOVE_COOK";
  }

  // 4. Liquid Pour / Marinade (Rosin flux, oil drizzle, sauce dropper, glaze)
  if (/\b(pour(?:s|ing)?|marinade|marinating|flux|dropper|drizzl(?:e|ing)|glaz(?:e|ing)|bottle of)\b/i.test(lower) &&
    !/\b(chopping|cleaver|dicing|toss(?:ing)?|wok|flame|tadka)\b/i.test(lower)) {
    return "LIQUID_MARINADE";
  }

  // 5. Object Sourcing / Salvage (Scene 1 ONLY — shelf, rack, crate unboxing; never hijack mid-recipe extraction)
  if (allowObjectSourcing && /\b(shelf|shelves|scrapyard|storage|stadium|cricket\s+pitch|pavilion|kit\s*bag|locker|hopper|avalanche|cascading|vault|arcade|reach(?:es)? up|rip(?:s|ping)? free|salvage|salvaging|unboxing|unplugs?|disconnect|retriev(?:e|ing)|grab(?:s|bing)? from|snatch|cable snaps?|crate dump|crate|dumps? \d+)\b/i.test(lower) &&
    !/\b(chopping|cleaver|dicing|knife|wok|burner|flame|sear|lathe|cryo|mold|dome|whisk)\b/i.test(lower)) {
    return "OBJECT_SOURCING";
  }

  // 6. Tool Disassembly / Harvest (Keycap puller, switch extractor, screwdriver, pliers, popping keys, tire levers, chain tool, spudger)
  const hasDisassemblyTools = /\b(keycap puller|switch puller|switch extractor|wire puller|puller|extractor|unscrew|screwdriver|pliers|pop(?:s|ping)? off|extract(?:s|ing)? switch|tire levers?|tire pry|chain breaker|chain tool|wrench|allen key|spoke cutters?|unbolt|unthread chain|unseat(?:s|ing|ed)?|peel(?:s|ing|ed)? off rim|prying off|spudger|unlatch(?:es)?|unlatching)\b/i.test(lower);
  const isDedicatedKnifeCadence = /\b(chef knife|cleaver)\s+(?:rapidly |deftly )?(?:chops|dices)\b/i.test(lower);
  if (hasDisassemblyTools && !isDedicatedKnifeCadence) {
    return "TOOL_DISASSEMBLY";
  }

  // 7. Manual Structural Fracture (Snapping board/frame with hands/palm across edge)
  if (/\b(snap(?:s|ping)? (?:the )?(?:board|chassis|frame|body)|fractur(?:e|ing)|crack(?:s|ing)? in two|breaks? in half|palm strike|bends? and snaps?)\b/i.test(lower) &&
    !/\b(knife|cleaver|blade|chop|dicing)\b/i.test(lower)) {
    return "MANUAL_FRACTURE";
  }

  // 8. Culinary Cutting / Dicing / Slicing (Damascus cleaver, chef knife, chiffonade, dicing)
  if (/\b(cleaver|chef knife|blade|chop(?:s|ping)?|dicing|dice|julienne|chiffonade|slic(?:e|ing)|cut(?:s|ting)? into|knife)\b/i.test(lower)) {
    return "CULINARY_CUTTING";
  }

  // 9. Countertop / Ingredient Reveal station (Mise En Place)
  const isReveal = /\b(reveal|revealing|countertop|fresh ingredients|mise en place|showcase|ingredients like|table setting|overview)\b/i.test(lower) &&
    !/\b(chopping|slicing|cutting|dicing|sear|sizzle|skillet|baste)\b/i.test(lower);
  if (isReveal) {
    return "COUNTER_REVEAL";
  }

  // 10. Default: Cutting board / prep station
  return "BOARD_PREP";
}

/**
 * Resolves high-speed linear robotic motion control camera kinematics for culinary/inedible ASMR.
 * Converts traditional handheld or generic movement into Bolt cinema rig / motorized rail linear trajectories.
 */
export function resolveLinearRoboticCameraMotion(rawMovement?: string | null, isCulinary?: boolean): string {
  if (!isCulinary) {
    if (rawMovement && rawMovement !== "Static" && !rawMovement.includes("[PRODUCTION SPECS]")) {
      return rawMovement;
    }
    return "Subtle cinematic handheld camera motion at 24fps with natural organic float";
  }

  const raw = (rawMovement || "").trim();
  const lower = raw.toLowerCase();

  if (lower.includes("snap") || lower.includes("drop")) {
    return "High-speed robotic motion control arm (Bolt rig) rapid vertical drop and linear snap-lock, perfectly steady mechanical stop, zero handheld wobble";
  }
  if (lower.includes("orbit") || lower.includes("360")) {
    return "Robotic motion control arm 360-degree linear motorized circular orbit on precision steel rail, perfectly constant angular velocity, mechanically locked framing";
  }
  if (lower.includes("flat lay") || lower.includes("top-down") || lower.includes("overhead")) {
    return "Motorized overhead 90-degree linear rig, mechanically locked top-down flat lay, rock-solid constant velocity linear framing, zero organic sway";
  }
  if (lower.includes("oil surface") || lower.includes("low angle") || lower.includes("surface push")) {
    return "High-speed robotic probe lens linear surface push at 60fps, razor-sharp mechanical track stabilization across sizzling surface, zero handheld shake";
  }
  if (lower.includes("pan") || lower.includes("slide") || lower.includes("glide") || lower.includes("track")) {
    return "Motorized linear slider high-speed constant-velocity tracking glide, perfectly linear horizontal move on precision motion rail, zero organic float";
  }
  if (lower.includes("tilt") || lower.includes("pull")) {
    return "Motorized linear pedestal pull-back and smooth robotic vertical tilt up on motion control arm, perfectly linear mechanical trajectory, zero handheld wobble";
  }
  if (raw && raw !== "Static" && !raw.includes("[PRODUCTION SPECS]")) {
    return `High-speed precision robotic motion control camera (Bolt rig / motorized linear slider) executing ${raw}, strictly linear mechanical trajectory, zero handheld float`;
  }

  return "High-speed precision robotic motion control arm (Bolt rig / motorized linear rail slider), perfectly linear push-in glide, constant-velocity mechanical probe lens movement at 60fps, zero handheld shake";
}

/**
 * Extracts physical acoustic onomatopoeia & builds hyper-close binaural ASMR sound
 * engineering instructions so video models (Veo/Flow/Kling) generate crisp exaggerated
 * ASMR Foley instead of flat ambient room sound.
 */
export function buildBinauralAsmrSoundDirective(
  actionText: string,
  audioPrompt?: string | null,
): string {
  const combined = `${actionText || ""} ${audioPrompt || ""}`;
  const soundTokens = Array.from(
    new Set(
      (combined.match(/\*[A-Za-z0-9\-!,\s]{2,32}\*/g) || []).map((s) =>
        s.replace(/\*/g, "").trim(),
      ),
    ),
  ).slice(0, 6);

  const hasMechanical = /\b(crusher|burr|lathe|arbor|press|snap|crack|click|clack|clang|ratchet|gear|grind|chisel)\b/i.test(combined);
  const hasCrystalCrunch = /\b(shatter|crystal|shard|brittle|wafer|crust|snap|crunch|sift|ultrasonic)\b/i.test(combined);
  const hasThermalWet = /\b(ganache|boil|vortex|induction|torch|sizzle|pour|ooze|melt|drizzle|mist|aerosol|hvlp|atomizer)\b/i.test(combined);

  const layerHints: string[] = [];
  if (hasMechanical) layerHints.push("punchy sub-bass impact thuds & crisp metallic mechanical snaps");
  if (hasCrystalCrunch) layerHints.push("razor-sharp brittle crystalline crackles & exaggerated high-frequency wafer crunches");
  if (hasThermalWet) layerHints.push("glossy viscous close-mic liquid swirl, pinpoint torch flame hiss, & fine aerosol shimmer");
  if (layerHints.length === 0) layerHints.push("hyper-tactile crispy blade chops, snappy fractures, & crisp sizzle transients");

  const cuePhrase =
    soundTokens.length > 0 ? ` Trigger distinct peaks: ${soundTokens.join(" -> ")}.` : "";
  const customFoley = audioPrompt?.trim() ? ` ${audioPrompt.trim().replace(/\.+$/, "")}.` : "";

  return `HYPER-CLOSE BINAURAL ASMR FOLEY (-1dB peak): Stereo condenser microphone 2 inches from impact surface recording ${layerHints.join(", ")} amplified front-of-mix with crisp treble detail and deep low-end weight.${customFoley}${cuePhrase} Include crisp 0.2s quiet micro-pauses right before sharp 0dB impact transients for maximum dynamic contrast. Dry acoustic isolation, strictly ZERO natural ambient room murmur, ZERO background chatter, ZERO music, ZERO spoken dialogue.`;
}

export function compileCinematicPrompt(options: CompilePromptOptions): CompiledPromptBundle {
  const {
    actionDescription,
    shotSize,
    cameraMovement,
    lighting,
    dialogue,
    voiceover,
    audioPrompt,
    characterName,
    characterDescription,
    wardrobeLock,
    locationDescription,
    assetBibleBlock,
    heroPropLock,
    heroObject,
    aspectRatio,
    storyLanguage,
    targetDurationSeconds,
    sceneNumber,
    isFrameChained,
    visualStyle,
    sourceIdea,
    genre,
    tone,
    channelName,
    channelRules,
  } = options;

  const entities = detectPhysicalEntities(actionDescription, sourceIdea);
  const lang = storyLanguage || "Tamil";
  const isCreditSaver = options.creditSaverMode !== false; // default true: 10 credits Standard mode
  const klingModeFlag = isCreditSaver ? "--mode std" : "--mode pro";
  const creditCostEstimate = isCreditSaver ? "10 credits (Standard Mode - 66 free daily credits allows ~6 videos)" : "25–35 credits (Pro Mode)";
  const qualityDescriptor = isCreditSaver ? "1080p Full HD" : "4K master grade";

  // Visual Style & Era Detection: Checks user input premise + visualStyle setting
  const styleUpper = (visualStyle || "").toUpperCase();
  const ideaLower = (sourceIdea || "").toLowerCase();
  const actionLower = (actionDescription || "").toLowerCase();

  const genreLower = (genre || "").toLowerCase();
  const isExplicitNonCulinaryStyle =
    Boolean(styleUpper) &&
    styleUpper !== "CULINARY_MACRO_ASMR" &&
    styleUpper !== "CUSTOM";
  const hasExplicitCulinaryGenre =
    genreLower.includes("cooking") ||
    genreLower.includes("culinary") ||
    genreLower.includes("recipe") ||
    genreLower.includes("inedible");

  const isExplicitCookingGenreOrIdea =
    styleUpper === "CULINARY_MACRO_ASMR" ||
    hasExplicitCulinaryGenre ||
    (!isExplicitNonCulinaryStyle && (
      ideaLower.includes("cooking") ||
      ideaLower.includes("recipe") ||
      ideaLower.includes("culinary") ||
      ideaLower.includes("inedible")
    ));

  const isInedibleCooking =
    isExplicitNonCulinaryStyle && !hasExplicitCulinaryGenre
      ? false
      : Boolean(entities.isInedibleCooking) ||
      (isExplicitCookingGenreOrIdea && (
        Boolean(heroObject) ||
        Boolean(heroPropLock) ||
        /\b(keyboard|keycaps?|cherry mx|switch(?:es)?|pcb|circuit board|motherboard|airbuds?|airpods?|earphones?|smartphones?|mobile phone|nokia|3310|1100|brick phone|battery|batteries|screws?|bolts?|copper wire|stones?|granite|rocks?|metal scrap|e-waste|hardware|tech scrap|non-food|inedible|wristwatches?|mechanical clock|sneakers?|light bulb|marbles?|soaps?|cleaning bars?|detergent bars?|typewriters?|chocolate machine|patisserie|gramophones?|pianos?)\b/i.test(ideaLower + " " + actionLower + " " + (genre || ""))
      ));
  // Close isExplicitCookingGenreOrIdea & ternary isExplicitNonCulinaryStyle above

  const heroTargetName = (heroObject || entities.inedibleHeroObject || "Hero Object").replace(/^(the|a|an)\s+/i, "");

  const stripToolPhrasesForArchetype = (txt: string) =>
    txt
      .replace(/\b(?:granite\s+)?stone\s+(?:mortar(?:\s+and\s+pestle)?|pestle|grinder|mill|cylinder|drum|slab|surface)\b/gi, "")
      .replace(/\b(?:chilled\s+|dark\s+|frosted\s+|honed\s+|carved\s+|giant\s+|\d+-tier\s+)?(?:granite|stone)\s+(?:mortar|pestle|roller|mill|conche(?:\s+rollers?)?|cylinders?|drums?|slab|block|surface|pedestal|plinth|tray|platter|counter(?:top)?|table|banquet\s+pedestal)\b/gi, "")
      .replace(/\bon\s+stone\b|\bmortar\s+and\s+pestle\b|\bwhetstone\b|\bgrinding\s+stone\b|\bgarlic\s+bulbs?\b/gi, "");

  const explicitHeroScope = stripToolPhrasesForArchetype(
    `${heroObject || ""} ${entities.inedibleHeroObject || ""} ${sourceIdea || ""}`
  ).trim();
  const archetypeScope =
    explicitHeroScope && !/^hero object$/i.test(explicitHeroScope)
      ? explicitHeroScope
      : stripToolPhrasesForArchetype(actionDescription || "").trim();

  const isSoapTarget = /\b(soap|soaps|laundry bar|bath soap|glycerine soap|carbolic soap|kothu parotta)\b/i.test(archetypeScope);
  const isBulbTarget = /\b(bulb|bulbs|light\s*bulb|serial\s*bulb|serial\s*lights|edison\s*bulb|filament|fairy\s*lights|samosas?)\b/i.test(archetypeScope);
  const isStoneTarget = /\b(stones?|quartz|granite|rock|rocks?|boulder|boulders?|idiyappam|string hopper)\b/i.test(archetypeScope);
  const isGameBoyTarget = /game\s*boy|gameboy|pokemon|nintendo/i.test(archetypeScope);
  const isNokiaTarget = /nokia|3310|1100|brick phone|feature phone|keypad phone/i.test(archetypeScope);
  const isLegacyRigidTarget = isSoapTarget || isBulbTarget || isStoneTarget;
  const isElectronicsRosinTarget = /\b(keyboard|keycap|pcb|circuit|motherboard|gpu|laptop|game\s*boy|gameboy|nokia|3310|1100|feature phone)\b/i.test(archetypeScope);
  const isDessertOrConfectionery = /\b(chocolate|cocoa|cacao|dessert|truffle|ganache|pastry|patisserie|confection(?:ery)?|wafer|praline|mousse|caramel|cake|tart)\b/i.test(
    `${archetypeScope} ${actionLower} ${heroPropLock || ""}`
  );

  const isCulinaryGenreOrIdea =
    isInedibleCooking ||
    (genre || "").toLowerCase().includes("cooking") ||
    (genre || "").toLowerCase().includes("culinary") ||
    (genre || "").toLowerCase().includes("recipe") ||
    (genre || "").toLowerCase().includes("food") ||
    ideaLower.includes("cooking") ||
    ideaLower.includes("recipe") ||
    ideaLower.includes("culinary");

  const isCulinary =
    isExplicitNonCulinaryStyle && !hasExplicitCulinaryGenre
      ? false
      : styleUpper === "CULINARY_MACRO_ASMR" ||
      isInedibleCooking ||
      (isCulinaryGenreOrIdea && entities.hasCulinaryAction);

  const isPureAsmr =
    isInedibleCooking ||
    (genre || "").toLowerCase().includes("asmr") ||
    (tone || "").toLowerCase().includes("asmr") ||
    ideaLower.includes("asmr") ||
    styleUpper === "CULINARY_MACRO_ASMR" ||
    dialogue === "PURE_ASMR_FOLEY" ||
    (!dialogue && !voiceover && isCulinary);

  const isDocumentary =
    styleUpper === "DOCUMENTARY" ||
    styleUpper === "DOCUMENTARY_CINEMA" ||
    styleUpper === "DOCUMENTARY_CINEMATIC" ||
    (genre || "").toLowerCase().includes("documentary");

  const isCinemaSceneSketch =
    /\b(cinemascenescetch|cinema\s*scene\s*sc?etch|3[\s-]*panel.*sketch|pen[\s-]*plotter|multi[\s-]*panel.*sketch)\b/i.test(
      `${actionLower} ${ideaLower} ${genreLower} ${(channelName || "").toLowerCase()} ${(channelRules || "").toLowerCase()}`,
    );

  const isVintage =
    !isCulinary &&
    !isDocumentary &&
    !isCinemaSceneSketch &&
    (styleUpper === "VINTAGE_FILM" ||
      entities.hasPeriodSetting ||
      ideaLower.includes("1900") ||
      ideaLower.includes("vintage") ||
      ideaLower.includes("old years") ||
      (genre || "").toLowerCase().includes("historical") ||
      (genre || "").toLowerCase().includes("period"));

  const isGhibli =
    styleUpper === "GHIBLI_ANIME" ||
    styleUpper === "GHIBLI" ||
    ideaLower.includes("ghibli") ||
    ideaLower.includes("zibly");
  const isCartoon = styleUpper === "CARTOON_2D" || styleUpper === "CARTOON";
  const is3DAnim = styleUpper === "ANIMATION_3D" || styleUpper === "KIDS_3D_ANIMATION" || styleUpper === "3D_ANIMATION";
  const isAnime = styleUpper === "ANIME" || isGhibli;
  const isAnimated = isAnime || isGhibli || isCartoon || is3DAnim;
  const isStopMotion = styleUpper === "STOP_MOTION" || styleUpper === "CLAYMATION";
  const isComic = styleUpper === "COMIC_BOOK" || styleUpper === "GRAPHIC_NOVEL";
  const isWatercolor = styleUpper === "WATERCOLOR";
  const isFantasy = styleUpper === "FANTASY_CONCEPT_ART" || styleUpper === "FANTASY";
  const isCommercial = styleUpper === "LIVE_ACTION_AD" || styleUpper === "COMMERCIAL";
  const isKids = isGhibli || isCartoon || is3DAnim || ideaLower.includes("rhyme") || ideaLower.includes("nursery") || ideaLower.includes("kid");
  const isBlackAndWhite = styleUpper === "BLACK_AND_WHITE" || styleUpper === "FILM_NOIR";

  // Dynamic Style Description for Google Flow / Veo
  let dynamicStyleDirective = "Photorealistic cinematic film, 35mm lens, authentic cultural textures, shallow depth of field, 24fps";
  let dynamicPeriodDirective = "";

  if (isInedibleCooking) {
    dynamicStyleDirective = `Ultra-high-definition macro craft-culinary cinema, 50mm/85mm probe macro lens optics, crisp daylight f/2.4 depth of field, razor-sharp wet glossy craving glaze and foaming golden oil shimmer (crystal-clear micro-detail with wispy subtle edge steam only—never cloudy smoke obscuring food or faces), vibrant high-density saturated product colors on ${heroTargetName} with colossal catering-scale abundance and 1:1 full-scale hero objects (never miniature dollhouse toy props on spoons or tiny bachelor cookware), natural matte/grain realism on wooden boards and steel tools, bright 5600K high-key daylight studio illumination with even softbox fill, brisk 4X speed-ramped timelapse transitions across sequential action beats, high-speed robotic motion control cinematography (Bolt cinema arm / motorized linear rail slider), strictly linear constant-velocity tracking and probe push-ins, zero handheld camera shake`;
    dynamicPeriodDirective = isLegacyRigidTarget
      ? `- Inedible Craft-Culinary Continuity: Maintain 100% physical material integrity of ${heroTargetName}. Components must retain their authentic material shape, contours, labels, and textures; strictly PROHIBIT dissolving into generic cubes or dice. Plated dish must be composed 80% of authentic components of ${heroTargetName}, strictly not disguised as wheat noodles or grocery food.${heroPropLock ? ` Locked Prop DNA: ${heroPropLock}.` : ""}`
      : `- Inedible Craft-Culinary Continuity (Stage-Aware Progressive Transformation): ${heroTargetName} remains physically recognizable during opening and dismantling, then undergoes tangible culinary-inspired preparation (chopped, crushed, shaved, seared, melted, tempered, caramelized, or whisked) into a unified conceptual creation without unrelated fresh grocery salads or generic restaurant plates.${heroPropLock ? ` Active Stage Focus: ${heroPropLock}.` : ""}`;
  } else if (isCulinary) {
    dynamicStyleDirective = "Ultra-high-definition macro culinary cinema, 50mm/85mm probe macro lens optics, crisp daylight depth of field, glistening natural oils, vibrant crisp fresh ingredient textures, bright 5600K high-key natural daylight kitchen illumination with even white bounce fill light, zero dark corners, 60fps high-speed fluid and rising steam physics, high-speed robotic linear slider camera movement, zero handheld camera shake";
    dynamicPeriodDirective = "- Master Workstation Continuity: Maintain exact same brightly lit clean countertop material, natural oak cutting board grain, and cookware style across every shot. Consistent bright airy daylight kitchen background with clean crystal-clear depth clarity.";
  } else if (isVintage) {
    dynamicStyleDirective = "Authentic 1900s vintage 35mm archival film aesthetic, natural cellulose film grain, soft warm sepia and muted earth-tone palette, period-accurate historical lighting, gentle optical lens bloom, organic 24fps motion blur";
    dynamicPeriodDirective = "- Period & Wardrobe Integrity: Strictly authentic 1900s early 20th-century historical era. Characters strictly wear period-accurate hand-spun unbleached khadi attire, traditional dhotis, veshti, angavastram. Strictly PROHIBIT modern machine-stitched collared shirts, modern t-shirts, modern synthetic fabrics, sneakers, modern wristwatches, or contemporary buildings.";
  } else if (isGhibli) {
    dynamicStyleDirective = "Enchanting Studio Ghibli hand-painted feature animation aesthetic, lush watercolor landscapes, vibrant rolling green hills, fluffy clouds in azure skies, warm whimsical character design with expressive eyes and fluid hand-drawn 24fps motion, Hayao Miyazaki pastoral nature";
    dynamicPeriodDirective = "- Ghibli & Nature Scenery Integrity: Vibrant pastoral scenery, soft watercolor meadows, sparkling clear daylight, joyful wholesome atmosphere. Strictly NO live-action, NO realistic human skin, NO dark or gritty themes.";
  } else if (isCinemaSceneSketch) {
    dynamicStyleDirective = "Detailed hand-drawn graphite pencil & fine ink cinema illustration on textured archival cream sketchpad paper with delicate colored-pencil and translucent watercolor washes, faithful expressive Tamil cinema character likenesses";
    dynamicPeriodDirective = "- Cinema Scene Sketch Continuity: Preserve faithful multi-panel or portrait cinema framing on clean archival ivory paper with crisp hand-drawn graphite outlines, expressive shading, and warm colored-pencil washes. Strictly zero cartoonish distortion or messy AI text.";
  } else if (isCartoon) {
    dynamicStyleDirective = "Charming 2D storybook kids cartoon animation, bright playful colors, bold expressive line art, cheerful character animation, joyful sunny atmosphere at 24fps";
    dynamicPeriodDirective = "- Kids Cartoon Integrity: Fun, vibrant, colorful storybook aesthetics. Child-friendly joyful expressions.";
  } else if (is3DAnim) {
    dynamicStyleDirective = "Vibrant Pixar/Disney-quality 3D kids animation, soft warm global illumination, expressive stylized character models, bouncy playful physics, saturated child-friendly color grading";
    dynamicPeriodDirective = "- 3D Kids Animation Integrity: Friendly stylized characters, soft warm lighting, joyful atmosphere.";
  } else if (isStopMotion) {
    dynamicStyleDirective = "Handcrafted tactile stop-motion animation, physical clay and miniature articulated puppet textures, subtle 12fps tactile frame cadence, miniature studio set lighting with shallow macro depth of field";
    dynamicPeriodDirective = "- Stop-Motion Integrity: Tactile handcrafted clay and miniature aesthetic. Strictly NO smooth digital CGI, NO live-action photorealism.";
  } else if (isComic) {
    dynamicStyleDirective = "Bold graphic novel comic-book illustration art, rich halftone dot printing patterns, expressive ink cross-hatching, high-contrast dynamic line work, cinematic comic panel composition";
    dynamicPeriodDirective = "- Comic-Book Integrity: Stylized graphic novel illustrations with dramatic ink lines and bold colors. Strictly NO photorealism.";
  } else if (isWatercolor) {
    dynamicStyleDirective = "Luminous hand-painted watercolor illustration, soft pigment washes on textured cotton paper, delicate expressive line work, luminous gentle natural lighting";
    dynamicPeriodDirective = "- Watercolor Integrity: Fine-art watercolor washes and gentle color gradients. Strictly NO harsh 3D plastic or live-action realism.";
  } else if (isFantasy) {
    dynamicStyleDirective = "Epic digital matte painting and fantasy concept art, sweeping atmospheric volumetric lighting, ethereal god-rays, grand cinematic scale, rich mystical detailing";
    dynamicPeriodDirective = "- Fantasy Art Direction: Mythical high-fantasy production design with grand atmospheric depth.";
  } else if (isCommercial) {
    dynamicStyleDirective = "Premium high-end commercial advertising cinematography, vibrant pristine color grading, Arri Alexa 65mm clarity, glamorous commercial studio lighting, 60fps high-definition fluid motion";
    dynamicPeriodDirective = "- Commercial Integrity: Clean commercial gloss, vibrant colors, premium studio lighting.";
  } else if (isAnime) {
    dynamicStyleDirective = "High-end Japanese anime cinematic feature style, rich expressive dynamic lighting, painterly hand-crafted backgrounds, 24fps animation pace";
  } else if (isBlackAndWhite) {
    dynamicStyleDirective = "Classic high-contrast black-and-white 35mm film photography, rich silver-halide tonal gradation, deep dramatic shadows, vintage optical grain at 24fps";
  } else if (isDocumentary) {
    dynamicStyleDirective = "Grounded documentary cinema realism, natural ambient daylight, true-to-life color grading, 35mm lens, 24fps motion blur";
  }

  // 1. Duration Quantization (Google Flow / Omni 1.1 Flash minimum 8s standard; Kling / Veo / Wan 4s-5s for rapid ASMR shorts)
  const rawDuration = targetDurationSeconds || 8;
  const normalizedDuration = rawDuration <= 4 ? 4 : rawDuration <= 6 ? 5 : rawDuration >= 9 ? 10 : 8;
  const targetDurationLabel = `${normalizedDuration} seconds`;

  // 2. Aspect Ratio & Framing
  const isPortrait = aspectRatio === "PORTRAIT_9_16" || aspectRatio === "9:16";
  const isSquare = aspectRatio === "SQUARE_1_1" || aspectRatio === "1:1";
  const arParam = isPortrait ? "9:16" : isSquare ? "1:1" : "16:9";
  const orientationLabel = isPortrait
    ? "9:16 Vertical / Portrait (1080x1920) - Mobile Fullscreen"
    : isSquare
      ? "1:1 Square (1080x1080)"
      : "16:9 Landscape (1920x1080) - Cinematic Film";
  const framingDesc = isPortrait ? "9:16 vertical mobile portrait" : "16:9 widescreen cinematic";

  const shotFraming = shotSize
    ? shotSize.toLowerCase().endsWith("shot")
      ? shotSize
      : `${shotSize} Shot`
    : "Medium Shot";

  // Dynamic lens framing tailored to shot size & culinary camera angle
  let dynamicLensFraming = `${shotFraming}, 35mm lens, 24fps motion blur`;
  const framingLower = (shotFraming + " " + (shotSize || "")).toLowerCase();
  if (isInedibleCooking) {
    const isSmallComponents = /\b(keycaps?|keys?|switches?|resistors?|diced|cubes?|chips?|screws?|wires?|ribbon|puller|springs?|earbuds?|tweezers?|plating)\b/i.test(actionLower);
    if (isSmallComponents || framingLower.includes("macro") || framingLower.includes("close")) {
      dynamicLensFraming = `${framingLower.includes("macro") ? shotFraming : "Macro Close-Up Shot"}, 85mm probe macro lens at 45° angle, f/2.4 crisp macro depth of field, razor-sharp high-visibility focus on authentic components of ${heroTargetName}, surface textures, and culinary glaze`;
    } else if (framingLower.includes("top-down") || framingLower.includes("overhead") || framingLower.includes("bird") || framingLower.includes("flat lay")) {
      dynamicLensFraming = `${shotFraming}, 90-degree overhead bird's-eye flat lay perspective looking directly down at the brightly lit workstation cutting board and ${heroTargetName} components`;
    } else if (framingLower.includes("close-up") || framingLower.includes("cu")) {
      dynamicLensFraming = `${shotFraming}, 50mm cinema prime lens, crisp daylight separation, bright natural visibility`;
    } else if (framingLower.includes("wide")) {
      dynamicLensFraming = `${shotFraming}, 24mm wide master lens, brightly lit open kitchen workstation background staging`;
    }
  } else if (isCulinary) {
    if (framingLower.includes("macro") || framingLower.includes("extreme close") || framingLower.includes("ecu")) {
      dynamicLensFraming = `${shotFraming}, 85mm probe macro lens at 45° angle, f/2.4 crisp macro depth of field, razor-sharp high-visibility focus on active ingredient contact or bubbling oil`;
    } else if (framingLower.includes("top-down") || framingLower.includes("overhead") || framingLower.includes("bird") || framingLower.includes("flat lay")) {
      dynamicLensFraming = `${shotFraming}, 90-degree overhead bird's-eye flat lay perspective looking directly down at the brightly lit workstation cutting board`;
    } else if (framingLower.includes("pov") || framingLower.includes("chef") || framingLower.includes("first-person") || framingLower.includes("hands")) {
      dynamicLensFraming = `${shotFraming}, first-person chef hands perspective, natural eye-level bright cooking view`;
    } else if (framingLower.includes("close-up") || framingLower.includes("cu")) {
      dynamicLensFraming = `${shotFraming}, 50mm cinema prime lens, crisp background separation, bright appetizing daylight illumination`;
    } else if (framingLower.includes("wide")) {
      dynamicLensFraming = `${shotFraming}, 24mm wide master lens, brightly lit open sunlit kitchen background staging`;
    }
  }

  // 3. Clean, normalize, and sanitize actions against AI text hallucinations
  const sanitizeOnScreenText = (t: string): string =>
    t
      .replace(/\b(?:On-screen text|On screen text|Text on screen|Subtitles?|Caption|Title overlay|Watermark|Disclaimer)\s*:\s*['"][^'"]*['"]\.?/gi, "")
      .replace(/\b(?:On-screen text|On screen text|Text on screen|Subtitles?|Caption|Title overlay|Watermark|Disclaimer)\s*:\s*[^\n.]+\.?/gi, "")
      .replace(/["']?CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY[^"'\n.]*["']?\.?/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();

  const rawAction = sanitizeOnScreenText(actionDescription.trim());
  const naturalAction = sanitizeOnScreenText(
    rawAction
      .replace(/\[@([A-Za-z0-9_-]+)\]/g, "$1")
      .replace(/@([A-Za-z0-9_-]+)/g, "$1")
      .replace(/\s{2,}/g, " ")
      .replace(/\.{2,}/g, ".")
      .trim()
  );

  const scaleResolution = groundActionComponentScale(naturalAction, heroTargetName);
  const groundedActionText = scaleResolution.groundedText;

  // 4. Character Tagging and Wardrobe Lock
  const mentionsShadowAlchemist = /shadow\s*alchemist/i.test(`${actionDescription} ${sourceIdea || ""}`);
  const isGenericCharName =
    (!characterName || characterName.trim().length === 0 || characterName.toLowerCase() === "character") &&
    !mentionsShadowAlchemist &&
    !isInedibleCooking;
  const hasRealCharacter = !isGenericCharName;
  const rawCharName = hasRealCharacter
    ? characterName?.trim() || (isInedibleCooking || mentionsShadowAlchemist ? "The Shadow Alchemist" : "")
    : "";
  const charName = /Shadow\s*Alchemist/i.test(rawCharName) ? "The Shadow Alchemist" : rawCharName;
  const bracketedCharTag = charName ? `[@${charName.replace(/[^a-zA-Z0-9]/g, "")}]` : "";

  const normalizeBrightCulinaryAction = (text: string): string => {
    if (!isCulinary) return text;
    return text
      .replace(/\bin a moody workshop\b/gi, "in a brightly lit open daylight kitchen workshop")
      .replace(/\bdark\s+walnut\b/gi, "natural light-grain oak")
      .replace(/\bdark\s+wooden\b/gi, "bright natural-oak")
      .replace(/\bdark\s+wood\b/gi, "warm natural oak")
      .replace(/\bdark\s+butcher\s+block\b/gi, "bright natural-oak butcher block");
  };

  const resolvedLighting = isCulinary ? resolveCulinaryLighting(lighting) : lighting;
  const brightLocationDesc = isCulinary
    ? resolveBrightCulinaryEnvironment(locationDescription)
    : locationDescription;

  const anchorHandReferences = (text: string): string => {
    if (!hasRealCharacter || !bracketedCharTag) return text;
    const canonicalHand = `${bracketedCharTag}'s black textured grip-gloved hands`;
    return text
      .replace(
        /\[@[A-Za-z0-9_-]+\]'s\s+(?:clean\s+)?(?:matte-black\s+)?(?:nitrile-?)?(?:black-?)?(?:textured\s+)?(?:grip-)?gloved\s+hands\b/gi,
        "__CANONICAL_HAND__",
      )
      .replace(
        /\b(?:two\s+)?(?:(?:black|matte-black|nitrile|clean|textured|grip)[-\s]+)*gloved\s+hands\b/gi,
        canonicalHand,
      )
      .replace(/__CANONICAL_HAND__/g, canonicalHand);
  };

  const actionCleaned = anchorHandReferences(
    normalizeBrightCulinaryAction(
      sanitizeOnScreenText(
        groundedActionText
          .replace(/\((?:wearing|dressed in)[^)]*\)\s*/gi, "")
          .replace(/\bthe shadow alchemist\b/gi, bracketedCharTag || "The Shadow Alchemist")
          .replace(/\bthe alchemist\b/gi, bracketedCharTag || "The Shadow Alchemist")
          .replace(/\s{2,}/g, " ")
          .replace(/\.{2,}/g, ".")
          .trim()
      )
    )
  );

  const cleanCommercialWardrobe = (text: string): string => {
    if (!text || isVintage) return text;
    return text
      .replace(/\bdistressed\s+leather(?:\s+artisan|\s+commercial)?\s+apron\b/gi, "tailored brown leather chef apron with brass buckles")
      .replace(/\bleather(?:\s+artisan|\s+commercial)?\s+apron\b/gi, "tailored brown leather chef apron with brass buckles")
      .replace(/\bdistressed\s+leather\b/gi, "tailored brown leather")
      .replace(/\b(?:vintage|polished\s+gleaming\s+gold-)?\s*brass\s+(?:dual-lens\s+)?tinker\s+goggles\b/gi, "polished brass dual-lens goggles")
      .replace(/\btinker\s+goggles\b/gi, "brass dual-lens goggles")
      .replace(/\bvintage\b\s*/gi, "")
      .replace(/\bartisan\b\s*/gi, "")
      .replace(/\s{2,}/g, " ")
      .replace(/,\s*,/g, ",")
      .trim();
  };

  const resolvedCharacterDescription = cleanCommercialWardrobe(
    characterDescription ||
    (charName === "The Shadow Alchemist"
      ? "an athletic male culinary alchemist chef, handsome crisp facial structure, looking directly into the camera lens with sharp hazel eyes, swept dark hair with polished brass dual-lens goggles resting on crown, wearing a sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, and black textured grip gloves"
      : ""),
  );

  const resolvedWardrobeLock = cleanCommercialWardrobe(
    wardrobeLock ||
    (charName === "The Shadow Alchemist"
      ? "polished brass dual-lens goggles on forehead, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, black textured grip gloves"
      : ""),
  );

  let taggedAction = rawAction;
  if (hasRealCharacter && bracketedCharTag) {
    if (/\bthe shadow alchemist\b/i.test(taggedAction)) {
      taggedAction = taggedAction.replace(/\bthe shadow alchemist\b/gi, bracketedCharTag);
    } else if (/\bthe alchemist\b/i.test(taggedAction)) {
      taggedAction = taggedAction.replace(/\bthe alchemist\b/gi, bracketedCharTag);
    } else if (!taggedAction.includes("[@")) {
      taggedAction = `${bracketedCharTag} ${taggedAction}`;
    }
  }

  if (hasRealCharacter && resolvedWardrobeLock && taggedAction.includes(bracketedCharTag)) {
    const hasWardrobe = /wearing|dressed in|shorts|saree|dhoti|veshti|pants/i.test(taggedAction);
    if (!hasWardrobe) {
      taggedAction = taggedAction.replace(
        bracketedCharTag,
        `${bracketedCharTag} (wearing ${resolvedWardrobeLock})`,
      );
    }
  }
  taggedAction = sanitizeOnScreenText(taggedAction);

  // 5. Camera Movement Resolution (Linear Robotic Motion Control for Culinary/Inedible)
  let cameraMotion = resolveLinearRoboticCameraMotion(cameraMovement, isInedibleCooking || isCulinary);
  const naturalCameraMotion = cameraMotion
    .replace(/\[@([A-Za-z0-9_-]+)\]/g, "$1")
    .replace(/@([A-Za-z0-9_-]+)/g, "$1")
    .trim();

  // 6. Dialogue vs Voiceover Mutual Exclusivity
  let formattedDialogue = dialogue ? dialogue.trim() : "";
  if (formattedDialogue) {
    if (hasRealCharacter && charName && bracketedCharTag) {
      const escapedChar = charName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      formattedDialogue = formattedDialogue
        .replace(new RegExp(`^${escapedChar}:`, "gi"), `${bracketedCharTag} speaks:`)
        .replace(new RegExp(`@${escapedChar}\\s+speaks:`, "gi"), `${bracketedCharTag} speaks:`);
      const speakerLead = formattedDialogue.split(/[:\u201C"]/)[0] || "";
      const hasExplicitSpeakerClause =
        /^\s*(?:Only\b|[^:\n]{2,90}\s*(?:\([^)]+\))?\s*:)/i.test(formattedDialogue.trim()) ||
        new RegExp(`\\b${escapedChar}\\b`, "i").test(speakerLead);
      if (!hasExplicitSpeakerClause && !formattedDialogue.includes("[@") && !formattedDialogue.includes("@")) {
        formattedDialogue = `${bracketedCharTag} speaks: ${formattedDialogue}`;
      }
    }
  }
  const hasDialogue = Boolean(formattedDialogue && formattedDialogue.length > 0);
  const naturalDialogue = formattedDialogue
    ? formattedDialogue.replace(/\[@([A-Za-z0-9_-]+)\]/g, "$1").replace(/@([A-Za-z0-9_-]+)/g, "$1").trim()
    : "";

  const hasGarudanSpeaker =
    /(?:^|[\s."”])(?:Only\s+)?(?:Garudan(?:-0?[12])?\b|Drone\b|கருடன்(?:\s*\([^)]+\))?)[^:\n"]{0,45}:/i.test(
      naturalDialogue || ""
    );

  const garudanAudioDirective = hasGarudanSpeaker ? ` ${GARUDAN_VOICE_SPEC}` : "";

  const audioScriptLines: string[] = [];
  if (isPureAsmr) {
    audioScriptLines.push(`- Audio Atmosphere & Foley: Pure Binaural ASMR Culinary Foley — HIGH-VOLUME CLOSE-MIC AMPLIFIED AUDIO (peaking at -1dB). Mixed LOUD and prominent with maximum acoustic punch and high presence (loud crisp knife chops on end-grain wood, roaring high-decibel sizzling oil crackle, foaming butter, water pouring, violent steam hiss). Strictly zero quiet lull, zero muffled sound. Strictly ZERO spoken dialogue, ZERO voice-over narration, and ZERO background music.`);
  } else if (hasDialogue) {
    audioScriptLines.push(`- Spoken Dialogue: ${formattedDialogue} (with natural ${lang} lip-synchronization)${garudanAudioDirective}`);
  } else if (voiceover && voiceover.trim().length > 0) {
    audioScriptLines.push(`- Voice-Over (Narrator): "${voiceover.trim()}"`);
  } else {
    audioScriptLines.push(`- Atmosphere: Pure visual action & ambient Foley (No spoken dialogue or voice-over)`);
  }
  if (audioPrompt && !isPureAsmr) {
    audioScriptLines.push(`- Audio Atmosphere & Foley: ${audioPrompt.trim()}`);
  }

  // 7. Assemble Universal Negative Constraints Matrix
  const negativeList: string[] = [
    "plastic skin",
    "distorted anatomy",
    "extra limbs",
    "motion jitter",
    "blur",
    "subtitles",
    "watermark",
    "text",
  ];

  const isStylizedArt = isAnimated || isStopMotion || isComic || isWatercolor;

  if (isStylizedArt) {
    negativeList.push(
      "photorealistic live action",
      "real human photograph",
      "dark gritty horror",
      "grotesque",
      "scary",
      "dull drab colors"
    );
    if (isStopMotion) {
      negativeList.push("smooth digital CGI", "glossy 3D animation", "photorealism");
    }
  } else if (!isFantasy) {
    negativeList.push("CGI", "3D render", "cartoon", "anime");
  }

  // Skeletal negatives
  negativeList.push(
    "backwards head",
    "twisted neck",
    "180 degree head rotation",
    "broken spine",
    "contorted body",
    "disjointed torso",
    "mismatched limbs",
  );

  // Culinary negatives to prevent phantom limbs, floating utensils, morphing food, or amateur handheld camera motion
  if (isCulinary) {
    negativeList.push(
      "dim lighting",
      "dark room",
      "underexposed",
      "muddy shadows",
      "heavy vignette",
      "low-key gloomy lighting",
      "muddy brown tones",
      "three hands",
      "3 hands",
      "extra hand",
      "three arms",
      "extra arms",
      "duplicated limb",
      "phantom hand",
      "third hand",
      "extra arm",
      "floating knife",
      "detached blade",
      "morphing vegetable",
      "morphing meat",
      "plastic food",
      "synthetic sheen",
      "spontaneous burning",
      "floating pan",
      "extra fingers",
      "deformed hands",
      "unnatural slicing",
      "disappearing food",
      "handheld camera",
      "handheld camera shake",
      "organic camera float",
      "organic sway",
      "breathing camera wobble",
      "traditional cooking video shoot",
      "amateur cooking video",
      "shaky cam",
      "casual handheld camera",
      "unsteady camera operator",
      "camera drift",
      "non-linear camera jitter",
      "accidental camera bump",
      "tilting wobble"
    );

    const station = detectCulinaryStation(actionCleaned + " " + (actionDescription || ""), cameraMovement, sceneNumber);

    if (station === "RAPID_HOOK") {
      negativeList.push(
        "cooking stove",
        "iron tawa",
        "scrapers on tawa",
        "frying pan",
        "generic cubes",
        "plain plastic blocks",
        "tofu",
        "real food",
        "cooked chicken",
        "triangle",
        "triangle pyramids",
        "handheld camera wobble",
        "blur",
        "slow motion walking",
        "talking",
        "dialogue"
      );
    } else if (station === "OBJECT_SOURCING") {
      negativeList.push(
        "cutting board",
        "wooden chopping board",
        "chopping knife",
        "chef knife",
        "cleaver",
        "knife in hand",
        "slicing",
        "chopping",
        "dicing",
        "loose keys on table",
        "loose switches on table",
        "scattered keys",
        "stove",
        "open flame",
        "wok",
        "frying pan",
        "raw meat",
        "steak",
        "food",
        "onions",
        "vegetables",
        "cooking on stove",
        "frying ladle",
        "skimmer ladle",
        "skimmer spoon",
        "spoons on pan",
        "kadai on stove",
        "boiling oil",
        "deep frying",
        "premature cooking"
      );
    } else if (station === "TOOL_DISASSEMBLY") {
      negativeList.push(
        "kitchen knife",
        "chef knife",
        "cleaver",
        "slicing",
        "chopping",
        "stove",
        "open flame",
        "wok",
        "pre-scattered keys",
        "loose switches on table before extraction",
        "raw meat",
        "food"
      );
    } else if (station === "MANUAL_FRACTURE") {
      negativeList.push(
        "kitchen knife",
        "chef knife",
        "cleaver",
        "slicing",
        "chopping",
        "stove",
        "open flame",
        "wok",
        "raw meat",
        "food",
        "vanishing pieces"
      );
    } else if (station === "KITCHEN_MACHINERY") {
      negativeList.push(
        "chopping knife",
        "cleaver",
        "cutting board",
        "stove",
        "open flame",
        "frying pan",
        "wok",
        "raw meat",
        "food"
      );
    } else if (station === "CULINARY_CUTTING") {
      negativeList.push(
        "disappearing object",
        "vanishing chassis",
        "morphing into food",
        "generic cubes",
        "tofu",
        "stove",
        "open flame",
        "wok",
        "raw meat",
        "steak"
      );
    } else if (station === "LIQUID_MARINADE") {
      negativeList.push(
        "chopping knife",
        "cleaver",
        "stove",
        "open flame",
        "wok",
        "raw meat",
        "food"
      );
    } else if (station === "STOVE_COOK") {
      negativeList.push(
        "cutting board",
        "wooden chopping board",
        "chopping knife",
        "cleaver",
        "slicing raw meat",
        "raw ingredient prep",
        "knife in hand",
        "cutting knife",
        "walking away from stove",
        "untouched separate ingredients",
        "unmixed raw piles",
        "ingredients not mixing",
        "cutting in background"
      );
    } else if (station === "PLATING_SERVE") {
      negativeList.push(
        "stove",
        "open flame",
        "frying pan",
        "sizzling skillet",
        "raw meat",
        "chopping knife",
        "cleaver",
        "cleaver slicing",
        "cutting board",
        "wooden chopping board",
        "chopping on board",
        "knife slicing",
        "cutting in background",
        "bread wrap",
        "burrito wrap",
        "raw untouched piles",
        "separate unmerged ingredients",
        "unmixed raw piles"
      );
    } else if (station === "HERO_REACTION") {
      negativeList.push("chopping knife", "cleaver", "chopping", "slicing", "stove", "open flame", "raw meat", "food");
    } else if (station === "COUNTER_REVEAL") {
      negativeList.push("stove", "frying pan", "skillet", "hot oil", "sizzle", "cooking", "flame", "boiling", "chopping knife", "picking up meat", "putting meat in pan", "throwing in pan", "dropping in pan", "teleporting", "roaring flame", "wok", "gas burner", "burning stove", "cooking in background");
    } else {
      // BOARD_PREP
      negativeList.push("stove", "frying pan", "skillet", "hot oil", "dropping herbs into pan", "curry leaf in pan", "burner flame", "cooking on stove", "knife turning into herbs", "knife turning into leaf", "blade morphing into plant", "transforming knife", "knife changing shape", "picking up raw steak", "putting meat in pan", "teleporting", "walking away from board", "roaring flame", "wok", "gas burner", "burning stove", "cooking in background");
    }
  }

  // Universal negatives to eliminate burned-in text, subtitles, and watermarks across all models
  negativeList.push(
    "on-screen text",
    "subtitles",
    "burned-in text",
    "watermark",
    "captions",
    "letters",
    "words on screen",
    "disclaimer text",
    "typography",
    "logo"
  );

  // Inedible technical cooking negatives to eliminate generic cubes, dice, real food, and fast food hallucinations
  if (isInedibleCooking) {
    negativeList.push(
      "generic cubes",
      "plain plastic blocks",
      "tofu",
      "dice",
      "wheat noodles",
      "pasta",
      "flour spaghetti",
      "lo mein",
      "real food",
      "grocery food",
      "meat",
      "pork bacon",
      "real bacon",
      "cooked meat",
      "chicken",
      "beef",
      "tomatoes",
      "diced tomatoes",
      "onions",
      "diced onions",
      "salsa",
      "pico de gallo",
      "real cheese",
      "cheddar cheese",
      "dairy cheese",
      "dairy",
      "tortilla",
      "real bread",
      "edible food",
      "grocery vegetables",
      "broccoli",
      "blurry keys",
      "deformed components",
      "eating",
      "biting",
      "chewing",
      "tasting",
      "putting in mouth",
      "swallowing",
      "open mouth",
      "licking"
    );

    const wantsWeatheredPatina = /\b(rusty|muddy|dirty|distressed|scuffed|tarnished|stained)\b/i.test(
      `${heroTargetName} ${sourceIdea || ""}`,
    );
    if (!wantsWeatheredPatina) {
      negativeList.push(
        "scuffed surface",
        "muddy grime",
        "dirty stains",
        "washed-out dull color",
        "desaturated muddy tones",
        "plasticized cutting board"
      );
    }

    // Mass catering scale & crystal-clear craving locks (never miniature toy props or foggy smoke blur)
    negativeList.push(
      "miniature toy props",
      "dollhouse miniature bat on spoon",
      "tiny bachelor pot",
      "lonely single object",
      "thick blurry smoke obscuring food",
      "cloudy gray steam blocking chef face"
    );

    // Character identity & anatomy locks
    negativeList.push(
      "different actor",
      "face morphing",
      "character drift",
      "changing ethnicity",
      "circular respirator filters",
      "gas mask canister",
      "breathing tubes",
      "missing goggles",
      "extra fingers",
      "deformed thumb",
      "rubbery hands",
      "floating arm"
    );

    // Dynamic Sub-Component Scale & Anti-Drift Negatives
    if (scaleResolution.negativeTokens.length > 0) {
      negativeList.push(...scaleResolution.negativeTokens);
    }
    if (scaleResolution.isLargeObject) {
      negativeList.push(
        "tiny domestic frying pan",
        "small kitchen skillet",
        "household saucepan"
      );
    }

    // Hero Prop locks
    const isGameBoyTarget = /game\s*boy|gameboy|pokemon|nintendo/i.test(`${actionDescription} ${heroTargetName} ${sourceIdea || ""}`);
    if (isGameBoyTarget) {
      negativeList.push(
        "classic 1989 grey Game Boy",
        "beige DMG-01 brick",
        "grey handheld housing",
        "retro 1989 DMG"
      );
    }

    const isBicycleTarget = /bicycl|bycycl|cycle|bike|tire|chain|pedal|spoke/i.test(`${actionDescription} ${heroTargetName} ${sourceIdea || ""}`);
    if (isBicycleTarget) {
      negativeList.push(
        "car tire",
        "truck tire",
        "automotive tire",
        "tractor tire",
        "motorcycle tire",
        "fat vehicle tire",
        "giant automotive tire",
        "thick car rubber",
        "car wheel",
        "automotive rim",
        "semi truck wheel"
      );
    }

    const isNokiaTarget = /nokia|3310|1100|brick phone|feature phone|keypad phone/i.test(`${actionDescription} ${heroTargetName} ${sourceIdea || ""}`);
    if (isNokiaTarget) {
      negativeList.push(
        "modern touchscreen smartphone",
        "iPhone",
        "Android smartphone",
        "curved OLED glass",
        "single phone",
        "grocery food",
        "car battery",
        "household teacup"
      );
    }

    if (isSoapTarget) {
      negativeList.push(
        "few pieces",
        "sparse ingredients",
        "small portion",
        "tiny pile",
        "single soap bar",
        "small domestic pan",
        "domestic skillet",
        "small cutting board",
        "home kitchen",
        "empty table",
        "miniature serving",
        "scanty food",
        "solitary object",
        "triangle",
        "triangle shape",
        "pyramid",
        "pyramid shape",
        "geometric cone",
        "conical pile",
        "conical mound",
        "conical pyramid",
        "rigid pyramid",
        "identical triangle shape",
        "real meat",
        "real cooked chicken",
        "shredded chicken",
        "chicken kothu",
        "cooked chicken meat",
        "shredded poultry",
        "dull brown food",
        "brown cooked food",
        "brown chicken",
        "brown meat heap",
        "ordinary grocery food",
        "real wheat flour",
        "realistic edible food",
        "meat curry",
        "missing soap elements",
        "missing blue soap",
        "missing ruby soap",
        "missing emerald soap"
      );
    }

    if (isBulbTarget) {
      negativeList.push(
        "few bulbs",
        "single bulb",
        "small domestic pan",
        "domestic skillet",
        "empty table",
        "soap",
        "soap lather",
        "bubbles",
        "real potatoes",
        "real peas",
        "real chicken",
        "real meat",
        "shredded chicken",
        "curry sauce bottle",
        "ketchup bottle",
        "fluorescent tube",
        "LED flat panel",
        "plastic toys",
        "grocery food"
      );
    }

    if (isStoneTarget) {
      negativeList.push(
        "yellow egg noodles",
        "instant ramen cake",
        "soft tofu cubes",
        "grocery flour sack",
        "plastic hand squeezer",
        "deep fried food",
        "brown pastry",
        "oil pouring",
        "frying oil ladle",
        "soap",
        "light bulbs",
        "meat",
        "chicken",
        "opaque white bakery dough",
        "bread dough",
        "pizza dough",
        "wheat dough",
        "grocery flour",
        "maida",
        "white rice vermicelli",
        "boiled pasta",
        "grocery noodles",
        "vegetable curry",
        "diced potatoes",
        "horizontal lathe press",
        "horizontal extruder",
        "overhead screw jack",
        "overhead ceiling screw column"
      );
    }
  }

  // Pure ASMR negatives to enforce zero speech or loud tracks
  if (isPureAsmr) {
    negativeList.push(
      "talking",
      "speaking",
      "speech",
      "spoken dialogue",
      "voiceover",
      "singing",
      "loud music",
      "synthesizer music",
      "soundtrack",
      "subtitles",
      "on-screen text"
    );
  }

  // Mechanical / Draft animal negatives if vehicles or animals are detected
  if (entities.hasVehicleOrMount) {
    negativeList.push(
      "animals hitched to rear of cart",
      "bull tied behind vehicle",
      "animals hitched to both ends of vehicle",
      "duplicate bulls",
      "two-headed cart",
      "morphing livestock",
      "backwards bull",
      "detached wheels",
      "floating carriage",
    );
  }

  // Prop negatives if handheld props detected
  if (entities.hasHandheldProp) {
    negativeList.push("floating prop", "duplicated object", "extra fingers", "morphing weapon");
  }

  // Period setting negatives: heavily penalize modern items if vintage/period setting
  if (isVintage || entities.hasPeriodSetting) {
    negativeList.push(
      "modern western clothing",
      "modern collared shirt",
      "modern button shirt",
      "modern casual shirt",
      "t-shirt",
      "jeans",
      "full pants",
      "long trousers",
      "modern wristwatch",
      "sneakers",
      "modern shoes",
      "plastic",
      "asphalt road",
      "concrete buildings",
      "modern digital camera look",
      "modern HDR digital sheen",
      "synthetic bright dyes"
    );
  }

  const universalNegativePrompt = Array.from(new Set(negativeList)).join(", ");

  // 8. Build Google Flow / Veo Structured Master Prompt
  const flowRules: string[] = [
    isPureAsmr
      ? `- Constraints & Audio: Pure visual culinary cinema & pristine binaural ASMR sound design. Strictly NO spoken words, NO voiceover, NO lip movement, and NO background music.`
      : isAnimated
        ? `- Constraints & Audio: High quality animated feature film visual style; expressive lively animation; natural lip synchronization; maintain exact locked character design, wardrobe, and clothing; avoid live-action realism, photorealistic humans, dark gritty tones, jittery camera motion, blur; no generated subtitles or on-screen text overlays.`
        : `- Constraints & Negative Directives: Only the active speaking character moves their lips; accurate natural ${lang} lip synchronization; maintain exact locked character face, wardrobe, and clothing; avoid 3D render, CGI, cartoon, anime, plastic skin, morphing, multiple limbs, distorted hands, modern western faces, jittery camera motion, blur; no generated subtitles or on-screen text overlays.`,
    `- ${UNIVERSAL_PHYSICAL_LAWS.SKELETAL_ALIGNMENT}`,
    `- ${UNIVERSAL_PHYSICAL_LAWS.SPATIAL_DEPTH_SEPARATION}`,
  ];

  if (isInedibleCooking) {
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.getInedibleObjectPhysics(heroTargetName)}`);
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.PROGRESSIVE_CULINARY_FUSION}`);
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.ROBOTIC_LINEAR_CAMERA_KINEMATICS}`);
    flowRules.push(`- Inedible Prop & Food Negative Directives: Strictly NO on-screen text, NO subtitles, NO captions, NO burned-in watermarks. Strictly NO real grocery food, NO pork bacon, NO raw or diced tomatoes, NO onions, NO dairy cheese slices, NO edible fast food, NO separate unmerged raw piles. All elements must maintain authentic inedible hardware physics.`);
    if (isGameBoyTarget) {
      flowRules.push(`- Console Prop DNA Invariant: Authentic Translucent Purple Game Boy Color (atomic purple translucent chassis clearly exposing green PCB circuitry, magenta A/B buttons); strictly PROHIBIT 1989 classic grey/beige Game Boy DMG-01 housing, strictly NO thick rectangular beige brick.`);
    }
    if (isNokiaTarget) {
      flowRules.push(`- Phone Prop DNA Invariant: Authentic Bulk Vintage Nokia Mobile Phones (15x Nokia 1100 & 3310 in classic navy blue, slate grey, and cyan shells with rubber keypads); strictly PROHIBIT modern smartphones, curved glass, or touchscreen iPhones.`);
    }
    if (isStoneTarget) {
      flowRules.push(`- Stone & Noodle DNA Invariant: Authentic raw white quartz crystal boulders, rough granite, and crystalline mineral flour extruded into ultra-fine translucent silica noodle threads; strictly PROHIBIT yellow egg noodles, wheat pasta, instant ramen cakes, deep-fried pastry, or frying oil pouring.`);
    }
    if (charName || characterName) {
      flowRules.push(`- Master Character Lock: ${bracketedCharTag || `[@${charName.replace(/[^a-zA-Z0-9]/g, "")}]`} strictly maintains immutable facial geometry, intense hazel eyes, brass tinker goggles on crown, and sleek matte-black half-mask with gold cheekline slit vents. Strictly PROHIBIT circular respirator canisters, breathing tubes, or character face drift.`);
    }
    if (heroPropLock) {
      flowRules.push(`- Hero Prop DNA Lock: ${heroPropLock}`);
    }
    if (targetDurationSeconds && targetDurationSeconds <= 5) {
      flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.VIRAL_RAPID_ASMR_PACING}`);
    }
  } else if (isCulinary) {
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.CULINARY_ASMR_PHYSICS}`);
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.PROGRESSIVE_CULINARY_FUSION}`);
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.ROBOTIC_LINEAR_CAMERA_KINEMATICS}`);
    if (targetDurationSeconds && targetDurationSeconds <= 5) {
      flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.VIRAL_RAPID_ASMR_PACING}`);
    }
  }
  if (!isInedibleCooking && channelRules?.trim()) {
    flowRules.push(`- Channel Rulebook (${channelName || "Channel"}): ${channelRules.trim()}`);
  }
  if (entities.vehicleType === "draft_cart") {
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.MECHANICAL_PROPULSION}`);
  }
  if (entities.hasHandheldProp) {
    flowRules.push(`- ${UNIVERSAL_PHYSICAL_LAWS.PROP_MANIPULATION}`);
  }

  const googleFlowPrompt = [
    normalizeBrightCulinaryAction(taggedAction),
    "",
    `[PRODUCTION SPECS]:`,
    `- Target Duration: ${targetDurationLabel}`,
    `- Aspect Ratio & Orientation: ${orientationLabel}`,
    `- Camera Framing & Lens: ${dynamicLensFraming}`,
    `- Camera Movement & Dynamics: ${cameraMotion}`,
    `- Lighting: ${resolvedLighting || (isVintage ? "Soft warm natural daylight, gentle dust motes, historical period ambience" : "Natural daylight, soft golden illumination, realistic shadows, documentary realism")}`,
    "",
    `[AUDIO & SCRIPT]:`,
    ...audioScriptLines,
    "",
    `[VISUAL STYLE & PHYSICAL INVARIANTS]:`,
    `- Visual Style: ${dynamicStyleDirective}`,
    dynamicPeriodDirective || null,
    hasRealCharacter && resolvedWardrobeLock && bracketedCharTag
      ? `- Character Wardrobe Lock: ${bracketedCharTag} strictly wears ${resolvedWardrobeLock}. Maintain 100% clothing and physical consistency across every scene.`
      : null,
    ...flowRules,
  ]
    .filter(Boolean)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");

  // 9. Build Kling / Sora Prompt (Credit-Optimized & Period-Aware)
  const klingSceneType = isInedibleCooking
    ? `An ultra-photorealistic macro technical-culinary ASMR ${framingDesc} scene.`
    : isCulinary
      ? `An ultra-photorealistic macro culinary ASMR ${framingDesc} cooking scene.`
      : isVintage
        ? `An authentic 1900s vintage 35mm archival ${framingDesc} film scene.`
        : isGhibli
          ? `An enchanting Studio Ghibli hand-painted anime ${framingDesc} animation scene.`
          : isCartoon
            ? `A playful, colorful 2D cartoon ${framingDesc} animation scene.`
            : is3DAnim
              ? `A vibrant 3D animated ${framingDesc} feature scene.`
              : isAnime
                ? `A cinematic anime ${framingDesc} scene.`
                : `A cinematic ${qualityDescriptor} ${framingDesc} film scene.`;

  const klingAesthetics = isCulinary
    ? `Aesthetics: Ultra-high-definition macro food cinema, 85mm probe macro lens, f/2.4 crisp depth of field, bright 5600K high-visibility daylight exposure, vivid natural color separation, glistening natural oils, 60fps fluid dynamics, appetizing sizzling textures, zero dark room shadows.`
    : isVintage
      ? `Aesthetics: Authentic 1900s archival 35mm film aesthetic, subtle cellulose film grain, warm sepia and muted earth tones, soft optical lens halation, natural textile cloth physics, historical period authenticity.`
      : isGhibli
        ? `Aesthetics: Studio Ghibli hand-painted aesthetic, lush watercolor nature backgrounds, Hayao Miyazaki visual magic, expressive hand-drawn 24fps keyframe animation, warm joyful atmosphere.`
        : isCartoon
          ? `Aesthetics: Playful 2D cartoon animation, bright child-friendly colors, bouncy cheerful physics.`
          : is3DAnim
            ? `Aesthetics: 3D feature animation render, soft global illumination, vibrant playful character animation.`
            : isAnime
              ? `Aesthetics: Japanese anime feature animation aesthetic, expressive keyframe motion, cinematic lighting.`
              : hasRealCharacter
                ? `Aesthetics: Photorealistic 1080p cinema footage, authentic human skin pores with subtle perspiration, natural textile cloth physics, grounded realism, shallow depth of field.`
                : `Aesthetics: Photorealistic 1080p cinema footage, natural organic textures, grounded realism, neutral film grain, shallow depth of field.`;

  const klingPrompt = [
    klingSceneType,
    hasRealCharacter && charName
      ? `Subject: ${charName}, an authentic character with ${(characterDescription || (isCulinary ? "experienced chef hands, rolled-up linen shirt sleeves" : isAnimated ? "charming expressive animated features" : "authentic regional traits")).replace(/\.+$/, "")}, strictly wearing ${wardrobeLock || (isCulinary ? "clean chef attire, rolled sleeves" : isVintage ? "authentic 1900s traditional khadi attire" : isAnimated ? "colorful animated attire" : "traditional clothing")}.`
      : null,
    `Action & Dynamics: ${actionCleaned}.`,
    `Camera & Composition: ${dynamicLensFraming}, ${naturalCameraMotion}.`,
    `Environment & Atmosphere: ${(brightLocationDesc || (isCulinary ? HIGH_VISIBILITY_WORKSTATION_ENV : isVintage ? "Authentic 1900s historical Pudukkottai town" : isGhibli ? "Lush vibrant green meadow under sunny blue sky with fluffy white clouds" : "Authentic film location")).replace(/\.+$/, "")}. Lighting: ${(resolvedLighting || (isVintage ? "soft warm historical golden hour sunlight" : isAnimated ? "bright joyful sunny daylight" : "warm golden hour natural afternoon sunlight")).replace(/\.+$/, "")}.${audioPrompt ? ` Foley ambience: ${audioPrompt.replace(/\.+$/, "")}.` : ""}`,
    isPureAsmr
      ? `Audio Pace: Pure binaural ASMR culinary Foley — HIGH-VOLUME CLOSE-MIC (peaking at -1dB, loud crisp knife chops, roaring oil sizzle, liquid pour, violent steam hiss). Audio mixed LOUD and punchy with high acoustic presence, zero quiet ambient lull, strictly no dialogue or background music.`
      : hasDialogue
        ? `Dialogue & Lip Sync: ${charName} actively speaks dialogue with realistic, perfectly synchronized ${lang} lip movements and expressive facial animation.`
        : `Audio Pace: Pure visual cinema action and environmental Foley, no spoken character dialogue.`,
    entities.hasVehicleOrMount
      ? `Vehicular Invariant: Draft animals must be hitched strictly and exclusively to the front yoke facing forward; no animals at the rear.`
      : null,
    isCulinary
      ? `Culinary Invariant: Max two hands in frame (knife grip + claw grip); cutting board and pans firmly grounded; progressive culinary fusion (ingredients blend into one unified dish, no raw untouched piles); no morphing ingredients or floating knives.`
      : null,
    klingAesthetics,
    `--ar ${arParam} ${klingModeFlag} --negative "${universalNegativePrompt}"`,
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .replace(/\.{2,}/g, ".");

  // 10. Build FLUX.1 / Google Flow Still Reference Prompt (8K Commercial HD — Pure Positive Studio Language)
  const fluxStillOpening = isInedibleCooking
    ? `An ultra-sharp 8K commercial product-advertisement & Michelin culinary studio photograph (spotless glossy obsidian-black & white-marble studio aesthetic, factory-mint brand-new unblemished surfaces, vivid candy-saturated studio lighting), ${shotFraming}.`
    : isCulinary
      ? `A breathtaking 8K macro culinary food photography still (commercial studio grade), ${shotFraming}.`
      : isVintage
        ? `An authentic 1900s vintage 35mm archival film still, ${shotFraming}.`
        : isGhibli
          ? `A breathtaking Studio Ghibli style hand-painted anime still, ${shotFraming}.`
          : isCinemaSceneSketch
            ? `A detailed hand-drawn graphite pencil & colored-pencil cinema illustration on clean cream archival paper, ${shotFraming}.`
            : isCartoon
              ? `A charming colorful 2D children's storybook cartoon illustration still, ${shotFraming}.`
              : is3DAnim
                ? `A stunning Pixar-quality 3D animated film still, ${shotFraming}.`
                : isStopMotion
                  ? `A breathtaking handcrafted stop-motion clay animation still, ${shotFraming}.`
                  : isComic
                    ? `A striking graphic novel comic-book illustration still, ${shotFraming}.`
                    : isWatercolor
                      ? `A delicate luminous hand-painted watercolor illustration still, ${shotFraming}.`
                      : isFantasy
                        ? `An epic cinematic fantasy concept art still, ${shotFraming}.`
                        : isCommercial
                          ? `A crisp high-end commercial advertising film still, ${shotFraming}.`
                          : isAnime
                            ? `A stunning cinematic anime film still, ${shotFraming}.`
                            : `A breathtaking 1080p cinematic documentary film still, ${shotFraming}.`;

  const fluxCinematography = isInedibleCooking
    ? isSoapTarget
      ? `Cinematography: Shot on 85mm f/1.8 macro probe lens, razor-sharp focus on dense unbranded soap bar textures, crisp manufactured edges, paper-thin translucent curly ribbon shavings, glistening golden oil reflections, crisp bright depth clarity, ${resolvedLighting || HIGH_VISIBILITY_CULINARY_LIGHTING}.`
      : isBulbTarget
        ? `Cinematography: Shot on 85mm f/1.8 macro probe lens, razor-sharp focus on vintage amber Edison glass, glowing incandescent spiral tungsten filaments, vibrant multi-colored jewel glass serial rice bulbs, bubbling golden kadai oil reflections, crisp bright depth clarity, ${resolvedLighting || HIGH_VISIBILITY_CULINARY_LIGHTING}.`
        : isStoneTarget
          ? `Cinematography: Shot on 85mm f/1.8 macro probe lens, razor-sharp focus on crystalline white quartz facet planes, rough granite textures, silky pure white mineral flour, and continuous translucent silica noodle threads, crisp bright depth clarity, ${resolvedLighting || HIGH_VISIBILITY_CULINARY_LIGHTING}.`
          : isDessertOrConfectionery
            ? `Cinematography: Shot on Hasselblad / 85mm f/2.0 commercial macro lens, razor-sharp focus on mirror-gloss tempered dark chocolate, vibrant cocoa velvet, and caramelized crisp shards under spotless studio lighting, crisp bright depth clarity, ${resolvedLighting || HIGH_VISIBILITY_CULINARY_LIGHTING}.`
            : `Cinematography: Shot on 85mm f/1.8 macro probe lens with multi-point studio softbox key light + crisp white specular rim lighting delivering razor-sharp Apple/Michelin commercial product pop, immaculate factory-mint spotless mirror-smooth surfaces, clean sleek glossy modern studio tabletop, crisp vibrant candy-saturated colors, bright 5600K high-key commercial daylight studio lighting.`
    : isCulinary
      ? `Cinematography: Shot on 85mm f/1.8 macro probe lens, razor-sharp focus on active ingredient and cutting edge, crisp bright depth clarity, ${resolvedLighting || HIGH_VISIBILITY_CULINARY_LIGHTING}, appetizing natural food glistening.`
      : isVintage
        ? `Cinematography: Shot on early 20th-century vintage 35mm prime lens, authentic cellulose film grain, soft warm sepia and muted earth tones, period-accurate natural daylight, gentle optical bloom, authentic hand-spun khadi textile weave.`
        : isGhibli
          ? `Art Direction: Hand-painted Studio Ghibli background art, lush watercolor meadows, vibrant painted skies, whimsical soft lighting, Hayao Miyazaki aesthetic, warm nostalgic colors.`
          : isCinemaSceneSketch
            ? `Art Direction: Authentic hand-drawn pencil & fine ink cinema sketch on textured ivory sketchbook paper with warm colored-pencil washes, crisp cross-hatching, and emotional nostalgic Tamil film framing.`
            : isCartoon
              ? `Art Direction: Vibrant storybook illustration, playful character expression, bright saturated colors, cheerful sunny outdoor environment.`
              : is3DAnim
                ? `Art Direction: 3D feature animation render, soft ambient occlusion, warm golden sunlight, playful stylized character textures.`
                : isStopMotion
                  ? `Art Direction: Handcrafted clay animation armature, subtle physical thumbprints and tactile clay textures, miniature studio spotlighting, shallow macro depth of field.`
                  : isComic
                    ? `Art Direction: High-contrast ink line art, rich halftone dot printing patterns, dynamic dramatic cross-hatching, vibrant primary comic palette.`
                    : isWatercolor
                      ? `Art Direction: Luminous watercolor on cold-press textured cotton paper, soft bleeding washes, transparent pigment layers, delicate pencil outlines.`
                      : isFantasy
                        ? `Art Direction: Epic fantasy matte painting, sweeping volumetric atmospheric lighting, majestic scale, ethereal god-rays, mythical production design.`
                        : isCommercial
                          ? `Cinematography: Shot on Arri Alexa 65mm sensor, pristine studio lighting, vibrant commercial color grade, razor-sharp focus.`
                          : hasRealCharacter
                            ? `Cinematography: Shot on 35mm master anamorphic prime lens, ${lighting || "warm natural golden hour sunlight, soft shadows"}, shallow depth of field, authentic human skin pores, Kodak Portra 400 film grain, 24fps motion blur, realistic cloth textile folds.`
                            : `Cinematography: Shot on 35mm master anamorphic prime lens, ${lighting || "warm natural golden hour sunlight, soft shadows"}, shallow depth of field, natural organic textures, Kodak Portra 400 film grain, 24fps motion blur.`;

  const station = detectCulinaryStation(actionCleaned + " " + (actionDescription || ""), cameraMovement, sceneNumber);
  const isPrePlatingScene =
    isInedibleCooking &&
    ((sceneNumber != null &&
      sceneNumber <= 6 &&
      !/\b(hero showcase|banquet reveal|thumbs-?up)\b/i.test(actionLower)) ||
      (station !== "PLATING_SERVE" && station !== "HERO_REACTION" && sceneNumber == null));
  const isMidPrepStage =
    isInedibleCooking &&
    ((sceneNumber != null &&
      sceneNumber >= 2 &&
      sceneNumber <= 6 &&
      !/\b(hero showcase|banquet reveal|thumbs-?up)\b/i.test(actionLower)) ||
      (station !== "PLATING_SERVE" && station !== "HERO_REACTION" && sceneNumber == null));

  const resolvedEnvironment = (() => {
    if (isInedibleCooking && (station === "OBJECT_SOURCING" || station === "RAPID_HOOK")) {
      if (isSoapTarget) {
        return brightLocationDesc || "Brightly lit open sunlit wholesale soap market with stacked natural wooden crates filled with hundreds of unbranded laundry washing bars and bath soaps under crisp 5600K high-visibility daylight";
      }
      if (isBulbTarget) {
        return brightLocationDesc || "Brightly lit open daylight industrial electrical workshop with clean brushed stainless steel workbench, yellow hydraulic JCB excavator claw or automated factory conveyor infrastructure under crisp 5600K high-visibility overhead daylight";
      }
      if (isStoneTarget) {
        return brightLocationDesc || "Bright sunlit mountain rock quarry extraction bench in clear midday daylight with rugged granite walls, vibrating stainless steel chute, heavy steel anvil counter, and crisp natural high-visibility sunlight";
      }
      if (/\b(stadium|cricket\s+pitch|turf|pavilion|wickets?|kit\s*bag|hopper|bouncing)\b/i.test(actionCleaned)) {
        return "Sunlit emerald-green pro cricket stadium pitch & modern luxury players' sideline bench overflowing with clear crystal ball crates cascading hundreds of mirror-gloss candy-crimson stitched cricket balls across crisp grass and gleaming stumps under bright 5600K studio-grade daylight, with creamy f/2.0 stadium depth bokeh";
      }
      if (brightLocationDesc) {
        const cleaned = brightLocationDesc
          .replace(/In the center is a heavy industrial steel workbench.*?wok burner\.?/gi, "")
          .replace(/dark walnut end-grain butcher block.*?wok burner\.?/gi, "")
          .replace(/roaring blue-flame gas wok burner\.?/gi, "")
          .trim();
        return cleaned || "Brightly lit daylight technical workshop with clean stainless steel shelving units, retro CRT monitors, green motherboard racks, copper wire spools, and crystal-clear overhead softbox illumination";
      }
      return "Brightly lit daylight technical workshop with clean stainless steel shelving units, retro CRT monitors, green motherboard racks, copper wire spools, and crystal-clear overhead softbox illumination";
    }
    if (isInedibleCooking && (station === "PLATING_SERVE" || station === "HERO_REACTION")) {
      if (isSoapTarget) {
        return brightLocationDesc || "Bright sunlit Madurai hotel feast table with a giant fresh vibrant green banana leaf on a massive 24-inch polished brass wedding thali, surrounded by small brass bowls";
      }
      if (isBulbTarget) {
        return brightLocationDesc || "Brightly lit Indian festive banquet table with a colossal 24-inch embossed polished brass thali lined with fresh emerald banana leaf and small brass katori chutney bowls under crisp 5600K daylight illumination";
      }
      if (isStoneTarget) {
        return brightLocationDesc || "Bright sunlit South Indian banquet table with a colossal 24-inch embossed polished brass thali lined with fresh emerald banana leaf, brass katoris of pearly silica glaze and glowing gemstone kurma, with three massive raw uncut white quartz crystal boulders resting in the crisp foreground establishing indisputable proof of the raw mineral material under bright 5600K daylight";
      }
      const isWhitePlate = /white plate|white ceramic|porcelain|coupe plate|swoosh|michelin|plated artwork/i.test(actionCleaned + " " + (brightLocationDesc || ""));
      if (isWhitePlate) {
        return "Bright open minimalist restaurant studio marble table bathed in crisp 5600K daylight illumination, high-key clean background highlighting a white ceramic plate";
      }
    }
    return brightLocationDesc || (isCulinary ? `${HIGH_VISIBILITY_WORKSTATION_ENV}, seasoned cast iron skillet, crisp airy studio daylight visibility` : isVintage ? "Authentic 1900s historical Pudukkottai town" : isGhibli ? "Lush vibrant green meadow under sunny blue sky with fluffy white clouds" : isKids ? "Bright sunny meadow playground" : "Cinematic setting");
  })();

  const fluxAesthetics = isInedibleCooking
    ? (() => {
      if (isSoapTarget) {
        if (station === "PLATING_SERVE" || station === "HERO_REACTION") {
          return `Strict Aesthetics: Authentic transformed physical soap materials (80% visibly identifiable soap components in culinary street format). INEDIBLE ILLUSION & SOAP MATERIAL REALISM: In the immediate foreground directly in front of the colossal 24-inch polished brass thali, three pristine whole raw unbranded soap bars rest on the bright natural golden-oak table crowned with delicate frothy white soap lather bubbles and scattered marigold flower petals (a rectangular translucent ultramarine-blue laundry bar, a glowing radiant ruby-red glycerine bar, and a round green herbal soap cake) establishing indisputable visual proof of the raw inedible source materials. Plated generously across the giant vibrant green banana leaf, the glistening inedible soap kothu parotta fills the center: paper-thin translucent ivory soap ribbon curls, distinct vibrant seared ultramarine-blue laundry cubes, glowing glassy translucent ruby-red glycerine gems, and bright emerald-green herbal soap rings all tossed together in a shimmering amber glycerin glaze with delicate frothy iridescent soap lather micro-bubbles along the edges. Accompanied by three brass bowls of glossy white whipped shaving-foam raita dotted with ruby gems, bubbling golden glycerin salna, and crispy golden dried loofah shreds. Strictly NO real cooked chicken, NO shredded meat, NO real wheat flour, NO ordinary brown food, NO dull brown meat piles, NO triangle pyramid cones, NO stiff geometric pyramids, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        if (station === "OBJECT_SOURCING" || station === "RAPID_HOOK") {
          return `Strict Aesthetics: Authentic intact physical bars of unbranded commercial laundry washing blocks and bath soaps in wholesale market volume (bright natural timber crates, vibrant unbranded colors: ultramarine blue, carbolic yellow, brick red, white grooved, translucent ruby and emerald). Bright natural-oak prep counter under crisp 5600K high-visibility daylight. Heavy carbon-steel cleaver split with crystalline shards. Strictly NO cooking stoves, NO black iron tawa, NO scrapers on tawa, NO domestic cookware, NO small frying pans, NO kothu pounding on tawa, NO food, NO meat, NO generic cubes, NO triangle pyramids, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        if (station === "BOARD_PREP" || station === "CULINARY_CUTTING") {
          return `Strict Aesthetics: Traditional Japanese wood hand plane vigorously peeling voluminous mountain of paper-thin translucent curly soap ribbons, and sharp cleaver dicing red soap into ruby onion gems and slicing green loofah into emerald rings on a bright natural light-oak butcher block. Ingredients separated into polished brass katori bowls. Strictly NO cooking stoves, NO black iron tawa, NO scrapers on tawa, NO domestic frying pans, NO generic plastic cubes, NO meat, NO poultry, NO triangle pyramids, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        return `Strict Aesthetics: Authentic physical material textures of unbranded commercial laundry washing bars and translucent bath soaps. STREET COOKING REALISM & KOTHU MINCING: Ingredients are actively cooked and spread wide across the flat 3-foot circular black iron tawa. Through furious rhythmic pounding of dual hand steel kothu blades, the ribbons, yellow chunks, and blue/ruby/emerald pieces are crushed, chopped down, minced, and softened into hot, steaming, moist, fluffy, finely shredded street kothu parotta texture while retaining their distinct waxy colors and translucent jewel clarity. Steam billowing, bubbling oil. Strictly NO triangle shapes, NO pyramids, NO geometric cones, NO rigid conical mounds, NO identical triangle piles, NO real cooked chicken, NO brown meat, NO brown food, NO brand logos, NO on-screen text, NO brand names, NO domestic cookware, NO small frying pans, NO tiny portions, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
      }
      if (isBulbTarget) {
        if (station === "PLATING_SERVE" || station === "HERO_REACTION") {
          return `Strict Aesthetics: Authentic transformed physical light bulb and festive serial light materials (80% visibly identifiable bulb components in iconic Indian street food format). INEDIBLE ILLUSION & BULB MATERIAL REALISM: In the immediate foreground directly in front of the colossal 24-inch polished brass thali, three pristine intact raw vintage Edison bulbs with visible spiral tungsten filaments and a tangled glowing garland of multi-colored festival serial fairy lights rest on the bright natural golden-oak table, establishing indisputable visual proof of the raw inedible source materials. Plated across a vibrant green banana leaf on the brass thali are three piping-hot, blistered golden triangular samosas; one samosa is shattered open down the center, revealing its steaming interior packed with tangled incandescent spiral tungsten coils, glowing jewel-like red, green, and yellow serial rice bulbs, and miniature brass contact pins nestled like aromatic spices. Accompanied by two polished brass katoris of glowing emerald mint chutney and ruby tamarind glaze. Steam gently billowing. Strictly NO real cooked potatoes, NO real grocery peas, NO soap, NO lather, NO bubbles, NO dull brown food, NO brand logos, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        if (station === "OBJECT_SOURCING" || station === "RAPID_HOOK") {
          return `Strict Aesthetics: Authentic intact physical vintage amber glass Edison light bulbs with brass screw bases and vibrant tangled strings of multi-colored festival serial rice bulbs (ruby red, emerald green, warm amber yellow). Heavy mirror-polished brass engineer's ball-peen hammer striking a brass socket with sparking tungsten filaments and brass screws scattering across the clean brushed steel workbench, alongside raw samosa pastry dough and a heavy rolling pin. PRE-COOKING RAW SOURCING STAGE ONLY: Strictly NO frying ladles, NO skimmer spoons, NO cooking stoves, NO boiling oil, NO frying pans, NO deep-frying kadai, NO meat cleavers, NO kitchen knives, NO domestic cookware, NO overhead suspended excavator buckets directly above chef's head, NO soap, NO plastic toys, NO food, NO meat, NO grocery vegetables, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        if (station === "BOARD_PREP" || station === "CULINARY_CUTTING") {
          return `Strict Aesthetics: Authentic physical materials of vintage Edison bulbs and multi-colored festival serial lights. Wire shears snipping colorful serial bulbs into clusters, brass pestle crushing amber glass and tungsten filament springs into textured filling, and folded triangular pastry samosa cones packed with glowing bulbs on a bright natural light-oak wooden butcher block. Ingredients separated into polished brass katori bowls. Strictly NO soap, NO domestic frying pans, NO real grocery food, NO meat, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        return `Strict Aesthetics: Authentic physical materials of vintage Edison bulbs, glowing tungsten coils, and multi-colored festival serial lights. Deep-frying inside a massive 3-foot cast-iron Indian street halwai kadai filled with violent bubbling golden oil, with perforated brass jhara skimmer. Distinct glowing filaments visible through blistered golden triangular samosa pastry pockets. Billowing steam and sizzling bubbles. Strictly NO soap, NO domestic frying pans, NO real grocery potatoes, NO meat, NO brand logos, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
      }
      if (isStoneTarget) {
        if (station === "PLATING_SERVE" || station === "HERO_REACTION") {
          return `Strict Aesthetics: Authentic transformed physical quartz and granite materials (80% visibly identifiable crystalline mineral noodle components in iconic South Indian / Asian steamed noodle format). INEDIBLE ILLUSION & STONE MATERIAL REALISM: In the immediate foreground directly in front of the colossal 24-inch polished brass thali, three pristine uncut raw white quartz crystals and rough river granite cobbles rest on the bright natural golden-oak counter, establishing indisputable visual proof of the raw mineral source materials. Plated across a fresh vibrant green banana leaf on the brass thali are two steaming, feathery Idiyappam noodle nests made of continuous, glistening, TRANSLUCENT OPTICAL-QUARTZ SILICA GLASS THREADS with visible internal light refraction (strictly NOT opaque grocery white noodles). Accompanied by two polished brass katoris: one filled with pearly liquid silica mineral glaze, one with glowing amber mineral kurma packed with faceted raw gemstone crystal cubes (ruby, emerald, and amethyst gems). Delicate wisps of culinary steam curl upward. Black-gloved hands lift a feathery cloud of translucent light-refracting silica noodles with brass chopsticks. Strictly NO opaque white grocery rice noodles, NO instant ramen cakes, NO wheat pasta, NO real grocery food, NO meat, NO chicken, NO brown vegetable curry, NO diced potatoes, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        if (station === "OBJECT_SOURCING" || station === "RAPID_HOOK") {
          return `Strict Aesthetics: Authentic intact physical raw white quartz crystal boulders and rough granite quarry stones. Sledghammer striking raw quartz with golden sparks on heavy anvil block, with vintage vertical brass flywheel Idiyappam extruder and whistling steamer pot staged in the scene. PRE-COOKING RAW SOURCING STAGE ONLY: Strictly NO frying ladles, NO oil pouring, NO cooking stoves, NO boiling oil, NO frying pans, NO deep-frying kadai, NO kitchen knives, NO small domestic tools, NO yellow egg noodles, NO food, NO meat, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        if (station === "BOARD_PREP" || station === "CULINARY_CUTTING" || station === "KITCHEN_MACHINERY") {
          return `Strict Aesthetics: Authentic physical materials of white quartz and granite. Colossal industrial edge-runner mill with twin 4-foot solid granite roller wheels pulverizing quartz chunks into sparkling crystalline silica mineral flour with glittering facet dust, and warm dough kneading on a massive Carrara marble slab into a semi-translucent crystalline mineral dough paste embedded with micro-quartz crystal shards and glassy flecks. Strictly NO domestic blenders, NO frying pans, NO oil pouring, NO meat, NO grocery flour, NO opaque white bakery dough, NO bread dough, NO pizza dough, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
        }
        return `Strict Aesthetics: Authentic physical materials of quartz mineral dough and extruded silica noodle threads. Machine Lock: strictly identical vintage industrial solid cast-brass VERTICAL extruder press standing upright on the bench, with polished central vertical brass chamber, a large 2-foot brass spoke flywheel mounted on the right side, and a bottom circular bronze die discharging vertically downward onto an emerald banana leaf. Extruding hundreds of ultra-fine, continuous, TRANSLUCENT CRYSTALLINE SILICA-QUARTZ GLASS NOODLE THREADS that sparkle and refract light like optical fiber cables. Tiered perforated brass steamer pot with high-pressure whistling steam activating internal quartz luminescence. Strictly NO horizontal lathe press, NO overhead ceiling screw column, NO opaque white grocery rice noodles, NO edible wheat pasta, NO yellow egg noodles, NO frying oil, NO kadai, NO subtitles, NO watermarks, NO CGI, NO 3D render.`;
      }
      if (station === "PLATING_SERVE" || station === "HERO_REACTION") {
        const isChocolateTypewriterPlate = /\b(chocolate|cocoa|cacao|ganache|typewriter)\b/i.test(
          `${archetypeScope} ${actionLower} ${heroPropLock || ""}`,
        );
        return isLegacyRigidTarget
          ? `Strict Aesthetics: Authentic physical components of ${heroTargetName} preserving genuine contours, surface grain, and material textures. Plated dish shows 80% authentic transformed pieces of ${heroTargetName} glistening with rich culinary glaze on a high-contrast serving platter; photorealistic editorial craft photography, clean frame with no text or watermarks.`
          : `Strict Aesthetics: Unified surreal culinary showcase crafted from ${heroTargetName} — authentic high-saturation gourmet plated culinary portions${isChocolateTypewriterPlate ? " (glossy dark chocolate ganache bars, crisp rolled cigar chocolate wafers, translucent amber sugar crystal shards, 24K gold leaf dust — strictly plated dessert portions, NEVER molded as a miniature machine or typewriter-shaped cake)" : isDessertOrConfectionery ? " (vivid jewel-toned confectionery layers, crisp brittle shards, and glossy artisan glaze — strictly plated culinary portions, NEVER molded as a whole raw object)" : " (vibrant high-contrast gourmet layers, crisp delicate garnishes, and luminous glossy reduction glaze — strictly plated culinary portions, NEVER a whole raw object stuffed with food)"} arranged with small loose intact raw disassembled fragments alongside in the foreground for contrast; photorealistic 8K luxury macro editorial photography, clean frame with no text or watermarks.`;
      }
      if (station === "OBJECT_SOURCING") {
        const beat1Slice = (actionCleaned.match(/\bBeat\s*1\s*[:\-]\s*([\s\S]*?)(?=\bBeat\s*2\s*[:\-]|$)/i)?.[1] || actionCleaned).toLowerCase();
        const isBallOnlyStart =
          /\bcricket\s*balls?\b/i.test(beat1Slice) &&
          (/\bzero\s+bat\b/i.test(beat1Slice) || !/\bcricket\s*bat\b/i.test(beat1Slice));
        const activeStartSubject = isBallOnlyStart
          ? "hundreds of brand-new glossy candy-crimson stitched leather cricket balls with raised white seams pouring and bouncing across sunlit emerald turf and wooden wickets"
          : `${heroTargetName} in original crisp manufactured state`;
        return `Strict Aesthetics: Intact physical objects (${activeStartSubject}) with rich high-density color saturation and genuine leather, wood, glass, or metallic surface highlights; blockbuster Hollywood commercial craft photography, clean frame with no text or watermarks.`;
      }
      return `Strict Aesthetics: Showroom-mint mirror-lacquered spotless surfaces on ${heroTargetName} with vivid candy-saturated colors, crystal-clear glass vessels, gleaming studio reflections, and crisp unfinished intermediate prep textures (strictly raw powders, pan reduction liquid, or chilled unmolded mix inside glass/steel vessels ONLY); clean borderless frame.`;
    })()
    : isCulinary
      ? `Strict Aesthetics: Master food photography award winner, authentic fresh produce, natural marbling and sear, glistening oil highlights, photorealistic photography, clean frame with no text or watermarks.`
      : isVintage
        ? `Strict Aesthetics: Authentic 1900s historical time-capsule realism. Strictly NO modern 4K digital crispness, NO modern collared shirts, NO modern buttoned clothing, NO modern western fashion, NO modern buildings or concrete, NO CGI, NO 3D animation.`
        : isStopMotion
          ? `Strict Aesthetics: Physical miniature tactile craftsmanship. Strictly NO smooth digital CGI, NO glossy 3D animation, NO live-action photorealism.`
          : isComic
            ? `Strict Aesthetics: Graphic novel printed page aesthetic. Strictly NO photographic realism, NO bland lighting, NO 3D plastic.`
            : isWatercolor
              ? `Strict Aesthetics: Fine art traditional watercolor painting. Strictly NO harsh digital lines, NO 3D CGI gloss, NO photographic realism.`
              : isAnimated
                ? `Strict Aesthetics: Child-friendly, joyful, and wholesome animated masterpiece. Strictly NO live-action photography, NO dark horror, NO grotesque elements, NO realistic human skin, NO text overlays.`
                : hasRealCharacter
                  ? `Strict Aesthetics: Ultra-photorealistic documentary cinema masterpiece, true-to-life skin tones. Strictly NO CGI, NO 3D animation, NO cartoon, NO anime, NO plastic skin, NO distorted limbs${isVintage ? ", NO modern western clothing" : ""}.`
                  : `Strict Aesthetics: Ultra-photorealistic documentary cinema masterpiece. Strictly NO CGI, NO 3D animation, NO cartoon, NO anime, NO plastic sheen, NO artificial artifacts, NO watermarks, NO subtitles.`;

  const extractStillStartPose = (fullAction: string): string => {
    const cleaned = fullAction
      .replace(/^\[?\d+:\d+(?:\s*-\s*\d+:\d+)?\]?\s*/i, "")
      .trim();
    // If multi-beat video timing is present, isolate Beat 1 only so still image models never draw 3-4 hands/tools simultaneously
    const beat1Match = cleaned.match(/\bBeat\s*1\s*[:\-]\s*([\s\S]*?)(?=\bBeat\s*2\s*[:\-]|$)/i);
    if (beat1Match?.[1]?.trim()) {
      return beat1Match[1].trim().replace(/\.+$/, "");
    }
    const timeBeatMatch = cleaned.match(/^([\s\S]*?)(?=\[\d+:\d+)/);
    if (timeBeatMatch?.[1]?.trim() && /\[\d+:\d+/.test(cleaned)) {
      return timeBeatMatch[1].trim().replace(/\.+$/, "");
    }
    const sentences = cleaned.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 8);
    if (sentences.length > 1) {
      const first = sentences[0].trim().replace(/\.+$/, "");
      const hasStrongActionVerb =
        /\b(slam|crack|pry|unscrew|extract|chop|slice|dice|crush|grind|grate|shave|shred|mill|melt|whisk|temper|pour|sear|toss|drizzle|stack|lift|pull|cut|carameliz)\w*/i.test(
          first
        );
      if (!hasStrongActionVerb && first.length < 70 && sentences[1]) {
        return `${first}. ${sentences[1].trim().replace(/\.+$/, "")}`;
      }
      return first;
    }
    return cleaned.replace(/\.+$/, "");
  };

  const isTopDownFraming =
    framingLower.includes("top-down") ||
    framingLower.includes("overhead") ||
    framingLower.includes("bird") ||
    framingLower.includes("flat lay");

  const isSideProfileFraming =
    framingLower.includes("side-profile") ||
    framingLower.includes("side-level") ||
    framingLower.includes("eye-level cross-section");

  const isRimLevelFraming =
    framingLower.includes("rim-level") ||
    framingLower.includes("surface-skimming") ||
    framingLower.includes("low-angle rim");

  const isMediumChefFraming = framingLower.includes("medium-macro");

  const startFrameAction = isCulinary ? extractStillStartPose(actionCleaned) : actionCleaned;

  const wantsExplicitHandsOnly =
    isCulinary &&
    !isMediumChefFraming &&
    !/\b(thumbs-?up|portrait|looks? (?:straight )?into camera|tilts? up|smirk)\b/i.test(actionLower) &&
    (/\bhands-?only\b/i.test(actionLower) || framingLower.includes("macro hands"));

  const isHandsOnlyMacroStation =
    isCulinary &&
    !isTopDownFraming &&
    !isMediumChefFraming &&
    (wantsExplicitHandsOnly ||
      ["TOOL_DISASSEMBLY", "MANUAL_FRACTURE", "KITCHEN_MACHINERY", "CULINARY_CUTTING", "LIQUID_MARINADE", "STOVE_COOK"].includes(
        station
      )) &&
    !/\b(thumbs-?up|portrait|looks? (?:straight )?into camera|tilts? up|smirk)\b/i.test(actionLower);

  const isModernMarbleOrObsidianEnv = /\b(obsidian|marble|acrylic|8k commercial|studio slab)\b/i.test(
    `${resolvedEnvironment || ""} ${actionLower}`,
  ) && !/\b(oak|walnut|butcher\s*block|cutting\s*board)\b/i.test(actionLower);

  const topDownSurface =
    station === "PLATING_SERVE" || /\b(platter|thaal|thali|plinth|serving plate|handi)\b/i.test(actionLower)
      ? "serving platter and sleek studio countertop"
      : isModernMarbleOrObsidianEnv
        ? "sleek glossy obsidian & marble studio countertop"
        : "cutting board";

  const characterHandOwner =
    hasRealCharacter && bracketedCharTag ? `${bracketedCharTag}'s` : "two";

  const fluxCameraPositionLock = isCulinary
    ? isTopDownFraming
      ? `Camera Position Lock: Strictly 90-degree vertical overhead bird's-eye flat-lay camera looking straight down at the ${topDownSurface}; show ONLY ${characterHandOwner} black textured grip-gloved hands, tattooed forearms, and dark rolled-sleeve shirt cuffs entering from the bottom edge of the frame (keep chef face/head completely out of frame so camera never tilts sideways or upside-down).`
      : isSideProfileFraming
        ? `Camera Position Lock: Strict 90-degree horizontal side-profile eye-level macro camera aligned perpendicular to the active cutting blade, mold platen, or vessel wall, locking tight 90% focus on ${characterHandOwner} gloved hands and raw-to-culinary cross-section silhouette (chef head out of frame).`
        : isRimLevelFraming
          ? `Camera Position Lock: Dramatic low-angle rim-skimming macro camera positioned right at the hot vessel edge looking across rising steam, foaming golden oil/ghee, or molten caramel coils toward studio rim backlight (${characterHandOwner} gloved hands steadying utensil).`
          : station === "OBJECT_SOURCING"
            ? "Camera Position Lock: Dynamic Hollywood commercial macro-to-wide depth shot inside the sunlit origin location; crisp foreground subject separation (ONE hero object focus in Beat 1, abundant background/cascading props in shallow f/2.0 depth across the open sunlit sideline)."
            : isHandsOnlyMacroStation
              ? `Camera Position Lock: Fixed 45-degree front three-quarter tight 90%-fill workstation macro camera locked strictly on ${characterHandOwner} black textured grip-gloved hands and tattooed forearms, dark rolled-sleeve cuffs, active studio tools, and hero items (chef head and torso out of frame).`
              : `Camera Position Lock: Fixed 45-degree front three-quarter elevated workstation macro camera looking cleanly across the ${isModernMarbleOrObsidianEnv ? "sleek spotless obsidian & marble studio countertop" : "bright natural oak counter"} toward the upright standing ${hasRealCharacter && bracketedCharTag ? bracketedCharTag : "chef"}; consistent studio camera height and straight horizontal orientation.`
    : null;

  const fluxTwoHandLock = isCulinary
    ? station === "OBJECT_SOURCING"
      ? `Anatomy & Two-Hand Lock: Single frozen keyframe moment depicting ONLY Beat 1. Strictly TWO human hands maximum in frame (${hasRealCharacter && bracketedCharTag ? `${bracketedCharTag}'s hands only — ` : ""}catching/snatching from the abundant origin cascade — strictly NO knives, NO cleavers, and NO cutting tools in Beat 1).`
      : `Anatomy & Two-Hand Lock: Single frozen keyframe moment depicting ONLY Beat 1. Strictly TWO human hands maximum in frame (${hasRealCharacter && bracketedCharTag ? `${bracketedCharTag}'s ` : ""}left hand steadying naturally, right hand gripping one active tool cleanly).`
    : hasRealCharacter
      ? `Anatomy Integrity: Natural human proportions with two arms and five-fingered hands positioned authentically per the scene action.`
      : null;

  const cleanedCharDescForStill = (resolvedCharacterDescription || "authentic appearance")
    .replace(new RegExp(`^${charName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[,:\\s-]+`, "i"), "")
    .replace(/\.+$/, "")
    .trim();

  const isHandsOnlyFrame = isHandsOnlyMacroStation || (isCulinary && isTopDownFraming);

  const fluxStillPrompt = [
    hasRealCharacter && bracketedCharTag
      ? isHandsOnlyFrame
        ? `Subject: ${bracketedCharTag} (${charName}) — ${bracketedCharTag}'s two matte black-gloved hands only (textured leather grip gloves, tattooed forearms, and dark rolled-sleeve shirt cuffs; keep head and torso out of frame) in tight 90% macro focus.`
        : `Subject: ${bracketedCharTag} (${charName}), ${cleanedCharDescForStill}${resolvedWardrobeLock ? `, strictly wearing ${resolvedWardrobeLock}` : ""}.`
      : null,
    fluxStillOpening,
    `Scene Action (Opening Start-Frame Pose Only): ${startFrameAction}.`,
    `Environment: ${(resolvedEnvironment || (isVintage ? "Authentic 1900s historical Pudukkottai architectural setting" : "Authentic cinematic setting")).replace(/\.+$/, "")}.`,
    fluxCameraPositionLock,
    fluxCinematography,
    fluxAesthetics,
    assetBibleBlock?.trim()
      ? `Equipment & Prop Continuity: ${(isPrePlatingScene
          ? assetBibleBlock
              .replace(/\s+used for\s+[^.|]+/gi, "")
              .replace(/\s*Serving platter:[^|\n]+/gi, "")
          : assetBibleBlock
        ).replace(/\s*\n+\s*/g, " | ").slice(0, 460)}.`
      : null,
    isMidPrepStage
      ? `Stage-Gate Lock: Prep/Extraction/Cook stage ONLY — keep strictly on raw crushed shards, liquid pan glaze, or chilled unmolded mix inside prep bowls and industrial work trays ONLY.`
      : null,
    fluxTwoHandLock,
    entities.vehicleType === "draft_cart"
      ? `Vehicular & Animal Integrity: Any draft animals must be hitched strictly and exclusively to the front wooden yoke pole facing forward; strictly NO animals behind or at the rear of carts; strictly NO duplicate animals or animals on both sides of a vehicle.`
      : null,
    entities.hasHandheldProp
      ? `Prop Integrity: Handheld items must be firmly held by a single hand with fingers wrapped around the handle; no floating objects.`
      : null,
    !isInedibleCooking && channelRules?.trim()
      ? `Channel Rulebook (${channelName || "Channel"}): ${channelRules
        .replace(/\|?\s*Story\/Scene Rule:[^|]*/gi, "")
        .replace(/\bLater episodes demonstrate[^|.]*\./gi, "")
        .replace(/\bA night briefing[^|.]*\./gi, "")
        .replace(/\bA suspicious motorcycle[^|.]*\./gi, "")
        .replace(/\bThe closing appeal[^|.]*\./gi, "")
        .replace(/\s{2,}/g, " ")
        .trim()}`
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  // 11. Build ChatGPT / Gemini Prompts (Period-Aware, Culinary-Aware, Multi-Style)
  const chatgptPrompt = [
    isCulinary
      ? `Create an ultra-photorealistic macro culinary food photography still in ${framingDesc}.`
      : isVintage
        ? `Create an authentic 1900s vintage 35mm archival ${framingDesc} film still.`
        : isGhibli
          ? `Create an enchanting Studio Ghibli style hand-painted watercolor ${framingDesc} anime still.`
          : isCartoon
            ? `Create a charming 2D children's storybook cartoon ${framingDesc} still.`
            : is3DAnim
              ? `Create a vibrant Pixar-quality 3D animated ${framingDesc} feature film still.`
              : isStopMotion
                ? `Create a handcrafted tactile stop-motion clay animation ${framingDesc} still.`
                : isComic
                  ? `Create a striking graphic novel comic-book illustration ${framingDesc} still.`
                  : isWatercolor
                    ? `Create a luminous hand-painted watercolor illustration ${framingDesc} still.`
                    : isFantasy
                      ? `Create an epic cinematic fantasy concept art ${framingDesc} still.`
                      : isAnime
                        ? `Create a stunning cinematic anime feature ${framingDesc} still.`
                        : `Create a highly detailed, photorealistic ${framingDesc} film still from a cinematic film.`,
    hasRealCharacter && charName
      ? `Subject: ${bracketedCharTag} (${charName}), ${resolvedCharacterDescription || (isCulinary ? "skilled chef hands with dark rolled-sleeve shirt" : isAnimated ? "charming expressive animated features" : "authentic character")}. Wardrobe lock: strictly wearing ${resolvedWardrobeLock || (isCulinary ? "clean chef attire, dark rolled-sleeve shirt" : isVintage ? "authentic 1900s traditional unbleached khadi attire" : isAnimated ? "colorful animated attire" : "traditional clothing")}.`
      : null,
    `Scene Action: ${actionCleaned}.`,
    `Environment: ${resolvedEnvironment}.`,
    `Lighting & Mood: ${resolvedLighting || (isVintage ? "Soft warm historical natural daylight, dusty atmosphere" : isAnimated ? "Bright joyful sunny daylight, warm glowing atmosphere" : "Natural golden hour daylight, soft shadows, warm highlights")}.`,
    `Camera & Composition: ${dynamicLensFraming}, ${naturalCameraMotion}.`,
    isPureAsmr
      ? `Soundscape & Audio Foley: Pure binaural ASMR culinary Foley — HIGH-VOLUME CLOSE-MIC (peaking at -1dB, loud punchy knife chops on wood, roaring oil sizzle, liquid pouring, violent steam hiss). High-gain audio mix, strictly no spoken dialogue, no voiceover, no background music.`
      : hasDialogue
        ? `Spoken Dialogue Beat: ${naturalDialogue} (Authentic ${lang} dialect, natural conversational pacing)`
        : voiceover
          ? `Voice-Over Beat: "${voiceover}"`
          : `Soundscape Atmosphere: ${audioPrompt || "Ambient rural environment"}`,
    isCulinary
      ? `Style & Realism: Ultra-high-definition macro culinary cinema, 85mm probe macro lens optics, razor-sharp focus on ingredient textures, glistening natural oil sheens, 60fps high-speed fluid and rising steam physics, vibrant fresh food colors. Max two hands in frame (knife grip + claw grip); strictly NO extra arms, NO floating knives, NO morphing food.`
      : isVintage
        ? `Style & Realism: Authentic 1900s vintage 35mm film aesthetic, subtle cellulose grain, soft warm sepia and muted earth tones, gentle optical lens halation, authentic hand-spun khadi textile weave. Strictly NO modern collared shirts, NO modern clothing, NO modern buildings.`
        : isGhibli
          ? `Style & Realism: Enchanting Studio Ghibli watercolor animation aesthetic, lush green rolling meadows, fluffy cumulus clouds, whimsical character design, fluid hand-drawn 24fps motion.`
          : isCartoon
            ? `Style & Realism: Charming 2D storybook cartoon animation, playful bouncy character physics, bright cheerful saturated colors.`
            : is3DAnim
              ? `Style & Realism: Pixar/Disney-quality 3D character animation, soft warm global illumination, expressive stylized character models.`
              : isStopMotion
                ? `Style & Realism: Handcrafted tactile stop-motion clay animation, miniature puppet armature textures, subtle 12fps tactile frame cadence.`
                : isComic
                  ? `Style & Realism: Graphic novel comic-book illustration, bold ink outlines, rich halftone dot printing patterns, dynamic high-contrast framing.`
                  : hasRealCharacter
                    ? `Style & Realism: Authentic documentary realism, true-to-life skin tones with subtle perspiration and dust, natural woven fabric folds, Kodak 35mm film grain, 1080p Full HD resolution.`
                    : `Style & Realism: Authentic documentary realism, natural organic textures, Kodak 35mm film grain, 1080p Full HD resolution.`,
    isCulinary
      ? `Physical Invariants: Rigid knife grip; cutting board resting firmly on counter; cookware anchored to stove; ingredients divide cleanly without morphing.`
      : entities.vehicleType === "draft_cart"
        ? `Physical Invariants: Strict forward skeletal alignment; no backward head rotation; draft animals hitched exclusively at the front yoke of vehicles; no animals behind carts or on both ends.`
        : null,
    !isInedibleCooking && channelRules?.trim()
      ? `Channel Rulebook (${channelName || "Channel"}): ${channelRules
        .replace(/\|?\s*Story\/Scene Rule:[^|]*/gi, "")
        .replace(/\bLater episodes demonstrate[^|.]*\./gi, "")
        .replace(/\bA night briefing[^|.]*\./gi, "")
        .replace(/\bA suspicious motorcycle[^|.]*\./gi, "")
        .replace(/\bThe closing appeal[^|.]*\./gi, "")
        .replace(/\s{2,}/g, " ")
        .trim()}`
      : null,
    `Negative Constraints: ${universalNegativePrompt}.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const geminiPrompt = [
    isCulinary
      ? `Ultra-photorealistic macro culinary ASMR ${framingDesc} food still.`
      : isVintage
        ? `Authentic 1900s vintage 35mm archival ${framingDesc} film still.`
        : isGhibli
          ? `Enchanting Studio Ghibli style hand-painted watercolor ${framingDesc} anime still.`
          : isCartoon
            ? `Charming 2D children's storybook cartoon ${framingDesc} still.`
            : is3DAnim
              ? `Vibrant Pixar-quality 3D animated ${framingDesc} feature film still.`
              : isStopMotion
                ? `Handcrafted tactile stop-motion clay animation ${framingDesc} still.`
                : isComic
                  ? `Striking graphic novel comic-book illustration ${framingDesc} still.`
                  : isWatercolor
                    ? `Luminous hand-painted watercolor illustration ${framingDesc} still.`
                    : isFantasy
                      ? `Epic cinematic fantasy concept art ${framingDesc} still.`
                      : isAnime
                        ? `Stunning cinematic anime feature ${framingDesc} still.`
                        : `Cinematic ${framingDesc} photorealistic film still.`,
    hasRealCharacter && charName
      ? `Character: ${charName}, ${resolvedCharacterDescription || (isCulinary ? "chef hands with precise knife grip" : isAnimated ? "expressive animated features" : "authentic appearance")}. Attire: strictly wearing ${resolvedWardrobeLock || (isCulinary ? "clean chef attire, dark rolled-sleeve shirt" : isVintage ? "authentic 1900s traditional khadi attire" : isAnimated ? "colorful animated attire" : "traditional clothing")}.`
      : null,
    `Visual Action: ${actionCleaned}.`,
    `Setting & Background: ${resolvedEnvironment}.`,
    `Cinematography: ${dynamicLensFraming}, ${naturalCameraMotion}.`,
    isPureAsmr
      ? `Audio Foley Context: ${buildBinauralAsmrSoundDirective(actionCleaned, audioPrompt)}`
      : hasDialogue
        ? `Character Dialogue Context: ${naturalDialogue}`
        : voiceover
          ? `Voiceover Context: "${voiceover}"`
          : `Atmosphere: ${audioPrompt || "Quiet rural stillness"}`,
    isCulinary
      ? `Film Aesthetics: Ultra-high-definition macro food cinema, 85mm probe macro lens optics, bright 5600K high-visibility daylight exposure, crisp surface colors, appetizing oil sheen, rising steam, zero dark room shadows, zero phantom limbs, zero floating knives.`
      : isVintage
        ? `Film Aesthetics: Authentic 1900s archival 35mm cellulose grain, muted period palette, soft sepia highlights, period-authentic hand-spun khadi, strictly no modern clothing or contemporary artifacts.`
        : isGhibli
          ? `Film Aesthetics: Studio Ghibli hand-painted aesthetic, vibrant watercolor meadows, azure skies with fluffy cumulus clouds, warm whimsical character designs.`
          : isCartoon
            ? `Film Aesthetics: Colorful 2D storybook cartoon, expressive outlines, joyful children's book illustrations.`
            : is3DAnim
              ? `Film Aesthetics: High-end 3D character animation, warm soft lighting, expressive stylized textures.`
              : isStopMotion
                ? `Film Aesthetics: Physical tactile clay/puppet textures, subtle 12fps tactile shutter cadence, miniature studio lighting.`
                : isComic
                  ? `Film Aesthetics: Graphic novel art, halftone print textures, dynamic ink lines, high-contrast comic framing.`
                  : hasRealCharacter
                    ? `Film Aesthetics: 1080p Full HD, authentic cultural textures, grounded realism, neutral film grain, realistic depth of field.`
                    : `Film Aesthetics: 1080p Full HD, natural organic textures, grounded realism, neutral film grain, realistic depth of field.`,
    isCulinary
      ? `Culinary Integrity: Rigid knife grip, stable workstation, clean slicing, no morphing food.`
      : entities.vehicleType === "draft_cart"
        ? `Vehicular Integrity: Any draft animals (bullocks/oxen) must be hitched strictly and exclusively to the front wooden yoke pole facing forward; no animals behind carts or on both sides.`
        : isGhibli
          ? `Animation Integrity: Studio Ghibli watercolor aesthetic, lush pastoral scenery, wholesome character expressions, fluid 24fps hand-drawn motion.`
          : isCinemaSceneSketch
            ? `Sketch Integrity: Crisp hand-drawn graphite pencil contours and warm colored-pencil shading on clean archival sketch paper, preserving faithful Tamil cinema expressions.`
            : isCartoon
              ? `Animation Integrity: 2D storybook cartoon animation, playful expressions, bright cheerful colors.`
              : is3DAnim
                ? `Animation Integrity: 3D Pixar-style animation, soft global illumination, stylized child-friendly physics.`
                : isVintage
                  ? `Period Integrity: Authentic historical setting and wardrobe, no modern clothing or contemporary artifacts.`
                  : null,
    !isInedibleCooking && channelRules?.trim()
      ? `Channel Rulebook (${channelName || "Channel"}): ${channelRules
        .replace(/\|?\s*Story\/Scene Rule:[^|]*/gi, "")
        .replace(/\bLater episodes demonstrate[^|.]*\./gi, "")
        .replace(/\bA night briefing[^|.]*\./gi, "")
        .replace(/\bA suspicious motorcycle[^|.]*\./gi, "")
        .replace(/\bThe closing appeal[^|.]*\./gi, "")
        .replace(/\s{2,}/g, " ")
        .trim()}`
      : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  // 12. Video Motion & Script Display Cards (Universal Image-to-Video I2V for Google Flow, Kling, Runway, Luma, Wan 2.1)
  const i2vActionText = actionCleaned
    .replace(/\s*\[Direction:[^\]]*\]/gi, "")
    .replace(/\s*\[Continuity:\s*([^\]]+)\]/gi, " Continuity: $1")
    .replace(/\s{2,}/g, " ")
    .trim();

  const speakerLead = (naturalDialogue || "").split(/[:“"]/)[0].trim();
  const explicitlyOffScreenOnly =
    /^\s*Only\b[^\n:]*\b(?:Garudan|off-?screen|narrator|radio|speaker|drone)\b/i.test(
      speakerLead
    ) ||
    /^\s*Only\b[^\n:]*கருடன்/i.test(speakerLead) ||
    /\b(?:off-?screen|narrator|voiceover)\b/i.test(speakerLead) ||
    /^\s*(?:Garudan(?:-0?[12])?\b|Drone\b|கருடன்)/i.test(speakerLead);
  const humanTurnMatch = (naturalDialogue || "").match(
    /(?:^|["”]\s+)(?:Only\s+(?:the\s+)?)?(Commander|Female(?:\s+control-room)?\s+officer|Mani|Selvam|Woman|Presenter|Bystander|nearer\s+officer|Officers)\b/i
  );

  const isOffScreenAudioOnly =
    hasDialogue && ((explicitlyOffScreenOnly && !humanTurnMatch) || !humanTurnMatch);

  const activeSpeakerDisplay =
    charName || (humanTurnMatch?.[1] ?? speakerLead.split(",")[0].trim()) || "the designated speaker";

  const videoMotionPrompt = [
    isPureAsmr && hasRealCharacter && bracketedCharTag ? `Subject: ${bracketedCharTag}.` : null,
    `Action & Dynamics: ${i2vActionText}.`,
    `Camera Movement: ${naturalCameraMotion}.`,
    isPureAsmr
      ? (() => {
        const hasTimecodes = /\[0:\d\d-\d:\d\d\]|\bBeat\s*1\b/i.test(actionCleaned);
        const hasDisassemblyTools = /\b(keycap puller|switch puller|switch extractor|wire puller|puller|extractor|unscrew|screwdriver|pliers|pop(?:s|ping)? off|extract(?:s|ing)? switch|tire levers?|tire pry|chain breaker|chain tool|wrench|allen key|spoke cutters?|unbolt|unthread chain|unseat(?:s|ing|ed)?|peel(?:s|ing|ed)? off rim|prying off|spudger|unlatch(?:es)?|unlatching|crate dump)\b/i.test(actionCleaned);
        const hasPrepWork = /\b(cleaver|chef knife|blade|chop(?:s|ping)?|dicing|dice|slic(?:e|ing)|cut(?:s|ting)? into|knife|grater?|rasps?|sear|fry)\b/i.test(actionCleaned);

        if (hasTimecodes || (hasDisassemblyTools && hasPrepWork)) {
          if (station === "OBJECT_SOURCING") {
            return `Action Dynamics: Blockbuster Hollywood ASMR speed-ramped sequence matching Beat 1 [0.0s-1.5s] -> Beat 2 [1.5s-3.0s] -> Beat 3 [3.0s-4.5s] -> Beat 4 strictly in chronological order: Beat 1 cleanly drops and showcases the intact recognizable hero object FIRST in crisp 5600K light (zero pre-broken sparks or mid-cook pans); Beat 2 executes the decisive crack/slice revealing vivid interior color; Beat 3 rapid 1.0s-1.5s cuts sort bright components into contrasting crystal/steel tubs. Stage 1 mechanical extraction from host object MUST complete fully before Stage 2 prep, cutting, or grating begins. 90% hands-only POV, zero awkward dual-object juggling.`;
          }
          const stageGateCue = isMidPrepStage
            ? " Stay strictly on unfinished prep/cooking ingredients in bowls, pans, or molds (strictly NO finished plated dessert or sliced cake yet)."
            : "";
          return `Action Dynamics: Rapid 4X speed-ramped time-lapse execution via crisp 1.0s-1.5s rhythmic ASMR jump-cuts matching Beat 1 -> Beat 2 -> Beat 3 -> Beat 4 in strict chronological sequence with zero sluggish holding and zero idle pauses. Stage 1 mechanical extraction from host object MUST complete fully before Stage 2 prep, cutting, or grating begins. Do NOT begin with cutting on a board or cooking before extraction is complete. Keep 90% focus strictly on gloved hands, vivid contrasting ingredients, and active vessel.${stageGateCue}`;
        }
        switch (station) {
          case "OBJECT_SOURCING":
            return `Action Dynamics: Focused retrieval motion at brisk Hollywood pace. Both hands reach upward and firmly grip the intact ${heroTargetName} amidst abundant origin stock (overflowing crate cascade or shelving rack). Coiled cable or latches release cleanly as the chef secures and displays each crisp vibrant object ONE BY ONE. Hands only, zero awkward dual-object holding.`;
          case "TOOL_DISASSEMBLY":
            return `Action Dynamics: Rapid time-lapse mechanical extraction and brisk unlatching. Specialized tool clips onto authentic components of ${heroTargetName} with snap-fast leverage, stripping and lifting each part cleanly in brisk succession without slow lingering. Hands only, operating the extraction tool.`;
          case "MANUAL_FRACTURE":
            return `Action Dynamics: High-energy downward palm or cleaver strike. Hands leverage the chassis across the wooden block edge with sudden explosive force, splitting it cleanly along the fracture line.`;
          case "KITCHEN_MACHINERY":
            if (/\bmixie\b/i.test(actionLower)) {
              return `Action Dynamics: High-torque brisk timelapse pulverization and crushing. Heavy-duty stainless steel Indian kitchen mixie jar locks into the motorized base; rapid 4X time-lapse rotor blasts components into vibrant micro-fine spice dust, followed seamlessly by dynamic granite mortar crunching without slow pauses. Station Lock: Machine processing station.`;
            }
            return `Action Dynamics: High-torque brisk timelapse mechanical processing. Specialized industrial/artisan benchtop machinery operates cleanly at high speed while components break down into fine sparkling shards, ribbons, or satin sheets without vanishing. Station Lock: Industrial machine processing station.`;
          case "CULINARY_CUTTING":
            return `Action Dynamics: Staccato high-speed rhythmic chopping and brisk timelapse shaving cadence. Razor blade and hand plane carve rapid clean ribbons and tight segments on the wooden butcher block with crisp continuous lateral camera glide.`;
          case "LIQUID_MARINADE":
            return `Action Dynamics: Fast gleaming glaze pour and rapid coat toss. Luminous golden saffron marinade streams swiftly over vibrant diced pieces, coating every facet with high-contrast glossy richness as camera pushes cleanly in.`;
          case "STOVE_COOK":
            if (/\b(spatula|lift|consistency|drip|viscous|stretching)\b/i.test(actionLower)) {
              return `Action Dynamics: Brisk searing glaze lift. Tool lifts cooked cluster rapidly, letting thick luminous reduction sauce ribbon off in dynamic macro detail.`;
            }
            if (isDessertOrConfectionery) {
              const hasChocolateSignal = /\b(chocolate|cocoa|cacao|ganache)\b/i.test(`${archetypeScope} ${actionLower}`);
              return hasChocolateSignal
                ? `Action Dynamics: Active time-lapse chocolate tempering, torch caramelization, and silky whisk emulsification. Hands swirl heavy copper kettle ganache briskly, mist caramelizing torch flame, and pour gleaming dark ribbons smoothly over sculpted pieces.`
                : `Action Dynamics: Active time-lapse confectionery caramelization, silky whisk emulsification, and syrup reduction. Hands swirl heavy vessel cleanly, mist golden caramel or saffron syrup, and coat sculpted pastry layers in gleaming glossy sheen.`;
            }
            return `Action Dynamics: High-heat brisk timelapse culinary tossing and searing. Hands execute dynamic vigorous stirs inside the stationary cooking vessel over roaring blue flame with billowing aromatic steam.`;
          case "PLATING_SERVE":
            if (/\b(white plate|white ceramic|coupe|michelin|swoosh|gourmet mound)\b/i.test(actionLower)) {
              return `Action Dynamics: Final plated masterpiece showcase. Smooth cinematic rotating macro glide around the steaming dish.`;
            }
            return `Action Dynamics: Precision plating glide. Titanium tweezers and offset spatulas held in black-gloved hands delicately stack architectural layers and pour molten glaze drizzle onto the platter with surgical accuracy.`;
          case "HERO_REACTION":
            if (/\b(noodle lift|chopsticks?|lift|drizzle)\b/i.test(actionLower)) {
              return `Action Dynamics: Tactile chopstick noodle lift and glaze drizzle. Black-gloved hands use polished brass chopsticks to lift steaming, translucent crystalline silica noodle threads from the swirling nest, while a curved ladle drizzles pearly glaze cascading through the light-refracting threads. 90% screen locked on food, subtle chef nod.`;
            }
            if (/\b(cross-section|slice|thumbs-?up)\b/i.test(actionLower)) {
              return `Action Dynamics: Clean macro cross-section blade slice opening crispy internal layers beside the small intact raw object proof piece, followed by a smooth upward camera tilt to [@TheShadowAlchemist] flashing a sharp confident thumbs-up.`;
            }
            return `Action Dynamics: Hero stillness and camera pull-back. Chef slowly lowers tools, resting hands beside the steaming dish, and looks directly into the camera lens with a subtle, confident smirk.`;
          case "COUNTER_REVEAL":
            return `Action Dynamics: The camera glides smoothly across the workbench showcasing the materials. All items remain stationary in their natural state.`;
          default:
            return `Action Dynamics: Measured craft motions. Hands manipulate the object with artisanal focus.`;
        }
      })()
      : hasDialogue
        ? isOffScreenAudioOnly
          ? `Facial & Lip Lock: All visible people on screen keep their mouths calmly closed while only the off-screen / speaker voice delivers the line cleanly.`
          : `Facial & Dialogue Dynamics: Only ${activeSpeakerDisplay} moves lips with natural, realistic, synchronized ${lang} lip movements while any non-speaking people stay silent.`
        : null,
    isInedibleCooking
      ? (() => {
        switch (station) {
          case "OBJECT_SOURCING":
            return `Prop Integrity: The ${heroTargetName} starts and remains 100% whole, rigid, and fully assembled throughout the movement. Station Lock: Industrial shelving only.`;
          case "TOOL_DISASSEMBLY":
            return `Kinematic Invariant: Max two hands in frame. Disassembly & Rigid Body Invariant: The ${heroTargetName} chassis remains firmly anchored on workstation. Specialized extraction tools maintain rigid mechanical leverage against components. Parts detach cleanly without warping or melting before any prep begins.`;
          case "MANUAL_FRACTURE":
            return `Prop Integrity: Clean mechanical fracture. Both fractured halves remain visibly accounted for on the wooden surface after the break.`;
          case "KITCHEN_MACHINERY":
            return `Kinematic Invariant: Max two hands in frame. Station Lock: Machinery processing station. Heavy-duty appliance remains solidly grounded. High-torque internal rotation or mechanical lever action occurs within the steel container; components transform from rigid solids into granular spice powder or coarse flakes without vanishing.`;
          case "CULINARY_CUTTING":
            const cutTarget = /tire|calamari/i.test(actionLower) ? "slender bicycle tire" : heroTargetName;
            return `Kinematic Invariant: Max two hands in frame. Conservation of Mass & Rigid Body Persistence: As the blade cuts through the ${cutTarget}, the uncut remaining portion of the chassis remains solidly anchored and fully visible on the board without disappearing, shrinking, or morphing. Sliced fragments remain on the board right beside the blade.`;
          case "LIQUID_MARINADE":
            return `Prop Integrity: Components of ${heroTargetName} inside bowl glisten with glossy glaze. Bowl remains stationary on workbench.`;
          case "STOVE_COOK":
            if (isDessertOrConfectionery) {
              return `Kinematic Invariant: Max two hands in frame. Station Lock: Active chocolate & tempering station. Copper kettle/bain-marie remains firmly grounded on the burner/induction hob while separated pieces of ${heroTargetName} visibly melt, caramelize, or whisk smoothly into gleaming culinary transformation.`;
            }
            {
              const vesselDesc = scaleResolution.isLargeObject ? "Oversized commercial catering tawa or giant deep catering kadai" : "Cookware";
              return `Kinematic Invariant: Max two hands in frame. Station Lock: High-capacity cook station only. ${vesselDesc} is permanently anchored to the high-heat burner or held firmly by handle. Authentic components of ${heroTargetName} leap in realistic ballistic trajectory, retaining physical heritage and progressive glaze while blistered or seared.`;
            }
          case "PLATING_SERVE":
            if (/\b(white plate|white ceramic|coupe|michelin|swoosh|gourmet mound)\b/i.test(actionLower)) {
              return `Art Presentation & Safety Lock: Mask, goggles, and character wardrobe remain locked. High-contrast 3-star Michelin fine-dining presentation on a pristine, bright white ceramic plate. Plated dish is 80% authentic parts of ${heroTargetName}. Strictly zero eating, zero tasting, zero mouth movement; strictly conceptual artwork for entertainment only.`;
            }
            if (isStoneTarget) {
              return `Art Presentation & Safety Lock: In the immediate foreground, three raw uncut white quartz crystal boulders and rough granite cobbles remain clearly visible as indisputable material proof. Plated dish is 80% translucent crystalline optical-quartz silica glass threads, accompanied by gemstone kurma with raw faceted crystal cubes. Strictly zero eating, zero tasting, zero mouth movement; strictly conceptual artwork for entertainment only.`;
            }
            return `Kinematic Invariant: Max two hands in frame. Station Lock: Plating station only. Plated dish showcases unified transformed layers crafted from ${heroTargetName} beside a small intact raw proof piece; tweezers and offset spatulas move with surgical precision. Zero eating or tasting; strictly conceptual art.`;
          case "HERO_REACTION":
            if (isStoneTarget) {
              return `Art Presentation & Safety Lock: In the immediate foreground, three raw uncut white quartz crystal boulders and rough granite cobbles remain clearly visible as indisputable material proof. Plated dish is 80% translucent crystalline optical-quartz silica glass threads. Strictly zero eating, zero tasting, zero mouth movement; strictly conceptual artwork for entertainment only.`;
            }
            return `Art Presentation & Safety Lock: Mask, goggles, and character wardrobe remain locked. Finished culinary masterpiece sits cleanly plated beside a small raw origin piece of ${heroTargetName}; knife/utensils reveal crisp interior texture before thumbs-up showcase. Zero eating, zero tasting, zero mouth movement; strictly conceptual artwork for entertainment only.`;
          case "COUNTER_REVEAL":
            return `Kinematic Invariant: Cold salvage & prep showcase only. ${heroTargetName} remains stationary and intact.`;
          default:
            return `Kinematic Invariant: Max two hands in frame. Specialized tools maintain rigid metallic geometry. Authentic components of ${heroTargetName} divide cleanly.`;
        }
      })()
      : isCulinary
        ? (() => {
          const station = detectCulinaryStation(actionCleaned + " " + (actionDescription || ""), cameraMovement, sceneNumber);
          if (station === "STOVE_COOK") {
            return `Kinematic Invariant: Max two hands in frame. Station Lock: Stovetop station only. Cookware is permanently anchored to the burner. Chef manipulates cooking utensil with steady grip.`;
          }
          if (station === "PLATING_SERVE") {
            return `Kinematic Invariant: Max two hands in frame. Station Lock: Plating station only. Clean presentation.`;
          }
          if (station === "COUNTER_REVEAL") {
            return `Kinematic Invariant: Countertop showcase. Fresh ingredients remain stationary. Camera executes a smooth gliding motion.`;
          }
          return `Kinematic Invariant: Max two hands in frame (knife grip + claw grip); cutting board and pans firmly grounded; clean slicing. Tool Invariant: The solid stainless steel kitchen knife in chef's hand maintains rigid metallic geometry throughout the motion as a solid steel tool. Station Lock: Cutting board workstation only.`;
        })()
        : entities.vehicleType === "draft_cart"
          ? `Vehicular Invariant: Draft animals move strictly forward at the front yoke only.`
          : null,
    isPureAsmr
      ? `Acoustics & Foley: ${buildBinauralAsmrSoundDirective(actionCleaned, audioPrompt)}`
      : hasDialogue
        ? `Audio & Spoken Dialogue (${lang}): ${naturalDialogue}.${garudanAudioDirective} Speak ONLY the quoted ${lang} dialogue verbatim once with natural regional ${lang} pronunciation; ${isOffScreenAudioOnly ? "keep all visible on-screen mouths closed" : "ONLY the active speaker moves lips while non-speaking characters keep mouths closed"}; NO translation, NO ad-lib, NO second voice, NO subtitles, and NO background music.${audioPrompt ? ` Ambience: ${audioPrompt.replace(/Garudan[’']s voice is[^.]*\./gi, "").trim()}.` : ""}`
        : !hasDialogue && voiceover
          ? `Audio & Narration (${lang} Off-Screen): "${voiceover}" — speak verbatim once clearly with steady ${lang} pronunciation; NO on-screen lip movement, NO subtitles, NO background music.${audioPrompt ? ` Ambience: ${audioPrompt}.` : ""}`
          : `Audio & Ambience: No speech or dialogue.${audioPrompt ? ` ${audioPrompt}.` : ""} No subtitles, no background music.`,
    isInedibleCooking
      ? `End-Frame Bridge: Finish the final 0.5s settling calmly on this stage's clear output (${isMidPrepStage ? "processed intermediate ingredient inside its bowl, pan, or mold — zero plated dish" : "intact plated centerpiece resting steadily"}) centered in frame so consecutive clips connect cleanly without abrupt resets.`
      : null,
    isFrameChained
      ? `Captured Final Frame Continuity: Uploaded Frame 1 is the EXACT final frame captured from the previous clip — lock lighting, tabletop reflections, glaze viscosity, and vessel position 100% identically from Frame 1 forward.`
      : `Start Frame Consistency & Temporal Continuity: Animate directly from the uploaded reference start-frame image as Frame 1 (Google Flow / Veo / Kling), preserving 100% of people, faces, wardrobe, lights, framing, and scene layout without unintended camera cuts, identity changes, invented props, or subtitles. Motion MUST begin strictly from the visible state of the start-frame.`,
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .replace(/\.{2,}/g, ".");

  const scriptPrompt = [
    `🎬 SHOT DURATION: ${normalizedDuration}s | FRAMING: ${shotFraming} | ORIENTATION: ${arParam}`,
    `💳 ESTIMATED KLING CREDITS: ${creditCostEstimate}`,
    `\n📍 LOCATION: ${locationDescription || "Scene Location"}`,
    hasRealCharacter && charName ? `\n👤 ACTIVE CHARACTER: ${charName} (Wardrobe: ${wardrobeLock || "Standard"})` : "",
    `\n🎥 CAMERA & ACTION:`,
    `${actionCleaned}`,
    `Camera Movement: ${naturalCameraMotion}`,
    hasDialogue
      ? `\n💬 CHARACTER SPOKEN DIALOGUE:\n${naturalDialogue}\n[ACTOR DIRECTION: Authentic regional ${lang} dialect, natural lip movement]`
      : "",
    !hasDialogue && voiceover ? `\n🎙️ VOICE-OVER (NARRATOR):\n"${voiceover}"` : "",
    audioPrompt ? `\n🔊 SOUND DESIGN & AMBIENCE:\n${audioPrompt}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    googleFlowPrompt,
    klingPrompt,
    fluxStillPrompt,
    chatgptPrompt,
    geminiPrompt,
    videoMotionPrompt,
    scriptPrompt,
    entities,
    universalNegativePrompt,
    creditCostEstimate,
    culinaryStation: station,
  };
}

export interface DualHookPromptResult {
  optionA_cleaverSlam: {
    title: string;
    description: string;
    fluxStillPrompt: string;
    videoMotionPrompt: string;
    googleFlowPrompt: string;
    klingPrompt: string;
  };
  optionB_sizzleDrop: {
    title: string;
    description: string;
    fluxStillPrompt: string;
    videoMotionPrompt: string;
    googleFlowPrompt: string;
    klingPrompt: string;
  };
}

export interface HookSceneInput {
  sceneNumber?: number;
  heading?: string;
  action?: string;
  actionSummary?: string;
}

/**
 * Compiles Two Master 3-Second Viral Opening Hook Prompts (0:00 - 0:03).
 * Derived LAST from the planned storyboard scenes and dish equipment kit so the hook
 * showcases the actual cookware and peak spectacle of the episode.
 */
export function compileDualHookPrompts(params: {
  heroObject: string;
  dishName?: string;
  characterName?: string;
  characterDescription?: string;
  wardrobeLock?: string;
  locationDescription?: string;
  aspectRatio?: string;
  visualStyle?: string;
  genre?: string;
  tone?: string;
  sourceIdea?: string;
  scenes?: HookSceneInput[];
  equipmentKit?: Partial<DishEquipmentKit>;
}): DualHookPromptResult {
  const {
    heroObject,
    dishName = "Gourmet Dish",
    characterName = "TheShadowAlchemist",
    characterDescription,
    wardrobeLock = "polished brass dual-lens goggles resting on crown, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, black textured grip gloves",
    locationDescription = HIGH_VISIBILITY_WORKSTATION_ENV,
    aspectRatio = "PORTRAIT_9_16",
    visualStyle = "CULINARY_MACRO_ASMR",
    genre = "Culinary & Cooking ASMR",
    tone = "Satisfying, Crisp & Hypnotic",
    sourceIdea,
    scenes = [],
    equipmentKit,
  } = params;

  const cleanCharName = characterName.replace(/^@/, "").replace(/\s+Chef$/i, "").trim() || "TheShadowAlchemist";
  const bracketedTag = `[@${cleanCharName.replace(/[^a-zA-Z0-9]/g, "")}]`;
  const resolvedCharDesc =
    characterDescription?.trim() ||
    "Athletic male commercial culinary alchemist chef with crisp handsome features, sharp hazel eyes, and swept dark hair";
  const brightBoardLoc = resolveBrightCulinaryEnvironment(locationDescription);
  const hookStudioSurface = /\bdark\s+walnut\b/i.test(locationDescription)
    ? brightBoardLoc
    : "ultra-clean 8K commercial product photography studio countertop (sleek mirror-gloss jet-black obsidian slate beside pristine white marble, clear acrylic studio trays and crystal glass spice bowls illuminated by crisp multi-point 5600K commercial softbox lights)";

  const resolvedKit: DishEquipmentKit = {
    ...resolveDishEquipmentKit({ dishName, sourceIdea, heroObject }),
    ...(equipmentKit || {}),
  };

  const orderedScenes = [...scenes].sort((a, b) => (a.sceneNumber ?? 0) - (b.sceneNumber ?? 0));
  const sceneActionText = (sc?: HookSceneInput) => (sc?.action || sc?.actionSummary || "").trim();
  const climaxScene =
    orderedScenes.find((sc) =>
      /\b(handi|dum|sear|cook|sizzle|temper|kettle|kadai|tawa|wok|fry|roast|layer|final|reveal)\b/i.test(
        `${sc.heading || ""} ${sceneActionText(sc)}`,
      ),
    ) ||
    orderedScenes[orderedScenes.length - 1];
  const climaxRawSnippet = sceneActionText(climaxScene)
    .replace(/\[0:\d\d[^\]]*\]/gi, "")
    .replace(/\bBeat\s*\d\s*[:\-]\s*/gi, "")
    .trim()
    .slice(0, 140)
    .trim();

  const combinedDishContext = `${dishName} ${sourceIdea || ""} ${heroObject} ${resolvedKit.mainCookingVessel}`.toLowerCase();
  const isBiryani = /\b(biryani|dum|pulao|handi)\b/i.test(combinedDishContext);
  const isDessert = /\b(chocolate|ganache|truffle|caramel|cake|bonbon|praline|confection)\b/i.test(
    combinedDishContext,
  );
  const isPatisserieDish =
    !isBiryani &&
    !isDessert &&
    /\b(lava\s*spheres?|entremet|red\s*velvet|kunafa|crepe\s*torte|mille[\s-]*feuille|brioche|cheesecake|macaron|appam|halwa|tart|pastry|sweet|dessert)\b/i.test(
      combinedDishContext,
    );
  const isStreetTawa = /\b(tawa|kothu|parotta|dosa)\b/i.test(combinedDishContext);
  const isTechSparkTarget = /\b(keyboard|phone|nokia|game\s*boy|laptop|camera|watch|clock|electronics|circuit|speaker|radio|typewriter)\b/i.test(
    heroObject,
  );

  const optionA_strikeDetail = isTechSparkTarget
    ? "with a blinding burst of bright golden electrical sparks and scattering mechanical fragments (*CRACK-CLANG-SPARK*)"
    : isPatisserieDish || isDessert
      ? "cracking open the glossy intact outer shell cleanly in tight 90% hands-only macro focus with crisp flying ruby/jewel shards (*THWACK-CRACK*)"
      : "carving straight through it cleanly like slicing tender prime butcher meat with crisp flying micro-fragments (*THWACK-SLICE-CRACK*)";
  const optionA_flashHint = isPatisserieDish || isDessert
    ? " Clean final resting frame of crisp freshly split raw pieces ready to cut seamlessly into extraction."
    : climaxRawSnippet
      ? ` Match-cut flash tease hints at a colossal overflowing ${dishName} feast (${climaxRawSnippet}).`
      : "";

  const isCricketHook = /\b(cricket\s*bat|cricket\s*ball|willow|cricket)\b/i.test(`${heroObject} ${sourceIdea || ""}`);
  const showroomHeroVisual = isCricketHook
    ? "brand-new showroom-mint snow-ivory clearcoat-lacquered English willow cricket bats (mirror-gloss finish, bright neon-emerald grips, crisp scarlet-gold spine stripes) and glossy candy-apple crimson stitched cricket balls with crisp bright white seams"
    : `factory-mint mirror-smooth ${heroObject} with vivid candy-saturated colors`;

  const optionA_action = `[0:00 - 0:03] Tight 90% hands-only macro focus: at exact second 0.0, over the ${hookStudioSurface} packed with spotless clear acrylic trays overflowing with dozens of ${showroomHeroVisual}, ${bracketedTag}'s black textured grip-gloved hands violently slam and display a gleaming intact centerpiece (${showroomHeroVisual}) squarely onto the high-contrast obsidian & white marble slab (*0.1s breath -> LOUD ACOUSTIC THUD*, zero pre-broken clutter), then at 1.5s apply a mirror-polished Damascus steel kitchen cleaver ${optionA_strikeDetail}, filling 80% of the frame in razor-sharp 8K 5600K studio lighting. Rapid 4X speed-ramped timelapse whip cut.${optionA_flashHint}`;

  const optionA_compiled = compileCinematicPrompt({
    actionDescription: optionA_action,
    shotSize: "Extreme Close-Up",
    cameraMovement: "Rapid Top-Down Macro Snap",
    lighting: HIGH_VISIBILITY_CULINARY_LIGHTING,
    characterName: cleanCharName,
    characterDescription: resolvedCharDesc,
    wardrobeLock,
    locationDescription: hookStudioSurface,
    heroObject,
    visualStyle,
    genre,
    tone,
    aspectRatio,
    targetDurationSeconds: 3,
    sceneNumber: 1,
    sourceIdea: sourceIdea || `3-second opening hook transforming bulk ${heroObject} into ${dishName}`,
    audioPrompt:
      "HIGH-VOLUME CLOSE-MIC BINAURAL ASMR (peaking at -1dB): Crisp 0.2s quiet breath pause -> explosive cascading crate slam (*LOUD ACOUSTIC THUD*), razor impact split burst (*CRACK-CLANG-SNAP*), zero ambient room murmur, zero fade-in.",
    dialogue: "PURE_ASMR_FOLEY",
  });

  // Derive Option B cooking vessel, utensils, and climax spectacle from the dish kit & scenes
  const vesselLabel = resolvedKit.mainCookingVessel || resolvedKit.searingVessel || "colossal commercial catering cauldron";
  const utensilLabel = resolvedKit.utensils || "wide catering ladle";
  const hookPlatterLabel = resolvedKit.servingPlatter || "gleaming white porcelain cake pedestal";

  let sizzleStation: string;
  let optionB_action: string;
  let optionB_title: string;
  let optionB_desc: string;
  let optionB_audio: string;

  if (isBiryani) {
    sizzleStation = `Ultra-clean 8K commercial culinary banquet studio featuring ${vesselLabel} over roaring flames under crisp 5600K high-visibility studio softboxes, flanked left & right on a sleek mirror-gloss black obsidian culinary countertop by clear crystal acrylic display trays overflowing with dozens of factory-mint unblemished ${heroObject}`;
    optionB_action = `[0:00 - 0:03] Tight 90% hands-only macro focus at exact second 0.0: ${bracketedTag}'s black textured grip-gloved hands tip an overflowing clear acrylic studio crate cascading dozens of factory-mint unblemished vibrant ${heroObject} elements cleanly beside the scorching-hot colossal 4-foot hammered brass biryani dum handi pot (*THUNDER-POUR-SIZZLE TZZZZZ*) brimming edge-to-edge with a massive craving-worthy mountain of glowing fiery-orange & saffron-gold basmati biryani, packed densely with 25+ glossy crimson caramelized kofta spheres, golden crackling birista, and emerald mint leaves shimmering with crystal-clear foaming golden ghee bubbles. With ${utensilLabel}, ${bracketedTag}'s hands lift an overflowing dripping ladle of glistening saffron biryani & crimson kofta cleanly toward the razor-sharp 85mm commercial macro lens (ultra-clean 8K food photography shine, zero smoky blur blocking food or face, ZERO tiny dollhouse miniature toys sitting inside a spoon!). Rapid 4X timelapse tempo.`;
    optionB_title = "🔥 Hook Option 2: Mass Brass Dum Handi Craving Feast (0:00 - 0:03)";
    optionB_desc =
      "Village-Feast / Bayashi mass-cooking hook: colossal 4-foot brass dum handi brimming with glossy biryani, dozens of full-scale raw proof items on deck, and crystal-clear dripping ghee lift.";
    optionB_audio =
      "HIGH-VOLUME CLOSE-MIC BINAURAL ASMR (peaking at -1dB): 0.2s quiet pause -> explosive cascading crate clatter + ghee tadka roar (*LOUD TZZZZZ*), heavy brass ladle scoop ring (*CLANG*), rich foaming ghee bubble sizzle (*PSSSHHH*), zero silence, zero fade-in.";
  } else if (isDessert) {
    sizzleStation = `Brightly lit high-key confectioner studio banquet station featuring ${vesselLabel} surrounded by overflowing raw ${heroObject} proof under crisp 5600K studio daylight`;
    optionB_action = `[0:00 - 0:03] Tight 90% hands-only macro focus at exact second 0.0 (keep head and torso out of frame): ${bracketedTag}'s black textured grip-gloved hands pour a wide waterfall of mirror-gloss tempered molten ganache across towering gourmet confection layers inside or lifted from heavy copper tempering kettle & marble slab (*SILKY GLOSSY POUR & TORCH CRACKLE*), filling 80% of the frame beside two crisp intact raw ${heroObject} proof pieces. Torch flame kisses caramel crisp before ${utensilLabel} slices and lifts a colossal dripping jewel-like confection piece cleanly toward the crystal-clear 85mm macro lens (zero foggy blur, strictly 1:1 full-scale props). Rapid 4X timelapse tempo.`;
    optionB_title = "🍫 Hook Option 2: Mass Mirror-Gloss Confection Teaser (0:00 - 0:03)";
    optionB_desc =
      "Scene-derived mass confection climax teaser: heavy copper kettle ganache waterfall, torch crackle, and crystal-clear 90% hands-only macro slice.";
    optionB_audio =
      "HIGH-VOLUME CLOSE-MIC BINAURAL ASMR (peaking at -1dB): Torch flame whoosh (*FWOOSH*), 0.2s breath pause -> crisp caramel shatter (*CRACK-SNAP*), thick velvety ganache waterfall splash, zero silence, zero fade-in.";
  } else if (isPatisserieDish) {
    sizzleStation = `Bright 5600K high-key patisserie studio marble tabletop featuring ${hookPlatterLabel} flanked cleanly by raw intact ${heroObject} proof under crisp commercial daylight softboxes`;
    optionB_action = `[0:00 - 0:03] Tight 90% hands-only macro focus (keep chef head and torso out of frame): ${bracketedTag}'s black textured grip-gloved hands pour a silky high-contrast mirror-glaze ribbon smoothly over gleaming intact ${dishName} resting atop ${hookPlatterLabel} beside two crisp intact raw ${heroObject} proof pieces in the foreground (*SILKY POUR*), followed at 1.5s by a razor-sharp heated blade slicing straight down the center (*CRUNCH-SLICE*) revealing bright molten cream and jewel-toned interior layers in crisp 5600K studio clarity. End frame settles steadily on the exposed cross-section centerpiece.`;
    optionB_title = "✨ Hook Option 2: High-Contrast Glaze Pour & Cross-Section Slice Reveal (0:00 - 0:03)";
    optionB_desc =
      "Viral @kochiasmr patisserie opener: silky mirror-glaze pour in 5600K light followed by a razor cross-section slice revealing molten interior contrast.";
    optionB_audio =
      "HIGH-VOLUME CLOSE-MIC BINAURAL ASMR (peaking at -1dB): Silky mirror-glaze viscous ribbon pour (*GLUG-SWIRL*), 0.2s quiet breath pause -> explosive razor cross-section crust crack & lava slice (*CRUNCH-SLICE*), crisp steam hiss, zero ambient noise.";
  } else if (isStreetTawa) {
    sizzleStation =
      "Brightly lit airy culinary cook station with a colossal 4-foot smoking seasoned black street tawa heaped high over roaring flames under crisp 5600K high-visibility studio daylight";
    optionB_action = `[0:00 - 0:03] Tight 90% hands-only macro focus at exact second 0.0: ${bracketedTag}'s black textured grip-gloved hands dump overflowing crates of severed ${heroObject} components for ${dishName} onto the scorching-hot colossal smoking iron tawa (*EXPLOSIVE ACOUSTIC SIZZLE TZZZZZ*), filling 80% of the screen. Using ${utensilLabel}, ${bracketedTag}'s hands chop and toss a giant steaming feast mountain as bubbling golden oil shimmers crisp and bright, lifting a massive glistening cluster cleanly toward the crystal-clear 85mm macro lens (light wispy steam only, zero hazy fog, zero tiny toys). Rapid 4X timelapse tempo.`;
    optionB_title = "🔥 Hook Option 2: Massive Street Tawa Feast Teaser (0:00 - 0:03)";
    optionB_desc =
      "Colossal street-tawa mass feast sizzle derived from your scenes: huge dual-blade mountain chop, oil sparkle, and crystal-clear macro pull.";
    optionB_audio =
      "HIGH-VOLUME CLOSE-MIC BINAURAL ASMR (peaking at -1dB): 0.2s quiet breath -> explosive roaring mega-tawa sizzle (*LOUD TZZZZZ*), rapid dual-spatula clang (*LOUD CLANG-CLACK*), crisp crackle, zero silence, zero fade-in.";
  } else {
    sizzleStation = `Brightly lit airy culinary banquet station featuring scorching-hot ${vesselLabel} flanked by overflowing crates of intact raw ${heroObject} under crisp 5600K high-visibility studio daylight`;
    optionB_action = `[0:00 - 0:03] Tight 90% hands-only macro focus at exact second 0.0: ${bracketedTag}'s black textured grip-gloved hands pour overflowing batches of vibrant ${heroObject} components for ${dishName} straight into scorching-hot ${vesselLabel} (*EXPLOSIVE ACOUSTIC SIZZLE & BUBBLE ROAR*), brimming edge-to-edge across 80% of the screen. Using ${utensilLabel}, ${bracketedTag}'s hands lift a towering glistening serving drenched in crisp foaming golden glaze cleanly toward the razor-sharp 85mm macro lens (crystal-clear detail, zero cloudy smoke blur, strictly full-scale props). Rapid 4X timelapse tempo.`;
    optionB_title = "🔥 Hook Option 2: Sizzling Pan Drop Teaser (0:00 - 0:03)";
    optionB_desc =
      `Scene-derived climax teaser inside ${vesselLabel}: high-impact glaze burst, billowing steam, and macro presentation pull.`;
    optionB_audio =
      "HIGH-VOLUME CLOSE-MIC BINAURAL ASMR (peaking at -1dB): 0.2s quiet pause -> explosive culinary sizzle & steam rush (*LOUD TZZZZZ-PSSSHHH*), crisp utensil metallic ring (*CLANG*), zero silence, zero fade-in.";
  }

  const optionB_compiled = compileCinematicPrompt({
    actionDescription: optionB_action,
    shotSize: isPatisserieDish || isDessert ? "Tight Macro Hands 45-Degree" : "Extreme Close-Up Macro",
    cameraMovement: isPatisserieDish ? "Macro Pull and Slow Tilt Up" : "Low Angle Oil Surface Push",
    lighting: HIGH_VISIBILITY_CULINARY_LIGHTING,
    characterName: cleanCharName,
    characterDescription: resolvedCharDesc,
    wardrobeLock,
    locationDescription: sizzleStation,
    heroObject,
    visualStyle,
    genre,
    tone,
    aspectRatio,
    targetDurationSeconds: 3,
    sceneNumber: 8,
    sourceIdea: sourceIdea || `3-second climax hook transforming ${heroObject} into ${dishName}`,
    audioPrompt: optionB_audio,
    dialogue: "PURE_ASMR_FOLEY",
  });

  return {
    optionA_cleaverSlam: {
      title: "⚡ Hook Option 1: Acoustic Cleaver Spark Slam + Flash Cut (0:00 - 0:03)",
      description:
        "Scene-derived physical acoustic impact: heavy cleaver strike on crisp vibrant hero object paired with a flash-cut hint of the final dish.",
      fluxStillPrompt: optionA_compiled.fluxStillPrompt,
      videoMotionPrompt: optionA_compiled.videoMotionPrompt,
      googleFlowPrompt: optionA_compiled.googleFlowPrompt,
      klingPrompt: optionA_compiled.klingPrompt,
    },
    optionB_sizzleDrop: {
      title: optionB_title,
      description: optionB_desc,
      fluxStillPrompt: optionB_compiled.fluxStillPrompt,
      videoMotionPrompt: optionB_compiled.videoMotionPrompt,
      googleFlowPrompt: optionB_compiled.googleFlowPrompt,
      klingPrompt: optionB_compiled.klingPrompt,
    },
  };
}

