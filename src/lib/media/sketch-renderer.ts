import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { findFfmpeg, probeMedia } from "@/lib/edit/ffmpeg";

export type SketchRendererStyle = "plotter" | "hand" | "clean";
export type SketchPointerVariant =
  | "plotter"
  | "hand"
  | "hand_light"
  | "hand_tan"
  | "hand_dark"
  | "feather_pen"
  | "peacock_feather"
  | "clean";
export type SketchAspectRatio = "9:16" | "16:9" | "1:1";
export type SketchFitMode = "contain" | "cover";
export type SketchSurface = "paper" | "whiteboard" | "chalkboard";
export type SketchDrawMode = "lines_color" | "lines_only";
export type SketchDrawSequence = "full_bw_then_color" | "vignette_by_vignette";
export type SketchColorOrder = "subject_first" | "background_first" | "sweep";
export type SketchPenHold = "light" | "medium" | "strong";
export type SketchAudioStyle = "plotter" | "marker" | "chalk" | "mute" | "custom_audio";
export type SketchThumbnailStyle = "eyes_wip" | "diagonal_split" | "color_spotlight" | "hero_color_bloom";
export type SketchOpeningHook = "none" | "reverse_erase" | "robotic_angles" | "confetti_crunch" | "compare_wipe";

export const SKETCH_ASPECT_DIMENSIONS: Record<SketchAspectRatio, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};

export interface RenderProgressiveSketchOptions {
  inputImagePath: string;
  outputVideoPath: string;
  style?: SketchRendererStyle;
  pointer?: SketchPointerVariant;
  aspect?: SketchAspectRatio;
  fitMode?: SketchFitMode;
  surface?: SketchSurface;
  drawMode?: SketchDrawMode;
  drawSequence?: SketchDrawSequence;
  colorOrder?: SketchColorOrder;
  penHold?: SketchPenHold;
  linesRatio?: number;
  durationSeconds?: number;
  fps?: number;
  includeAudio?: boolean;
  audioStyle?: SketchAudioStyle;
  customAudioPath?: string;
  previewOnly?: boolean;
  thumbnailOnly?: boolean;
  thumbStyle?: SketchThumbnailStyle;
  openingHook?: SketchOpeningHook;
}

export interface RenderProgressiveSketchResult {
  success: boolean;
  outputPath: string;
  width: number;
  height: number;
  durationSeconds?: number;
  error?: string;
}

/** Resolves a working Python 3 executable on Windows/Linux hosts. */
export function findPython(): string | null {
  const candidates = [process.env.PYTHON_PATH, "python", "python3", "py"];
  for (const cmd of candidates) {
    if (!cmd) continue;
    try {
      const checkArgs = cmd === "py" ? ["-3", "--version"] : ["--version"];
      const res = spawnSync(cmd, checkArgs, { stdio: "ignore" });
      if (res.status === 0) return cmd;
    } catch {}
  }
  return null;
}

/**
 * Spawns `scripts/sketch_renderer.py` to convert ANY uploaded image into a
 * 1080p progressive contour-stroke + color-bloom MP4 (or fast 4-panel trace preview PNG).
 */
export async function renderProgressiveSketchVideo(
  opts: RenderProgressiveSketchOptions,
): Promise<RenderProgressiveSketchResult> {
  const aspect: SketchAspectRatio = opts.aspect ?? "9:16";
  const dims = SKETCH_ASPECT_DIMENSIONS[aspect] ?? SKETCH_ASPECT_DIMENSIONS["9:16"];

  const pythonBin = findPython();
  if (!pythonBin) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      width: dims.width,
      height: dims.height,
      error: "Python 3 executable not found on system PATH.",
    };
  }

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      width: dims.width,
      height: dims.height,
      error: "FFmpeg binary not found on system.",
    };
  }

  const scriptPath = path.resolve(process.cwd(), "scripts", "sketch_renderer.py");
  if (!existsSync(scriptPath)) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      width: dims.width,
      height: dims.height,
      error: `Missing renderer script at ${scriptPath}`,
    };
  }

  await mkdir(path.dirname(opts.outputVideoPath), { recursive: true });

  const duration = Math.max(8, Math.min(120, opts.durationSeconds ?? 50));
  const fps = Math.max(15, Math.min(60, opts.fps ?? 30));
  const pointer: SketchPointerVariant = opts.pointer ?? opts.style ?? "plotter";
  const fitMode: SketchFitMode = opts.fitMode ?? "contain";
  const surface: SketchSurface = opts.surface ?? "paper";
  const drawMode: SketchDrawMode = opts.drawMode ?? "lines_color";
  const drawSequence: SketchDrawSequence = opts.drawSequence ?? "full_bw_then_color";
  const colorOrder: SketchColorOrder = opts.colorOrder ?? "subject_first";
  const penHold: SketchPenHold = opts.penHold ?? "medium";
  const linesRatio = Math.max(0.35, Math.min(0.85, opts.linesRatio ?? 0.6));
  const audioStyle: SketchAudioStyle =
    opts.audioStyle ??
    (opts.includeAudio === false
      ? "mute"
      : surface === "chalkboard"
      ? "chalk"
      : pointer === "plotter"
      ? "plotter"
      : "marker");

  const pyArgs = [
    ...(pythonBin === "py" ? ["-3"] : []),
    scriptPath,
    "--input", opts.inputImagePath,
    "--output", opts.outputVideoPath,
    "--pointer", pointer,
    "--aspect", aspect,
    "--fit", fitMode,
    "--surface", surface,
    "--draw-mode", drawMode,
    "--draw-sequence", drawSequence,
    "--color-order", colorOrder,
    "--pen-hold", penHold,
    "--lines-ratio", String(linesRatio),
    "--duration", String(duration),
    "--fps", String(fps),
    "--audio-style", audioStyle,
    ...(audioStyle === "custom_audio" && opts.customAudioPath
      ? ["--custom-audio", opts.customAudioPath]
      : []),
    "--ffmpeg", ffmpegBin,
    ...(opts.previewOnly ? ["--preview-only"] : []),
    ...(opts.thumbnailOnly ? ["--thumbnail-only", "--thumb-style", opts.thumbStyle ?? "eyes_wip"] : []),
    ...(!opts.previewOnly && !opts.thumbnailOnly && opts.openingHook ? ["--opening-hook", opts.openingHook] : []),
  ];

  const result = await new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawn(pythonBin, pyArgs, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });

  if (result.code !== 0 || !existsSync(opts.outputVideoPath)) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      width: dims.width,
      height: dims.height,
      error: result.stderr.slice(-600) || "Progressive sketch render failed.",
    };
  }

  if (opts.previewOnly || opts.thumbnailOnly) {
    return {
      success: true,
      outputPath: opts.outputVideoPath,
      width: dims.width,
      height: dims.height,
    };
  }

  const probe = (await probeMedia(opts.outputVideoPath)) as Record<string, Record<string, unknown>> | null;
  const probedDur = probe?.format ? Number(probe.format.duration) : duration;

  return {
    success: true,
    outputPath: opts.outputVideoPath,
    width: dims.width,
    height: dims.height,
    durationSeconds: Number.isFinite(probedDur) && probedDur > 0 ? Math.round(probedDur * 100) / 100 : duration,
  };
}

export type FlipbookStyle = "desk_cards" | "thumb_flip" | "cutout_puppets";
export type FlipbookPadShape = "wide_horizontal" | "tall_portrait";
export type FlipbookArtStyle = "flat_comic" | "pencil_ink" | "color_pencil" | "oil_paint";
export type FlipbookAudioMode = "song_and_flip" | "song_only" | "paper_asmr" | "custom_audio" | "mute";

export interface RenderFlipbookOptions {
  outputPath: string;
  inputVideoPath?: string;
  inputGridPath?: string;
  gridCols?: number;
  gridRows?: number;
  startSec?: number;
  endSec?: number;
  flipFps?: number;
  flipStyle?: FlipbookStyle;
  artStyle?: FlipbookArtStyle;
  aspect?: SketchAspectRatio;
  isolateSubject?: boolean;
  anonymizeFace?: boolean;
  includeIntro?: boolean;
  coverPhotoHook?: boolean;
  pageLyrics?: string;
  padShape?: FlipbookPadShape;
  cropBottomPercent?: number;
  audioMode?: FlipbookAudioMode;
  customAudioPath?: string;
  previewOnly?: boolean;
}

/**
 * Spawns `scripts/sketch_flipbook.py` to convert an uploaded song/dance video slice
 * OR AI multi-pose action sheet into a numbered Desk Card / Thumb-Flip stop-motion MP4 (or 4-card PNG preview).
 */
export async function renderFlipbookVideo(
  opts: RenderFlipbookOptions,
): Promise<RenderProgressiveSketchResult> {
  const aspect: SketchAspectRatio = opts.aspect ?? "9:16";
  const dims = SKETCH_ASPECT_DIMENSIONS[aspect] ?? SKETCH_ASPECT_DIMENSIONS["9:16"];

  const pythonBin = findPython();
  if (!pythonBin) {
    return {
      success: false,
      outputPath: opts.outputPath,
      width: dims.width,
      height: dims.height,
      error: "Python 3 executable not found on system PATH.",
    };
  }

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    return {
      success: false,
      outputPath: opts.outputPath,
      width: dims.width,
      height: dims.height,
      error: "FFmpeg binary not found on system.",
    };
  }

  const scriptPath = path.resolve(process.cwd(), "scripts", "sketch_flipbook.py");
  if (!existsSync(scriptPath)) {
    return {
      success: false,
      outputPath: opts.outputPath,
      width: dims.width,
      height: dims.height,
      error: `Missing flipbook script at ${scriptPath}`,
    };
  }

  await mkdir(path.dirname(opts.outputPath), { recursive: true });

  const startSec = Math.max(0, opts.startSec ?? 0);
  const endSec = Math.max(startSec + 2, opts.endSec ?? 12);
  const flipFps = Math.max(3, Math.min(15, opts.flipFps ?? 8));
  const flipStyle: FlipbookStyle = opts.flipStyle ?? "desk_cards";
  const artStyle: FlipbookArtStyle = opts.artStyle ?? "flat_comic";
  const audioMode: FlipbookAudioMode = opts.audioMode ?? "song_and_flip";

  let lyricsFilePath: string | undefined;
  if (opts.pageLyrics && opts.pageLyrics.trim()) {
    const { writeFile } = await import("node:fs/promises");
    lyricsFilePath = path.join(path.dirname(opts.outputPath), "lyrics_spec.txt");
    await writeFile(lyricsFilePath, opts.pageLyrics.trim(), "utf-8");
  }

  const pyArgs = [
    ...(pythonBin === "py" ? ["-3"] : []),
    scriptPath,
    ...(opts.inputVideoPath ? ["--input-video", opts.inputVideoPath] : []),
    ...(opts.inputGridPath
      ? [
          "--input-grid",
          opts.inputGridPath,
          "--grid-cols",
          String(opts.gridCols ?? 3),
          "--grid-rows",
          String(opts.gridRows ?? 2),
        ]
      : []),
    "--output", opts.outputPath,
    "--start-sec", String(startSec),
    "--end-sec", String(endSec),
    "--flip-fps", String(flipFps),
    "--flip-style", flipStyle,
    "--art-style", artStyle,
    "--aspect", aspect,
    "--isolate-subject", opts.isolateSubject === false ? "0" : "1",
    "--anonymize-face", opts.anonymizeFace === false ? "0" : "1",
    "--include-intro", opts.includeIntro === false ? "0" : "1",
    "--cover-photo-hook", opts.coverPhotoHook === false ? "0" : "1",
    "--pad-shape", opts.padShape ?? "wide_horizontal",
    ...(lyricsFilePath ? ["--lyrics-file", lyricsFilePath] : []),
    "--crop-bottom", ((Math.max(0, Math.min(28, opts.cropBottomPercent ?? 8))) / 100).toFixed(3),
    "--audio-mode", audioMode,
    ...(opts.customAudioPath && audioMode !== "paper_asmr" && audioMode !== "mute"
      ? ["--custom-audio", opts.customAudioPath]
      : []),
    "--ffmpeg", ffmpegBin,
    ...(opts.previewOnly ? ["--preview-only"] : []),
  ];

  const result = await new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawn(pythonBin, pyArgs, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });

  if (result.code !== 0 || !existsSync(opts.outputPath)) {
    return {
      success: false,
      outputPath: opts.outputPath,
      width: dims.width,
      height: dims.height,
      error: result.stderr.slice(-600) || "Flipbook render failed.",
    };
  }

  if (opts.previewOnly) {
    return {
      success: true,
      outputPath: opts.outputPath,
      width: dims.width,
      height: dims.height,
    };
  }

  const probe = (await probeMedia(opts.outputPath)) as Record<string, Record<string, unknown>> | null;
  const probedDur = probe?.format ? Number(probe.format.duration) : endSec - startSec;

  return {
    success: true,
    outputPath: opts.outputPath,
    width: dims.width,
    height: dims.height,
    durationSeconds: Number.isFinite(probedDur) && probedDur > 0 ? Math.round(probedDur * 100) / 100 : endSec - startSec,
  };
}
