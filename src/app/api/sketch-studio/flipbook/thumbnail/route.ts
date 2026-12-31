import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { findFfmpeg } from "@/lib/edit/ffmpeg";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";
import {
  findPython,
  renderProgressiveSketchVideo,
  type SketchAspectRatio,
  type SketchThumbnailStyle,
} from "@/lib/media/sketch-renderer";

const ALLOWED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);
const VALID_THUMB_STYLES = new Set<SketchThumbnailStyle>([
  "eyes_wip",
  "diagonal_split",
  "color_spotlight",
  "hero_color_bloom",
]);
const VALID_ASPECTS = new Set<SketchAspectRatio>(["9:16", "16:9", "1:1"]);
const VALID_STICKMAN_TYPES = new Set([
  "classic_hollow",
  "cap_mascot",
  "hiphop_thin",
  "sketch_mannequin",
  "solid_line",
]);

function runProc(bin: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });
}

/**
 * POST /api/sketch-studio/flipbook/thumbnail
 * Generates a high-CTR PNG thumbnail directly from the uploaded Tab 2 clip (or rendered output),
 * supporting all 4 dropdown styles (`eyes_wip`, `diagonal_split`, `color_spotlight`, `hero_color_bloom`),
 * plus real before/after Stickman diagonal split thumbnails!
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();

  const formData = await req.formData();
  const videoFile = formData.get("video");
  const existingVideoPath = String(formData.get("existingVideoPath") || "").trim();
  const renderedVideoPath = String(formData.get("renderedVideoPath") || "").trim();
  const sourceImagePathInput = String(formData.get("sourceImagePath") || "").trim();
  const pointer = String(formData.get("pointer") || "hand_tan").trim() || "hand_tan";
  const startSec = Math.max(0, Number(formData.get("startSec") ?? 0) || 0);
  const endSec = Math.max(startSec + 1, Number(formData.get("endSec") ?? 8) || 8);
  const rawThumbStyle = String(formData.get("thumbStyle") || "diagonal_split").trim() as SketchThumbnailStyle;
  const thumbStyle: SketchThumbnailStyle = VALID_THUMB_STYLES.has(rawThumbStyle) ? rawThumbStyle : "diagonal_split";
  const rawAspect = String(formData.get("aspect") || "9:16").trim() as SketchAspectRatio;
  const aspect: SketchAspectRatio = VALID_ASPECTS.has(rawAspect) ? rawAspect : "9:16";
  const flipStyle = String(formData.get("flipStyle") || "desk_cards").trim();
  const artStyle = String(formData.get("artStyle") || "flat_comic").trim();
  const rawStickType = String(formData.get("stickmanType") || "classic_hollow").trim();
  const stickmanType = VALID_STICKMAN_TYPES.has(rawStickType) ? rawStickType : "classic_hollow";
  const stickmanShowFace = formData.get("stickmanShowFace") !== "0" && formData.get("stickmanShowFace") !== "false";
  const sampleSecRaw = Number(formData.get("sampleSec"));

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }
  const normalizedRoot = normalizeRoot(root.path);
  const userRoots = await prisma.mediaRoot.findMany({ where: { ownerId } });
  const allowedRoots = [
    normalizedRoot,
    normalizeRoot(process.env.MEDIA_ROOT || "./media"),
    path.resolve("./media"),
    ...userRoots.map((r) => r.path),
  ];

  const thumbDir = resolveSafe(
    normalizedRoot,
    path.join("projects", "cinemascenescetch", "flipbooks", "thumbnails"),
  );
  await mkdir(thumbDir, { recursive: true });

  let sourceVideoPath: string | null = null;
  if (existingVideoPath) {
    const norm = path.normalize(existingVideoPath);
    if (!allowedRoots.some((r) => isWithinRoot(r, norm))) {
      throw forbidden("Video path is outside registered media roots.");
    }
    if (existsSync(norm)) sourceVideoPath = norm;
  }
  if (!sourceVideoPath && videoFile instanceof File && videoFile.size > 0) {
    const ext = (path.extname(videoFile.name).replace(".", "").toLowerCase() || "mp4");
    if (!ALLOWED_VIDEO_EXT.has(ext)) throw badRequest(`Unsupported video format ".${ext}".`);
    const saved = resolveSafe(thumbDir, `tmp_src_${Date.now()}.${ext}`);
    await writeFile(saved, Buffer.from(await videoFile.arrayBuffer()));
    sourceVideoPath = saved;
  }
  // Priority 1: Direct full-color source image (prevents grabbing a mid-render B&W/half-drawn frame!)
  let validSourceImage: string | null = null;
  if (!sourceVideoPath && sourceImagePathInput) {
    const normImg = path.normalize(sourceImagePathInput);
    if (!allowedRoots.some((r) => isWithinRoot(r, normImg))) {
      throw forbidden("Source image path is outside registered media roots.");
    }
    if (existsSync(normImg)) validSourceImage = normImg;
  }

  let validRenderedVideo: string | null = null;
  if (renderedVideoPath) {
    const normR = path.normalize(renderedVideoPath);
    if (!allowedRoots.some((r) => isWithinRoot(r, normR))) {
      throw forbidden("Rendered video path is outside registered media roots.");
    }
    if (existsSync(normR)) validRenderedVideo = normR;
  }

  const pickVideo = sourceVideoPath || validRenderedVideo;
  if (!validSourceImage && !pickVideo) {
    throw badRequest("Upload or select a dance/action video clip (or source artwork) first to generate a thumbnail.");
  }

  const thumbFilename = `fb-thumb-${thumbStyle}-v${Date.now()}.png`;
  const thumbPath = resolveSafe(thumbDir, thumbFilename);
  let heroFramePath: string;

  if (validSourceImage) {
    heroFramePath = validSourceImage;
  } else {
    const ffmpegBin = findFfmpeg();
    if (!ffmpegBin) throw badRequest("FFmpeg binary is not available on this machine.");

    const useLastFinishedFrame = !sourceVideoPath && Boolean(validRenderedVideo);
    const midSec = Number.isFinite(sampleSecRaw) && sampleSecRaw >= 0
      ? sampleSecRaw
      : startSec + (endSec - startSec) * 0.42;
    heroFramePath = resolveSafe(thumbDir, `hero_frame_${Date.now()}.png`);
    const extractArgs = useLastFinishedFrame
      ? ["-y", "-v", "error", "-sseof", "-0.6", "-i", pickVideo!, "-frames:v", "1", "-q:v", "2", heroFramePath]
      : ["-y", "-v", "error", "-ss", Math.max(0, midSec).toFixed(3), "-i", pickVideo!, "-frames:v", "1", "-q:v", "2", heroFramePath];
    const extractRes = await runProc(ffmpegBin, extractArgs);
    if (extractRes.code !== 0 || !existsSync(heroFramePath)) {
      throw badRequest("Failed to extract hero frame from video for thumbnail.");
    }
  }

  const isStickman = artStyle === "stickman" || flipStyle === "solo_stickman";

  // Custom crisp Before/After Diagonal Split thumbnail for Stickman mode!
  if (isStickman && sourceVideoPath && thumbStyle === "diagonal_split") {
    const pythonBin = findPython();
    if (!pythonBin) throw badRequest("Python 3 executable not found for stickman thumbnail.");
    const pyCode = [
      "import sys, cv2, numpy as np",
      "from PIL import Image",
      `sys.path.insert(0, r'${path.resolve(process.cwd(), "scripts")}')`,
      "import stickman_renderer as sr",
      `src = np.asarray(Image.open(r'${heroFramePath}').convert('RGB'), dtype=np.uint8)`,
      `tw, th = (${aspect === "16:9" ? "1280, 720" : aspect === "1:1" ? "1080, 1080" : "1080, 1920"})`,
      "sh, sw = src.shape[:2]",
      "scale = max(tw / sw, th / sh)",
      "rs = cv2.resize(src, (int(round(sw*scale)), int(round(sh*scale))), interpolation=cv2.INTER_AREA)",
      "y0 = (rs.shape[0] - th)//2; x0 = (rs.shape[1] - tw)//2",
      "real_crop = rs[y0:y0+th, x0:x0+tw].copy()",
      `stick_list = sr.render_stickman_cards([src], stickman_type='${stickmanType}', show_face=${stickmanShowFace ? "True" : "False"}, card_w=tw, card_h=th)`,
      "stick_img = stick_list[0]",
      "yy, xx = np.mgrid[0:th, 0:tw]",
      "diag = (xx / float(tw)) + (yy / float(th)) * 0.45",
      "out = np.where((diag < 0.72)[..., None], real_crop, stick_img).astype(np.uint8)",
      "line_m = np.abs(diag - 0.72) < 0.008",
      "out[line_m] = (245, 158, 11)",
      `Image.fromarray(out).save(r'${thumbPath}', format='PNG')`,
    ].join("\n");
    const pyRes = await runProc(pythonBin, [...(pythonBin === "py" ? ["-3"] : []), "-c", pyCode]);
    if (pyRes.code === 0 && existsSync(thumbPath)) {
      return {
        thumbnailPath: thumbPath,
        thumbnailFilename: thumbFilename,
        thumbStyle,
      };
    }
  }

  // Reuse the proven Drawing Sketch thumbnail generator across all 4 Curiosity WIP styles!
  const res = await renderProgressiveSketchVideo({
    inputImagePath: heroFramePath,
    outputVideoPath: thumbPath,
    aspect,
    surface: "paper",
    pointer: (["plotter", "hand", "hand_tan", "hand_light", "hand_dark", "feather_pen", "clean"].includes(pointer)
      ? pointer
      : "hand_tan") as "plotter" | "hand" | "hand_tan" | "hand_light" | "hand_dark" | "feather_pen" | "clean",
    drawMode: "lines_color",
    thumbnailOnly: true,
    thumbStyle,
  });
  if (!res.success || !existsSync(thumbPath)) {
    throw badRequest(res.error || "Thumbnail generation failed.");
  }

  return {
    thumbnailPath: thumbPath,
    thumbnailFilename: thumbFilename,
    thumbStyle,
  };
});
