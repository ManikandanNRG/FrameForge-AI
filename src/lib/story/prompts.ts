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
   - Adapt the prep tools, cooking/tempering vessels, and serving platter cleanly to the object and dish (e.g., copper tempering kettle & marble slab for patisserie/chocolate desserts; cast-iron tawa/kadai/steamer for street-food dishes). Never use "None" or empty vessels.
   - Pacing structure protects the core Inedible Kitchen identity: 0.0s kinetic slam + first latch crack -> multi-tool disassembly & component sorting -> tactile culinary-inspired prep (chopping, slicing, dicing, crushing, grinding, milling, shaving, whisking) -> progressive culinary vessel spectacle (melting, tempering, searing, boiling, steaming, caramelizing, glazing) -> unified assembly -> dramatic macro reveal (cross-section slice/pull/drizzle) with intact origin proof piece & chef thumbs-up.
   - Focus on tactile sensory cues: shattering fasteners, blade strikes, crunching mortar blows, bubbling reductions, glossy ganache drips, and rising steam.
   - STRICTLY zero spoken dialogue, zero voice-over, and zero background music; populate 'audioScript' with rich binaural ASMR Foley descriptions.
5. STRICT STAGE-AWARE CONTINUITY & WORKSTATION DISCIPLINE:
   - Each shot portrays clear continuous craft motion at its active station (Disassembly Bench -> Prep Board/Machinery -> Active Cooking/Tempering Vessel -> Plating Plinth -> Hero Reveal).
   - Do NOT jump straight from an intact object to a plated dish via magical "transmutation" without showing physical dismantling and progressive culinary transformation steps.
   - During disassembly/prep/cooking, focus macro framing on the extracted parts and active cookware; save the serving platter and finished centerpiece for assembly & final reveal.
6. INEDIBLE OBJECT / HARDWARE COOKING RULES:
   - Honor the exact hero object requested by the creator (whether vintage hardware like a mechanical typewriter, musical instrument, consumer electronics, stone, soap, or gadget) and keep component traceability explicit across every scene.
   - Derive actions from the actual object physics and intended imaginary dish — never turn non-edible props into unrelated fresh grocery salads or random fruits unless explicitly approved as an external garnish.
   - Strictly ZERO eating, zero biting, zero tasting, and zero putting in mouth; conceptual artwork and binaural ASMR entertainment only.
   - Strictly NO on-screen text, NO subtitles, NO captions, and NO watermark text inside scene action descriptions.`
    : isCulinaryVisuals
    ? `
4. REAL-FOOD CULINARY CONTINUITY:
   - Depict authentic edible ingredients, sanitary prep surfaces, natural cooking physics, and continuous kitchen lighting.
   - Follow this project's configured audio policy (${dialogueNote(brief.dialogueMode)}).
   - Never introduce inedible hardware, gadgets, or surreal non-food substitutions.`
    : directives
    ? `\n4. WORKFLOW & CHANNEL CREATIVE DIRECTIVES (${workflowModule?.displayName ?? workflowModuleId}):\n${directives.storySystemDirectives
        .map((d) => `   - ${d}`)
        .join("\n")}${profile?.creativeConcept ? `\n   - Channel Concept: ${profile.creativeConcept}` : ""}\n   - Storytelling Approach: ${profile?.storytellingApproach ?? "Cohesive dramatic arc"}\n   - World & Setting Baseline: ${profile?.worldEnvironment || "Story-driven location"}\n   - Cinematography: ${profile?.cinematography ?? "Cinematic visual coverage"}${profile?.characterIdentity?.continuityNotes?.length ? `\n   - Character Continuity Rules: ${profile.characterIdentity.continuityNotes.join(" ")}` : ""}\n   - Strictly avoid cross-genre clutter: ${directives.negativeGuards.join(", ")}.`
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
