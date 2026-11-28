import { findFfmpeg, findFfprobe } from "./ffmpeg";

export interface ExportPreflightStatus {
  available: boolean;
  ffmpegPath: string | null;
  ffprobePath: string | null;
  message: string;
  installGuidance: string;
}

/**
 * Non-blocking preflight check verifying FFmpeg and FFprobe availability.
 * Never throws so Studio story, bible, storyboard, and prompt workflows continue
 * working normally even when local render binaries are not installed yet.
 */
export function getExportPreflightStatus(): ExportPreflightStatus {
  const ffmpegPath = findFfmpeg();
  const ffprobePath = findFfprobe();
  const available = Boolean(ffmpegPath && ffprobePath);

  if (available) {
    return {
      available: true,
      ffmpegPath,
      ffprobePath,
      message: "FFmpeg and FFprobe detected and ready for MP4 rendering.",
      installGuidance: "",
    };
  }

  const missing: string[] = [];
  if (!ffmpegPath) missing.push("FFmpeg");
  if (!ffprobePath) missing.push("FFprobe");

  return {
    available: false,
    ffmpegPath,
    ffprobePath,
    message: `Missing local render dependency: ${missing.join(" & ")}. MP4 timeline export requires FFmpeg/FFprobe, while Story, Bible, Storyboard, and AI prompts remain fully usable.`,
    installGuidance:
      "Install FFmpeg (e.g., `winget install Gyan.FFmpeg` on Windows, or download static essentials build) and add its `bin` folder to PATH, or set `FFMPEG_PATH` and `FFPROBE_PATH` in your `.env` file.",
  };
}
