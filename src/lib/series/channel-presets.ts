import type { CreativeProfile, CreativeProfileOverrides } from "@/lib/workflows/types";

export interface ChannelRulePreset {
  slug: string;
  title: string;
  description: string;
  workflowModule: string;
  visualStyle: string;
  genre: string;
  tone: string;
  dialogueMode: "DIALOGUE" | "VOICEOVER" | "NO_DIALOGUE" | "PURE_ASMR_FOLEY" | "HYBRID";
  aspectRatio: "PORTRAIT_9_16" | "LANDSCAPE_16_9" | "SQUARE_1_1";
  targetRuntime: number;
  storyLanguage: string;
  defaultStudioEnvironment: string;
  defaultChefWardrobe?: string;
  creativeProfileOverrides: CreativeProfileOverrides;
  badgeColor: string;
}

export const DEFAULT_CHANNEL_PRESETS: ChannelRulePreset[] = [
  {
    slug: "inedible-tech-asmr",
    title: "theinediblekitchen",
    description:
      "Cooking ASMR episodes transforming real-world non-food objects into surreal gourmet feasts with macro Foley.",
    workflowModule: "inedible-kitchen",
    visualStyle: "CULINARY_MACRO_ASMR",
    genre: "Culinary & Cooking ASMR",
    tone: "Satisfying, Crisp & Hypnotic",
    dialogueMode: "PURE_ASMR_FOLEY",
    aspectRatio: "PORTRAIT_9_16",
    targetRuntime: 60,
    storyLanguage: "English",
    defaultStudioEnvironment:
      "Ultra-Clean 8K Commercial Culinary Studio (Sleek Mirror-Gloss Jet-Black Obsidian Countertop & Pristine White Marble, Clear Acrylic Display Trays, Crisp Multi-Point 5600K Softbox Studio Lighting)",
    defaultChefWardrobe:
      "polished brass dual-lens goggles resting on crown, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, black textured grip gloves",
    badgeColor: "amber",
    creativeProfileOverrides: {
      workflowModuleId: "inedible-kitchen",
      genre: "Culinary & Cooking ASMR",
      visualStyle: "CULINARY_MACRO_ASMR",
      storytellingApproach:
        "Minimum 8 fast-paced scenes: showroom-clean bulk disassembly -> tactile multi-stage preparation -> unusual bulk cooking vessel spectacle -> macro cross-section reveal with zero spoken dialogue.",
      cinematography:
        "85mm probe macro + 90-degree flat lay overhead tracking, 4X speed-ramped timelapse velocity, bright 5600K commercial softbox studio lighting.",
      characterIdentity: {
        requiresHumanCharacter: true,
        leadCharacterName: "The Shadow Alchemist",
        wardrobeLock:
          "polished brass dual-lens goggles resting on crown, sleek matte-black tactical half-mask with vertical gold cheekline slit vents, dark rolled-sleeve shirt, tailored brown leather chef apron with brass buckles, black textured grip gloves",
        continuityNotes: [
          "Tag [@TheShadowAlchemist] (The Shadow Alchemist) in every close-up hands and portrait shot.",
          "Keep showroom-mint unblemished props and commercial obsidian/marble studio table throughout.",
        ],
      },
    },
  },
  {
    slug: "tvkadviser",
    title: "TVKadviser",
    description:
      "AI realistic concept films proposing public grievances, safety solutions, and civic appeals directly to government authorities.",
    workflowModule: "general-cinema",
    visualStyle: "PHOTOREALISTIC_CINEMATIC",
    genre: "Civic & Public Grievance Cinema",
    tone: "Authoritative, Realistic & Socially Impactful",
    dialogueMode: "DIALOGUE",
    aspectRatio: "PORTRAIT_9_16",
    targetRuntime: 60,
    storyLanguage: "Tamil",
    defaultStudioEnvironment:
      "Photorealistic Tamil Nadu public streets, residential wards, civic offices, and district administration settings",
    badgeColor: "blue",
    creativeProfileOverrides: {
      workflowModuleId: "general-cinema",
      genre: "Civic & Public Grievance Cinema",
      creativeConcept:
        "Grounded public-interest concept films illustrating real Tamil Nadu civic issues and proposing constructive solutions to government authorities.",
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      storytellingApproach:
        "Open with authentic Tamil Nadu street-level stakes, establish clear human/public-safety problem without sensationalism, show practical solution/intervention, and conclude with a respectful formal appeal to government authorities + AI conceptual disclaimer.",
      cinematography:
        "35mm photorealistic cinematic film framing, motivated natural street/night illumination, clear active-speaker eye-line gaze toward recipient, zero handheld jitter.",
      characterIdentity: {
        requiresHumanCharacter: true,
        continuityNotes: [
          "One speaker at a time with explicit recipient and natural gaze direction.",
          "Maintain consistent realistic Tamil Nadu everyday attire or official uniforms across every scene.",
          "Maintain grounded civic Tamil film realism with zero fictional studio tropes.",
        ],
      },
      launchRequirements: {
        requiresSafetyDisclaimer: true,
        defaultDisclaimerText:
          "AI-generated conceptual public-interest film by TVKadviser. Not an official government project.",
        thumbnailConceptFocus: "Real civic problem contrast paired with Tamil proposal headline",
      },
    },
  },
  {
    slug: "cinemascenescetch",
    title: "cinemascenescetch",
    description:
      "9:16 Tamil cinema nostalgia multi-panel pencil & colored-pencil sketch Shorts revealed via progressive pen-plotter & artist-stroke animation.",
    workflowModule: "general-cinema",
    visualStyle: "WATERCOLOR",
    genre: "Tamil Cinema Multi-Panel Sketch & Plotter Art",
    tone: "Nostalgic, Artistic, Detailed & Emotionally Evocative",
    dialogueMode: "NO_DIALOGUE",
    aspectRatio: "PORTRAIT_9_16",
    targetRuntime: 54,
    storyLanguage: "Tamil",
    defaultStudioEnvironment:
      "Clean archival ivory textured sketchpad paper under bright even 5600K overhead illumination, crisp fine-liner & graphite pencil outlines blooming into warm colored-pencil and soft watercolor cinema artwork",
    badgeColor: "rose",
    creativeProfileOverrides: {
      workflowModuleId: "general-cinema",
      genre: "Tamil Cinema Multi-Panel Sketch & Plotter Art",
      creativeConcept:
        "Vertical 9:16 hand-drawn Tamil cinema tribute combining iconic movie scenes, nostalgic film songs, and satisfying progressive sketch-to-color drawing reveals.",
      targetAudience: "Tamil Cinema Fans, Sketch Art Lovers & YouTube Shorts Viewers",
      visualStyle: "WATERCOLOR",
      storytellingApproach:
        "Build around iconic Tamil cinema emotions and memorable 3-panel visual storytelling: Stage 1 Blank Sketchpad -> Crisp Pencil/Ink Outlines -> Stage 2 Graphite Shading -> Stage 3 Colored-Pencil & Watercolor Cinema Reveal ready for YouTube Shorts licensed Tamil audio.",
      cinematography:
        "9:16 vertical stacked 3-panel cinema collage or detailed portrait illustration on clean cream archival paper, expressive faithful actor likenesses, delicate cross-hatching, and warm nostalgic hand-drawn color grading.",
      characterIdentity: {
        requiresHumanCharacter: true,
        continuityNotes: [
          "Preserve faithful, recognizable Tamil cinema actor expressions, classic film wardrobe, and hand-drawn pencil/colored-pencil texture across all three stacked panels.",
          "Zero cartoonish distortion or generic AI faces; maintain genuine archival sketchpad paper tooth and fine graphite line quality throughout.",
        ],
      },
      launchRequirements: {
        requiresSafetyDisclaimer: false,
        thumbnailConceptFocus:
          "Vertical 3-panel Tamil cinema hand-drawn colored-pencil sketch collage with half-drawn outline contrast",
      },
    },
  },
];

export function formatChannelPromptRules(
  profile: CreativeProfile,
  channelTitle?: string | null,
): string | undefined {
  if (!profile) return undefined;
  if (profile.workflowModuleId === "inedible-kitchen") {
    return undefined; // Inedible Kitchen already uses full dedicated culinary/Alchemist rules
  }

  const parts: string[] = [];
  if (channelTitle) {
    parts.push(`Channel "${channelTitle}"`);
  }
  if (profile.creativeConcept) {
    parts.push(profile.creativeConcept);
  }
  if (profile.storytellingApproach) {
    parts.push(`Story/Scene Rule: ${profile.storytellingApproach}`);
  }
  if (profile.cinematography) {
    parts.push(`Visual & Camera Rule: ${profile.cinematography}`);
  }
  if (profile.characterIdentity?.continuityNotes?.length) {
    parts.push(`Continuity Rule: ${profile.characterIdentity.continuityNotes.join(" ")}`);
  }
  return parts.length > 0 ? parts.join(" | ") : undefined;
}
