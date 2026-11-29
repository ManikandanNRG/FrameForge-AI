import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound, badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { sha256File, fileSize } from "@/lib/media/checksum";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { hasAudioStream, muxAudioOntoVideo, probeMedia } from "@/lib/edit/ffmpeg";
import { synthesizeVoiceover } from "@/lib/media/voiceover";
import { getShotAudioData } from "@/lib/shots/audio-defaults";
import {
  emptyMediaTrackUnit,
  getProjectProductionSummary,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

const ALLOWED_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);
const ALLOWED_VIDEO_EXT = new Set(["mp4", "webm", "mov", "mkv", "m4v"]);

/**
 * POST — import an externally generated still or video clip into a shot.
 * Keeps IMPORTED, SELECTED, and APPROVED states distinct and never auto-resolves revisions.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, shotId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const shot = await prisma.shot.findFirst({
    where: { id: shotId as string, projectId: projectId as string },
    include: { scene: true },
  });
  if (!shot) throw notFound("Shot not found");

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file) throw badRequest("file is required");

  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  if (!isImage && !isVideo) {
    throw badRequest(
      `Unsupported file type: ${file.type}. Please upload an image (PNG, JPG, WEBP) or video (MP4, WEBM, MOV).`,
    );
  }
  if (file.size <= 0 || file.size > 500 * 1024 * 1024) {
    throw badRequest("File must be between 1 byte and 500 MB.");
  }

  const externalToolRaw = formData.get("externalTool");
  const notesRaw = formData.get("notes");
  const selectOnImport = formData.get("selectOnImport") === "true";

  const externalTool =
    typeof externalToolRaw === "string" && externalToolRaw.trim()
      ? externalToolRaw.trim().slice(0, 80)
      : null;
  const notes =
    typeof notesRaw === "string" && notesRaw.trim() ? notesRaw.trim().slice(0, 1000) : null;

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    const rootPath = normalizeRoot("./media");
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: rootPath, isDefault: true },
    });
  }

  const normalizedRoot = normalizeRoot(root.path);
  const subDir = isImage ? "images" : "videos";
  const dir = resolveSafe(
    normalizedRoot,
    path.join("projects", project.id, "shots", shot.id, subDir),
  );
  await mkdir(dir, { recursive: true });

  const rawExt = (file.name.split(".").pop() || (isImage ? "jpg" : "mp4"))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const ext = isImage
    ? ALLOWED_IMAGE_EXT.has(rawExt)
      ? rawExt
      : "png"
    : ALLOWED_VIDEO_EXT.has(rawExt)
      ? rawExt
      : "mp4";

  const kind = isImage ? "STORYBOARD_STILL" : "VIDEO_CLIP";
  const filename = `${isImage ? "still" : "clip"}-v${Date.now()}.${ext}`;
  const absPath = resolveSafe(dir, filename);
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(absPath, buf);

  let finalPath = absPath;
  let finalFilename = filename;
  let finalChecksum = await sha256File(absPath);
  let finalSize = await fileSize(absPath);
  let durationSeconds: number | undefined;

  if (isVideo) {
    try {
      const hasAudio = await hasAudioStream(absPath);
      if (!hasAudio) {
        const audioDir = resolveSafe(
          normalizedRoot,
          path.join("projects", project.id, "shots", shot.id, "audio"),
        );
        const audioFile = resolveSafe(audioDir, "voiceover.mp3");

        if (!existsSync(audioFile)) {
          const audioData = getShotAudioData(
            shot.negativeConstraints,
            shot.scene?.sceneNumber ?? 1,
            shot.shotNumber,
            shot.actionDescription,
          );
          const isPureAsmr =
            project.visualStyle === "CULINARY_MACRO_ASMR" ||
            project.dialogueMode === "PURE_ASMR_FOLEY" ||
            project.dialogueMode === "NO_DIALOGUE";
          const voiceoverText = isPureAsmr ? "" : audioData.voiceover || audioData.dialogue || "";
          await synthesizeVoiceover(voiceoverText, audioFile, project.storyLanguage || "en");
        }

        if (existsSync(audioFile)) {
          const muxedFilename = `clip-muxed-v${Date.now()}.mp4`;
          const muxedPath = resolveSafe(dir, muxedFilename);
          const muxResult = await muxAudioOntoVideo(absPath, audioFile, muxedPath);
          if (muxResult.success && existsSync(muxedPath)) {
            finalPath = muxedPath;
            finalFilename = muxedFilename;
            finalChecksum = await sha256File(muxedPath);
            finalSize = await fileSize(muxedPath);
          }
        }
      }
    } catch (e) {
      console.warn("Audio multiplexing warning:", e);
    }

    try {
      const probed = (await probeMedia(finalPath)) as Record<string, Record<string, unknown>> | null;
      const dur = probed?.format ? Number(probed.format.duration) : NaN;
      if (Number.isFinite(dur) && dur > 0) {
        durationSeconds = Math.round(dur * 100) / 100;
      }
    } catch {}
  }

  const count = await prisma.shotMedia.count({ where: { shotId: shot.id, kind } });

  const media = await prisma.shotMedia.create({
    data: {
      shotId: shot.id,
      kind,
      versionNumber: count + 1,
      filename: finalFilename,
      storagePath: finalPath,
      mimeType: file.type,
      fileSize: finalSize,
      checksum: finalChecksum,
      durationSeconds,
      provenance: "MANUAL_IMPORT",
      approvalStatus: "DRAFT",
      providerId: externalTool ? `external:${externalTool}` : undefined,
      modelId: isVideo ? "imported-clip" : undefined,
    },
  });

  if (selectOnImport) {
    await prisma.shot.update({
      where: { id: shot.id },
      data: isImage ? { selectedStillId: media.id } : { selectedVideoId: media.id },
    });
  }

  const nowIso = new Date().toISOString();
  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    changeSummary: `Imported external ${kind} v${media.versionNumber} (${finalFilename})`,
    projectUpdate:
      project.currentStage === "BRIEF" ||
      project.currentStage === "STORY" ||
      project.currentStage === "BIBLE" ||
      project.currentStage === "STORYBOARD"
        ? { currentStage: "GENERATION" }
        : undefined,
    auditEvent: {
      eventType: "PHASE6_SHOT_IMPORTED",
      entityType: "ShotMedia",
      entityId: media.id,
      details: {
        shotId: shot.id,
        kind,
        versionNumber: media.versionNumber,
        externalTool,
        selectOnImport,
      },
    },
    mutate: (draft) => {
      const entry =
        draft.shotTrackers[shot.id] ?? {
          shotId: shot.id,
          still: emptyMediaTrackUnit(),
          video: emptyMediaTrackUnit(),
        };
      const unit = isImage ? entry.still : entry.video;
      const hasOpenRevision = unit.revisions.some((r) => r.status === "OPEN");
      unit.lastImportedMediaId = media.id;
      unit.lastImportedAt = nowIso;
      if (externalTool) unit.externalTool = externalTool;
      if (notes) unit.notes = notes;
      // Do not automatically mark APPROVED or resolve open revisions on import
      unit.stage = hasOpenRevision
        ? "NEEDS_REVISION"
        : selectOnImport
          ? "SELECTED"
          : "IMPORTED";
      draft.shotTrackers[shot.id] = entry;
    },
  });

  const { summary } = await getProjectProductionSummary(project.id);

  return {
    media: {
      id: media.id,
      filename: media.filename,
      kind: media.kind,
      versionNumber: media.versionNumber,
      provenance: media.provenance,
      approvalStatus: media.approvalStatus,
      providerId: media.providerId,
      durationSeconds: media.durationSeconds,
    },
    externalTracking: summary.shotViews[shot.id] ?? null,
    summary,
  };
});
