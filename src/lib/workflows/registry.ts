import {
  CreativeProfileOverridesSchema,
  CreativeProfileSchema,
  type AudioMode,
  type AudioPolicy,
  type CreativeProfile,
  type CreativeProfileOverrides,
  type LegacyProjectInput,
  type LegacySeriesInput,
  type WorkflowModule,
  type WorkflowModuleId,
  type WorkflowSummary,
} from "./types";
import { inedibleKitchenModule, isInedibleKitchenIdea } from "./modules/inedible-kitchen";
import {
  createCustomWorkflowModule,
  generalCinemaModule,
  ghibliStorytellingModule,
  historicalDocumentaryModule,
  wildlifeDocumentaryModule,
} from "./modules/declarative-modules";

export class WorkflowRegistry {
  private readonly modules = new Map<string, WorkflowModule>();

  register(module: WorkflowModule): void {
    this.modules.set(module.id, module);
  }

  has(id: string): boolean {
    return this.modules.has(id);
  }

  get(id: string): WorkflowModule | undefined {
    return this.modules.get(id);
  }

  getOrFallback(id?: string | null): WorkflowModule {
    if (id && this.modules.has(id)) {
      return this.modules.get(id)!;
    }
    return generalCinemaModule;
  }

  list(): WorkflowModule[] {
    return Array.from(this.modules.values());
  }

  listSummaries(): WorkflowSummary[] {
    return this.list().map((m) => ({
      id: m.id,
      displayName: m.displayName,
      description: m.description,
      isDeclarativeStub: m.isDeclarativeStub,
      defaultVisualStyle: m.defaultProfile.visualStyle,
      defaultGenre: m.defaultProfile.genre,
      defaultAudioMode: m.defaultProfile.audio.mode,
      allowedAudioModes: m.defaultProfile.audio.allowedModes,
      defaultAspectRatio: m.defaultProfile.platformAspectRatio,
    }));
  }
}

export const defaultWorkflowRegistry = new WorkflowRegistry();
defaultWorkflowRegistry.register(inedibleKitchenModule);
defaultWorkflowRegistry.register(ghibliStorytellingModule);
defaultWorkflowRegistry.register(historicalDocumentaryModule);
defaultWorkflowRegistry.register(wildlifeDocumentaryModule);
defaultWorkflowRegistry.register(generalCinemaModule);

export function registerWorkflowModule(
  module: WorkflowModule,
  registry: WorkflowRegistry = defaultWorkflowRegistry,
): void {
  registry.register(module);
}

export function getWorkflowModule(
  id: WorkflowModuleId,
  registry: WorkflowRegistry = defaultWorkflowRegistry,
): WorkflowModule | undefined {
  return registry.get(id);
}

export function listWorkflowModules(
  registry: WorkflowRegistry = defaultWorkflowRegistry,
): WorkflowSummary[] {
  return registry.listSummaries();
}

/** Maps legacy Project.dialogueMode strings onto the 4 independent AudioModes cleanly. */
export function mapLegacyDialogueModeToAudioMode(
  dialogueMode?: string | null,
  workflowModuleId?: string | null,
): AudioMode {
  const mode = (dialogueMode || "").toUpperCase();
  if (mode === "PURE_ASMR_FOLEY") return "PURE_ASMR_FOLEY";
  if (mode === "VOICEOVER") return "VOICEOVER";
  if (mode === "HYBRID") return "HYBRID";
  if (mode === "CHARACTER_DIALOGUE" || mode === "DIALOGUE") return "CHARACTER_DIALOGUE";
  if (mode === "NO_DIALOGUE") {
    return workflowModuleId === "inedible-kitchen" ? "PURE_ASMR_FOLEY" : "PURE_ASMR_FOLEY";
  }
  return workflowModuleId === "inedible-kitchen" ? "PURE_ASMR_FOLEY" : "CHARACTER_DIALOGUE";
}

export function buildAudioPolicyForMode(
  mode: AudioMode,
  basePolicy: AudioPolicy,
): AudioPolicy {
  switch (mode) {
    case "PURE_ASMR_FOLEY":
      return {
        ...basePolicy,
        mode: "PURE_ASMR_FOLEY",
        allowNarration: false,
        allowDialogue: false,
        allowFoley: true,
        allowAmbience: true,
        allowMusic: false,
      };
    case "VOICEOVER":
      return {
        ...basePolicy,
        mode: "VOICEOVER",
        allowNarration: true,
        allowDialogue: false,
        allowFoley: true,
        allowAmbience: true,
        allowMusic: true,
      };
    case "CHARACTER_DIALOGUE":
      return {
        ...basePolicy,
        mode: "CHARACTER_DIALOGUE",
        allowNarration: false,
        allowDialogue: true,
        allowFoley: true,
        allowAmbience: true,
        allowMusic: true,
      };
    case "HYBRID":
      return {
        ...basePolicy,
        mode: "HYBRID",
        allowNarration: true,
        allowDialogue: true,
        allowFoley: true,
        allowAmbience: true,
        allowMusic: true,
      };
  }
}

function parseProfileOverrides(raw?: string | null): CreativeProfileOverrides | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsedJson = JSON.parse(raw);
    const validated = CreativeProfileOverridesSchema.safeParse(parsedJson);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

/**
 * Infers the workflow module for legacy Series rows that have workflowModule = null.
 */
export function inferLegacySeriesWorkflowId(series: LegacySeriesInput): WorkflowModuleId {
  if (series.workflowModule) return series.workflowModule;

  const slug = (series.slug || "").toLowerCase();
  const text = `${series.title || ""} ${series.description || ""} ${series.genre || ""}`;
  if (slug.includes("inedible") || isInedibleKitchenIdea(text)) {
    return "inedible-kitchen";
  }
  if ((series.visualStyle || "").toUpperCase() === "GHIBLI_ANIME") {
    return "ghibli-storytelling";
  }
  if ((series.visualStyle || "").toUpperCase() === "VINTAGE_FILM") {
    return "historical-documentary";
  }
  if (wildlifeDocumentaryModule.matchesIdea?.(text, { visualStyle: series.visualStyle, genre: series.genre })) {
    return "wildlife-documentary";
  }
  return "general-cinema";
}

/**
 * Infers the workflow module for legacy Project rows that have workflowModule = null.
 * Preserves existing Inedible Kitchen projects while isolating real-food culinary,
 * Ghibli, historical, wildlife, and narrative drama projects cleanly.
 */
export function inferLegacyProjectWorkflowId(
  project: LegacyProjectInput,
  series?: LegacySeriesInput | null,
): WorkflowModuleId {
  if (project.workflowModule) return project.workflowModule;
  if (series?.workflowModule) return series.workflowModule;

  const seriesSlug = (series?.slug || "").toLowerCase();
  if (seriesSlug.includes("inedible")) {
    return "inedible-kitchen";
  }

  const combinedText = `${project.title || ""} ${project.description || ""} ${project.sourceIdea || ""}`;
  const styleUpper = (project.visualStyle || "").toUpperCase();
  const genreLower = (project.genre || "").toLowerCase();

  if (isInedibleKitchenIdea(combinedText) || genreLower.includes("inedible")) {
    return "inedible-kitchen";
  }

  if (styleUpper === "GHIBLI_ANIME" || /\b(ghibli|zibly)\b/i.test(combinedText)) {
    return "ghibli-storytelling";
  }

  if (wildlifeDocumentaryModule.matchesIdea?.(combinedText, { visualStyle: project.visualStyle, genre: project.genre })) {
    return "wildlife-documentary";
  }

  if (
    styleUpper === "VINTAGE_FILM" ||
    genreLower.includes("historical") ||
    genreLower.includes("period")
  ) {
    return "historical-documentary";
  }

  return "general-cinema";
}

function mergeProfile(
  base: CreativeProfile,
  overrides: CreativeProfileOverrides | null,
): CreativeProfile {
  if (!overrides) return base;
  return CreativeProfileSchema.parse({
    ...base,
    ...overrides,
    characterIdentity: {
      ...base.characterIdentity,
      ...(overrides.characterIdentity || {}),
    },
    lighting: {
      ...base.lighting,
      ...(overrides.lighting || {}),
    },
    audio: {
      ...base.audio,
      ...(overrides.audio || {}),
    },
    durationPolicy: {
      ...base.durationPolicy,
      ...(overrides.durationPolicy || {}),
    },
    launchRequirements: {
      ...base.launchRequirements,
      ...(overrides.launchRequirements || {}),
    },
  });
}

/**
 * Resolves the effective CreativeProfile and WorkflowModule for a Series.
 */
export function resolveSeriesCreativeProfile(
  series: LegacySeriesInput,
  registry: WorkflowRegistry = defaultWorkflowRegistry,
): { module: WorkflowModule; profile: CreativeProfile } {
  const seriesOverrides = parseProfileOverrides(series.creativeProfileJson);
  const moduleId = series.workflowModule || seriesOverrides?.workflowModuleId || inferLegacySeriesWorkflowId(series);

  let mod = registry.get(moduleId);
  if (!mod && seriesOverrides) {
    mod = createCustomWorkflowModule({
      id: moduleId,
      displayName: series.title || moduleId,
      profile: mergeProfile(generalCinemaModule.defaultProfile, {
        ...seriesOverrides,
        workflowModuleId: moduleId,
        isCustomWorkflow: true,
      }),
    });
  }
  const activeModule = mod ?? registry.getOrFallback(moduleId);

  const legacyAudioMode = series.dialogueMode
    ? mapLegacyDialogueModeToAudioMode(series.dialogueMode, activeModule.id)
    : activeModule.defaultProfile.audio.mode;
  const baseWithLegacy: CreativeProfile = {
    ...activeModule.defaultProfile,
    genre: series.genre || activeModule.defaultProfile.genre,
    creativeConcept: series.description || activeModule.defaultProfile.creativeConcept,
    visualStyle: series.visualStyle || activeModule.defaultProfile.visualStyle,
    worldEnvironment: series.defaultStudioEnvironment || activeModule.defaultProfile.worldEnvironment,
    characterIdentity: {
      ...activeModule.defaultProfile.characterIdentity,
      wardrobeLock: series.defaultChefWardrobe || activeModule.defaultProfile.characterIdentity.wardrobeLock,
    },
    audio: series.dialogueMode
      ? buildAudioPolicyForMode(legacyAudioMode, activeModule.defaultProfile.audio)
      : activeModule.defaultProfile.audio,
    platformAspectRatio: series.aspectRatio || activeModule.defaultProfile.platformAspectRatio,
    durationPolicy: {
      ...activeModule.defaultProfile.durationPolicy,
      defaultEpisodeSeconds: series.targetRuntime ?? activeModule.defaultProfile.durationPolicy.defaultEpisodeSeconds,
    },
    legacyDialogueMode: series.dialogueMode || activeModule.defaultProfile.legacyDialogueMode,
  };

  return {
    module: activeModule,
    profile: mergeProfile(baseWithLegacy, seriesOverrides),
  };
}

/**
 * Resolves the effective CreativeProfile and WorkflowModule for a Project (inheriting Series defaults if linked).
 * Never mutates historical Project columns or existing prompts.
 */
export function resolveProjectCreativeProfile(
  project: LegacyProjectInput,
  series?: LegacySeriesInput | null,
  registry: WorkflowRegistry = defaultWorkflowRegistry,
): { module: WorkflowModule; profile: CreativeProfile } {
  const projectOverrides = parseProfileOverrides(project.creativeProfileJson);
  const seriesResolved = series ? resolveSeriesCreativeProfile(series, registry) : null;

  const moduleId =
    project.workflowModule ||
    projectOverrides?.workflowModuleId ||
    (series?.workflowModule ?? null) ||
    inferLegacyProjectWorkflowId(project, series);

  let mod = registry.get(moduleId);
  if (!mod && projectOverrides) {
    mod = createCustomWorkflowModule({
      id: moduleId,
      displayName: project.title || moduleId,
      profile: mergeProfile(generalCinemaModule.defaultProfile, {
        ...projectOverrides,
        workflowModuleId: moduleId,
        isCustomWorkflow: true,
      }),
    });
  }
  const activeModule = mod ?? registry.getOrFallback(moduleId);

  const baseProfile = seriesResolved && seriesResolved.module.id === activeModule.id
    ? seriesResolved.profile
    : activeModule.defaultProfile;

  const seriesOverrides = series ? parseProfileOverrides(series.creativeProfileJson) : null;
  const sameModuleAsSeries = Boolean(series && seriesResolved?.module.id === activeModule.id);

  // Strict Audio Priority:
  // 1. Explicit new CreativeProfile audio override (project, or inherited series override)
  // 2. Existing legacy project/series dialogueMode preference, where present
  // 3. Workflow module default
  const audioPolicy = projectOverrides?.audio?.mode
    ? buildAudioPolicyForMode(projectOverrides.audio.mode, baseProfile.audio)
    : project.dialogueMode
    ? buildAudioPolicyForMode(
        mapLegacyDialogueModeToAudioMode(project.dialogueMode, activeModule.id),
        baseProfile.audio,
      )
    : sameModuleAsSeries && seriesOverrides?.audio?.mode
    ? buildAudioPolicyForMode(seriesOverrides.audio.mode, baseProfile.audio)
    : sameModuleAsSeries && series?.dialogueMode
    ? buildAudioPolicyForMode(
        mapLegacyDialogueModeToAudioMode(series.dialogueMode, activeModule.id),
        baseProfile.audio,
      )
    : activeModule.defaultProfile.audio;

  const explicitLegacyDialogue =
    project.dialogueMode ?? (sameModuleAsSeries ? series?.dialogueMode : undefined);

  const baseWithProjectColumns: CreativeProfile = {
    ...baseProfile,
    workflowModuleId: activeModule.id,
    genre: project.genre || baseProfile.genre,
    creativeConcept: project.sourceIdea || project.description || baseProfile.creativeConcept,
    targetAudience: project.audience || baseProfile.targetAudience,
    visualStyle: project.visualStyle || baseProfile.visualStyle,
    worldEnvironment:
      project.studioEnvironment ||
      (sameModuleAsSeries ? series?.defaultStudioEnvironment : undefined) ||
      baseProfile.worldEnvironment,
    characterIdentity: {
      ...baseProfile.characterIdentity,
      wardrobeLock:
        project.chefWardrobeOverride ||
        (sameModuleAsSeries ? series?.defaultChefWardrobe : undefined) ||
        baseProfile.characterIdentity.wardrobeLock,
    },
    audio: audioPolicy,
    platformAspectRatio: project.aspectRatio || baseProfile.platformAspectRatio,
    durationPolicy: {
      ...baseProfile.durationPolicy,
      defaultEpisodeSeconds: project.targetRuntime ?? baseProfile.durationPolicy.defaultEpisodeSeconds,
    },
    legacyDialogueMode: explicitLegacyDialogue || baseProfile.legacyDialogueMode,
  };

  return {
    module: activeModule,
    profile: mergeProfile(baseWithProjectColumns, projectOverrides),
  };
}

/**
 * Recommends a workflow module ID from a raw idea string & optional style/genre hints.
 */
export function recommendWorkflowModuleForIdea(
  ideaText: string,
  metadata?: { visualStyle?: string | null; genre?: string | null },
  registry: WorkflowRegistry = defaultWorkflowRegistry,
): WorkflowModuleId {
  for (const mod of registry.list()) {
    if (mod.id !== "general-cinema" && mod.matchesIdea?.(ideaText, metadata)) {
      return mod.id;
    }
  }
  return "general-cinema";
}
