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
      "Drawing / hand-inked 2D sketch animation & AI kids group dancing videos choreographed to upbeat Tamil songs.",
    workflowModule: "general-cinema",
    visualStyle: "CARTOON_2D",
    genre: "Kids Music & Tamil Song Dance Sketch",
    tone: "Joyful, Playful, Rhythmic & Wholesome",
    dialogueMode: "HYBRID",
    aspectRatio: "LANDSCAPE_16_9",
    targetRuntime: 60,
    storyLanguage: "Tamil",
    defaultStudioEnvironment:
      "Vibrant hand-drawn 2D sketch & pastel watercolor Tamil village courtyard musical stage, sunlit open sky, playful chalk and ink contours",
    badgeColor: "rose",
    creativeProfileOverrides: {
      workflowModuleId: "general-cinema",
      genre: "Kids Music & Tamil Song Dance Sketch",
      creativeConcept:
        "Hand-drawn 2D sketch & bright storybook animation featuring cheerful children dancing in synchronized groups to upbeat Tamil songs.",
      targetAudience: "Kids, Families & Tamil Music Viewers",
      visualStyle: "CARTOON_2D",
      storytellingApproach:
        "Structure scenes around rhythmic Tamil song beats: energetic kids troupe group dance formations, joyful hand-drawn sketch/illustration visual transitions, clapping & synchronized footwork, wholesome expressive choreography, and upbeat chorus climax.",
      cinematography:
        "Wide full-body group dance framing keeping all 4-6 dancing kids completely visible head-to-toe with clean hand-drawn 2D sketch ink outlines, bright pastel watercolor washes, and energetic rhythmic tracking glides.",
      characterIdentity: {
        requiresHumanCharacter: true,
        continuityNotes: [
          "Keep a consistent cheerful kids dance troupe (4-6 children in colorful festive Tamil traditional/playful outfits) with joyful smiling animated expressions and synchronized full-body dance poses.",
          "Preserve expressive hand-drawn 2D sketch ink-line contours and bright watercolor fills across every frame; pure family-safe musical illustration throughout.",
        ],
      },
      launchRequirements: {
        requiresSafetyDisclaimer: false,
        thumbnailConceptFocus: "Joyful kids group dance formation in vibrant 2D Tamil song sketch art",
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
