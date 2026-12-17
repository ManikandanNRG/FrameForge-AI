import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest } from "@/lib/errors";
import { requireUserId } from "@/lib/auth/session";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { findFfmpeg, probeMedia } from "@/lib/edit/ffmpeg";

const ALLOWED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

function runFfmpegArgs(ffmpegBin: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(ffmpegBin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });
}

/**
 * POST /api/sketch-studio/extract-video
 * Uploads a song/cinema MP4 clip, extracts 16 evenly spaced scene keyframes +
 * extracts its clean MP3 audio track so the user can pick 3-4 best moments without scrubbing.
 */
export const POST = apiHandler(async (req) => {
  await requireUserId();

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    throw badRequest("FFmpeg binary is not available on this machine.");
  }

  const formData = await req.formData();
  const videoFile = formData.get("video");
  if (!(videoFile instanceof File) || videoFile.size <= 0) {
    throw badRequest("Please upload a valid MP4/MOV/WebM video file.");
  }
  if (videoFile.size > MAX_VIDEO_BYTES) {
    throw badRequest("Video file is too large (maximum 150 MB).");
  }

  const origExt = (path.extname(videoFile.name).replace(".", "").toLowerCase() || "mp4");
  if (!ALLOWED_VIDEO_EXT.has(origExt)) {
    throw badRequest(`Unsupported video format ".${origExt}". Use MP4, MOV, WebM, or MKV.`);
  }

  const frameCountRaw = Number(formData.get("frameCount") ?? 16);
  const targetFrames = Number.isFinite(frameCountRaw)
    ? Math.max(8, Math.min(24, Math.round(frameCountRaw)))
    : 16;

  const mediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
  const sessionId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const workDir = resolveSafe(
    mediaRoot,
    path.join("projects", "cinemascenescetch", "video-extracts", sessionId),
  );
  const framesDir = resolveSafe(workDir, "frames");
  await mkdir(framesDir, { recursive: true });

  const sourceVideoPath = resolveSafe(workDir, `source.${origExt}`);
  const buffer = Buffer.from(await videoFile.arrayBuffer());
  await writeFile(sourceVideoPath, buffer);

  const probe = (await probeMedia(sourceVideoPath)) as {
    format?: { duration?: string | number };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  } | null;
  const parsedDur = Number(probe?.format?.duration);
  const durationSeconds = Number.isFinite(parsedDur) && parsedDur > 0 ? Math.max(2, parsedDur) : 25;
  const videoStream = probe?.streams?.find((s) => s.codec_type === "video");
  const width = Number(videoStream?.width) || 576;
  const height = Number(videoStream?.height) || 1024;
  const hasAudio = probe?.streams ? probe.streams.some((s) => s.codec_type === "audio") : true;

  // Extract evenly spaced frames cleanly across [0.3s .. duration - 0.3s]
  const usableSpan = Math.max(1.0, durationSeconds - 0.6);
  const fpsFilter = (targetFrames / usableSpan).toFixed(4);
  const extractArgs = [
    "-y",
    "-ss",
    "0.25",
    "-i",
    sourceVideoPath,
    "-vf",
    `fps=${fpsFilter}`,
    "-frames:v",
    String(targetFrames),
    resolveSafe(framesDir, "frame_%02d.png"),
  ];
  const frameRes = await runFfmpegArgs(ffmpegBin, extractArgs);
  if (frameRes.code !== 0) {
    throw badRequest(`Failed to extract frames from video: ${frameRes.stderr.slice(-300)}`);
  }

  // Extract clean audio track (gracefully skipped if the clip has no audio stream)
  const audioCandidatePath = resolveSafe(workDir, "song_audio.mp3");
  let audioPath: string | null = null;
  if (hasAudio) {
    const audioRes = await runFfmpegArgs(ffmpegBin, [
      "-y",
      "-i",
      sourceVideoPath,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-q:a",
      "2",
      audioCandidatePath,
    ]);
    if (audioRes.code === 0 && existsSync(audioCandidatePath)) {
      audioPath = audioCandidatePath;
    }
  }

  const files = (await readdir(framesDir))
    .filter((f) => f.endsWith(".png"))
    .sort();

  const frames = files.map((filename, idx) => {
    const ratio = files.length > 1 ? idx / (files.length - 1) : 0;
    const timestampSec = Number((0.25 + ratio * usableSpan).toFixed(1));
    return {
      index: idx + 1,
      filename,
      timestampSec,
      path: resolveSafe(framesDir, filename),
    };
  });

  if (frames.length === 0) {
    throw badRequest("Could not extract any frames from this video.");
  }

  return {
    sessionId,
    sourceVideoPath,
    durationSeconds: Number(durationSeconds.toFixed(2)),
    width,
    height,
    audioPath,
    frames,
  };
});
