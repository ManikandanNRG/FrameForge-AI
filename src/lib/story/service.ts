import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { logger } from "@/lib/logger";
import type { TextGenerationProvider } from "@/lib/providers/types";
import {
  LoglineSchema, SynopsisSchema, OutlineSchema,
  CharacterArcSchema, ScreenplaySchema, CoercedTextSchema,
} from "./schemas";
import {
  systemPrompt, loglinePrompt, synopsisPrompt,
  outlinePrompt, characterArcsPrompt, screenplayPrompt,
  resolveBriefWorkflowIsolation,
  type ProjectBrief,
} from "./prompts";

async function saveArtifactVersion(
  projectId: string,
  artifactType: string,
  contentText: string,
  meta: { providerId?: string; modelId?: string; jobId?: string },
): Promise<string> {
  const artifact = await prisma.storyArtifact.upsert({
    where: { projectId_artifactType: { projectId, artifactType } },
    create: { projectId, artifactType, approvalStatus: "DRAFT" },
    update: { approvalStatus: "DRAFT", updatedAt: new Date() },
  });
  const count = await prisma.artifactVersion.count({ where: { artifactId: artifact.id } });
  const version = await prisma.artifactVersion.create({
    data: {
      artifactId:      artifact.id,
      versionNumber:   count + 1,
      contentText,
      source:          "AI",
      providerId:      meta.providerId ?? null,
      modelId:         meta.modelId ?? null,
      generationJobId: meta.jobId ?? null,
    },
  });
  await prisma.storyArtifact.update({
    where: { id: artifact.id },
    data:  { currentVersionId: version.id },
  });
  return version.id;
}

export async function generateStory(
  provider: TextGenerationProvider,
  modelId: string,
  projectId: string,
  brief: ProjectBrief,
  jobId: string,
): Promise<void> {
  const sys  = systemPrompt(brief);
  const meta = { providerId: provider.id, modelId, jobId };
  logger.info({ projectId, model: modelId }, "story generation starting");

  const runtimeSeconds = brief.targetRuntimeSeconds ?? brief.targetRuntimeMinutes * 60;
  if (runtimeSeconds <= 90) {
    await generateStoryCombined(provider, modelId, projectId, brief, sys, meta);
  } else {
    await generateStoryFull(provider, modelId, projectId, brief, sys, meta);
  }

  await prisma.project.update({
    where: { id: projectId },
    data:  { currentStage: "STORY", status: "ACTIVE" },
  });
  logger.info({ projectId }, "story generation complete");
}

/** Single-call generation for short films (≤3 min) — one API call, much faster. */
async function generateStoryCombined(
  provider: TextGenerationProvider,
  modelId: string,
  projectId: string,
  brief: ProjectBrief,
  sys: string,
  meta: { providerId?: string; modelId?: string; jobId?: string },
): Promise<void> {
  const CombinedSchema = z.object({
    logline:    CoercedTextSchema,
    premise:    CoercedTextSchema,
    synopsis:   CoercedTextSchema,
    outline:    CoercedTextSchema,
    characters: CoercedTextSchema,
    screenplay: ScreenplaySchema,
  });

  const isolation = resolveBriefWorkflowIsolation(brief);
  const audioMode = (brief.creativeProfile?.audio.mode ?? brief.dialogueMode ?? "DIALOGUE").toUpperCase();
  const isPureAsmr = audioMode === "PURE_ASMR_FOLEY" || audioMode === "NO_DIALOGUE";
  const isVoiceoverOnly = audioMode === "VOICEOVER";
  const isHybrid = audioMode === "HYBRID";

  const isViralAsmr = isolation.isInedibleWorkflow;

  const targetSec = brief.targetRuntimeSeconds ?? 40;
  const targetAsmrScenes = targetSec >= 55 ? 8 : targetSec >= 35 ? 6 : 5;
  const targetPerSceneSec = Math.max(4, Math.round(targetSec / targetAsmrScenes));

  const lengthDesc = brief.targetRuntimeSeconds
    ? isViralAsmr
      ? `${brief.targetRuntimeSeconds} seconds (Viral Rapid 2X ASMR: ${targetAsmrScenes} high-density scenes of ${targetPerSceneSec}s each, 60M+ views standard)`
      : `${brief.targetRuntimeSeconds} seconds (approximately ${Math.max(3, Math.round(brief.targetRuntimeSeconds / 8))} scenes matched to pacing)`
    : `${brief.targetRuntimeMinutes}-minute`;

  const durationSpec = isViralAsmr
    ? `1. Target Durations & Kinetic Density: ${targetAsmrScenes} high-density scenes (~${targetPerSceneSec}s each, ${targetSec}s total). Each scene must contain 3 to 4 rapid sequential micro-actions in 2X fast-forward tempo (Beat 1 -> Beat 2 -> Beat 3 -> Beat 4). Framing must fill 90% of screen on ingredients and tools/vessels. Dialogue and voiceover must be empty strings. End the final scene with a hero cross-section slice pull & confident chef thumbs-up to camera beside loose raw component proof.`
    : brief.creativeProfile
    ? `1. Target Durations: Each scene must respect pacing between ${brief.creativeProfile.durationPolicy.minShotSeconds}s and ${brief.creativeProfile.durationPolicy.maxShotSeconds}s (default ${brief.creativeProfile.durationPolicy.defaultShotSeconds}s).`
    : "1. Target Durations: All scenes must be either 8 or 10 seconds duration (Omni Flash / Veo 2 / Kling timing standards).";

  const audioRulesSpec = isPureAsmr
    ? `2. Sound & Foley Focus: Keep spoken dialogue and voiceover narration strictly empty strings (""); populate audioScript with detailed Foley and ambience.\n3. No on-screen speech or narrator voiceover.`
    : isVoiceoverOnly
    ? `2. Narration MUST be written in "${brief.storyLanguage}" in the voiceover field.\n3. Keep character dialogue empty (""); use narrator voiceover plus atmospheric Foley and music.`
    : isHybrid
    ? `2. Dialogue AND narrator voiceover MUST be written in "${brief.storyLanguage}".\n3. Hybrid mode: combine spoken character dialogue AND narrator voiceover naturally alongside Foley, ambience, and score.`
    : `2. All character dialogue MUST be written in "${brief.storyLanguage}" (e.g. Tamil script for Tamil, Hindi for Hindi).\n3. If a character is speaking dialogue in a scene, narrator voiceover MUST be empty or omitted. Only include voiceover when characters are silent.`;

  const r = await provider.generateStructured({
    modelId,
    systemPrompt: sys,
    userPrompt: `Write a complete short film package for a ${lengthDesc} film.
Target Story Language: "${brief.storyLanguage}".
CRITICAL SPECIFICATIONS:
${durationSpec}
${audioRulesSpec}
4. Visual action lines must be in cinematic English with continuous narrative causality and locked wardrobe.

Return JSON with exactly these keys:
- logline: one punchy sentence
- premise: two sentences expanding the logline
- synopsis: two paragraphs covering the full story arc
- outline: brief act structure (acts 1/2/3)
- characters: main characters with highly specific visual appearance descriptions (age, facial traits, skin, exact wardrobe) for visual consistency
- screenplay: an object with {
    title: "${brief.title}",
    totalEstimatedDurationSeconds: number,
    scenes: [
      {
        sceneNumber: 1,
        heading: "EXT. STORY WORLD - DAY",
        location: "Main Story World",
        timeOfDay: "DAY",
        action: "Detailed visual action line in English...",
        dialogue: "[@Character] speaks: \\"...\\" (in ${brief.storyLanguage})",
        voiceover: "... (in ${brief.storyLanguage}, or empty if character speaks)",
        audioScript: "Sound design and foley...",
        estimatedDurationSeconds: 8
      }
    ]
  }

Film idea: "${brief.sourceIdea}"`,
    schema: CombinedSchema,
  });

  await saveArtifactVersion(projectId, "LOGLINE",        r.data.logline,    meta);
  await saveArtifactVersion(projectId, "PREMISE",        r.data.premise,    meta);
  await saveArtifactVersion(projectId, "SYNOPSIS",       r.data.synopsis,   meta);
  await saveArtifactVersion(projectId, "OUTLINE",        r.data.outline,    meta);
  await saveArtifactVersion(projectId, "CHARACTER_ARCS", r.data.characters, meta);
  await saveArtifactVersion(projectId, "SCREENPLAY",     JSON.stringify(r.data.screenplay, null, 2), meta);
}

/** Full sequential pipeline for longer films (>3 min) — 5 calls, more detailed. */
async function generateStoryFull(
  provider: TextGenerationProvider,
  modelId: string,
  projectId: string,
  brief: ProjectBrief,
  sys: string,
  meta: { providerId?: string; modelId?: string; jobId?: string },
): Promise<void> {
  const lr = await provider.generateStructured({ modelId, systemPrompt: sys, userPrompt: loglinePrompt(), schema: LoglineSchema });
  await saveArtifactVersion(projectId, "LOGLINE", lr.data.logline, meta);
  await saveArtifactVersion(projectId, "PREMISE", lr.data.premise, meta);
  const loglineText = `Logline: ${lr.data.logline}\nPremise: ${lr.data.premise}`;

  const sr = await provider.generateStructured({ modelId, systemPrompt: sys, userPrompt: synopsisPrompt(loglineText), schema: SynopsisSchema });
  await saveArtifactVersion(projectId, "SYNOPSIS", sr.data.synopsis, meta);

  const or_ = await provider.generateStructured({ modelId, systemPrompt: sys, userPrompt: outlinePrompt(sr.data.synopsis), schema: OutlineSchema });
  const outlineText = JSON.stringify(or_.data);
  await saveArtifactVersion(projectId, "OUTLINE", outlineText, meta);

  const cr = await provider.generateStructured({ modelId, systemPrompt: sys, userPrompt: characterArcsPrompt(outlineText), schema: CharacterArcSchema });
  const charText = JSON.stringify(cr.data);
  await saveArtifactVersion(projectId, "CHARACTER_ARCS", charText, meta);

  const sp = await provider.generateStructured({ modelId, systemPrompt: sys, userPrompt: screenplayPrompt(brief, outlineText, charText), schema: ScreenplaySchema });
  await saveArtifactVersion(projectId, "SCREENPLAY", JSON.stringify(sp.data), meta);
}
