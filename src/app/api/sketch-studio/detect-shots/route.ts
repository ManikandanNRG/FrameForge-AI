import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { detectFlipbookShots } from "@/lib/media/sketch-renderer";

const ALLOWED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);

/**
 * POST /api/sketch-studio/detect-shots
 * Detects camera cuts in the trimmed flipbook clip and returns frame 0 of each shot
 * so the user can place one click on the lead dancer per shot for SAM 2 tracking.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const formData = await req.formData();

  const videoFile = formData.get("video") as File | null;
  const existingVideoPath = String(formData.get("existingVideoPath") || "").trim();

  if ((!videoFile || videoFile.size <= 0) && !existingVideoPath) {
    throw badRequest("Please upload a short MP4/MOV/WebM clip (or extract a video first) to detect shots.");
  }

  const startSec = Math.max(0, Number(formData.get("startSec") ?? 0) || 0);
  const endSec = Math.max(startSec + 2, Number(formData.get("endSec") ?? 10) || 10);
  const flipFps = Math.max(3, Math.min(15, Number(formData.get("flipFps") ?? 10) || 10));
  const rawCropBottom = Number(formData.get("cropBottomPercent") ?? 8);
  const cropBottomPercent = Number.isFinite(rawCropBottom) ? Math.max(0, Math.min(28, rawCropBottom)) : 8;

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }

  const normalizedRoot = normalizeRoot(root.path);
  const userRoots = await prisma.mediaRoot.findMany({ where: { ownerId } });
  const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
  const legacyRoot = path.resolve("./media");
  const allowedRoots = [normalizedRoot, defaultMediaRoot, legacyRoot, ...userRoots.map((r) => r.path)];

  const workDir = resolveSafe(
    normalizedRoot,
    path.join("projects", "cinemascenescetch", "flipbooks", `shots-${Date.now()}`),
  );
  await mkdir(workDir, { recursive: true });

  let inputVideoPath: string;
  if (videoFile && videoFile.size > 0) {
    const rawExt = (path.extname(videoFile.name).replace(".", "") || "mp4").toLowerCase();
    if (!ALLOWED_VIDEO_EXT.has(rawExt)) {
      throw badRequest(`Unsupported video format ".${rawExt}". Use MP4, MOV, WebM, or MKV.`);
    }
    inputVideoPath = resolveSafe(workDir, `flip_source.${rawExt}`);
    await writeFile(inputVideoPath, Buffer.from(await videoFile.arrayBuffer()));
  } else {
    const normalizedVid = path.normalize(existingVideoPath);
    if (!allowedRoots.some((r) => isWithinRoot(r, normalizedVid))) {
      throw forbidden("Video path is outside registered media roots.");
    }
    if (!existsSync(normalizedVid)) {
      throw badRequest("Source video file no longer exists on disk.");
    }
    inputVideoPath = normalizedVid;
  }

  const outJsonPath = resolveSafe(workDir, "shots_manifest.json");
  const previewDir = resolveSafe(workDir, "previews");
  const res = await detectFlipbookShots({
    inputVideoPath,
    outputJsonPath: outJsonPath,
    previewDir,
    startSec,
    endSec,
    flipFps,
    cropBottomPercent,
  });

  if (!res.success || res.shots.length === 0) {
    throw badRequest(res.error || "Could not detect camera shots in this clip.");
  }

  return {
    sourceVideoPath: inputVideoPath,
    frameCount: res.frameCount,
    width: res.width,
    height: res.height,
    flipFps: res.flipFps,
    shots: res.shots,
  };
});
