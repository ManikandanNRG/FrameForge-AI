import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { findFfmpeg, probeMedia } from "@/lib/edit/ffmpeg";

export type SketchRendererStyle = "plotter" | "hand" | "clean";

export interface RenderProgressiveSketchOptions {
  inputImagePath: string;
  outputVideoPath: string;
  style?: SketchRendererStyle;
  durationSeconds?: number;
  fps?: number;
  includeAudio?: boolean;
}

export interface RenderProgressiveSketchResult {
  success: boolean;
  outputPath: string;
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
 * 1080x1920 9:16 progressive contour-stroke + color-bloom MP4.
 */
export async function renderProgressiveSketchVideo(
  opts: RenderProgressiveSketchOptions,
): Promise<RenderProgressiveSketchResult> {
  const pythonBin = findPython();
  if (!pythonBin) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      error: "Python 3 executable not found on system PATH.",
    };
  }

  const ffmpegBin = findFfmpeg();
  if (!ffmpegBin) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      error: "FFmpeg binary not found on system.",
    };
  }

  const scriptPath = path.resolve(process.cwd(), "scripts", "sketch_renderer.py");
  if (!existsSync(scriptPath)) {
    return {
      success: false,
      outputPath: opts.outputVideoPath,
      error: `Missing renderer script at ${scriptPath}`,
    };
  }

  await mkdir(path.dirname(opts.outputVideoPath), { recursive: true });

  const duration = Math.max(10, Math.min(90, opts.durationSeconds ?? 50));
  const fps = Math.max(15, Math.min(60, opts.fps ?? 30));
  const style: SketchRendererStyle = opts.style ?? "plotter";
  const audioFlag = opts.includeAudio !== false ? "1" : "0";

  const pyArgs = [
    ...(pythonBin === "py" ? ["-3"] : []),
    scriptPath,
    "--input", opts.inputImagePath,
    "--output", opts.outputVideoPath,
    "--style", style,
    "--duration", String(duration),
    "--fps", String(fps),
    "--audio", audioFlag,
    "--ffmpeg", ffmpegBin,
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
      error: result.stderr.slice(-600) || "Progressive sketch render failed.",
    };
  }

  const probe = (await probeMedia(opts.outputVideoPath)) as Record<string, Record<string, unknown>> | null;
  const probedDur = probe?.format ? Number(probe.format.duration) : duration;

  return {
    success: true,
    outputPath: opts.outputVideoPath,
    durationSeconds: Number.isFinite(probedDur) && probedDur > 0 ? Math.round(probedDur * 100) / 100 : duration,
  };
}
