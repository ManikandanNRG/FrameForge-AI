import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound, badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { snapToOmniDuration } from "@/lib/shots/schemas";
import { compileCinematicPrompt } from "@/lib/story/prompt-compiler";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";

const patchSchema = z.object({
  targetDurationSeconds: z.number().optional(),
  actionDescription: z.string().optional(),
  cameraMovement: z.string().optional(),
  shotSize: z.string().optional(),
  lighting: z.string().optional(),
  dialogue: z.string().optional(),
  voiceover: z.string().optional(),
  audioPrompt: z.string().optional(),
  selectedStillId: z.string().min(1).optional(),
  selectedVideoId: z.string().min(1).optional(),
});

export const PATCH = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, shotId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      series: true,
      productionAssets: { where: { assetType: "CHARACTER" } },
    },
  });
  if (!project) throw notFound();
  if (project.ownerId !== ownerId) throw forbidden();

  const shot = await prisma.shot.findFirst({
    where: { id: shotId as string, projectId: projectId as string },
    include: { scene: true },
  });
  if (!shot) throw notFound("Shot not found");

  const body = await req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) throw badRequest("Invalid body");

  const dataToUpdate: any = {};
  if (parsed.data.targetDurationSeconds !== undefined) {
    dataToUpdate.targetDurationSeconds = snapToOmniDuration(parsed.data.targetDurationSeconds);
  }
  if (parsed.data.actionDescription !== undefined) {
    dataToUpdate.actionDescription = parsed.data.actionDescription;
  }
  if (parsed.data.cameraMovement !== undefined) {
    dataToUpdate.cameraMovement = parsed.data.cameraMovement;
  }
  if (parsed.data.shotSize !== undefined) {
    dataToUpdate.shotSize = parsed.data.shotSize;
  }
  if (parsed.data.lighting !== undefined) {
    dataToUpdate.lighting = parsed.data.lighting;
  }
  if (parsed.data.selectedStillId !== undefined) {
    const stillMedia = await prisma.shotMedia.findFirst({
      where: {
        id: parsed.data.selectedStillId,
        shotId: shot.id,
        kind: "STORYBOARD_STILL",
      },
    });
    if (!stillMedia) throw notFound("Selected still media not found on this shot");
    dataToUpdate.selectedStillId = stillMedia.id;
  }
  if (parsed.data.selectedVideoId !== undefined) {
    const videoMedia = await prisma.shotMedia.findFirst({
      where: {
        id: parsed.data.selectedVideoId,
        shotId: shot.id,
        kind: "VIDEO_CLIP",
      },
    });
    if (!videoMedia) throw notFound("Selected video clip not found on this shot");
    dataToUpdate.selectedVideoId = videoMedia.id;
    if (videoMedia.approvalStatus !== "APPROVED") {
      dataToUpdate.approvalStatus = "DRAFT";
    }
  }

  // Update audio (dialogue, voiceover, sound effects) stored in negativeConstraints
  if (
    parsed.data.dialogue !== undefined ||
    parsed.data.voiceover !== undefined ||
    parsed.data.audioPrompt !== undefined
  ) {
    let existingAudio: any = {};
    try {
      existingAudio = JSON.parse(shot.negativeConstraints || "{}");
    } catch {}

    const dialogue = parsed.data.dialogue !== undefined ? parsed.data.dialogue : existingAudio.dialogue;
    const voiceover = parsed.data.voiceover !== undefined ? parsed.data.voiceover : existingAudio.voiceover;
    const audioPrompt = parsed.data.audioPrompt !== undefined ? parsed.data.audioPrompt : existingAudio.audioPrompt;

    const mergedAudio = {
      ...existingAudio,
      dialogue: dialogue || "",
      // Audio exclusivity: if dialogue exists, voiceover is suppressed
      voiceover: (dialogue && dialogue.trim().length > 0) ? "" : (voiceover || ""),
      audioPrompt: audioPrompt || "",
    };

    dataToUpdate.negativeConstraints = JSON.stringify(mergedAudio);
  }

  // Recompile persisted image & video prompts whenever script/dialogue/action changes
  if (
    parsed.data.actionDescription !== undefined ||
    parsed.data.dialogue !== undefined ||
    parsed.data.voiceover !== undefined ||
    parsed.data.audioPrompt !== undefined ||
    parsed.data.cameraMovement !== undefined ||
    parsed.data.shotSize !== undefined ||
    parsed.data.lighting !== undefined ||
    parsed.data.targetDurationSeconds !== undefined
  ) {
    let audioMeta: any = {};
    try {
      audioMeta = JSON.parse(dataToUpdate.negativeConstraints || shot.negativeConstraints || "{}");
    } catch {}
    const resolvedWf = resolveProjectCreativeProfile(project, project.series);
    const channelName = project.series?.title || undefined;
    const channelRules = formatChannelPromptRules(resolvedWf.profile, channelName);
    const speakerHead = (audioMeta.dialogue || "").split(/[:\u201C"]/)[0] || "";
    const speakerMatches = project.productionAssets
      .map((a) => {
        const m = new RegExp(`\\b${a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").exec(speakerHead);
        return m ? { asset: a, index: m.index } : null;
      })
      .filter((x): x is { asset: typeof project.productionAssets[number]; index: number } => Boolean(x))
      .sort((a, b) => a.index - b.index);
    const combinedText = `${dataToUpdate.actionDescription ?? shot.actionDescription} ${audioMeta.dialogue || ""}`;
    const matchedChar =
      speakerMatches[0]?.asset ||
      project.productionAssets.find((a) =>
        new RegExp(`\\b${a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(combinedText),
      ) ||
      project.productionAssets[0];
    let wardrobeLock = "";
    try {
      const attrs = JSON.parse(matchedChar?.attributes || "{}");
      wardrobeLock = attrs.wardrobeLock || attrs.wardrobe || "";
    } catch {}

    const recompiled = compileCinematicPrompt({
      actionDescription: dataToUpdate.actionDescription ?? shot.actionDescription,
      shotSize: dataToUpdate.shotSize ?? shot.shotSize,
      cameraMovement: dataToUpdate.cameraMovement ?? shot.cameraMovement,
      lighting: dataToUpdate.lighting ?? shot.lighting,
      dialogue: audioMeta.dialogue || undefined,
      voiceover: audioMeta.voiceover || undefined,
      audioPrompt: audioMeta.audioPrompt || undefined,
      characterName: matchedChar?.name,
      characterDescription: matchedChar?.description,
      wardrobeLock: wardrobeLock || undefined,
      locationDescription: project.studioEnvironment || shot.scene?.location || undefined,
      aspectRatio: project.aspectRatio,
      storyLanguage: project.storyLanguage,
      targetDurationSeconds: dataToUpdate.targetDurationSeconds ?? shot.targetDurationSeconds,
      visualStyle: resolvedWf.profile.visualStyle,
      sourceIdea: project.sourceIdea,
      genre: resolvedWf.profile.genre,
      tone: project.tone,
      channelName,
      channelRules,
    });
    dataToUpdate.imagePrompt = recompiled.fluxStillPrompt;
    dataToUpdate.videoPrompt = recompiled.googleFlowPrompt;
  }

  const updated = await prisma.shot.update({
    where: { id: shotId as string },
    data: dataToUpdate,
  });

  return { shot: updated };
});

