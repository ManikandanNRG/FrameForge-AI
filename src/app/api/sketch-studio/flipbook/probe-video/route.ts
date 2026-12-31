import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { findFfmpeg, probeMedia } from "@/lib/edit/ffmpeg";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";

const ALLOWED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

function runFfmpegArgs(ffmpegBin: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(ffmpegBin, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });
}

/**
 * POST /api/sketch-studio/flipbook/probe-video
 * Saves an uploaded clip once under media/ (or reuses existingVideoPath),
 * probes exact duration/dimensions, and extracts a separate MP3 audio track
 * so Tab 2 can auto-fill Trim Start/End, preview the source clip, and play/download MP3.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();

  const formData = await req.formData();
  const videoFile = formData.get("video");
  const existingVideoPath = String(formData.get("existingVideoPath") || "").trim();
  const trimAudioOnly = formData.get("trimAudio") === "1";
  const reqStartSec = Number(formData.get("startSec"));
  const reqEndSec = Number(formData.get("endSec"));

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }
  const normalizedRoot = normalizeRoot(root.path);
  const userRoots = await prisma.mediaRoot.findMany({ where: { ownerId } });
  const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
  const allowedRoots = [normalizedRoot, defaultMediaRoot, path.resolve("./media"), ...userRoots.map((r) => r.path)];

  let sourceVideoPath: string;
  let workDir: string;
  let displayName: string;

  if (videoFile instanceof File && videoFile.size > 0) {
    if (videoFile.size > MAX_VIDEO_BYTES) {
      throw badRequest("Video file is too large (maximum 150 MB).");
    }
    const origExt = (path.extname(videoFile.name).replace(".", "").toLowerCase() || "mp4");
    if (!ALLOWED_VIDEO_EXT.has(origExt)) {
      throw badRequest(`Unsupported video format ".${origExt}". Use MP4, MOV, WebM, or MKV.`);
    }
    const sessionId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    workDir = resolveSafe(normalizedRoot, path.join("projects", "cinemascenescetch", "flipbooks", sessionId));
    await mkdir(workDir, { recursive: true });
    sourceVideoPath = resolveSafe(workDir, `source.${origExt}`);
    await writeFile(sourceVideoPath, Buffer.from(await videoFile.arrayBuffer()));
    displayName = videoFile.name;
  } else if (existingVideoPath) {
    const normalizedVid = path.normalize(existingVideoPath);
    if (!allowedRoots.some((r) => isWithinRoot(r, normalizedVid))) {
      throw forbidden("Video path is outside registered media roots.");
    }
    if (!existsSync(normalizedVid)) {
      throw badRequest("Source video file no longer exists on disk.");
    }
    sourceVideoPath = normalizedVid;
    workDir = path.dirname(sourceVideoPath);
    displayName = path.basename(sourceVideoPath);
  } else {
    throw badRequest("Please upload a valid MP4/MOV/WebM video file.");
  }

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    throw badRequest("FFmpeg binary is not available on this machine.");
  }

  const probe = (await probeMedia(sourceVideoPath)) as {
    format?: { duration?: string | number };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  } | null;

  const parsedDur = Number(probe?.format?.duration);
  const durationSeconds = Number.isFinite(parsedDur) && parsedDur > 0 ? Math.round(parsedDur * 100) / 100 : 8;
  const videoStream = probe?.streams?.find((s) => s.codec_type === "video");
  const width = Number(videoStream?.width) || 720;
  const height = Number(videoStream?.height) || 1280;
  const hasAudio = probe?.streams ? probe.streams.some((s) => s.codec_type === "audio") : true;

  let audioPath: string | null = null;
  let audioDurationSeconds: number | null = null;
  let audioFilename: string | null = null;

  if (hasAudio) {
    const useTrim =
      trimAudioOnly &&
      Number.isFinite(reqStartSec) &&
      Number.isFinite(reqEndSec) &&
      reqEndSec > reqStartSec;
    const tStart = useTrim ? Math.max(0, Math.min(durationSeconds - 0.5, reqStartSec)) : 0;
    const tSpan = useTrim ? Math.max(0.5, Math.min(durationSeconds - tStart, reqEndSec - tStart)) : 0;

    audioFilename = useTrim
      ? `song_audio_${tStart.toFixed(1)}-${(tStart + tSpan).toFixed(1)}s.mp3`
      : `song_audio_full.mp3`;
    const candidatePath = resolveSafe(workDir, audioFilename);

    const ffArgs = [
      "-y",
      ...(useTrim ? ["-ss", tStart.toFixed(3), "-t", tSpan.toFixed(3)] : []),
      "-i",
      sourceVideoPath,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-q:a",
      "2",
      candidatePath,
    ];
    const audioRes = await runFfmpegArgs(ffmpegBin, ffArgs);
    if (audioRes.code === 0 && existsSync(candidatePath)) {
      audioPath = candidatePath;
      const aProbe = (await probeMedia(candidatePath)) as { format?: { duration?: string | number } } | null;
      const aDur = Number(aProbe?.format?.duration);
      audioDurationSeconds = Number.isFinite(aDur) && aDur > 0 ? Math.round(aDur * 100) / 100 : durationSeconds;
    } else {
      audioFilename = null;
    }
  }

  return {
    sourceVideoPath,
    filename: displayName,
    durationSeconds,
    width,
    height,
    hasAudio: Boolean(audioPath),
    audioPath,
    audioFilename,
    audioDurationSeconds,
  };
});
