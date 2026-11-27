import { z } from "zod";

/**
 * Independent audio modes supported across FrameForge AI workflows.
 * Phase 1 defines this policy in CreativeProfile and WorkflowModule definitions;
 * existing Project.dialogueMode values remain untouched for backward compatibility.
 */
export const AUDIO_MODES = [
  "PURE_ASMR_FOLEY",
  "VOICEOVER",
  "CHARACTER_DIALOGUE",
  "HYBRID",
] as const;

export type AudioMode = (typeof AUDIO_MODES)[number];
export const AudioModeSchema = z.enum(AUDIO_MODES);

export const BUILTIN_WORKFLOW_IDS = [
  "inedible-kitchen",
  "ghibli-storytelling",
  "historical-documentary",
  "wildlife-documentary",
  "general-cinema",
] as const;

export type BuiltinWorkflowId = (typeof BUILTIN_WORKFLOW_IDS)[number];
export type WorkflowModuleId = BuiltinWorkflowId | (string & {});

export const AudioPolicySchema = z.object({
  mode: AudioModeSchema,
  allowedModes: z.array(AudioModeSchema).min(1),
  allowNarration: z.boolean(),
  allowDialogue: z.boolean(),
  allowFoley: z.boolean(),
  allowAmbience: z.boolean(),
  allowMusic: z.boolean(),
  notes: z.string().optional(),
});

export type AudioPolicy = z.infer<typeof AudioPolicySchema>;

export const DurationPolicySchema = z.object({
  minShotSeconds: z.number().min(1).max(60).default(3),
  maxShotSeconds: z.number().min(1).max(120).default(15),
  defaultShotSeconds: z.number().min(1).max(60).default(8),
  allowedShotDurations: z.array(z.number().positive()).optional(),
  defaultEpisodeSeconds: z.number().int().min(10).max(7200).default(60),
});

export type DurationPolicy = z.infer<typeof DurationPolicySchema>;

export const LightingProfileSchema = z.object({
  environmentMood: z.string(),
  backgroundExposure: z.string(),
  subjectExposure: z.string(),
  keyLight: z.string(),
  fillLight: z.string().optional(),
  rimLight: z.string().optional(),
  colorTemperature: z.string().optional(),
});

export type LightingProfile = z.infer<typeof LightingProfileSchema>;

export const CharacterIdentitySchema = z.object({
  requiresHumanCharacter: z.boolean().default(true),
  leadCharacterName: z.string().optional(),
  wardrobeLock: z.string().optional(),
  continuityNotes: z.array(z.string()).default([]),
});

export type CharacterIdentity = z.infer<typeof CharacterIdentitySchema>;

export const LaunchRequirementsSchema = z.object({
  requiresSafetyDisclaimer: z.boolean().default(false),
  defaultDisclaimerText: z.string().optional(),
  thumbnailConceptFocus: z.string().default("Story hook and visual contrast"),
});

export const CreativeProfileSchema = z.object({
  workflowModuleId: z.string().min(1),
  genre: z.string().min(1),
  creativeConcept: z.string().default(""),
  targetAudience: z.string().default("General YouTube & Social Audience"),
  visualStyle: z.string().min(1),
  characterIdentity: CharacterIdentitySchema.default({
    requiresHumanCharacter: true,
    continuityNotes: [],
  }),
  worldEnvironment: z.string().default(""),
  storytellingApproach: z.string().default("Cinematic narrative"),
  cinematography: z.string().default("Standard multi-angle coverage"),
  lighting: LightingProfileSchema,
  audio: AudioPolicySchema,
  platformAspectRatio: z.string().default("LANDSCAPE_16_9"),
  preferredTools: z.array(z.string()).default(["FLUX.1", "Google Flow", "Kling"]),
  durationPolicy: DurationPolicySchema.default({
    minShotSeconds: 3,
    maxShotSeconds: 15,
    defaultShotSeconds: 8,
    defaultEpisodeSeconds: 60,
  }),
  qcRuleSet: z.string().default("general"),
  launchRequirements: LaunchRequirementsSchema.default({
    requiresSafetyDisclaimer: false,
    thumbnailConceptFocus: "Story hook and visual contrast",
  }),
  legacyDialogueMode: z.string().optional(),
  isCustomWorkflow: z.boolean().default(false),
});

export type CreativeProfile = z.infer<typeof CreativeProfileSchema>;

/** Partial overrides stored in Project.creativeProfileJson / Series.creativeProfileJson. */
export const CreativeProfileOverridesSchema = CreativeProfileSchema.partial().extend({
  audio: AudioPolicySchema.partial().optional(),
  lighting: LightingProfileSchema.partial().optional(),
  characterIdentity: CharacterIdentitySchema.partial().optional(),
  durationPolicy: DurationPolicySchema.partial().optional(),
  launchRequirements: LaunchRequirementsSchema.partial().optional(),
});

export type CreativeProfileOverrides = z.infer<typeof CreativeProfileOverridesSchema>;

export interface WorkflowPromptDirectives {
  storySystemDirectives: string[];
  bibleDirectives: string[];
  shotPlanningDirectives: string[];
  negativeGuards: string[];
  allowCulinaryAsmrRules: boolean;
  allowInedibleObjectRules: boolean;
}

export interface WorkflowModule {
  readonly id: WorkflowModuleId;
  readonly displayName: string;
  readonly description: string;
  readonly isDeclarativeStub: boolean;
  readonly defaultProfile: CreativeProfile;
  /** Returns workflow-scoped creative directives without leaking into unrelated workflows. */
  getPromptDirectives(profile: CreativeProfile): WorkflowPromptDirectives;
  /** Optional idea analysis hints for recommending this workflow module. */
  matchesIdea?: (ideaText: string, metadata?: { visualStyle?: string | null; genre?: string | null }) => boolean;
}

export interface WorkflowSummary {
  id: string;
  displayName: string;
  description: string;
  isDeclarativeStub: boolean;
  defaultVisualStyle: string;
  defaultGenre: string;
  defaultAudioMode: AudioMode;
  allowedAudioModes: AudioMode[];
  defaultAspectRatio: string;
}

export interface LegacyProjectInput {
  id?: string;
  title?: string | null;
  description?: string | null;
  sourceIdea?: string | null;
  genre?: string | null;
  tone?: string | null;
  visualStyle?: string | null;
  dialogueMode?: string | null;
  aspectRatio?: string | null;
  targetRuntime?: number | null;
  audience?: string | null;
  studioEnvironment?: string | null;
  chefWardrobeOverride?: string | null;
  workflowModule?: string | null;
  creativeProfileJson?: string | null;
}

export interface LegacySeriesInput {
  id?: string;
  slug?: string | null;
  title?: string | null;
  description?: string | null;
  genre?: string | null;
  tone?: string | null;
  visualStyle?: string | null;
  dialogueMode?: string | null;
  aspectRatio?: string | null;
  targetRuntime?: number | null;
  defaultStudioEnvironment?: string | null;
  defaultChefWardrobe?: string | null;
  workflowModule?: string | null;
  creativeProfileJson?: string | null;
}
