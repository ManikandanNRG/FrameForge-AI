import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound, badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { emptyTimeline, secondsToFrames, TimelineItemSchema } from "@/lib/edit/timeline";
import type { TimelineItem } from "@/lib/edit/timeline";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { getExportPreflightStatus } from "@/lib/edit/preflight";
import { nanoid } from "nanoid";

/**
 * POST /api/projects/[projectId]/sequences/build-from-shots
 * Assembles an EditSequence timeline from all shots that have a VIDEO_CLIP,
 * plus workflow-aware AUDIO tracks aligned to the resolved AudioMode.
 */
export const POST = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const resolvedProfile = resolveProjectCreativeProfile(project, project.series);
  const audioMode = resolvedProfile.profile.audio.mode;

  // Get all shots with their VIDEO_CLIP and AUDIO_TRACK media versions
  const scenes = await prisma.scene.findMany({
    where: { projectId: projectId as string },
    include: {
      shots: {
        include: {
          mediaVersions: {
            where: { kind: { in: ["VIDEO_CLIP", "AUDIO_TRACK"] } },
            orderBy: { versionNumber: "desc" },
          },
        },
        orderBy: { shotNumber: "asc" },
      },
    },
    orderBy: { sceneNumber: "asc" },
  });

  // Flatten shots that have a video clip, preserving scene context
  const clipsInOrder = scenes
    .flatMap((sc) => sc.shots.map((sh) => ({ scene: sc, shot: sh })))
    .filter(({ shot }) => shot.mediaVersions.some((m) => m.kind === "VIDEO_CLIP"))
    .map(({ scene, shot }) => {
      const videoVersions = shot.mediaVersions.filter((m) => m.kind === "VIDEO_CLIP");
      const audioVersions = shot.mediaVersions.filter((m) => m.kind === "AUDIO_TRACK");
      const clip = shot.selectedVideoId
        ? (videoVersions.find((m) => m.id === shot.selectedVideoId) ?? videoVersions[0]!)
        : videoVersions[0]!;
      const audioClip = audioVersions[0] ?? null;
      return { scene, shot, clip, audioClip };
    });

  if (clipsInOrder.length === 0) {
    throw badRequest("No video clips found. Import or generate video clips for your shots first.");
  }

  const fps = 24;
  let width = 1920;
  let height = 1080;
  if (project.aspectRatio === "PORTRAIT_9_16") {
    width = 1080;
    height = 1920;
  } else if (project.aspectRatio === "SQUARE_1_1") {
    width = 1080;
    height = 1080;
  }

  const timeline = emptyTimeline(fps, width, height);

  let cursorFrames = 0;
  const videoItems: TimelineItem[] = [];
  const audioItems: TimelineItem[] = [];
  const allowNarrationTrack = audioMode === "VOICEOVER" || audioMode === "HYBRID";
  const videoTrackVolume =
    audioMode === "VOICEOVER" ? 0.35 : audioMode === "HYBRID" ? 0.75 : 1.0;

  for (const { scene, shot, clip, audioClip } of clipsInOrder) {
    const durationSecs = clip.durationSeconds ?? shot.targetDurationSeconds ?? 5;
    const durationFrames = secondsToFrames(durationSecs, fps);

    videoItems.push(TimelineItemSchema.parse({
      id: nanoid(),
      mediaId: clip.id,
      storagePath: clip.storagePath,
      timelineStartFrames: cursorFrames,
      sourceInFrames: 0,
      sourceOutFrames: durationFrames,
      sourceDurationFrames: durationFrames,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: videoTrackVolume,
      mediaKind: "video",
      label: `Scene ${scene.sceneNumber} · Shot ${shot.shotNumber}`,
    }));

    if (allowNarrationTrack && audioClip) {
      const audioDurSecs = audioClip.durationSeconds ?? durationSecs;
      const audioFrames = Math.min(durationFrames, secondsToFrames(audioDurSecs, fps));
      audioItems.push(TimelineItemSchema.parse({
        id: nanoid(),
        mediaId: audioClip.id,
        storagePath: audioClip.storagePath,
        timelineStartFrames: cursorFrames,
        sourceInFrames: 0,
        sourceOutFrames: audioFrames,
        sourceDurationFrames: audioFrames,
        layer: 0,
        transitionIn: null,
        transitionOut: null,
        transitionDurationFrames: 0,
        volume: 1,
        mediaKind: "audio",
        label:
          audioMode === "HYBRID"
            ? `S${scene.sceneNumber}.${shot.shotNumber} Hybrid VO/Dialogue`
            : `S${scene.sceneNumber}.${shot.shotNumber} Narration VO`,
      }));
    }

    cursorFrames += durationFrames;
  }

  // Populate VIDEO track and workflow-aware AUDIO track
  const trackIdx = timeline.tracks.findIndex((t) => t.type === "VIDEO");
  if (trackIdx >= 0) timeline.tracks[trackIdx]!.items = videoItems;
  const audioTrackIdx = timeline.tracks.findIndex((t) => t.type === "AUDIO");
  if (audioTrackIdx >= 0) {
    timeline.tracks[audioTrackIdx]!.items = audioItems;
  }

  // Upsert the edit sequence
  const existing = await prisma.editSequence.findFirst({
    where: { projectId: projectId as string },
    orderBy: { createdAt: "desc" },
  });

  let seq;
  if (existing) {
    seq = await prisma.editSequence.update({
      where: { id: existing.id },
      data: { timelineJson: JSON.stringify(timeline), frameRate: fps, width, height },
    });
  } else {
    seq = await prisma.editSequence.create({
      data: {
        projectId: projectId as string,
        name: "Main sequence",
        frameRate: fps,
        width,
        height,
        timelineJson: JSON.stringify(timeline),
      },
    });
  }

  await prisma.project.update({
    where: { id: projectId as string },
    data: { currentStage: "EDITING" },
  });

  return {
    sequenceId: seq.id,
    clipsAdded: videoItems.length,
    audioClipsAdded: audioItems.length,
    audioMode,
    totalDurationSeconds: cursorFrames / fps,
    exportCapabilities: getExportPreflightStatus(),
  };
});
