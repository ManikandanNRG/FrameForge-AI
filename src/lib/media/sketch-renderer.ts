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
export type SketchDrawMode = "lines_color" | "lines_only" | "pencil_color";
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
  focusPoints?: Array<{ x: number; y: number }>;
  progressJsonPath?: string;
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

  if (drawMode === "pencil_color") {
    if (opts.previewOnly || opts.thumbnailOnly) {
      return {
        success: false,
        outputPath: opts.outputVideoPath,
        width: 1080,
        height: 1920,
        error: "Trace preview and WIP thumbnails are not supported for Pencil then Colour mode.",
      };
    }
    const pcScriptPath = path.resolve(process.cwd(), "scripts", "pencil_color_video.py");
    if (!existsSync(pcScriptPath)) {
      return {
        success: false,
        outputPath: opts.outputVideoPath,
        width: 1080,
        height: 1920,
        error: `Missing renderer script at ${pcScriptPath}`,
      };
    }
    const handMap: Record<SketchPointerVariant, string> = {
      plotter: "plotter_head.png",
      hand: "hand_tan.png",
      hand_light: "hand_light.png",
      hand_tan: "hand_tan.png",
      hand_dark: "hand_dark.png",
      feather_pen: "feather_pen.png",
      peacock_feather: "peacock_feather.png",
      clean: "",
    };
    const handFile = handMap[pointer];
    const handPath = handFile ? path.resolve(process.cwd(), "scripts", "assets", "hands", handFile) : "";
    const focusArgs: string[] = [];
    for (const pt of (opts.focusPoints ?? []).slice(0, 6)) {
      if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        const cx = Math.max(0, Math.min(1, pt.x)).toFixed(4);
        const cy = Math.max(0, Math.min(1, pt.y)).toFixed(4);
        focusArgs.push("--focus", `${cx},${cy}`);
      }
    }
    const pcArgs = [
      ...(pythonBin === "py" ? ["-3"] : []),
      pcScriptPath,
      "--input", opts.inputImagePath,
      "--output", opts.outputVideoPath,
      "--duration", String(duration),
      "--fps", String(fps),
      "--ffmpeg", ffmpegBin,
      ...(handPath && existsSync(handPath) ? ["--hand", handPath] : []),
      ...focusArgs,
      ...(opts.progressJsonPath ? ["--progress-json", opts.progressJsonPath] : []),
    ];
    const pcRes = await new Promise<{ code: number; stderr: string }>((resolve) => {
      const child = spawn(pythonBin, pcArgs, { windowsHide: true });
      let stderr = "";
      child.stderr.on("data", (d) => {
        stderr += d.toString();
      });
      child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
      child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
    });
    if (pcRes.code !== 0 || !existsSync(opts.outputVideoPath)) {
      return {
        success: false,
        outputPath: opts.outputVideoPath,
        width: 1080,
        height: 1920,
        error: pcRes.stderr.slice(-600) || "Pencil then Colour render failed.",
      };
    }
    const pcProbe = (await probeMedia(opts.outputVideoPath)) as Record<string, Record<string, unknown>> | null;
    const pcDur = pcProbe?.format ? Number(pcProbe.format.duration) : duration;
    return {
      success: true,
      outputPath: opts.outputVideoPath,
      width: 1080,
      height: 1920,
      durationSeconds: Number.isFinite(pcDur) && pcDur > 0 ? Math.round(pcDur * 100) / 100 : duration,
    };
  }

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

export type FlipbookStyle = "desk_cards" | "thumb_flip" | "cutout_puppets" | "solo_stickman";
export type FlipbookPadShape = "wide_horizontal" | "tall_portrait";
export type FlipbookArtStyle =
  | "flat_comic"
  | "pencil_ink"
  | "color_pencil"
  | "oil_paint"
  | "oil_paint_warm"
  | "oil_paint_gfpgan"
  | "paper_sketch_blank"
  | "stickman";
export type FlipbookStickmanType =
  | "classic_hollow"
  | "cap_mascot"
  | "hiphop_thin"
  | "sketch_mannequin"
  | "solid_line";
export type FlipbookAudioMode = "song_and_flip" | "song_only" | "paper_asmr" | "custom_audio" | "mute";
export type FlipbookAudioSyncMode = "sync_to_dance" | "from_start" | "loop_full";
export type FlipbookIsolationBackend = "legacy" | "sam2";
export type FlipbookStudioBg = "warm_spotlight" | "indigo_studio";
export type FlipbookFaceStyle = "drawn" | "ghibli_painted" | "minimal_clean";
export type FlipbookCostumePalette = "original" | "emerald_gold" | "crimson_rose" | "royal_violet" | "warm_saffron" | "peacock_teal";

export interface Sam2ShotClick {
  shotIndex: number;
  xNorm: number;
  yNorm: number;
  skip?: boolean;
}

export interface DetectedFlipbookShot {
  shotIndex: number;
  startFrame: number;
  endFrame: number;
  frameCount: number;
  startSec: number;
  endSec: number;
  previewImagePath: string;
  width: number;
  height: number;
}

export interface DetectFlipbookShotsOptions {
  inputVideoPath: string;
  outputJsonPath: string;
  previewDir: string;
  startSec?: number;
  endSec?: number;
  flipFps?: number;
  cropBottomPercent?: number;
}

export interface DetectFlipbookShotsResult {
  success: boolean;
  frameCount: number;
  width: number;
  height: number;
  flipFps: number;
  shots: DetectedFlipbookShot[];
  error?: string;
}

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
  isolationBackend?: FlipbookIsolationBackend;
  sam2Clicks?: Sam2ShotClick[];
  sam2ChunkFrames?: number;
  progressJsonPath?: string;
  studioBg?: FlipbookStudioBg;
  faceStyle?: FlipbookFaceStyle;
  costumePalette?: FlipbookCostumePalette;
  stickmanType?: FlipbookStickmanType;
  stickmanShowFace?: boolean;
  audioSyncMode?: FlipbookAudioSyncMode;
  audioOffsetSec?: number;
  onSpawn?: (pid: number | undefined, killTree: () => void) => void;
}

/**
 * Spawns `scripts/sketch_flipbook.py --detect-shots-json` to split camera cuts
 * and extract one preview frame per shot for one-click-per-shot SAM 2 tracking.
 */
export async function detectFlipbookShots(
  opts: DetectFlipbookShotsOptions,
): Promise<DetectFlipbookShotsResult> {
  const pythonBin = findPython();
  if (!pythonBin) {
    return {
      success: false,
      frameCount: 0,
      width: 0,
      height: 0,
      flipFps: opts.flipFps ?? 10,
      shots: [],
      error: "Python 3 executable not found on system PATH.",
    };
  }

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    return {
      success: false,
      frameCount: 0,
      width: 0,
      height: 0,
      flipFps: opts.flipFps ?? 10,
      shots: [],
      error: "FFmpeg binary not found on system.",
    };
  }

  const scriptPath = path.resolve(process.cwd(), "scripts", "sketch_flipbook.py");
  if (!existsSync(scriptPath)) {
    return {
      success: false,
      frameCount: 0,
      width: 0,
      height: 0,
      flipFps: opts.flipFps ?? 10,
      shots: [],
      error: `Missing flipbook script at ${scriptPath}`,
    };
  }

  await mkdir(path.dirname(opts.outputJsonPath), { recursive: true });
  await mkdir(opts.previewDir, { recursive: true });

  const startSec = Math.max(0, opts.startSec ?? 0);
  const endSec = Math.max(startSec + 2, opts.endSec ?? 12);
  const flipFps = Math.max(3, Math.min(15, opts.flipFps ?? 10));

  const pyArgs = [
    ...(pythonBin === "py" ? ["-3"] : []),
    scriptPath,
    "--input-video", opts.inputVideoPath,
    "--start-sec", String(startSec),
    "--end-sec", String(endSec),
    "--flip-fps", String(flipFps),
    "--crop-bottom", ((Math.max(0, Math.min(28, opts.cropBottomPercent ?? 8))) / 100).toFixed(3),
    "--ffmpeg", ffmpegBin,
    "--detect-shots-json", opts.outputJsonPath,
    "--detect-shots-dir", opts.previewDir,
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

  if (result.code !== 0 || !existsSync(opts.outputJsonPath)) {
    return {
      success: false,
      frameCount: 0,
      width: 0,
      height: 0,
      flipFps,
      shots: [],
      error: result.stderr.slice(-600) || "Shot detection failed.",
    };
  }

  const { readFile } = await import("node:fs/promises");
  const raw = JSON.parse(await readFile(opts.outputJsonPath, "utf-8")) as {
    frameCount?: number;
    width?: number;
    height?: number;
    flipFps?: number;
    shots?: DetectedFlipbookShot[];
  };
  return {
    success: true,
    frameCount: Number(raw.frameCount ?? 0),
    width: Number(raw.width ?? 0),
    height: Number(raw.height ?? 0),
    flipFps: Number(raw.flipFps ?? flipFps),
    shots: Array.isArray(raw.shots) ? raw.shots : [],
  };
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
  const studioBg: FlipbookStudioBg = opts.studioBg === "indigo_studio" ? "indigo_studio" : "warm_spotlight";
  const faceStyle: FlipbookFaceStyle =
    opts.faceStyle === "ghibli_painted" || opts.faceStyle === "minimal_clean" || opts.faceStyle === "drawn"
      ? opts.faceStyle
      : opts.anonymizeFace
      ? "minimal_clean"
      : "drawn";
  const costumePalette: FlipbookCostumePalette = opts.costumePalette ?? "original";
  const stickmanType: FlipbookStickmanType = opts.stickmanType ?? "classic_hollow";
  const stickmanShowFace = opts.stickmanShowFace !== false;
  const audioSyncMode: FlipbookAudioSyncMode =
    opts.audioSyncMode === "sync_to_dance" || opts.audioSyncMode === "loop_full"
      ? opts.audioSyncMode
      : "from_start";
  const audioOffsetSec = Number.isFinite(opts.audioOffsetSec)
    ? Math.max(-30, Math.min(30, Number(opts.audioOffsetSec)))
    : 0;

  let lyricsFilePath: string | undefined;
  if (opts.pageLyrics && opts.pageLyrics.trim()) {
    const { writeFile } = await import("node:fs/promises");
    lyricsFilePath = path.join(path.dirname(opts.outputPath), "lyrics_spec.txt");
    await writeFile(lyricsFilePath, opts.pageLyrics.trim(), "utf-8");
  }

  const isolationBackend: FlipbookIsolationBackend = opts.isolationBackend === "sam2" ? "sam2" : "legacy";
  let sam2ClicksFilePath: string | undefined;
  if (isolationBackend === "sam2" && opts.sam2Clicks && opts.sam2Clicks.length > 0) {
    const { writeFile } = await import("node:fs/promises");
    sam2ClicksFilePath = path.join(path.dirname(opts.outputPath), "sam2_clicks.json");
    await writeFile(sam2ClicksFilePath, JSON.stringify({ clicks: opts.sam2Clicks }), "utf-8");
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
    "--isolation-backend", isolationBackend,
    ...(sam2ClicksFilePath ? ["--sam2-clicks-json", sam2ClicksFilePath] : []),
    ...(opts.sam2ChunkFrames ? ["--sam2-chunk-frames", String(Math.max(4, Math.round(opts.sam2ChunkFrames)))] : []),
    "--studio-bg", studioBg,
    "--face-style", faceStyle,
    "--costume-palette", costumePalette,
    "--stickman-type", stickmanType,
    "--stickman-show-face", stickmanShowFace ? "1" : "0",
    "--audio-sync", audioSyncMode,
    "--audio-offset-sec", String(audioOffsetSec),
    ...(opts.progressJsonPath ? ["--progress-json", opts.progressJsonPath] : []),
    "--ffmpeg", ffmpegBin,
    ...(opts.previewOnly ? ["--preview-only"] : []),
  ];

  const result = await new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawn(pythonBin, pyArgs, { windowsHide: true });
    if (opts.onSpawn) {
      const killTree = () => {
        try {
          if (process.platform === "win32" && typeof child.pid === "number") {
            spawn("taskkill", ["/F", "/T", "/PID", String(child.pid)], {
              stdio: "ignore",
              windowsHide: true,
            });
          } else {
            child.kill("SIGKILL");
          }
        } catch {}
      };
      opts.onSpawn(child.pid, killTree);
    }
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
