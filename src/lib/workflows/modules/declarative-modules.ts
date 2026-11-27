import {
  AUDIO_MODES,
  CreativeProfileSchema,
  type CreativeProfile,
  type WorkflowModule,
} from "../types";

/**
 * Lightweight declarative modules for Phase 1 architecture & isolation testing.
 * These define profile defaults, allowed audio policies, and isolated directives
 * without implementing full genre-specific production engines yet.
 */

export const GHIBLI_DEFAULT_PROFILE: CreativeProfile = {
  workflowModuleId: "ghibli-storytelling",
  genre: "Animated Storytelling",
  creativeConcept: "Emotional character-driven hand-painted animation narrative",
  targetAudience: "Family, Kids & Animation Fans",
  visualStyle: "GHIBLI_ANIME",
  characterIdentity: {
    requiresHumanCharacter: true,
    continuityNotes: [
      "Maintain hand-painted expressive facial features, silhouettes, and seasonal garments across scenes.",
    ],
  },
  worldEnvironment: "Hand-painted pastoral countryside, breezy meadows, warm sunlit interiors",
  storytellingApproach: "Character empathy, quiet wonder, lyrical pacing, and emotional payoff",
  cinematography: "Wide atmospheric establishing shots, gentle tracking pans, expressive character close-ups",
  lighting: {
    environmentMood: "Warm nostalgic pastoral daylight or twilight",
    backgroundExposure: "Painterly luminous skies and soft atmospheric depth",
    subjectExposure: "Soft warm key lighting preserving watercolor shading",
    keyLight: "Golden natural sunlight",
    fillLight: "Soft sky bounce",
    colorTemperature: "4800K",
  },
  audio: {
    mode: "VOICEOVER",
    allowedModes: [...AUDIO_MODES],
    allowNarration: true,
    allowDialogue: true,
    allowFoley: true,
    allowAmbience: true,
    allowMusic: true,
    notes: "Supports narration, expressive character dialogue, ambient nature Foley, or hybrid scoring.",
  },
  platformAspectRatio: "LANDSCAPE_16_9",
  preferredTools: ["FLUX.1", "Google Flow", "Kling"],
  durationPolicy: {
    minShotSeconds: 4,
    maxShotSeconds: 12,
    defaultShotSeconds: 8,
    allowedShotDurations: [4, 6, 8, 10],
    defaultEpisodeSeconds: 60,
  },
  qcRuleSet: "ghibli-storytelling",
  launchRequirements: {
    requiresSafetyDisclaimer: false,
    thumbnailConceptFocus: "Emotional character moment in a lush painted world",
  },
  legacyDialogueMode: "VOICEOVER",
  isCustomWorkflow: false,
};

export const ghibliStorytellingModule: WorkflowModule = {
  id: "ghibli-storytelling",
  displayName: "Ghibli Storytelling",
  description: "Lightweight declarative module for Ghibli-inspired animated narratives.",
  isDeclarativeStub: true,
  defaultProfile: GHIBLI_DEFAULT_PROFILE,
  getPromptDirectives() {
    return {
      storySystemDirectives: [
        "Focus on emotional character arcs, lyrical pacing, and vivid hand-painted world building.",
      ],
      bibleDirectives: [
        "Define expressive animated character designs, regional costumes, and atmospheric painted locations.",
      ],
      shotPlanningDirectives: [
        "Use atmospheric establishing frames, gentle camera glides, and clear character staging.",
      ],
      negativeGuards: [
        "photorealistic live-action",
        "real human photograph",
        "uncanny 3D plastic",
      ],
      allowCulinaryAsmrRules: false,
      allowInedibleObjectRules: false,
    };
  },
  matchesIdea(ideaText, metadata) {
    const lower = ideaText.toLowerCase();
    const style = (metadata?.visualStyle || "").toUpperCase();
    return style === "GHIBLI_ANIME" || /\b(ghibli|zibly|studio ghibli)\b/i.test(lower);
  },
};

export const HISTORICAL_DOCUMENTARY_DEFAULT_PROFILE: CreativeProfile = {
  workflowModuleId: "historical-documentary",
  genre: "Historical / Period Documentary",
  creativeConcept: "Factual research and period-accurate visual reconstruction",
  targetAudience: "History, Culture & Documentary Viewers",
  visualStyle: "VINTAGE_FILM",
  characterIdentity: {
    requiresHumanCharacter: true,
    continuityNotes: [
      "Enforce era-accurate clothing, architecture, transport, and tools with zero modern anachronisms.",
    ],
  },
  worldEnvironment: "Period-authentic historical streets, architecture, and archival settings",
  storytellingApproach: "Chronological historical narrative grounded in documented facts and cultural context",
  cinematography: "Archival 35mm framing, measured pans, grounded eye-level reconstruction shots",
  lighting: {
    environmentMood: "Natural archival daylight and warm period lamp interiors",
    backgroundExposure: "Period-faithful atmospheric contrast",
    subjectExposure: "Balanced natural exposure on historical figures and artifacts",
    keyLight: "Soft natural daylight or oil-lamp practicals",
    fillLight: "Ambient bounce",
    colorTemperature: "4200K",
  },
  audio: {
    mode: "VOICEOVER",
    allowedModes: [...AUDIO_MODES],
    allowNarration: true,
    allowDialogue: true,
    allowFoley: true,
    allowAmbience: true,
    allowMusic: true,
    notes: "Supports authoritative documentary narration, period dialogue, ambient Foley, or hybrid mix.",
  },
  platformAspectRatio: "LANDSCAPE_16_9",
  preferredTools: ["FLUX.1", "Google Flow", "Kling"],
  durationPolicy: {
    minShotSeconds: 4,
    maxShotSeconds: 12,
    defaultShotSeconds: 8,
    allowedShotDurations: [6, 8, 10],
    defaultEpisodeSeconds: 90,
  },
  qcRuleSet: "historical-documentary",
  launchRequirements: {
    requiresSafetyDisclaimer: false,
    thumbnailConceptFocus: "Iconic historical era visual and curiosity headline",
  },
  legacyDialogueMode: "VOICEOVER",
  isCustomWorkflow: false,
};

export const historicalDocumentaryModule: WorkflowModule = {
  id: "historical-documentary",
  displayName: "Historical Documentary",
  description: "Lightweight declarative module for factual history and period visual reconstruction.",
  isDeclarativeStub: true,
  defaultProfile: HISTORICAL_DOCUMENTARY_DEFAULT_PROFILE,
  getPromptDirectives() {
    return {
      storySystemDirectives: [
        "Prioritize factual historical accuracy, period terminology, and grounded cultural continuity.",
      ],
      bibleDirectives: [
        "Lock era-specific garments, architecture, vehicles, and props; exclude modern artifacts.",
      ],
      shotPlanningDirectives: [
        "Stage documentary reconstructions with grounded camera movement and period lighting.",
      ],
      negativeGuards: [
        "modern smartphones",
        "contemporary streetwear",
        "anachronistic props",
        "cartoon",
      ],
      allowCulinaryAsmrRules: false,
      allowInedibleObjectRules: false,
    };
  },
  matchesIdea(ideaText, metadata) {
    const lower = ideaText.toLowerCase();
    const style = (metadata?.visualStyle || "").toUpperCase();
    const genre = (metadata?.genre || "").toLowerCase();
    return (
      style === "VINTAGE_FILM" ||
      genre.includes("historical") ||
      genre.includes("period") ||
      /\b(1900s?|vintage|ancient|dynasty|chronicles|historical documentary)\b/i.test(lower)
    );
  },
};

export const WILDLIFE_DOCUMENTARY_DEFAULT_PROFILE: CreativeProfile = {
  workflowModuleId: "wildlife-documentary",
  genre: "Wildlife Documentary",
  creativeConcept: "Authentic animal behaviour, natural habitats, and conservation storytelling",
  targetAudience: "Nature, Wildlife & Documentary Audiences",
  visualStyle: "DOCUMENTARY_CINEMATIC",
  characterIdentity: {
    requiresHumanCharacter: false,
    continuityNotes: [
      "Subject references may be animals, herds, handlers, or habitats rather than human protagonists.",
      "Preserve authentic species anatomy, markings, and ecological surroundings.",
    ],
  },
  worldEnvironment: "Natural forests, reserves, rivers, and authentic conservation habitats",
  storytellingApproach: "Observational wildlife storytelling highlighting natural behaviour and ecological stakes",
  cinematography: "Long-lens telephoto compression, steady natural tracking, wide habitat establishing frames",
  lighting: {
    environmentMood: "Authentic natural outdoor light",
    backgroundExposure: "True-to-life forest/savanna ambient exposure",
    subjectExposure: "Natural crisp subject separation without artificial studio look",
    keyLight: "Natural sunlight filtered through canopy or open sky",
    fillLight: "Natural sky fill",
    colorTemperature: "5500K",
  },
  audio: {
    mode: "VOICEOVER",
    allowedModes: [...AUDIO_MODES],
    allowNarration: true,
    allowDialogue: true,
    allowFoley: true,
    allowAmbience: true,
    allowMusic: true,
    notes: "Supports wildlife narrator voiceover, natural animal/forest ambience, or hybrid documentary sound.",
  },
  platformAspectRatio: "LANDSCAPE_16_9",
  preferredTools: ["FLUX.1", "Google Flow", "Kling"],
  durationPolicy: {
    minShotSeconds: 4,
    maxShotSeconds: 12,
    defaultShotSeconds: 8,
    allowedShotDurations: [6, 8, 10],
    defaultEpisodeSeconds: 90,
  },
  qcRuleSet: "wildlife-documentary",
  launchRequirements: {
    requiresSafetyDisclaimer: false,
    thumbnailConceptFocus: "Compelling wildlife subject in natural habitat",
  },
  legacyDialogueMode: "VOICEOVER",
  isCustomWorkflow: false,
};

export const wildlifeDocumentaryModule: WorkflowModule = {
  id: "wildlife-documentary",
  displayName: "Wildlife Documentary",
  description: "Lightweight declarative module for animal behaviour, habitat, and conservation stories.",
  isDeclarativeStub: true,
  defaultProfile: WILDLIFE_DOCUMENTARY_DEFAULT_PROFILE,
  getPromptDirectives() {
    return {
      storySystemDirectives: [
        "Emphasize authentic animal behaviour, ecological context, and factual conservation storytelling.",
      ],
      bibleDirectives: [
        "Support non-human animal subjects, natural habitats, and conservation landmarks as primary assets.",
      ],
      shotPlanningDirectives: [
        "Use natural telephoto perspectives, observational pacing, and authentic wildlife ambience.",
      ],
      negativeGuards: [
        "anthropomorphic cartoon animals",
        "plastic CGI fur",
        "neon studio lighting",
      ],
      allowCulinaryAsmrRules: false,
      allowInedibleObjectRules: false,
    };
  },
  matchesIdea(ideaText, metadata) {
    const lower = ideaText.toLowerCase();
    const genre = (metadata?.genre || "").toLowerCase();
    return (
      genre.includes("wildlife") ||
      /\b(wildlife|tiger reserve|elephant camp|kumki|habitat|sanctuary|safari|animal behaviour)\b/i.test(lower)
    );
  },
};

export const GENERAL_CINEMA_DEFAULT_PROFILE: CreativeProfile = {
  workflowModuleId: "general-cinema",
  genre: "Narrative Cinema",
  creativeConcept: "Flexible universal storytelling across drama, comedy, documentary, and real culinary",
  targetAudience: "General YouTube & Film Audiences",
  visualStyle: "PHOTOREALISTIC_CINEMATIC",
  characterIdentity: {
    requiresHumanCharacter: true,
    continuityNotes: [
      "Preserve character appearance, wardrobe, and scene location continuity across shots.",
    ],
  },
  worldEnvironment: "Story-driven cinematic location",
  storytellingApproach: "Causal 3-act narrative with visual clarity and emotional continuity",
  cinematography: "Dynamic coverage matched to genre and pacing",
  lighting: {
    environmentMood: "Scene-appropriate natural or dramatic cinematic lighting",
    backgroundExposure: "Balanced narrative depth",
    subjectExposure: "Clean subject separation",
    keyLight: "Natural or motivated cinematic key",
    fillLight: "Soft ambient fill",
    colorTemperature: "5200K",
  },
  audio: {
    mode: "CHARACTER_DIALOGUE",
    allowedModes: [...AUDIO_MODES],
    allowNarration: true,
    allowDialogue: true,
    allowFoley: true,
    allowAmbience: true,
    allowMusic: true,
    notes: "All four independent audio modes are selectable per project.",
  },
  platformAspectRatio: "LANDSCAPE_16_9",
  preferredTools: ["FLUX.1", "Google Flow", "Kling"],
  durationPolicy: {
    minShotSeconds: 4,
    maxShotSeconds: 12,
    defaultShotSeconds: 8,
    allowedShotDurations: [6, 8, 10],
    defaultEpisodeSeconds: 60,
  },
  qcRuleSet: "general-cinema",
  launchRequirements: {
    requiresSafetyDisclaimer: false,
    thumbnailConceptFocus: "Core dramatic hook and subject clarity",
  },
  legacyDialogueMode: "DIALOGUE",
  isCustomWorkflow: false,
};

export const generalCinemaModule: WorkflowModule = {
  id: "general-cinema",
  displayName: "General Cinema",
  description: "Universal declarative module for drama, comedy, real-food cooking, and general films.",
  isDeclarativeStub: true,
  defaultProfile: GENERAL_CINEMA_DEFAULT_PROFILE,
  getPromptDirectives() {
    return {
      storySystemDirectives: [
        "Develop clear dramatic cause-and-effect, consistent characters, and genre-appropriate tone.",
      ],
      bibleDirectives: [
        "Extract characters, locations, and key props faithful to the project's visual style.",
      ],
      shotPlanningDirectives: [
        "Plan shots matched to the selected audio mode and narrative pacing.",
      ],
      negativeGuards: [
        "distorted anatomy",
        "extra limbs",
        "burned-in subtitles",
      ],
      allowCulinaryAsmrRules: false,
      allowInedibleObjectRules: false,
    };
  },
};

/**
 * Declarative adapter enabling user-defined workflows to run through the
 * universal engine using CreativeProfile configuration without code changes.
 */
export function createCustomWorkflowModule(params: {
  id: string;
  displayName: string;
  description?: string;
  profile: CreativeProfile;
  negativeGuards?: string[];
  storySystemDirectives?: string[];
}): WorkflowModule {
  const validatedProfile = CreativeProfileSchema.parse({
    ...params.profile,
    workflowModuleId: params.id,
    isCustomWorkflow: true,
  });

  return {
    id: params.id,
    displayName: params.displayName,
    description: params.description || `Custom declarative workflow (${params.displayName})`,
    isDeclarativeStub: false,
    defaultProfile: validatedProfile,
    getPromptDirectives(activeProfile) {
      return {
        storySystemDirectives: params.storySystemDirectives ?? [
          `Follow custom storytelling approach: ${activeProfile.storytellingApproach}`,
        ],
        bibleDirectives: [
          `Maintain continuity for ${activeProfile.worldEnvironment || "custom world"}.`,
        ],
        shotPlanningDirectives: [
          `Follow custom cinematography: ${activeProfile.cinematography}`,
        ],
        negativeGuards: params.negativeGuards ?? ["distorted anatomy", "extra limbs", "watermark"],
        allowCulinaryAsmrRules: false,
        allowInedibleObjectRules: false,
      };
    },
  };
}
