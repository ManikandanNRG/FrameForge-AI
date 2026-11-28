import { getWorkflowModule } from "@/lib/workflows/registry";
import { isInedibleKitchenIdea } from "@/lib/workflows/modules/inedible-kitchen";
import type { CreativeProfile, WorkflowModuleId } from "@/lib/workflows/types";

/**
 * Prompt templates for story generation (spec §7.9, §7.8).
 * Visual style and WorkflowModule directives are included so creative intent
 * flows cleanly from brief to story, bible, and shots without cross-workflow leaks.
 */

export interface ProjectBrief {
  title: string;
  sourceIdea: string;
  genre?: string;
  tone?: string;
  visualStyle: string;
  dialogueMode: string;
  targetRuntimeMinutes: number;
  targetRuntimeSeconds?: number;
  audience?: string;
  storyLanguage: string;
  workflowModuleId?: WorkflowModuleId;
  creativeProfile?: CreativeProfile;
  transformationSummary?: string;
  fictionalSafetyStatement?: string;
}

function styleNote(style: string): string {
  const map: Record<string, string> = {
    PHOTOREALISTIC_CINEMATIC: "photorealistic cinematic style",
    CULINARY_MACRO_ASMR: "culinary macro ASMR & hyper-realistic cooking style",
    GHIBLI_ANIME: "Studio Ghibli hand-painted anime style",
    ANIME: "anime style",
    CARTOON_2D: "2D cartoon style",
    ANIMATION_3D: "3D animated film style",
    DOCUMENTARY: "documentary realism style",
    STOP_MOTION: "stop-motion animation style",
    VINTAGE_FILM: "vintage film / retro style",
    COMIC_BOOK: "comic-book / graphic novel style",
    WATERCOLOR: "watercolor illustration style",
    FANTASY_CONCEPT_ART: "fantasy concept art style",
    CUSTOM: "custom visual style",
  };
  return map[style] ?? style.toLowerCase().replace(/_/g, " ");
}

function dialogueNote(mode: string): string {
  const upper = mode.toUpperCase();
  if (upper === "PURE_ASMR_FOLEY" || upper === "NO_DIALOGUE") {
    return "Pure binaural ASMR / Foley & ambient sound design — strictly NO spoken dialogue and NO voiceover narration.";
  }
  if (upper === "VOICEOVER") {
    return "Narrator voice-over only alongside natural Foley/ambience/music; keep on-screen character spoken dialogue empty.";
  }
  if (upper === "HYBRID") {
    return "Hybrid audio mode — combine spoken character dialogue AND narrator voice-over naturally alongside Foley, ambience, and music.";
  }
  return "Character dialogue mode — characters speak naturally on screen with ambient sound and score; avoid unnecessary narrator voice-over unless bridging scenes.";
}

export function resolveBriefWorkflowIsolation(brief: ProjectBrief): {
  workflowModuleId: WorkflowModuleId;
  isInedibleWorkflow: boolean;
  isCulinaryVisuals: boolean;
} {
  if (brief.workflowModuleId) {
    const isInedibleWorkflow = brief.workflowModuleId === "inedible-kitchen";
    return {
      workflowModuleId: brief.workflowModuleId,
      isInedibleWorkflow,
      isCulinaryVisuals:
        isInedibleWorkflow || brief.visualStyle === "CULINARY_MACRO_ASMR",
    };
  }
  const combined = `${brief.title} ${brief.sourceIdea}`;
  const isInedibleWorkflow =
    isInedibleKitchenIdea(combined) ||
    Boolean(brief.transformationSummary);
  return {
    workflowModuleId: isInedibleWorkflow ? "inedible-kitchen" : "general-cinema",
    isInedibleWorkflow,
    isCulinaryVisuals:
      isInedibleWorkflow || brief.visualStyle === "CULINARY_MACRO_ASMR",
  };
}

export function systemPrompt(brief: ProjectBrief): string {
  const { workflowModuleId, isInedibleWorkflow, isCulinaryVisuals } =
    resolveBriefWorkflowIsolation(brief);

  const workflowModule = getWorkflowModule(workflowModuleId);
  const profile = brief.creativeProfile ?? workflowModule?.defaultProfile;
  const directives =
    workflowModule && profile
      ? workflowModule.getPromptDirectives(profile)
      : undefined;

  const culinaryRules = isInedibleWorkflow
    ? `
4. CULINARY ASMR & WORKSTATION CONTINUITY:
   - The cooking workstation (countertop, wooden cutting board, cast-iron skillet, background kitchen lighting) MUST remain 100% consistent throughout all scenes.
   - Pacing structure follows the satisfying culinary preparation arc: mise en place & ingredient reveal -> rhythmic knife slicing/chopping -> searing skillet contact & sizzle -> sauce reduction & simmering -> artful plating.
   - Focus on tactile sensory cues: rising steam, oil glistening on fresh herbs, bubbling sauces, and knife edge precision.
   - STRICTLY zero spoken dialogue, zero voice-over, and zero background music; populate 'audioScript' with rich binaural ASMR Foley descriptions.
5. STRICT SINGLE-ACTION ATOMIC WORKSTATION LOCK (CRITICAL FOR 100% HALLUCINATION-FREE VIDEO):
   - Every single shot must portray EXACTLY ONE atomic action at ONE physical station.
   - Cutting board / prep shots (slicing, trimming, seasoning on board) MUST be 100% confined to the cutting board. Strictly DO NOT mention or describe stoves, frying pans, sizzling oil, or dropping herbs into a pan in a cutting board shot.
   - Stove / skillet shots (searing, frying, basting) MUST be 100% confined to the stove. Strictly DO NOT mention cutting boards or chopping.
   - Plating / serving shots MUST be 100% confined to the serving dish.
   - NEVER combine multiple stations in one shot. AI video generators (Veo, Kling, Runway, Wan 2.1) generate only 4-8 seconds: combining two stations guarantees hallucination and bizarre teleportation jumps.
6. INEDIBLE OBJECT / HARDWARE COOKING RULES (MANDATORY FOR ALL TECH/OBJECT ASMR EPISODES):
   - MODERN RELATABLE OBJECT SELECTION: Always select modern, familiar objects that today's audiences immediately recognize from their everyday life (e.g., sleek matte-black gaming mechanical keyboard with RGB/color accent keys; modern wireless earbuds in charging case; modern glass-backed smartphone). NEVER default to obscure vintage 1980s office relics unless explicitly requested.
   - 4-ACT VIRAL HOOK NARRATIVE STRUCTURE:
     * Scene 1 (0:00 - 0:05): THE 4-BEAT VIRAL RETENTION HOOK. Must be an explosive, high-energy teaser showing: Beat 1 Slam object on board -> Beat 2 Pop/extract key components toward camera -> Beat 3 Heavy cleaver chop through board -> Beat 4 Sizzle & fireburst in pan, ending on the chef's confident rogue smirk. NEVER open with a slow walk or passive observation!
     * Scene 2 (0:05 - 0:15): COLD SALVAGE / ORIGIN. The journey begins: unplugging cable, harvesting the object, placing it on the bench. STRICTLY NO STOVES, PANS, OR COOKING ACTIVE IN SCENE 2!
     * Middle Scenes: RHYTHMIC TACTILE DISASSEMBLY & PREP. Macro close-ups of specialized tools (wire pullers, screwdrivers, cleavers), clean mechanical slicing, and golden flux marinades.
     * Climax Scenes: HIGH-HEAT WOK TOSS, CONSISTENCY LIFT & 3-STAR MICHELIN WHITE PLATE ARTWORK. The dish MUST be 80% composed of recognizable authentic components (keycaps, switches, copper spirals, PCB wafers) glistening under translucent culinary glaze. STRICTLY PROHIBIT wheat noodles, pasta, real grocery food, pork bacon, fresh tomatoes, diced onions, cheese slices, or real fast food! Every culinary element MUST have an explicit inedible hardware counterpart (e.g. copper ribbon cable noodles, Kapton amber polyimide bacon strips, miniature SMD resistor seasonings, golden rosin flux sauce, yellow silicone thermal pads).
      * Penultimate Scene (The Scene Before Finale, e.g. Scene 11 of 12): END OF COOKING & SAUCE CONSISTENCY (PAN LIFT). Inside the wok/pan, showing the rich, thick, bubbling reduction glaze stretching in slow-mo as the spatula lifts the cooked components. Thick bubbling foley and sticky glaze stretch ASMR sound.
      * Final Scene (Ending / Grand Climax): 3-STAR MICHELIN WHITE PLATE ARTWORK PRESENTATION. High-contrast fine-dining plating on a pristine bright white ceramic plate under warm spotlight (bold sauce swoosh, geometric centerpiece, coiled copper ribbons, delicate micro-garnishes). Strictly ZERO EATING, ZERO BITING, ZERO TASTING, and ZERO PUTTING IN MOUTH! Inedible object cooking is conceptual art and ASMR entertainment. STRICTLY NO on-screen text, NO title cards, and NO disclaimer watermarks in the action descriptions (legal disclaimers and titles are handled exclusively in post-production export).
   - MACRO FRAMING MANDATE: All actions involving small components (keycaps, switches, screws, microchips) MUST be framed as MACRO CLOSE-UPS so video diffusion models clearly render sharp rectangular keys and embossed legends without blurring into generic cubes, plastic blocks, or tofu dice.
   - BAYASHI 2X VIRAL RAPID ASMR FORMULA (CRITICAL FOR SHORT-FORM <= 30S / 60M+ VIEWS STANDARD):
     * TOTAL DURATION: 18s–20s total, split into exactly 4 to 5 high-density scenes (3.5s–4s each).
     * 2X TEMPO & MICRO-ACTION DENSITY: Every single scene must pack 3 to 4 rapid sequential micro-actions in continuous 2X fast-forward tempo (e.g. [0-1s] slam object, [1-2s] knife butterfly slice, [2-3s] batter dip & flip, [3-4s] panko coat & firm press).
     * STRICT CHRONOLOGICAL LINEARITY: Sequence must strictly proceed in chronological physical order: 1. Disassembly/Fracture -> 2. Batter & Resistor Coating -> 3. Deep-Fry & Sizzle -> 4. Seared Assembly Pocket & Slice -> 5. Hero Crunch Pull & Confident Chef Thumbs-Up. NEVER show the finished sliced dish before the preparation or folding steps!
     * 90% SCREEN INGREDIENT FILL: Camera framing must fill 90% of screen real estate with ingredients, cookware, cutting board, and hands in extreme macro close-up or top-down flat lay. Zero distant establishing walking shots.
     * ZERO ON-SCREEN TEXT IN PROMPTS: Strictly NO on-screen text, NO subtitles, NO captions, and NO watermark text inside scene action descriptions to prevent AI video models from burning text artifacts into video pixels.
     * CREDIT SAVER EFFICIENCY: 4 to 5 scenes max, drastically reducing Google Flow / video generation credits by >60%.
     * PURE BINAURAL ASMR: Dialogue and voiceover must be strictly empty strings (""). Pure Foley acoustics: sharp knife chops, plastic snaps, oil sizzle crackles, crunch pulls.
     * VIRAL CLIMAX: Final scene must showcase the hero cross-section crunch pull & confident chef nod / thumbs-up to camera. No on-screen text overlays.`
    : isCulinaryVisuals
    ? `
4. REAL-FOOD CULINARY CONTINUITY:
   - Depict authentic edible ingredients, sanitary prep surfaces, natural cooking physics, and continuous kitchen lighting.
   - Follow this project's configured audio policy (${dialogueNote(brief.dialogueMode)}).
   - Never introduce inedible hardware, gadgets, or surreal non-food substitutions.`
    : directives
    ? `\n4. WORKFLOW CREATIVE DIRECTIVES (${workflowModule?.displayName ?? workflowModuleId}):\n${directives.storySystemDirectives
        .map((d) => `   - ${d}`)
        .join("\n")}\n   - Storytelling Approach: ${profile?.storytellingApproach ?? "Cohesive dramatic arc"}\n   - Cinematography: ${profile?.cinematography ?? "Cinematic visual coverage"}\n   - Strictly avoid cross-genre clutter: ${directives.negativeGuards.join(", ")}.`
    : "";

  const audioInstruction =
    brief.dialogueMode === "PURE_ASMR_FOLEY" || brief.dialogueMode === "NO_DIALOGUE"
      ? `1. AUDIO POLICY (${brief.dialogueMode}): Spoken dialogue and voiceover MUST remain empty strings (""). Focus audioScript on crisp Foley and ambient textures.`
      : brief.dialogueMode === "VOICEOVER"
      ? `1. AUDIO POLICY (VOICEOVER): Write narrator voiceover in "${brief.storyLanguage}"; keep spoken character dialogue empty ("").`
      : brief.dialogueMode === "HYBRID"
      ? `1. AUDIO POLICY (HYBRID): Combine spoken character dialogue AND narrator voiceover naturally in "${brief.storyLanguage}", paired with rich ambience, Foley, and score.`
      : `1. AUDIO POLICY (${brief.dialogueMode}): Write authentic spoken dialogue in "${brief.storyLanguage}" (e.g., Tamil script for Tamil, Hindi for Hindi, natural English for English). Keep voiceover optional or empty during spoken dialogue.`;

  const transformationLock = brief.transformationSummary
    ? `\n\n7. APPROVED TRANSFORMATION DESIGN & FICTIONAL SAFETY POLICY (MANDATORY):\n${brief.transformationSummary}\nSAFETY MANDATE: ${
        brief.fictionalSafetyStatement ||
        "CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT INGEST OR ATTEMPT AT HOME."
      }\nNever generate real-world cooking/heating/consumption instructions for non-edible objects, and strictly forbid depicting anyone eating, biting, or tasting non-edible ingredients.`
    : "";

  return `You are a world-class screenwriter and narrative director specialising in ${styleNote(brief.visualStyle)} cinema.
Film Idea: "${brief.sourceIdea}"
Genre: ${brief.genre ?? "unspecified"} | Tone: ${brief.tone ?? "unspecified"}
Target runtime: ${brief.targetRuntimeSeconds ? `${brief.targetRuntimeSeconds} seconds (~${Math.round(brief.targetRuntimeSeconds / 6)} shots)` : `~${brief.targetRuntimeMinutes} minutes`} | Audience: ${brief.audience ?? "general"}
Target Story Language: "${brief.storyLanguage}" | Dialogue policy: ${dialogueNote(brief.dialogueMode)}
Visual style: ${styleNote(brief.visualStyle)} — keep all visual elements consistent with this aesthetic.

CRITICAL MULTI-LINGUAL & SCRIPT RULES:
${audioInstruction}
2. VISUAL ACTION LINES & CAMERA CONTEXT: Keep visual descriptions in clear, vivid cinematic English so downstream AI video generators (Google Flow / Veo, Kling, Sora) understand the visuals, character actions, and camera movements with 100% precision.
3. Return valid JSON only. No prose outside JSON.${culinaryRules}${transformationLock}`;
}

export function loglinePrompt(): string {
  return `Write a compelling logline (1–2 sentences) and a premise (2–3 sentences) for this film.
Return JSON: { "logline": "...", "premise": "..." }`;
}

export function synopsisPrompt(logline: string): string {
  return `Based on this logline and premise:\n${logline}\n\nWrite a 3–5 paragraph synopsis covering the full story arc.
Return JSON: { "synopsis": "..." }`;
}

export function outlinePrompt(synopsis: string): string {
  return `Based on this synopsis:\n${synopsis}\n\nCreate a 3-act story outline with sequences.
Return JSON: { "acts": [{ "actNumber": 1, "title": "...", "summary": "...", "sequences": ["..."] }], "estimatedRuntimeMinutes": N }`;
}

export function characterArcsPrompt(outline: string): string {
  return `Based on this outline:\n${outline}\n\nList the main characters with their roles and arcs.
Return JSON: { "characters": [{ "name": "...", "role": "protagonist|antagonist|supporting", "arc": "..." }] }`;
}

export function screenplayPrompt(brief: ProjectBrief, outline: string, characterArcs: string): string {
  const spAudioRule =
    brief.dialogueMode === "HYBRID"
      ? `3. HYBRID AUDIO BEATS:\n   - Blend spoken character dialogue and narrator voiceover naturally so both elevate emotion and story clarity.`
      : `3. MUTUAL EXCLUSIVITY OF AUDIO BEATS:\n   - ${dialogueNote(brief.dialogueMode)}`;

  return `Based on this outline:\n${outline}\n\nCharacters:\n${characterArcs}\n\n
Write a complete professional scene-by-scene screenplay for a ~${brief.targetRuntimeMinutes}-minute ${styleNote(brief.visualStyle)} film with full audio, voice-over, and speech scripts.
Target Language for Dialogue and Voice-Over: "${brief.storyLanguage}".

CRITICAL SCREENPLAY LOGIC & DRAMATIC CAUSALITY STANDARDS:
1. AIRTIGHT CAUSE-AND-EFFECT:
   - Every character action, emotion, and reaction MUST be motivated by a clear physical or sensory catalyst.
   - If a character drops an object in shock or asks "Why are you screaming?", the screenplay MUST clearly establish what they saw or heard (e.g., hearing frantic cries echoing in advance, seeing a breathless child trembling and pointing in terror).
   - Characters must NEVER react without motivation or appear disconnected from what just happened in the preceding scene.
2. DIALOGUE LOGIC & CONTINUITY:
   - Spoken dialogue in "${brief.storyLanguage}" must organically match the immediate physical stakes and carry forward narrative momentum.
   - When a character delivers urgent news, subsequent characters must acknowledge it and react realistically (e.g., "What the boy said is true! The wild elephant has broken in!").
${spAudioRule}

Every scene must have:
- heading: INT./EXT. LOCATION - TIME
- action: visual action lines describing character movements, setting, and cinematic atmosphere (in English)
- voiceover: compelling voice-over (V.O.) narration script that guides the audience and conveys emotional depth (IN "${brief.storyLanguage}")
- dialogue: spoken character dialogue and speech lines (IN "${brief.storyLanguage}", formatted as 'CHARACTER: "Spoken line here"')
- audioScript: detailed audio design, ambient soundscape (e.g. rustling breeze, birds, flowing water, tools, distant bells), Foley sound effects, and musical score tone
- estimatedDurationSeconds: duration in seconds (15-60s)

Return JSON matching this shape exactly:
{
  "title": "Film Title",
  "scenes": [{
    "sceneNumber": 1,
    "heading": "EXT. VILLAGE FIELDS - DAWN",
    "location": "Village Fields",
    "timeOfDay": "DAWN",
    "action": "Visual description...",
    "voiceover": "Narrator (V.O.) script in ${brief.storyLanguage}...",
    "dialogue": "Character spoken lines in ${brief.storyLanguage}...",
    "audioScript": "Sound design, Foley, ambient audio, and score...",
    "estimatedDurationSeconds": 30
  }],
  "totalEstimatedDurationSeconds": N
}`;
}
