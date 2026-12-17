import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Timeline, TimelineItem } from "./timeline";
import { framesToSeconds, itemDurationSeconds } from "./timeline";

/**
 * Phase 4: FFmpeg rendering via the local companion model.
 * For localhost Phase 0/1-4 we spawn FFmpeg directly; the companion abstraction
 * wraps this when going online (spec §10.7).
 *
 * NEVER concatenates untrusted strings into shell commands.
 * All arguments are passed as arrays (spec §6.6.5).
 */

export function findFfmpeg(): string | null {
  const candidates = [
    process.env.FFMPEG_PATH,
    "C:\\ffmpeg-9.0.2-essentials_build\\bin\\ffmpeg.exe",
    "C:\\ffmpeg\\bin\\ffmpeg.exe",
    "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
  ];
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  // Check if global 'ffmpeg' is accessible in system PATH
  try {
    const { spawnSync } = require("node:child_process");
    const res = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" });
    if (res.status === 0) return "ffmpeg";
  } catch {}
  return null;
}

export function findFfprobe(): string | null {
  const candidates = [
    process.env.FFPROBE_PATH,
    "C:\\ffmpeg-9.0.2-essentials_build\\bin\\ffprobe.exe",
    "C:\\ffmpeg\\bin\\ffprobe.exe",
    "C:\\Program Files\\ffmpeg\\bin\\ffprobe.exe",
  ];
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  // Check if global 'ffprobe' is accessible in system PATH
  try {
    const { spawnSync } = require("node:child_process");
    const res = spawnSync("ffprobe", ["-version"], { stdio: "ignore" });
    if (res.status === 0) return "ffprobe";
  } catch {}
  return null;
}

function runProcess(bin: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    const proc = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d: Buffer) => { stdout += d.toString(); });
    proc.stderr.on("data", (d: Buffer) => { stderr += d.toString(); });
    proc.on("close", (code) => resolve({ stdout, stderr, code: code ?? 1 }));
  });
}

/** Probe a media file; returns parsed JSON or null on failure. */
export async function probeMedia(filePath: string): Promise<Record<string, unknown> | null> {
  const bin = findFfprobe();
  if (!bin) return null;
  const result = await runProcess(bin, [
    "-v", "quiet", "-print_format", "json",
    "-show_format", "-show_streams", filePath,
  ]);
  if (result.code !== 0) return null;
  try { return JSON.parse(result.stdout); } catch { return null; }
}

export interface RenderOptions {
  outputPath: string;
  width?: number;
  height?: number;
  fps?: number;
  videoBitrate?: string;
  audioBitrate?: string;
  enhanceAsmrAudio?: boolean;
  onProgress?: (pct: number) => void;
}

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);

function isImagePath(p: string): boolean {
  return IMAGE_EXTS.has(path.extname(p).toLowerCase());
}

/** Chain FFmpeg atempo filters cleanly for any speed in [0.25 .. 4.0]. */
export function buildAtempoChain(speed: number): string {
  const s = Math.max(0.25, Math.min(4.0, speed || 1));
  if (Math.abs(s - 1) < 0.005) return "";
  const stages: string[] = [];
  let rem = s;
  while (rem > 2.0) {
    stages.push("atempo=2.0");
    rem /= 2.0;
  }
  while (rem < 0.5) {
    stages.push("atempo=0.5");
    rem /= 0.5;
  }
  stages.push(`atempo=${rem.toFixed(4)}`);
  return `,${stages.join(",")}`;
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\r?\n/g, " ");
}

function resolveDrawtextFontOption(): string {
  const winFonts = [
    "C:\\Windows\\Fonts\\arialbd.ttf",
    "C:\\Windows\\Fonts\\arial.ttf",
    "C:\\Windows\\Fonts\\segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
  ];
  for (const f of winFonts) {
    if (existsSync(f)) {
      const escaped = f.replace(/\\/g, "/").replace(/:/g, "\\:");
      return `:fontfile='${escaped}'`;
    }
  }
  return "";
}

export interface TimelineBuildResult {
  args: string[];
  totalDurationSeconds: number;
}

/**
 * Pure FFmpeg multi-track argument builder supporting V1 video/still clips,
 * speed control, aspect contain/cover, color eq, transitions, AUDIO song mixing,
 * and TEXT overlay burn-in via filter_complex.
 */
export function buildTimelineFfmpegArgs(
  timeline: Timeline,
  opts: RenderOptions,
  audioPresenceByVideoIndex: boolean[],
): TimelineBuildResult {
  const videoTrack = timeline.tracks.find((t) => t.type === "VIDEO");
  const audioTracks = timeline.tracks.filter((t) => t.type === "AUDIO");
  const textTracks = timeline.tracks.filter((t) => t.type === "TEXT");

  const videoItems = videoTrack?.items ?? [];
  const textItems = textTracks.flatMap((t) => t.items).filter((t) => Boolean(t.textContent?.trim()));

  const fps = opts.fps ?? timeline.frameRate;
  const w = opts.width ?? timeline.width;
  const h = opts.height ?? timeline.height;

  const args: string[] = ["-y"];
  const filterParts: string[] = [];

  // 1. Add video / still inputs
  const clipDurations: number[] = [];
  for (let i = 0; i < videoItems.length; i++) {
    const item = videoItems[i]!;
    const outDur = itemDurationSeconds(item, fps);
    clipDurations.push(outDur);

    const isImg = item.mediaKind === "image" || isImagePath(item.storagePath);
    if (isImg) {
      args.push("-loop", "1", "-t", outDur.toFixed(3), "-i", item.storagePath);
    } else {
      args.push("-i", item.storagePath);
    }
  }

  const totalVideoSec = clipDurations.reduce((sum, d) => sum + d, 0);
  const audioItems = audioTracks
    .flatMap((t) => t.items)
    .filter((a) => Boolean(a.storagePath) && (a.volume ?? 1) > 0 && framesToSeconds(a.timelineStartFrames, fps) < totalVideoSec - 0.02);

  // 2. Add audio track inputs (songs / BGM / voiceover)
  for (const aItem of audioItems) {
    if (aItem.loop) {
      args.push("-stream_loop", "-1");
    }
    args.push("-i", aItem.storagePath);
  }

  // 3. Build normalized video + video-audio streams for each V1 item
  const concatPairs: string[] = [];
  for (let i = 0; i < videoItems.length; i++) {
    const item = videoItems[i]!;
    const inSec = framesToSeconds(item.sourceInFrames, fps);
    const outSec = framesToSeconds(item.sourceOutFrames, fps);
    const spd = Math.max(0.25, Math.min(4.0, item.speed ?? 1));
    const outDur = clipDurations[i]!;
    const isImg = item.mediaKind === "image" || isImagePath(item.storagePath);

    const fitFilter =
      item.fitMode === "cover"
        ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
        : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black`;

    const eqParts: string[] = [];
    const br = item.brightness ?? 0;
    const ct = item.contrast ?? 1;
    const sat = item.saturation ?? 1;
    if (Math.abs(br) > 0.01 || Math.abs(ct - 1) > 0.01 || Math.abs(sat - 1) > 0.01) {
      eqParts.push(`eq=brightness=${br.toFixed(2)}:contrast=${ct.toFixed(2)}:saturation=${sat.toFixed(2)}`);
    }

    const fadeParts: string[] = [];
    const fInFrames = item.fadeInFrames || (item.transitionIn === "fade" || item.transitionIn === "dissolve" ? (item.transitionDurationFrames || Math.round(fps * 0.5)) : 0);
    const fOutFrames = item.fadeOutFrames || (item.transitionOut === "fade" || item.transitionOut === "dissolve" ? (item.transitionDurationFrames || Math.round(fps * 0.5)) : 0);
    const fInSec = Math.min(outDur * 0.45, framesToSeconds(fInFrames, fps));
    const fOutSec = Math.min(outDur * 0.45, framesToSeconds(fOutFrames, fps));
    if (fInSec > 0.04) fadeParts.push(`fade=t=in:st=0:d=${fInSec.toFixed(3)}`);
    if (fOutSec > 0.04) fadeParts.push(`fade=t=out:st=${Math.max(0, outDur - fOutSec).toFixed(3)}:d=${fOutSec.toFixed(3)}`);

    const vBase = isImg
      ? `[${i}:v]trim=duration=${outDur.toFixed(3)},setpts=PTS-STARTPTS`
      : `[${i}:v]trim=start=${inSec.toFixed(3)}:end=${outSec.toFixed(3)},setpts=(PTS-STARTPTS)/${spd.toFixed(4)}`;

    const vChain = [vBase, fitFilter, `fps=${fps}`, "setsar=1", "format=yuv420p", ...eqParts, ...fadeParts].join(",");
    filterParts.push(`${vChain}[v${i}]`);

    const hasAudio = !isImg && Boolean(audioPresenceByVideoIndex[i]);
    const vol = item.volume ?? 1;
    if (hasAudio && vol > 0.005) {
      const aFadeParts: string[] = [];
      if (fInSec > 0.04) aFadeParts.push(`afade=t=in:st=0:d=${fInSec.toFixed(3)}`);
      if (fOutSec > 0.04) aFadeParts.push(`afade=t=out:st=${Math.max(0, outDur - fOutSec).toFixed(3)}:d=${fOutSec.toFixed(3)}`);
      const aTempo = buildAtempoChain(spd);
      const aChain =
        `[${i}:a]atrim=start=${inSec.toFixed(3)}:end=${outSec.toFixed(3)},asetpts=PTS-STARTPTS${aTempo},` +
        `volume=${vol.toFixed(2)}${aFadeParts.length ? "," + aFadeParts.join(",") : ""},` +
        `aformat=sample_rates=44100:channel_layouts=stereo[va${i}]`;
      filterParts.push(aChain);
    } else {
      filterParts.push(`anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${outDur.toFixed(3)}[va${i}]`);
    }

    concatPairs.push(`[v${i}][va${i}]`);
  }

  filterParts.push(`${concatPairs.join("")}concat=n=${videoItems.length}:v=1:a=1[vcat][acat]`);

  // 4. Burn TEXT overlays cleanly onto [vcat] -> [vout]
  let videoOutLabel = "[vcat]";
  if (textItems.length > 0) {
    const fontOpt = resolveDrawtextFontOption();
    const dtChain: string[] = [];
    for (const tItem of textItems) {
      const st = tItem.textStyle ?? { fontSize: 52, color: "#FFFFFF", bgColor: "#000000", bgOpacity: 0.55, position: "bottom" as const };
      const tStart = Math.max(0, framesToSeconds(tItem.timelineStartFrames, fps));
      const tEnd = Math.min(Math.max(tStart + 0.1, tStart + itemDurationSeconds(tItem, fps)), totalVideoSec + 0.05);
      const yExpr =
        st.position === "top"
          ? "h*0.10"
          : st.position === "center"
          ? "(h-text_h)/2"
          : "h*0.80-text_h";
      const safeText = escapeDrawtext(tItem.textContent ?? "");
      const boxStr = st.bgOpacity > 0.02 ? `:box=1:boxcolor=${st.bgColor}@${st.bgOpacity.toFixed(2)}:boxborderw=16` : "";
      const scaledFont = Math.max(18, Math.round(st.fontSize * (w / 1080)));
      dtChain.push(
        `drawtext=text='${safeText}'${fontOpt}:fontsize=${scaledFont}:fontcolor=${st.color}:borderw=2:bordercolor=black@0.65${boxStr}:x=(w-text_w)/2:y=${yExpr}:enable='between(t,${tStart.toFixed(3)},${tEnd.toFixed(3)})'`,
      );
    }
    filterParts.push(`[vcat]${dtChain.join(",")}[vout]`);
    videoOutLabel = "[vout]";
  }

  // 5. Mix optional AUDIO song/music tracks cleanly with [acat] -> [aout]
  const anyActiveVideoAudio = videoItems.some((it, i) => !(it.mediaKind === "image" || isImagePath(it.storagePath)) && audioPresenceByVideoIndex[i] && (it.volume ?? 1) > 0.005);
  const asmrEq =
    opts.enhanceAsmrAudio && anyActiveVideoAudio
      ? ",highpass=f=45,acompressor=threshold=-20dB:ratio=2.8:attack=4:release=70,treble=g=5:f=6000:w=1.2,bass=g=2.5:f=110:w=0.8,loudnorm=I=-15:TP=-0.3:LRA=11"
      : "";

  let audioOutLabel = "[acat]";
  if (audioItems.length > 0) {
    const mixInputs: string[] = ["[acat]"];
    for (let k = 0; k < audioItems.length; k++) {
      const aItem = audioItems[k]!;
      const inIdx = videoItems.length + k;
      const aStartSec = Math.max(0, framesToSeconds(aItem.timelineStartFrames, fps));
      const aInSec = framesToSeconds(aItem.sourceInFrames, fps);
      const aOutSec = framesToSeconds(aItem.sourceOutFrames, fps);
      const spd = Math.max(0.25, Math.min(4.0, aItem.speed ?? 1));
      const maxRemaining = Math.max(0.1, totalVideoSec - aStartSec);
      const rawClipDur = Math.max(0.1, (aOutSec - aInSec) / spd);
      const effectiveDur = aItem.loop ? maxRemaining : Math.min(rawClipDur, maxRemaining);

      const fInSec = Math.min(effectiveDur * 0.45, framesToSeconds(aItem.fadeInFrames ?? 0, fps));
      const fOutSec = Math.min(effectiveDur * 0.45, framesToSeconds(aItem.fadeOutFrames ?? 0, fps));
      const aFade: string[] = [];
      if (fInSec > 0.04) aFade.push(`afade=t=in:st=0:d=${fInSec.toFixed(3)}`);
      if (fOutSec > 0.04) aFade.push(`afade=t=out:st=${Math.max(0, effectiveDur - fOutSec).toFixed(3)}:d=${fOutSec.toFixed(3)}`);

      const delayMs = Math.round(aStartSec * 1000);
      const delayFilter = delayMs > 0 ? `,adelay=${delayMs}|${delayMs}` : "";
      const effectiveOutSec = Math.max(aInSec + 0.04, Math.min(aOutSec, aInSec + maxRemaining * spd));
      const trimStep = aItem.loop
        ? `atrim=duration=${effectiveDur.toFixed(3)},asetpts=PTS-STARTPTS`
        : `atrim=start=${aInSec.toFixed(3)}:end=${effectiveOutSec.toFixed(3)},asetpts=PTS-STARTPTS${buildAtempoChain(spd)}`;

      filterParts.push(
        `[${inIdx}:a]${trimStep},volume=${(aItem.volume ?? 0.85).toFixed(2)}${aFade.length ? "," + aFade.join(",") : ""}${delayFilter},apad=whole_dur=${totalVideoSec.toFixed(3)},aformat=sample_rates=44100:channel_layouts=stereo[bgm${k}]`,
      );
      mixInputs.push(`[bgm${k}]`);
    }
    filterParts.push(
      `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0${asmrEq},alimiter=limit=0.95[aout]`,
    );
    audioOutLabel = "[aout]";
  } else if (asmrEq) {
    filterParts.push(`[acat]${asmrEq.slice(1)}[aout]`);
    audioOutLabel = "[aout]";
  }

  args.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    videoOutLabel,
    "-map",
    audioOutLabel,
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-b:v",
    opts.videoBitrate ?? "5M",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    opts.audioBitrate ?? "192k",
    "-t",
    totalVideoSec.toFixed(3),
    "-movflags",
    "+faststart",
    "-progress",
    "pipe:2",
    opts.outputPath,
  );

  return { args, totalDurationSeconds: totalVideoSec };
}

/**
 * Render a multi-track timeline to MP4 using FFmpeg filter_complex.
 * Validates output with FFprobe after render.
 */
export async function renderTimeline(
  timeline: Timeline,
  opts: RenderOptions,
): Promise<{ success: boolean; outputPath: string; error?: string }> {
  const bin = findFfmpeg();
  if (!bin) return { success: false, outputPath: "", error: "FFmpeg not found. Install FFmpeg and add it to PATH or set FFMPEG_PATH in .env" };

  const videoTrack = timeline.tracks.find((t) => t.type === "VIDEO");
  if (!videoTrack || videoTrack.items.length === 0) {
    return { success: false, outputPath: "", error: "No video clips in timeline" };
  }

  await mkdir(path.dirname(opts.outputPath), { recursive: true });

  const audioFlags = await Promise.all(
    videoTrack.items.map((it) => (isImagePath(it.storagePath) ? Promise.resolve(false) : hasAudioStream(it.storagePath))),
  );

  const { args } = buildTimelineFfmpegArgs(timeline, opts, audioFlags);
  const result = await runProcess(bin, args);

  if (result.code !== 0) {
    return { success: false, outputPath: opts.outputPath, error: result.stderr.slice(-600) };
  }

  const probe = await probeMedia(opts.outputPath);
  if (!probe) return { success: false, outputPath: opts.outputPath, error: "Output validation failed (ffprobe)" };

  return { success: true, outputPath: opts.outputPath };
}

/** Check if a media file contains an audio stream. */
export async function hasAudioStream(filePath: string): Promise<boolean> {
  const probe = await probeMedia(filePath);
  if (!probe || !Array.isArray(probe.streams)) return false;
  return probe.streams.some((s: Record<string, unknown>) => s.codec_type === "audio");
}

/**
 * Multiplex an audio track (e.g. dialogue / voiceover MP3) onto a video clip.
 * Preserves video stream bit-for-bit with '-c:v copy' in < 100ms.
 * Pads audio with silence if shorter than video, trims audio if longer than video.
 */
export async function muxAudioOntoVideo(
  videoPath: string,
  audioPath: string,
  outputPath: string,
): Promise<{ success: boolean; error?: string }> {
  const bin = findFfmpeg();
  if (!bin) return { success: false, error: "FFmpeg not found" };

  await mkdir(path.dirname(outputPath), { recursive: true });

  const args = [
    "-y",
    "-i", videoPath,
    "-i", audioPath,
    "-map", "0:v:0",
    "-map", "1:a:0",
    "-c:v", "copy",
    "-c:a", "aac",
    "-b:a", "192k",
    "-af", "apad",
    "-shortest",
    outputPath,
  ];

  const result = await runProcess(bin, args);
  if (result.code !== 0) {
    return { success: false, error: result.stderr.slice(-500) };
  }
  return { success: true };
}

/**
 * Extracts the final crisp video frame (JPG) from a rendered clip so it can be
 * chained as the exact reference start-frame for the following shot.
 */
export async function extractLastFrame(
  videoPath: string,
  outputImagePath: string,
): Promise<{ success: boolean; error?: string }> {
  const bin = findFfmpeg();
  if (!bin) return { success: false, error: "FFmpeg not found" };

  await mkdir(path.dirname(outputImagePath), { recursive: true });

  const fastTailArgs = [
    "-y",
    "-sseof", "-0.15",
    "-i", videoPath,
    "-frames:v", "1",
    "-q:v", "2",
    outputImagePath,
  ];

  const firstTry = await runProcess(bin, fastTailArgs);
  if (firstTry.code === 0 && existsSync(outputImagePath)) {
    return { success: true };
  }

  // Fallback for ultra-short clips (< 0.15s)
  const fallbackArgs = [
    "-y",
    "-i", videoPath,
    "-frames:v", "1",
    "-q:v", "2",
    outputImagePath,
  ];
  const secondTry = await runProcess(bin, fallbackArgs);
  if (secondTry.code === 0 && existsSync(outputImagePath)) {
    return { success: true };
  }

  return { success: false, error: (secondTry.stderr || firstTry.stderr).slice(-500) };
}
