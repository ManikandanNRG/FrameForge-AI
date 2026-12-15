import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { existsSync } from "node:fs";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { fileSize, sha256File } from "@/lib/media/checksum";
import { extractLastFrame } from "@/lib/edit/ffmpeg";
import {
  emptyMediaTrackUnit,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

/**
 * POST — captures the final frame of the preceding (or specified) shot's rendered
 * video clip via FFmpeg and binds it as this shot's selected start-frame still.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, shotId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const allShots = await prisma.shot.findMany({
    where: { projectId: project.id },
    include: {
      scene: { select: { sceneNumber: true } },
      mediaVersions: { orderBy: { versionNumber: "desc" } },
    },
    orderBy: [{ scene: { sceneNumber: "asc" } }, { shotNumber: "asc" }],
  });

  const targetIndex = allShots.findIndex((s) => s.id === shotId);
  if (targetIndex < 0) throw notFound("Shot not found");
  const targetShot = allShots[targetIndex];

  const body = await req.json().catch(() => ({}));
  const explicitSourceId = typeof body?.sourceShotId === "string" ? body.sourceShotId.trim() : "";

  const sourceShot = explicitSourceId
    ? allShots.find((s) => s.id === explicitSourceId)
    : targetIndex > 0
      ? allShots[targetIndex - 1]
      : undefined;

  if (!sourceShot) {
    throw badRequest("No preceding shot is available to extract a final frame from.");
  }

  const videoClip =
    (sourceShot.selectedVideoId
      ? sourceShot.mediaVersions.find((m) => m.id === sourceShot.selectedVideoId)
      : undefined) || sourceShot.mediaVersions.find((m) => m.kind === "VIDEO_CLIP");

  if (!videoClip || !videoClip.storagePath || !existsSync(videoClip.storagePath)) {
    throw badRequest(
      `Preceding Scene ${sourceShot.scene?.sceneNumber ?? "?"} does not have a rendered video clip on disk yet.`,
    );
  }

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    const rootPath = normalizeRoot("./media");
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: rootPath, isDefault: true },
    });
  }

  const normalizedRoot = normalizeRoot(root.path);
  const outDir = resolveSafe(
    normalizedRoot,
    path.join("projects", project.id, "shots", targetShot.id, "images"),
  );
  await mkdir(outDir, { recursive: true });

  const prevSceneLabel = sourceShot.scene?.sceneNumber ?? sourceShot.shotNumber;
  const filename = `chained-from-s${prevSceneLabel}-v${Date.now()}.jpg`;
  const outPath = resolveSafe(outDir, filename);

  const extracted = await extractLastFrame(videoClip.storagePath, outPath);
  if (!extracted.success || !existsSync(outPath)) {
    throw badRequest(
      extracted.error || "FFmpeg failed to extract the final frame from the preceding video clip.",
    );
  }

  const existingCount = await prisma.shotMedia.count({
    where: { shotId: targetShot.id, kind: "STORYBOARD_STILL" },
  });

  const media = await prisma.shotMedia.create({
    data: {
      shotId: targetShot.id,
      kind: "STORYBOARD_STILL",
      versionNumber: existingCount + 1,
      filename,
      storagePath: outPath,
      mimeType: "image/jpeg",
      fileSize: await fileSize(outPath),
      checksum: await sha256File(outPath),
      provenance: "MANUAL_IMPORT",
      approvalStatus: "DRAFT",
      providerId: "ffmpeg:end-frame-chain",
      modelId: "chained-end-frame",
    },
  });

  await prisma.shot.update({
    where: { id: targetShot.id },
    data: { selectedStillId: media.id },
  });

  const nowIso = new Date().toISOString();
  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    changeSummary: `Chained Scene ${prevSceneLabel} final frame as Scene ${targetShot.scene?.sceneNumber ?? targetShot.shotNumber} start frame (${filename})`,
    mutate: (draft) => {
      const entry =
        draft.shotTrackers[targetShot.id] ?? {
          shotId: targetShot.id,
          still: emptyMediaTrackUnit(),
          video: emptyMediaTrackUnit(),
        };
      entry.still.lastImportedMediaId = media.id;
      entry.still.lastImportedAt = nowIso;
      entry.still.externalTool = "FFmpeg End-Frame Chain";
      entry.still.stage = "SELECTED";
      entry.still.notes = `Chained from Scene ${prevSceneLabel} final frame`;
      draft.shotTrackers[targetShot.id] = entry;
    },
  });

  return {
    media,
    sourceShotId: sourceShot.id,
    sourceSceneNumber: prevSceneLabel,
  };
});
