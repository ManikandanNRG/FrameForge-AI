import { prisma } from "@/lib/db/client";
import { logger } from "@/lib/logger";
import type { TextGenerationProvider } from "@/lib/providers/types";
import { ShotPlanSchema, snapToOmniDuration } from "./schemas";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";
import { getTransformationArtifactState } from "@/lib/workflows/inedible/transformation-service";
import {
  CLIP_PLAN_TRACE_ARTIFACT_TYPE,
  compileTransformationClipsToProductionPlan,
  inferShotAssetReferences,
  snapToWorkflowDuration,
} from "@/lib/production/clip-compiler";

export async function generateShotPlan(
  provider: TextGenerationProvider,
  modelId: string,
  projectId: string,
  screenplayText: string,
): Promise<void> {
  logger.info({ projectId }, "shot planning starting with workflow continuity");

  const [project, assets] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      include: { series: true },
    }),
    prisma.productionAsset.findMany({
      where: { projectId },
      include: { mediaAssets: { orderBy: { createdAt: "desc" } } },
    }),
  ]);
  if (!project) throw new Error("Project not found");

  const resolvedProfile = resolveProjectCreativeProfile(project, project.series);
  const { profile, module } = resolvedProfile;
  const directives = module.getPromptDirectives(profile);
  const isInedible = module.id === "inedible-kitchen";

  // Phase 3 Stage 2: When an Inedible Kitchen project has an approved TransformationDesign
  // with GenerationClipPlan units, compile them directly into grouped Shots & ShotAssetReferences.
  if (isInedible) {
    const tState = await getTransformationArtifactState(projectId);
    if (
      tState.isLatestVersionApproved &&
      tState.design &&
      tState.latestVersion &&
      tState.design.scenePlan.length > 0
    ) {
      const compiled = compileTransformationClipsToProductionPlan({
        design: tState.design,
        sourceTransformationVersionId: tState.latestVersion.id,
        resolvedProfile,
        assets,
        project,
      });

      await prisma.scene.deleteMany({ where: { projectId } });

      for (const sc of compiled.scenes) {
        const scene = await prisma.scene.create({
          data: {
            projectId,
            sceneNumber: sc.sceneNumber,
            heading: sc.heading,
            location: sc.location,
            timeOfDay: sc.timeOfDay,
            actionSummary: sc.actionSummary,
            estimatedDurationSeconds: sc.estimatedDurationSeconds,
            approvalStatus: "DRAFT",
          },
        });

        for (const sh of sc.shots) {
          const shot = await prisma.shot.create({
            data: {
              sceneId: scene.id,
              projectId,
              shotNumber: sh.shotNumber,
              actionDescription: sh.actionDescription,
              shotSize: sh.shotSize,
              cameraAngle: sh.cameraAngle,
              cameraMovement: sh.cameraMovement,
              lighting: sh.lighting,
              mood: sh.mood,
              imagePrompt: sh.imagePrompt,
              videoPrompt: sh.videoPrompt,
              negativeConstraints: sh.negativeConstraintsJson,
              targetDurationSeconds: sh.targetDurationSeconds,
              aspectRatio: sh.aspectRatio,
              approvalStatus: "DRAFT",
            },
          });

          if (sh.assetReferences.length > 0) {
            await prisma.shotAssetReference.createMany({
              data: sh.assetReferences.map((ref) => ({
                shotId: shot.id,
                assetId: ref.assetId,
                role: ref.role,
              })),
            });
          }
        }
      }

      // Persist non-destructive GenerationClipPlan trace linkage without schema changes
      const traceArtifact = await prisma.storyArtifact.upsert({
        where: {
          projectId_artifactType: { projectId, artifactType: CLIP_PLAN_TRACE_ARTIFACT_TYPE },
        },
        create: {
          projectId,
          artifactType: CLIP_PLAN_TRACE_ARTIFACT_TYPE,
          approvalStatus: "APPROVED",
        },
        update: { approvalStatus: "APPROVED" },
      });
      const existingTraceCount = await prisma.artifactVersion.count({
        where: { artifactId: traceArtifact.id },
      });
      const traceVer = await prisma.artifactVersion.create({
        data: {
          artifactId: traceArtifact.id,
          versionNumber: existingTraceCount + 1,
          contentText: `Compiled ${compiled.traces.length} clip plans from TransformationDesign v${tState.latestVersion.versionNumber}`,
          contentJson: JSON.stringify(compiled.traces),
          source: "AI",
        },
      });
      await prisma.storyArtifact.update({
        where: { id: traceArtifact.id },
        data: { currentVersionId: traceVer.id },
      });

      await prisma.project.update({
        where: { id: projectId },
        data: { currentStage: "STORYBOARD" },
      });

      logger.info(
        { projectId, clipCount: compiled.traces.length },
        "shot planning compiled directly from approved GenerationClipPlan",
      );
      return;
    }
  }

  const characters = assets.filter((a) => a.assetType === "CHARACTER");
  const locations = assets.filter((a) => a.assetType === "LOCATION");
  const props = assets.filter((a) => a.assetType === "PROP");

  const characterGuide = characters.length > 0
    ? characters.map((c) => {
        const attr = JSON.parse(c.attributes || "{}");
        return `[CHARACTER ANCHOR - "${c.name}"]: ${c.description}. Wardrobe: ${attr.wardrobe || "Standard"}. Age: ${attr.age || "N/A"}. Demeanor: ${attr.personality || "Grounded"}.`;
      }).join("\n\n")
    : "Extract characters directly from screenplay with unwavering physical traits.";

  const locationGuide = locations.length > 0
    ? locations.map((l) => {
        const attr = JSON.parse(l.attributes || "{}");
        return `[LOCATION ANCHOR - "${l.name}"]: ${l.description}. Lighting: ${attr.lighting || profile.lighting.subjectExposure}.`;
      }).join("\n")
    : `Locations derived from screenplay (${profile.worldEnvironment}).`;

  const propsGuide = props.length > 0
    ? props.map((p) => `[PROP - "${p.name}"]: ${p.description}`).join("\n")
    : "";

  const orientationDesc = project.aspectRatio === "PORTRAIT_9_16"
    ? "9:16 Vertical / Portrait (1080x1920) mobile fullscreen framing"
    : project.aspectRatio === "SQUARE_1_1"
    ? "1:1 Square (1080x1080) framing"
    : "16:9 Landscape (1920x1080) cinematic widescreen framing";

  const isRealCulinary = !isInedible && directives.allowCulinaryAsmrRules;
  const isVintage =
    module.id === "historical-documentary" ||
    profile.visualStyle === "VINTAGE_FILM" ||
    /\b(1900|vintage|old years|historical|period)\b/i.test(`${project.sourceIdea || ""} ${project.genre || ""}`);

  const dynamicShotStyleDirective =
    isInedible || isRealCulinary
      ? `ultra-high-definition macro culinary cinema, 50mm/85mm probe macro lens optics, ${profile.lighting.subjectExposure}, zero dark corners`
      : isVintage
      ? `authentic archival historical 35mm film aesthetic, ${profile.lighting.subjectExposure}, period-accurate garments, no modern clothing`
      : `${profile.visualStyle.toLowerCase().replace(/_/g, " ")}, ${profile.cinematography}, ${profile.lighting.subjectExposure}`;

  const charNamesList = characters.map((c) => `[@${c.name}]`).join(", ") || "[@CharacterName]";
  const totalTargetSeconds = project.targetRuntime || profile.durationPolicy.defaultEpisodeSeconds || 60;
  const allowedDurs = profile.durationPolicy.allowedShotDurations?.join(", ") || `${profile.durationPolicy.minShotSeconds}-${profile.durationPolicy.maxShotSeconds}`;
  const avgClipSec = profile.durationPolicy.defaultShotSeconds || 8;
  const targetShotCount = Math.max(3, Math.round(totalTargetSeconds / avgClipSec));

  const audioDirectiveNote =
    profile.audio.mode === "PURE_ASMR_FOLEY"
      ? "AUDIO POLICY (PURE_ASMR_FOLEY): 'dialogue' and 'voiceover' MUST be empty strings (\"\"). Populate 'audioPrompt' with detailed close-mic acoustic Foley."
      : profile.audio.mode === "VOICEOVER"
      ? `AUDIO POLICY (VOICEOVER): Narration guides visuals in "${project.storyLanguage}". Keep 'dialogue' empty unless brief reaction speech is essential.`
      : `AUDIO POLICY (${profile.audio.mode}): Maintain strict audio mutual exclusivity per shot (if character speaks dialogue in "${project.storyLanguage}", keep 'voiceover' empty; use voiceover only in non-dialogue beats).`;

  const channelRuleText = formatChannelPromptRules(profile, project.series?.title);

  const workflowDirectivesBlock = `
WORKFLOW MODULE DIRECTIVES (${module.displayName}${project.series?.title ? ` · Channel: ${project.series.title}` : ""}):
${directives.shotPlanningDirectives.map((d) => `- ${d}`).join("\n")}
${channelRuleText ? `- ${channelRuleText}` : ""}
- Permitted clip durations for this workflow: ${allowedDurs} seconds (prefer grouping related physical actions so each clip covers a coherent beat without tiny fragmented cuts).
- ${audioDirectiveNote}
${directives.negativeGuards.length > 0 ? `- Avoid: ${directives.negativeGuards.join(", ")}` : ""}`;

  const result = await provider.generateStructured({
    modelId,
    systemPrompt: `You are an elite film director, master cinematographer, and AI prompt engineer creating a Shot List for a ${profile.visualStyle.replace(/_/g, " ")} project (${module.displayName}).
Film Title: "${project.title}"
Source Idea & Context: "${project.sourceIdea}"
Target Film Total Runtime: ${totalTargetSeconds} seconds (~${targetShotCount} coherent clips).
Target Story Language for Voice-over and Dialogue: "${project.storyLanguage}".
Film Framing & Orientation: ${orientationDesc}.
${workflowDirectivesBlock}

MASTER CHARACTER ANCHORS:
${characterGuide}

MASTER LOCATIONS:
${locationGuide}
${propsGuide}`,
    userPrompt: `Break this screenplay into scenes and coherent production clips matching the workflow's pacing (${allowedDurs}s per clip). Group compatible actions at the same station/setting rather than creating choppy 1-second fragments, while preserving the storytelling arc of the screenplay.

Screenplay:
${screenplayText.slice(0, 7000)}

For EACH shot provide:
1. shotNumber, 2. actionDescription, 3. shotSize, 4. cameraMovement, 5. lighting, 6. characterTag, 7. characterConsistencyAnchor,
8. videoPrompt ("... ${dynamicShotStyleDirective}, ${orientationDesc}."),
9. imagePrompt ("... ${dynamicShotStyleDirective}, ${orientationDesc}."),
10. voiceover, 11. dialogue, 12. audioPrompt, 13. targetDurationSeconds.

Return JSON matching ShotPlanSchema.`,
    schema: ShotPlanSchema,
  });

  await prisma.scene.deleteMany({ where: { projectId } });

  for (const s of result.data.scenes) {
    const scene = await prisma.scene.create({
      data: {
        projectId,
        sceneNumber: s.sceneNumber,
        heading: s.heading,
        location: s.location,
        timeOfDay: s.timeOfDay,
        actionSummary: s.actionSummary,
        estimatedDurationSeconds: s.estimatedDurationSeconds,
        approvalStatus: "DRAFT",
      },
    });

    for (const sh of s.shots) {
      const duration = profile.durationPolicy.allowedShotDurations?.length
        ? snapToWorkflowDuration(sh.targetDurationSeconds, profile.durationPolicy)
        : snapToOmniDuration(sh.targetDurationSeconds);
      const isPureAsmr = profile.audio.mode === "PURE_ASMR_FOLEY";
      const cleanDialogue = isPureAsmr ? "" : (sh.dialogue?.trim() || "");
      const hasDialogue = cleanDialogue.length > 0;
      const cleanVoiceover = isPureAsmr || hasDialogue ? "" : (sh.voiceover?.trim() || "");

      let actionDesc = sh.actionDescription?.trim() || "";
      if (!actionDesc && sh.videoPrompt) {
        const match = sh.videoPrompt.match(/^([^.]+?\.)/);
        actionDesc = match ? match[1] : sh.videoPrompt.slice(0, 120);
      }

      const audioData = JSON.stringify({
        voiceover: cleanVoiceover,
        dialogue: cleanDialogue,
        audioPrompt: sh.audioPrompt ?? sh.soundEffects ?? "",
        characterAnchor: sh.characterConsistencyAnchor ?? "",
        characterTag: sh.characterTag ?? "",
      });

      const createdShot = await prisma.shot.create({
        data: {
          sceneId: scene.id,
          projectId,
          shotNumber: sh.shotNumber,
          actionDescription: actionDesc,
          shotSize: sh.shotSize,
          cameraAngle: sh.cameraAngle,
          cameraMovement: sh.cameraMovement,
          lighting: sh.lighting || profile.lighting.subjectExposure,
          mood: sh.mood,
          imagePrompt: sh.imagePrompt,
          videoPrompt: sh.videoPrompt,
          negativeConstraints: audioData,
          targetDurationSeconds: duration,
          aspectRatio:
            project.aspectRatio === "PORTRAIT_9_16"
              ? "9:16"
              : project.aspectRatio === "SQUARE_1_1"
              ? "1:1"
              : "16:9",
          approvalStatus: "DRAFT",
        },
      });

      const refs = inferShotAssetReferences({
        assets,
        actionDescription: actionDesc,
        imagePrompt: sh.imagePrompt,
        videoPrompt: sh.videoPrompt,
        sceneLocation: s.location,
        extraText: sh.characterTag,
      });
      if (refs.length > 0) {
        await prisma.shotAssetReference.createMany({
          data: refs.map((ref) => ({
            shotId: createdShot.id,
            assetId: ref.assetId,
            role: ref.role,
          })),
        });
      }
    }
  }

  await prisma.project.update({
    where: { id: projectId },
    data: { currentStage: "STORYBOARD" },
  });

  logger.info({ projectId, workflowModule: module.id }, "shot planning complete");
}
