import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest } from "@/lib/errors";
import { requireUserId } from "@/lib/auth/session";
import { probeMedia } from "@/lib/edit/ffmpeg";
import { resolveSafe } from "@/lib/media/paths";

const AUDIO_EXT = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg"]);
const VIDEO_EXT = new Set([".mp4", ".mov", ".webm"]);
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024;

export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const form = await req.formData();
  const file = form.get("file");
  const requestedKind = String(form.get("kind") || "").toLowerCase();

  if (!(file instanceof File) || file.size <= 0) {
    throw badRequest("Please select a valid audio, video, or image file to upload.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw badRequest("File exceeds maximum upload limit of 250 MB.");
  }

  const ext = path.extname(file.name || "").toLowerCase();
  let mediaKind: "audio" | "video" | "image";
  if (AUDIO_EXT.has(ext) || requestedKind === "audio") {
    if (!AUDIO_EXT.has(ext)) {
      throw badRequest("Unsupported audio format. Please upload .mp3, .wav, .m4a, .aac, or .ogg.");
    }
    mediaKind = "audio";
  } else if (VIDEO_EXT.has(ext)) {
    mediaKind = "video";
  } else if (IMAGE_EXT.has(ext)) {
    mediaKind = "image";
  } else {
    throw badRequest("Unsupported file type. Allowed: MP3, WAV, M4A, AAC, OGG, MP4, MOV, WEBM, PNG, JPG, WEBP.");
  }

  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeBase = path
    .basename(file.name, ext)
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "media";
  const filename = `${Date.now()}-${safeBase}${ext}`;

  const uploadRoot = path.resolve("./media", "editor-uploads", safeOwner);
  const subDir = path.join(uploadRoot, mediaKind);
  await mkdir(subDir, { recursive: true });

  const destPath = resolveSafe(uploadRoot, path.join(mediaKind, filename));
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(destPath, buffer);

  const probe = (await probeMedia(destPath)) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  } | null;

  const durationRaw = probe?.format?.duration ? Number(probe.format.duration) : NaN;
  const durationSeconds =
    Number.isFinite(durationRaw) && durationRaw > 0
      ? Number(durationRaw.toFixed(2))
      : mediaKind === "image"
      ? 5
      : 10;

  const videoStream = probe?.streams?.find((s) => s.codec_type === "video");
  const hasAudio = Boolean(probe?.streams?.some((s) => s.codec_type === "audio"));

  return {
    storagePath: destPath,
    filename: file.name || filename,
    mediaKind,
    durationSeconds,
    width: videoStream?.width ?? null,
    height: videoStream?.height ?? null,
    hasAudio,
    fileSize: buffer.byteLength,
  };
});
