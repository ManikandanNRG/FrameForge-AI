import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { fileSize, sha256File } from "@/lib/media/checksum";
import {
  renderProgressiveSketchVideo,
  type SketchRendererStyle,
} from "@/lib/media/sketch-renderer";
import {
  emptyMediaTrackUnit,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

const ALLOWED_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);
const VALID_STYLES = new Set<SketchRendererStyle>(["plotter", "hand", "clean"]);

/**
 * POST — converts either a newly uploaded still image (multipart/form-data) or the
 * shot's existing selected still (JSON) into a 1080x1920 9:16 progressive sketch MP4.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, shotId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const shot = await prisma.shot.findFirst({
    where: { id: shotId as string, projectId: project.id },
    include: {
      scene: true,
      mediaVersions: { orderBy: { versionNumber: "desc" } },
    },
  });
  if (!shot) throw notFound("Shot not found");

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    const rootPath = normalizeRoot("./media");
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: rootPath, isDefault: true },
    });
  }
  const normalizedRoot = normalizeRoot(root.path);

  const contentType = req.headers.get("content-type") || "";
  let style: SketchRendererStyle = "plotter";
  let durationSeconds = 50;
  let includeAudio = true;
  let sourceImagePath: string | null = null;
  let importedStillId: string | null = null;

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const rawStyle = String(formData.get("style") || "plotter").trim() as SketchRendererStyle;
    const rawDuration = Number(formData.get("durationSeconds") || 50);
    const rawAudio = formData.get("includeAudio");

    if (VALID_STYLES.has(rawStyle)) style = rawStyle;
    if (Number.isFinite(rawDuration)) durationSeconds = Math.max(10, Math.min(90, rawDuration));
    if (rawAudio === "false" || rawAudio === "0") includeAudio = false;

    if (file && file.size > 0) {
      if (!file.type.startsWith("image/")) {
        throw badRequest("Uploaded file must be a PNG, JPG, or WEBP image.");
      }
      if (file.size > 50 * 1024 * 1024) {
        throw badRequest("Image must be 50 MB or smaller.");
      }
      const imgDir = resolveSafe(
        normalizedRoot,
        path.join("projects", project.id, "shots", shot.id, "images"),
      );
      await mkdir(imgDir, { recursive: true });

      const rawExt = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
      const ext = ALLOWED_IMAGE_EXT.has(rawExt) ? rawExt : "png";
      const imgFilename = `sketch-source-v${Date.now()}.${ext}`;
      const imgPath = resolveSafe(imgDir, imgFilename);
      await writeFile(imgPath, Buffer.from(await file.arrayBuffer()));

      const stillCount = await prisma.shotMedia.count({
        where: { shotId: shot.id, kind: "STORYBOARD_STILL" },
      });
      const stillMedia = await prisma.shotMedia.create({
        data: {
          shotId: shot.id,
          kind: "STORYBOARD_STILL",
          versionNumber: stillCount + 1,
          filename: imgFilename,
          storagePath: imgPath,
          mimeType: file.type,
          fileSize: await fileSize(imgPath),
          checksum: await sha256File(imgPath),
          provenance: "MANUAL_IMPORT",
          approvalStatus: "DRAFT",
          providerId: "upload:sketch-source",
        },
      });
      importedStillId = stillMedia.id;
      sourceImagePath = imgPath;
    }
  } else {
    const body = await req.json().catch(() => ({}));
    const rawStyle = typeof body?.style === "string" ? (body.style.trim() as SketchRendererStyle) : "plotter";
    if (VALID_STYLES.has(rawStyle)) style = rawStyle;
    if (typeof body?.durationSeconds === "number" && Number.isFinite(body.durationSeconds)) {
      durationSeconds = Math.max(10, Math.min(90, body.durationSeconds));
    }
    if (body?.includeAudio === false) includeAudio = false;
  }

  if (!sourceImagePath) {
    const selectedStill =
      (shot.selectedStillId
        ? shot.mediaVersions.find((m) => m.id === shot.selectedStillId)
        : undefined) || shot.mediaVersions.find((m) => m.kind === "STORYBOARD_STILL");

    if (!selectedStill || !selectedStill.storagePath || !existsSync(selectedStill.storagePath)) {
      throw badRequest("Upload or select a still image first before rendering a progressive sketch video.");
    }
    sourceImagePath = selectedStill.storagePath;
  }

  const videoDir = resolveSafe(
    normalizedRoot,
    path.join("projects", project.id, "shots", shot.id, "videos"),
  );
  await mkdir(videoDir, { recursive: true });
  const videoFilename = `sketch-${style}-v${Date.now()}.mp4`;
  const videoPath = resolveSafe(videoDir, videoFilename);

  const rendered = await renderProgressiveSketchVideo({
    inputImagePath: sourceImagePath,
    outputVideoPath: videoPath,
    style,
    durationSeconds,
    fps: 30,
    includeAudio,
  });

  if (!rendered.success || !existsSync(videoPath)) {
    throw badRequest(rendered.error || "Progressive sketch render failed.");
  }

  const vidCount = await prisma.shotMedia.count({
    where: { shotId: shot.id, kind: "VIDEO_CLIP" },
  });

  const videoMedia = await prisma.shotMedia.create({
    data: {
      shotId: shot.id,
      kind: "VIDEO_CLIP",
      versionNumber: vidCount + 1,
      filename: videoFilename,
      storagePath: videoPath,
      mimeType: "video/mp4",
      fileSize: await fileSize(videoPath),
      checksum: await sha256File(videoPath),
      width: 1080,
      height: 1920,
      durationSeconds: rendered.durationSeconds ?? durationSeconds,
      provenance: "GENERATED",
      approvalStatus: "DRAFT",
      providerId: "local:sketch-renderer",
      modelId: `sketch-${style}`,
    },
  });

  await prisma.shot.update({
    where: { id: shot.id },
    data: {
      selectedVideoId: videoMedia.id,
      ...(importedStillId ? { selectedStillId: importedStillId } : {}),
    },
  });

  const nowIso = new Date().toISOString();
  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    changeSummary: `Rendered 1080x1920 ${style} progressive sketch video (${videoFilename})`,
    mutate: (draft) => {
      const entry =
        draft.shotTrackers[shot.id] ?? {
          shotId: shot.id,
          still: emptyMediaTrackUnit(),
          video: emptyMediaTrackUnit(),
        };
      entry.video.lastImportedMediaId = videoMedia.id;
      entry.video.lastImportedAt = nowIso;
      entry.video.externalTool = `Local Sketch Renderer (${style})`;
      entry.video.stage = "SELECTED";
      entry.video.notes = `1080x1920 progressive ${style} reveal (${rendered.durationSeconds ?? durationSeconds}s)`;
      if (importedStillId) {
        entry.still.lastImportedMediaId = importedStillId;
        entry.still.lastImportedAt = nowIso;
        entry.still.stage = "SELECTED";
      }
      draft.shotTrackers[shot.id] = entry;
    },
  });

  return {
    media: videoMedia,
    style,
    durationSeconds: rendered.durationSeconds ?? durationSeconds,
  };
});
