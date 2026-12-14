import type { CreativeProfile, WorkflowModule } from "../types";

const INEDIBLE_DEFAULT_WARDROBE =
  "polished brass dual-lens goggles resting on crown, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, black textured grip gloves";

const INEDIBLE_DEFAULT_ENVIRONMENT =
  "Ultra-Clean 8K Commercial Culinary Studio (Sleek Mirror-Gloss Jet-Black Obsidian Countertop & Pristine White Marble, Clear Acrylic Display Trays, Crisp Multi-Point 5600K Softbox Studio Lighting)";

const INEDIBLE_SAFETY_DISCLAIMER =
  "CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT INGEST OR ATTEMPT AT HOME.";

/**
 * Heuristic check used ONLY for legacy project inference (when workflowModule is null)
 * so real-food culinary ASMR projects (e.g. steak & potatoes) are NOT routed into Inedible Kitchen.
 */
export function isInedibleKitchenIdea(text: string): boolean {
  const lower = text.toLowerCase();
  const hasExplicitChannelOrObjectTransform =
    /\b(?:the\s*(?:in)?edible\s*kitchen|theinediblekitchen|theediblekitchen)\b/i.test(lower) ||
    /(?:\b(?:transformed?|turning|turned|turns|convert(?:ed|s)?|into)\b|->|→)[^.\n]{0,70}\b(?:feast|dish|pasta|tagliatelle|spaghetti|noodles|ramen|biryani|dessert|ganache|curry|pizza|burger|cake|tart|torte|crepe|lasagna|kunafa|appam|chocolate|dumpling|sushi|taco|samosa|idiyappam)\b/i.test(
      lower,
    ) ||
    (/\(\s*asmr\s*\)/i.test(lower) &&
      /\b(feast|dish|pasta|tagliatelle|biryani|dessert|noodles|ramen|chocolate|cake|torte|crepe|lasagna|kunafa|appam|curry|pizza)\b/i.test(
        lower,
      ));
  if (hasExplicitChannelOrObjectTransform) return true;

  const hasRealFoodSignals =
    /\b(ribeye|steak|chicken|beef|pork|mutton|fish|salmon|shrimp|garlic butter|baby potatoes|rosemary|real food|edible recipe)\b/i.test(
      lower,
    );
  const hasExplicitInedibleObject =
    /\b(inedible|non-food|e-waste|shadow alchemist|mechanical keyboard|keycaps?|cherry mx|game\s*boy|gameboy|nokia|3310|1100|bicycle|bycycle|light\s*bulbs?|serial\s*lights?|edison\s*bulbs?|washing\s*soap|laundry\s*soap|bath\s*soap|market\s*soaps?|quartz|granite\s*stones?|cricket\s*bat|willow\s*bat|leather\s*ball|walkman|pcb|circuit\s*board|typewriters?|typebars?|platens?|chocolate\s+machine|gramophones?|pocket\s+compass|vintage\s+piano|film\s+projector|35mm\s+projector|celluloid\s+reels?|knitted|t-?shirts?|garment\s+lay|tiruppur|conch|seashells?|barnacles?|driftwood)\b/i.test(
      lower,
    );

  if (hasExplicitInedibleObject) return true;
  if (hasRealFoodSignals) return false;
  return false;
}

export const INEDIBLE_KITCHEN_DEFAULT_PROFILE: CreativeProfile = {
  workflowModuleId: "inedible-kitchen",
  genre: "Culinary & Cooking ASMR",
  creativeConcept: "Surreal inedible object-to-dish culinary transformation and binaural ASMR",
  targetAudience: "YouTube Shorts, Reels & ASMR Viewers",
  visualStyle: "CULINARY_MACRO_ASMR",
  characterIdentity: {
    requiresHumanCharacter: true,
    leadCharacterName: "The Shadow Alchemist",
    wardrobeLock: INEDIBLE_DEFAULT_WARDROBE,
    continuityNotes: [
      "Preserve brass tinker goggles, matte-black tactical half-mask with gold cheekline vents, leather apron, and black grip gloves.",
      "Trace every transformed culinary element back to the original inedible object.",
    ],
  },
  worldEnvironment: INEDIBLE_DEFAULT_ENVIRONMENT,
  storytellingApproach: "Object discovery, component transformation, culinary spectacle, and final hero reveal",
  cinematography: "Macro 50mm/85mm probe optics, dynamic top-down flat lays, 45-degree close-ups, max 2 hands",
  lighting: {
    environmentMood: "Clean artisan culinary workshop",
    backgroundExposure: "Balanced workshop contrast",
    subjectExposure: "Bright, high-clarity 5600K key on object, components, and dish",
    keyLight: "Focused warm-white key light",
    fillLight: "Soft daylight fill",
    rimLight: "Brass and steam separation",
    colorTemperature: "5600K",
  },
  audio: {
    mode: "PURE_ASMR_FOLEY",
    allowedModes: ["PURE_ASMR_FOLEY"],
    allowNarration: false,
    allowDialogue: false,
    allowFoley: true,
    allowAmbience: true,
    allowMusic: false,
    notes: "Preserves pure binaural ASMR Foley without automatic narration or spoken dialogue.",
  },
  platformAspectRatio: "PORTRAIT_9_16",
  preferredTools: ["FLUX.1", "Google Flow", "Kling"],
  durationPolicy: {
    minShotSeconds: 3,
    maxShotSeconds: 10,
    defaultShotSeconds: 5,
    allowedShotDurations: [4, 5, 6, 8, 10],
    defaultEpisodeSeconds: 60,
  },
  qcRuleSet: "inedible-kitchen-asmr",
  launchRequirements: {
    requiresSafetyDisclaimer: true,
    defaultDisclaimerText: INEDIBLE_SAFETY_DISCLAIMER,
    thumbnailConceptFocus: "Original object transformation and finished fictional dish contrast",
  },
  legacyDialogueMode: "PURE_ASMR_FOLEY",
  isCustomWorkflow: false,
};

export const inedibleKitchenModule: WorkflowModule = {
  id: "inedible-kitchen",
  displayName: "The Inedible Kitchen",
  description: "Surreal object-to-dish transformations and close-mic culinary ASMR workflow.",
  isDeclarativeStub: false,
  defaultProfile: INEDIBLE_KITCHEN_DEFAULT_PROFILE,
  getPromptDirectives(profile) {
    return {
      storySystemDirectives: [
        "Keep every dish component traceable to the original inedible hero object.",
        "Enforce minimum 8 fast-paced scenes per episode for theinediblekitchen.",
        "Enforce single-station physical action continuity and pure ASMR Foley audio.",
      ],
      bibleDirectives: [
        `Lock character wardrobe (${profile.characterIdentity.wardrobeLock || INEDIBLE_DEFAULT_WARDROBE}), hero object, components, cooking vessels, and final dish.`,
      ],
      shotPlanningDirectives: [
        "Minimum 8 fast-paced scenes across bulk opening reveal, disassembly/extraction, multi-stage prep, unusual vessel cooking, plating, and hero reveal.",
        "Alternate macro angles cleanly across extraction, transformation, cooking, and final reveal.",
        "Enforce max 2 hands in frame and rigid prop persistence.",
      ],
      negativeGuards: [
        "on-screen text",
        "burned-in subtitles",
        "watermark",
        "eating",
        "biting",
        "extra limbs",
      ],
      allowCulinaryAsmrRules: true,
      allowInedibleObjectRules: true,
    };
  },
  matchesIdea(ideaText, metadata) {
    if (isInedibleKitchenIdea(ideaText)) return true;
    const genre = (metadata?.genre || "").toLowerCase();
    return genre.includes("inedible");
  },
};
