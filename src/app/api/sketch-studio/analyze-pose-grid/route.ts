import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { findFfmpeg, probeMedia } from "@/lib/edit/ffmpeg";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { findPython } from "@/lib/media/sketch-renderer";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { logger } from "@/lib/logger";

const ALLOWED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

const visionPoseSchema = z.object({
  subjectSummary: z.string().min(3),
  outfitDetails: z.string().min(3),
  poses: z
    .array(
      z.object({
        index: z.number().int().min(1),
        motionDescription: z.string().min(3),
      }),
    )
    .min(2),
});

function runProcess(bin: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });
}

function buildPoseGridPrompt(params: {
  cols: number;
  rows: number;
  artStyle: "flat_comic" | "pencil_ink" | "color_pencil";
  subjectSummary: string;
  outfitDetails: string;
  poses: Array<{ index: number; timestampSec: number; motionDescription: string }>;
}) {
  const total = params.cols * params.rows;
  const styleDesc =
    params.artStyle === "pencil_ink"
      ? "clean crisp black fine-liner ink line-art with light pencil cross-hatching on PURE SOLID WHITE paper (#FFFFFF), NO heavy shadows"
      : params.artStyle === "color_pencil"
      ? "hand-drawn colored-pencil sketch illustration with warm diagonal pencil strokes and crisp dark graphite outlines on PURE SOLID WHITE paper (#FFFFFF)"
      : "Chammak Challo viral flipbook style: bold crisp black ink outlines with vibrant flat cel-marker colors (no muddy film shadows, PURE SOLID WHITE #FFFFFF background)";

  const poseLines = params.poses.map(
    (p) => `  - Cell #${p.index} (${p.timestampSec.toFixed(1)}s): ${p.motionDescription}`,
  );

  return [
    `Using the attached numbered #1 to #${total} reference video frames in exact top-left to bottom-right order, create ONE clean ${params.cols} columns × ${params.rows} rows (${total} sequential full-body poses) animation flipbook sprite grid on a PURE SOLID WHITE background (#FFFFFF).`,
    ``,
    `Character & Outfit Consistency: ${params.subjectSummary}. ${params.outfitDetails}. Keep the EXACT same face, hairstyle, clothing colors, and full-body proportions (head-to-toe inside every cell with generous white margin — NEVER crop head, hands, or shoes).`,
    ``,
    `Sequential Frame-by-Frame Poses (${total} cells flowing left-to-right, top row to bottom row):`,
    ...poseLines,
    ``,
    `Art Style: ${styleDesc}.`,
    `STRICT RULES: NO grid lines, NO cell borders, NO numbers (#1/#2), NO captions, NO watermarks or logos.`,
  ].join("\n");
}

/**
 * POST /api/sketch-studio/analyze-pose-grid
 * Evaluates an uploaded (or existing) dance/action video frame-by-frame into a numbered
 * cols×rows Reference Sheet PNG, inspects poses via Vision AI when configured, and builds
 * a precise video-grounded ChatGPT Pose-Grid prompt.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();

  const formData = await req.formData();
  const videoFile = formData.get("video");
  const existingVideoPathRaw = String(formData.get("existingVideoPath") || "").trim();

  const colsRaw = Number(formData.get("cols") ?? 3);
  const rowsRaw = Number(formData.get("rows") ?? 2);
  const cols = Number.isFinite(colsRaw) ? Math.max(2, Math.min(6, Math.round(colsRaw))) : 3;
  const rows = Number.isFinite(rowsRaw) ? Math.max(1, Math.min(6, Math.round(rowsRaw))) : 2;
  const totalPoses = cols * rows;

  const startRaw = Number(formData.get("startSec") ?? 0);
  const endRaw = Number(formData.get("endSec") ?? 8);
  const cropBottomRaw = Number(formData.get("cropBottomPercent") ?? 10);
  const cropBottomPercent = Number.isFinite(cropBottomRaw)
    ? Math.max(0, Math.min(28, cropBottomRaw))
    : 10;

  const artStyleRaw = String(formData.get("artStyle") || "flat_comic");
  const artStyle: "flat_comic" | "pencil_ink" | "color_pencil" =
    artStyleRaw === "pencil_ink" || artStyleRaw === "color_pencil" ? artStyleRaw : "flat_comic";
  const songOrMovie = String(formData.get("songOrMovie") || "").trim();

  const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
  const legacyDefaultRoot = path.resolve("./media");
  const roots = await prisma.mediaRoot.findMany({ where: { ownerId } });
  const allowedRoots = [defaultMediaRoot, legacyDefaultRoot, ...roots.map((r) => r.path)];

  if (!(videoFile instanceof File && videoFile.size > 0) && !existingVideoPathRaw) {
    throw badRequest("Upload a dance/action video clip first so the frames can be evaluated.");
  }
  if (existingVideoPathRaw && !(videoFile instanceof File && videoFile.size > 0)) {
    const normalized = path.normalize(existingVideoPathRaw);
    if (!allowedRoots.some((root) => isWithinRoot(root, normalized))) {
      throw forbidden("Video path is outside registered media roots.");
    }
    if (!existsSync(normalized)) {
      throw badRequest("Selected video clip could not be found on disk.");
    }
  }

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    throw badRequest("FFmpeg binary is not available on this machine.");
  }
  const pythonBin = findPython();
  if (!pythonBin) {
    throw badRequest("Python 3 executable not found on system PATH.");
  }
  const sheetScript = path.resolve(process.cwd(), "scripts", "sketch_pose_sheet.py");
  if (!existsSync(sheetScript)) {
    throw badRequest("Missing helper script scripts/sketch_pose_sheet.py");
  }

  const evalId = `pose-eval-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const workDir = resolveSafe(
    defaultMediaRoot,
    path.join("projects", "cinemascenescetch", "pose-evals", evalId),
  );
  const framesDir = resolveSafe(workDir, "frames");
  await mkdir(framesDir, { recursive: true });

  let sourceVideoPath = "";
  if (videoFile instanceof File && videoFile.size > 0) {
    if (videoFile.size > MAX_VIDEO_BYTES) {
      throw badRequest("Video file is too large (maximum 150 MB).");
    }
    const ext = path.extname(videoFile.name).replace(".", "").toLowerCase() || "mp4";
    if (!ALLOWED_VIDEO_EXT.has(ext)) {
      throw badRequest(`Unsupported video format ".${ext}". Use MP4, MOV, WebM, or MKV.`);
    }
    sourceVideoPath = resolveSafe(workDir, `source.${ext}`);
    await writeFile(sourceVideoPath, Buffer.from(await videoFile.arrayBuffer()));
  } else {
    sourceVideoPath = path.normalize(existingVideoPathRaw);
  }

  const probe = (await probeMedia(sourceVideoPath)) as {
    format?: { duration?: string | number };
    streams?: Array<{ codec_type?: string }>;
  } | null;
  const probedDur = Number(probe?.format?.duration);
  const maxDur = Number.isFinite(probedDur) && probedDur > 1.5 ? probedDur : 20;

  const startSec = Math.max(0, Math.min(maxDur - 1.5, Number.isFinite(startRaw) ? startRaw : 0));
  const rawEnd = Number.isFinite(endRaw) ? endRaw : startSec + 8;
  const endSec = Math.max(startSec + 1.5, Math.min(maxDur, rawEnd));
  const span = Math.max(1.2, endSec - startSec);

  const framePaths: string[] = [];
  const timestamps: number[] = [];
  for (let i = 0; i < totalPoses; i++) {
    const ratio = totalPoses > 1 ? i / (totalPoses - 1) : 0;
    const ts = Number((startSec + (span - 0.15) * ratio).toFixed(2));
    const frameOut = resolveSafe(framesDir, `pose_${String(i + 1).padStart(2, "0")}.png`);
    const exRes = await runProcess(ffmpegBin, [
      "-y",
      "-ss",
      ts.toFixed(3),
      "-i",
      sourceVideoPath,
      "-frames:v",
      "1",
      "-vf",
      "scale=720:-2",
      frameOut,
    ]);
    if (exRes.code !== 0 || !existsSync(frameOut)) {
      throw badRequest(`Failed to extract frame #${i + 1}: ${exRes.stderr.slice(-240)}`);
    }
    framePaths.push(frameOut);
    timestamps.push(ts);
  }

  // Extract clean audio segment as well so Flipbook MP4 can sync to the exact song
  let audioPath: string | null = null;
  const hasAudio = probe?.streams ? probe.streams.some((s) => s.codec_type === "audio") : true;
  if (hasAudio) {
    const candidateAudio = resolveSafe(workDir, "song_audio.mp3");
    const audRes = await runProcess(ffmpegBin, [
      "-y",
      "-ss",
      startSec.toFixed(3),
      "-i",
      sourceVideoPath,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-q:a",
      "2",
      candidateAudio,
    ]);
    if (audRes.code === 0 && existsSync(candidateAudio)) {
      audioPath = candidateAudio;
    }
  }

  const referenceSheetPath = resolveSafe(workDir, "pose_reference_sheet.png");
  const sheetRes = await runProcess(pythonBin, [
    ...(pythonBin === "py" ? ["-3"] : []),
    sheetScript,
    "--frames",
    ...framePaths,
    "--timestamps",
    ...timestamps.map((t) => String(t)),
    "--output",
    referenceSheetPath,
    "--cols",
    String(cols),
    "--rows",
    String(rows),
    "--crop-bottom",
    (cropBottomPercent / 100).toFixed(3),
  ]);
  if (sheetRes.code !== 0 || !existsSync(referenceSheetPath)) {
    throw badRequest(`Failed to assemble reference sheet: ${sheetRes.stderr.slice(-280)}`);
  }

  // Evaluate numbered frames with Multimodal Vision AI when configured (graceful offline fallback)
  let usedAiVision = false;
  let subjectSummary = songOrMovie || "Lead actor / dancer shown in the attached video reference frames";
  let outfitDetails = "Match the exact hairstyle, facial features, expression, and outfit colors visible in the attached reference tiles";
  let poses = timestamps.map((ts, idx) => ({
    index: idx + 1,
    timestampSec: ts,
    motionDescription: `Recreate full-body pose #${idx + 1} (${ts.toFixed(1)}s) from tile #${idx + 1}, extended smoothly to head-to-toe framing`,
  }));

  if (process.env.E2E_MOCK_PROVIDERS !== "1") {
    try {
      const { provider, modelId } = await resolveTextProvider(ownerId, false);
      const sheetB64 = (await readFile(referenceSheetPath)).toString("base64");
      const visionRes = await provider.generateStructured({
        modelId,
        systemPrompt:
          "You are an animation pose director. Inspect the numbered video contact sheet carefully and describe the exact performer appearance, clothing, and step-by-step body/arm/leg pose for every numbered tile so an illustrator can draw a matching sequential flipbook pose sheet. Return strict JSON.",
        userPrompt: [
          `This contact sheet contains ${totalPoses} sequential video frames (#1 to #${totalPoses}) extracted from ${songOrMovie || "a dance/action clip"}.`,
          `Describe the exact performer's face/hair, clothing colors, and each numbered tile (#1 through #${totalPoses}) pose progression concisely.`,
        ].join("\n"),
        schema: visionPoseSchema,
        attachments: [
          {
            mimeType: "image/png",
            base64Data: sheetB64,
            filename: "pose_reference_sheet.png",
          },
        ],
        timeoutMs: 28_000,
      });

      if (visionRes.data) {
        usedAiVision = true;
        subjectSummary = visionRes.data.subjectSummary;
        outfitDetails = visionRes.data.outfitDetails;
        poses = timestamps.map((ts, idx) => {
          const matched = visionRes.data.poses.find((p) => p.index === idx + 1) ?? visionRes.data.poses[idx];
          return {
            index: idx + 1,
            timestampSec: ts,
            motionDescription:
              matched?.motionDescription ||
              `Match tile #${idx + 1} pose (${ts.toFixed(1)}s) cleanly in full-body view`,
          };
        });
      }
    } catch (err) {
      logger.warn({ err }, "Pose-grid AI vision evaluation skipped; using timestamp reference sheet fallback");
    }
  }

  const chatGptPrompt = buildPoseGridPrompt({
    cols,
    rows,
    artStyle,
    subjectSummary,
    outfitDetails,
    poses,
  });

  return {
    sourceVideoPath,
    referenceSheetPath,
    audioPath,
    durationSeconds: Number(maxDur.toFixed(2)),
    cols,
    rows,
    usedAiVision,
    subjectSummary,
    outfitDetails,
    poses,
    chatGptPrompt,
  };
});
