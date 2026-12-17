import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { isWithinRoot } from "@/lib/media/paths";
import { probeMedia } from "@/lib/edit/ffmpeg";
import { getExportPreflightStatus } from "@/lib/edit/preflight";
import {
  emptyTimeline,
  secondsToFrames,
  TimelineSchema,
  type Timeline,
  type TimelineItem,
} from "@/lib/edit/timeline";

interface ChannelMediaClip {
  id: string;
  title: string;
  channelLabel: string;
  projectId: string;
  storagePath: string;
  mediaKind: "video" | "audio" | "image";
  durationSeconds: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

const AUDIO_EXTS = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg"]);
const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function classifyChannel(project: {
  title: string;
  workflowModule?: string | null;
  series?: { title?: string | null; slug?: string | null } | null;
}): string {
  const sName = `${project.series?.slug || ""} ${project.series?.title || ""}`.toLowerCase();
  if (sName.includes("sketch")) return "Cinema Sketch";
  if (sName.includes("inedible") || project.workflowModule === "inedible-kitchen") return "TheInedibleKitchen";
  if (sName.includes("tvk") || sName.includes("garudan")) return "TVKadviser";
  if (project.workflowModule === "video-editor") return "Video Editor Studio";
  return project.series?.title || "General Studio";
}

async function listUserUploadedFiles(ownerId: string): Promise<ChannelMediaClip[]> {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const root = path.resolve("./media", "editor-uploads", safeOwner);
  if (!existsSync(root)) return [];

  const out: ChannelMediaClip[] = [];
  for (const kind of ["audio", "video", "image"] as const) {
    const dir = path.join(root, kind);
    if (!existsSync(dir)) continue;
    const entries = await readdir(dir);
    for (const entry of entries) {
      const fullPath = path.join(dir, entry);
      const ext = path.extname(entry).toLowerCase();
      if (!AUDIO_EXTS.has(ext) && !VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) continue;
      const st = await stat(fullPath).catch(() => null);
      if (!st || !st.isFile()) continue;
      const probe = (await probeMedia(fullPath)) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string; width?: number; height?: number }> } | null;
      const dur = probe?.format?.duration ? Number(probe.format.duration) : kind === "image" ? 5 : 15;
      const vs = probe?.streams?.find((s) => s.codec_type === "video");
      out.push({
        id: `upload_${entry}`,
        title: entry.replace(/^\d+-/, ""),
        channelLabel: "My Uploads",
        projectId: "uploads",
        storagePath: fullPath,
        mediaKind: kind,
        durationSeconds: Number.isFinite(dur) && dur > 0 ? Number(dur.toFixed(2)) : 10,
        width: vs?.width ?? null,
        height: vs?.height ?? null,
        createdAt: st.mtime.toISOString(),
      });
    }
  }
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return out;
}

export const GET = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const url = new URL(req.url);
  const requestedProjectId = url.searchParams.get("projectId");
  const importPath = url.searchParams.get("importPath");
  const importTitle = url.searchParams.get("importTitle");

  // 1. Resolve target Project + EditSequence
  let targetProject = requestedProjectId
    ? await prisma.project.findUnique({ where: { id: requestedProjectId }, include: { series: true } })
    : await prisma.project.findFirst({
        where: { ownerId, workflowModule: "video-editor" },
        orderBy: { createdAt: "desc" },
        include: { series: true },
      });

  if (requestedProjectId) {
    if (!targetProject) throw notFound("Project not found");
    if (targetProject.ownerId !== ownerId) throw forbidden();
  }

  if (!targetProject) {
    targetProject = await prisma.project.create({
      data: {
        ownerId,
        title: "Video Editor Studio",
        sourceIdea: "Multi-channel CapCut-style timeline workspace for merging videos, songs, text overlays, and exports.",
        genre: "Post-Production Studio",
        tone: "Clean Editorial",
        visualStyle: "WATERCOLOR",
        dialogueMode: "NO_DIALOGUE",
        aspectRatio: "PORTRAIT_9_16",
        targetRuntime: 60,
        workflowModule: "video-editor",
        currentStage: "EDITING",
        status: "ACTIVE",
      },
      include: { series: true },
    });
  }

  let sequence = await prisma.editSequence.findFirst({
    where: { projectId: targetProject.id },
    orderBy: { updatedAt: "desc" },
  });

  if (!sequence) {
    const fps = 30;
    const isPortrait = targetProject.aspectRatio === "PORTRAIT_9_16";
    const isSquare = targetProject.aspectRatio === "SQUARE_1_1";
    const w = isPortrait || isSquare ? 1080 : 1920;
    const h = isPortrait ? 1920 : 1080;
    const tl = emptyTimeline(fps, w, h);
    sequence = await prisma.editSequence.create({
      data: {
        projectId: targetProject.id,
        name: `${targetProject.title} Timeline`,
        frameRate: fps,
        width: w,
        height: h,
        timelineJson: JSON.stringify(tl),
      },
    });
  }

  // 2. Optional safe import (?importPath=...) — e.g. 1-click "Send to Video Editor" from Cinema Sketch
  let importedItemId: string | null = null;
  if (importPath) {
    const normalizedImport = path.normalize(importPath);
    const roots = await prisma.mediaRoot.findMany({ where: { ownerId } });
    const allowedRoots = [path.resolve("./media"), ...roots.map((r) => r.path)];
    if (!allowedRoots.some((r) => isWithinRoot(r, normalizedImport))) {
      throw forbidden("Media file path is outside your registered media workspace.");
    }
    if (!existsSync(normalizedImport)) {
      throw badRequest("Selected clip file was not found on disk.");
    }

    const rawTl = JSON.parse(sequence.timelineJson || "{}");
    const parsed = TimelineSchema.safeParse(rawTl);
    const tl: Timeline = parsed.success ? parsed.data : emptyTimeline(sequence.frameRate, sequence.width, sequence.height);

    const ext = path.extname(normalizedImport).toLowerCase();
    const isAudio = AUDIO_EXTS.has(ext);
    const isImage = IMAGE_EXTS.has(ext);

    const probe = (await probeMedia(normalizedImport)) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
    } | null;
    const durRaw = probe?.format?.duration ? Number(probe.format.duration) : NaN;
    const durSec = Number.isFinite(durRaw) && durRaw > 0 ? durRaw : isImage ? 5 : 15;
    const vStream = probe?.streams?.find((s) => s.codec_type === "video");

    const targetType = isAudio ? "AUDIO" : "VIDEO";
    let targetTrack = tl.tracks.find((t) => t.type === targetType);
    if (!targetTrack) {
      targetTrack = { id: `track-${targetType.toLowerCase()}-1`, type: targetType, items: [] };
      tl.tracks.push(targetTrack);
    }

    const existing = targetTrack.items.find((it) => path.normalize(it.storagePath) === normalizedImport);
    if (existing) {
      importedItemId = existing.id;
    } else {
      const fps = tl.frameRate || 30;
      const durFrames = Math.max(Math.round(fps * 0.5), secondsToFrames(durSec, fps));
      const startFrames = targetTrack.items.reduce(
        (maxEnd, it) => Math.max(maxEnd, it.timelineStartFrames + Math.round((it.sourceOutFrames - it.sourceInFrames) / (it.speed ?? 1))),
        0,
      );
      const newItem: TimelineItem = {
        id: `clip_${nanoid(10)}`,
        mediaId: `import_${nanoid(8)}`,
        storagePath: normalizedImport,
        timelineStartFrames: startFrames,
        sourceInFrames: 0,
        sourceOutFrames: durFrames,
        layer: 0,
        transitionIn: null,
        transitionOut: null,
        transitionDurationFrames: 0,
        volume: 1,
        speed: 1,
        fitMode: "contain",
        fadeInFrames: 0,
        fadeOutFrames: 0,
        brightness: 0,
        contrast: 1,
        saturation: 1,
        loop: false,
        mediaKind: isAudio ? "audio" : isImage ? "image" : "video",
        label: (importTitle || path.basename(normalizedImport)).slice(0, 80),
      };
      targetTrack.items.push(newItem);
      importedItemId = newItem.id;

      // Adapt canvas dimensions cleanly when adding first video clip onto an empty workspace timeline
      const nextWidth = targetTrack.items.length === 1 && vStream?.width ? vStream.width : tl.width;
      const nextHeight = targetTrack.items.length === 1 && vStream?.height ? vStream.height : tl.height;
      tl.width = nextWidth;
      tl.height = nextHeight;

      sequence = await prisma.editSequence.update({
        where: { id: sequence.id },
        data: {
          width: nextWidth,
          height: nextHeight,
          timelineJson: JSON.stringify(tl),
        },
      });
    }
  }

  // 3. Collect all rendered clips across user's projects/channels + uploaded files + exports
  const [projects, exportsList, uploadedMedia] = await Promise.all([
    prisma.project.findMany({
      where: { ownerId },
      orderBy: { updatedAt: "desc" },
      include: {
        series: { select: { title: true, slug: true } },
        scenes: {
          orderBy: { sceneNumber: "asc" },
          include: {
            shots: {
              orderBy: { shotNumber: "asc" },
              include: {
                mediaVersions: {
                  where: { kind: { in: ["VIDEO_CLIP", "AUDIO_TRACK"] } },
                  orderBy: { versionNumber: "desc" },
                },
              },
            },
          },
        },
        editSequences: {
          include: {
            exports: {
              where: { status: "SUCCEEDED", outputPath: { not: null } },
              orderBy: { createdAt: "desc" },
              take: 3,
            },
          },
        },
      },
    }),
    prisma.exportJob.findMany({
      where: { editSequenceId: sequence.id },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    listUserUploadedFiles(ownerId),
  ]);

  const seenPaths = new Set<string>();
  const channelMedia: ChannelMediaClip[] = [];

  for (const proj of projects) {
    const channelLabel = classifyChannel(proj);
    for (const sc of proj.scenes) {
      for (const sh of sc.shots) {
        for (const m of sh.mediaVersions) {
          const norm = path.normalize(m.storagePath);
          if (seenPaths.has(norm) || !existsSync(norm)) continue;
          seenPaths.add(norm);
          channelMedia.push({
            id: m.id,
            title: `${proj.title} · S${sc.sceneNumber}·Shot ${sh.shotNumber}`,
            channelLabel,
            projectId: proj.id,
            storagePath: norm,
            mediaKind: m.kind === "AUDIO_TRACK" ? "audio" : "video",
            durationSeconds: m.durationSeconds ?? sh.targetDurationSeconds ?? 15,
            width: m.width ?? null,
            height: m.height ?? null,
            createdAt: m.createdAt.toISOString(),
          });
        }
      }
    }
    for (const seq of proj.editSequences) {
      for (const ex of seq.exports) {
        if (!ex.outputPath) continue;
        const norm = path.normalize(ex.outputPath);
        if (seenPaths.has(norm) || !existsSync(norm)) continue;
        seenPaths.add(norm);
        channelMedia.push({
          id: ex.id,
          title: `${proj.title} · Export (${ex.outputFilename || "Final MP4"})`,
          channelLabel,
          projectId: proj.id,
          storagePath: norm,
          mediaKind: "video",
          durationSeconds: ex.durationSeconds ?? 30,
          width: null,
          height: null,
          createdAt: ex.createdAt.toISOString(),
        });
      }
    }
  }

  return {
    project: {
      id: targetProject.id,
      title: targetProject.title,
      aspectRatio: targetProject.aspectRatio,
    },
    sequence,
    exports: exportsList,
    channelMedia,
    uploadedMedia,
    importedItemId,
    exportCapabilities: getExportPreflightStatus(),
  };
});
