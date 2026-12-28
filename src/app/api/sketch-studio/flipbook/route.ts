import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { DEFAULT_CHANNEL_PRESETS } from "@/lib/series/channel-presets";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { fileSize, sha256File } from "@/lib/media/checksum";
import {
  renderFlipbookVideo,
  SKETCH_ASPECT_DIMENSIONS,
  type FlipbookArtStyle,
  type FlipbookAudioMode,
  type FlipbookIsolationBackend,
  type FlipbookPadShape,
  type FlipbookStyle,
  type Sam2ShotClick,
  type SketchAspectRatio,
} from "@/lib/media/sketch-renderer";

const ALLOWED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);
const ALLOWED_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);
const ALLOWED_AUDIO_EXT = new Set(["mp3", "wav", "m4a", "aac", "ogg"]);

const VALID_FLIP_STYLES = new Set<FlipbookStyle>(["desk_cards", "thumb_flip", "cutout_puppets"]);
const VALID_ART_STYLES = new Set<FlipbookArtStyle>(["flat_comic", "pencil_ink", "color_pencil", "oil_paint"]);
const VALID_ASPECTS = new Set<SketchAspectRatio>(["9:16", "16:9", "1:1"]);
const VALID_AUDIO_MODES = new Set<FlipbookAudioMode>([
  "song_and_flip",
  "song_only",
  "paper_asmr",
  "custom_audio",
  "mute",
]);

function toDbAspectRatio(aspect: SketchAspectRatio) {
  if (aspect === "16:9") return "LANDSCAPE_16_9" as const;
  if (aspect === "1:1") return "SQUARE_1_1" as const;
  return "PORTRAIT_9_16" as const;
}

async function ensureSketchSeries(ownerId: string) {
  const existing = await prisma.series.findFirst({
    where: {
      ownerId,
      OR: [{ slug: "cinemascenescetch" }, { title: "cinemascenescetch" }],
    },
  });
  if (existing) return existing;

  const preset = DEFAULT_CHANNEL_PRESETS.find((c) => c.slug === "cinemascenescetch")!;
  return prisma.series.create({
    data: {
      ownerId,
      title: preset.title,
      slug: preset.slug,
      description: preset.description,
      workflowModule: preset.workflowModule,
      visualStyle: preset.visualStyle,
      genre: preset.genre,
      tone: preset.tone,
      dialogueMode: preset.dialogueMode,
      aspectRatio: preset.aspectRatio,
      targetRuntime: preset.targetRuntime,
      storyLanguage: preset.storyLanguage,
      defaultStudioEnvironment: preset.defaultStudioEnvironment,
      creativeProfileJson: JSON.stringify(preset.creativeProfileOverrides),
    },
  });
}

/**
 * POST /api/sketch-studio/flipbook
 * Renders (or previews) a Chammak Challo Desk-Card or Handheld Thumb-Flip stop-motion Flipbook
 * from an uploaded dance/action video clip OR multi-pose sprite grid image.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const formData = await req.formData();

  const sourceType = String(formData.get("sourceType") || "video").trim();
  const videoFile = formData.get("video") as File | null;
  const gridFile = formData.get("gridImage") as File | null;
  const existingVideoPath = String(formData.get("existingVideoPath") || "").trim();
  const customAudioFile = formData.get("customAudioFile") as File | null;
  const customAudioPathInput = String(formData.get("customAudioPath") || "").trim();

  const rawTitleInput = String(formData.get("title") || "Cinema Flipbook").trim();
  const baseTitle = rawTitleInput.replace(/(\s*\(Flipbook\))+$/i, "").trim() || "Cinema Flipbook";
  const titleInput = baseTitle.slice(0, 68);
  const rawFlipStyle = String(formData.get("flipStyle") || "desk_cards").trim() as FlipbookStyle;
  const rawArtStyle = String(formData.get("artStyle") || "flat_comic").trim() as FlipbookArtStyle;
  const rawAspect = String(formData.get("aspect") || "9:16").trim() as SketchAspectRatio;
  const rawAudioMode = String(formData.get("audioMode") || "song_and_flip").trim() as FlipbookAudioMode;

  const flipStyle: FlipbookStyle = VALID_FLIP_STYLES.has(rawFlipStyle) ? rawFlipStyle : "desk_cards";
  const artStyle: FlipbookArtStyle = VALID_ART_STYLES.has(rawArtStyle) ? rawArtStyle : "flat_comic";
  const aspect: SketchAspectRatio = VALID_ASPECTS.has(rawAspect) ? rawAspect : "9:16";
  const audioMode: FlipbookAudioMode = VALID_AUDIO_MODES.has(rawAudioMode) ? rawAudioMode : "song_and_flip";

  const startSec = Math.max(0, Number(formData.get("startSec") ?? 0) || 0);
  const endSec = Math.max(startSec + 2, Number(formData.get("endSec") ?? 10) || 10);
  const flipFps = Math.max(3, Math.min(15, Number(formData.get("flipFps") ?? 5) || 5));
  const gridCols = Math.max(2, Math.min(6, Math.round(Number(formData.get("gridCols") ?? 3) || 3)));
  const gridRows = Math.max(1, Math.min(6, Math.round(Number(formData.get("gridRows") ?? 2) || 2)));
  const isolateSubject = formData.get("isolateSubject") !== "0" && formData.get("isolateSubject") !== "false";
  const anonymizeFace = formData.get("anonymizeFace") === "1" || formData.get("anonymizeFace") === "true";
  const includeIntro = formData.get("includeIntro") !== "0" && formData.get("includeIntro") !== "false";
  const coverPhotoHook = formData.get("coverPhotoHook") !== "0" && formData.get("coverPhotoHook") !== "false";
  const pageLyrics = String(formData.get("pageLyrics") || "").slice(0, 1200);
  const rawPadShape = String(formData.get("padShape") || "wide_horizontal").trim() as FlipbookPadShape;
  const padShape: FlipbookPadShape = rawPadShape === "tall_portrait" ? "tall_portrait" : "wide_horizontal";
  const rawCropBottom = Number(formData.get("cropBottomPercent") ?? 8);
  const cropBottomPercent = Number.isFinite(rawCropBottom) ? Math.max(0, Math.min(28, rawCropBottom)) : 8;
  const previewOnly = formData.get("previewOnly") === "1" || formData.get("previewOnly") === "true";

  const rawBackend = String(formData.get("isolationBackend") || "legacy").trim();
  const isolationBackend: FlipbookIsolationBackend = rawBackend === "sam2" ? "sam2" : "legacy";
  const sam2ClicksRaw = String(formData.get("sam2Clicks") || "").trim();
  let sam2Clicks: Sam2ShotClick[] | undefined;
  if (isolationBackend === "sam2" && sam2ClicksRaw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(sam2ClicksRaw);
    } catch {
      throw badRequest("Invalid sam2Clicks JSON format.");
    }
    if (!Array.isArray(parsed)) {
      throw badRequest("sam2Clicks must be a JSON array.");
    }
    sam2Clicks = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const shotIndex = Number(rec.shotIndex);
      const xNorm = Number(rec.xNorm);
      const yNorm = Number(rec.yNorm);
      if (!Number.isInteger(shotIndex) || shotIndex < 0) {
        throw badRequest("Each SAM 2 shot click must have a non-negative integer shotIndex.");
      }
      if (!rec.skip && (!Number.isFinite(xNorm) || !Number.isFinite(yNorm))) {
        throw badRequest(`Missing valid coordinates for shot #${shotIndex + 1}.`);
      }
      sam2Clicks.push({
        shotIndex,
        xNorm: Number.isFinite(xNorm) ? Math.max(0, Math.min(1, xNorm)) : 0.5,
        yNorm: Number.isFinite(yNorm) ? Math.max(0, Math.min(1, yNorm)) : 0.45,
        skip: Boolean(rec.skip),
      });
    }
  }

  if (
    sourceType !== "grid" &&
    (!videoFile || videoFile.size <= 0) &&
    !existingVideoPath
  ) {
    throw badRequest("Please upload a short MP4/MOV/WebM clip (or extract a song video first) for Flipbook Mode.");
  }
  if (sourceType === "grid" && (!gridFile || gridFile.size <= 0)) {
    throw badRequest("Please upload a multi-pose sprite grid image (PNG/JPG/WEBP).");
  }

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }
  const normalizedRoot = normalizeRoot(root.path);
  const userRoots = await prisma.mediaRoot.findMany({ where: { ownerId } });
  const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
  const legacyRoot = path.resolve("./media");
  const allowedRoots = [normalizedRoot, defaultMediaRoot, legacyRoot, ...userRoots.map((r) => r.path)];

  const flipDir = resolveSafe(
    normalizedRoot,
    path.join("projects", "cinemascenescetch", "flipbooks", `fb-${Date.now()}`),
  );
  await mkdir(flipDir, { recursive: true });

  let inputVideoPath: string | undefined;
  let inputGridPath: string | undefined;

  if (sourceType === "grid" && gridFile && gridFile.size > 0) {
    const rawExt = (path.extname(gridFile.name).replace(".", "") || "png").toLowerCase();
    const ext = ALLOWED_IMAGE_EXT.has(rawExt) ? rawExt : "png";
    inputGridPath = resolveSafe(flipDir, `grid_source.${ext}`);
    await writeFile(inputGridPath, Buffer.from(await gridFile.arrayBuffer()));
  } else if (videoFile && videoFile.size > 0) {
    const rawExt = (path.extname(videoFile.name).replace(".", "") || "mp4").toLowerCase();
    if (!ALLOWED_VIDEO_EXT.has(rawExt)) {
      throw badRequest(`Unsupported video format ".${rawExt}". Use MP4, MOV, WebM, or MKV.`);
    }
    inputVideoPath = resolveSafe(flipDir, `flip_source.${rawExt}`);
    await writeFile(inputVideoPath, Buffer.from(await videoFile.arrayBuffer()));
  } else if (existingVideoPath) {
    const normalizedVid = path.normalize(existingVideoPath);
    if (!allowedRoots.some((r) => isWithinRoot(r, normalizedVid))) {
      throw forbidden("Video path is outside registered media roots.");
    }
    if (!existsSync(normalizedVid)) {
      throw badRequest("Extracted video file no longer exists on disk.");
    }
    inputVideoPath = normalizedVid;
  }

  let resolvedCustomAudio: string | undefined;
  const wantsSongAudio =
    audioMode === "custom_audio" || audioMode === "song_and_flip" || audioMode === "song_only";
  if (wantsSongAudio && !previewOnly) {
    if (customAudioFile && customAudioFile.size > 0) {
      const aExt = (path.extname(customAudioFile.name).replace(".", "") || "mp3").toLowerCase();
      if (!ALLOWED_AUDIO_EXT.has(aExt)) {
        throw badRequest(`Unsupported audio format ".${aExt}". Use MP3, WAV, M4A, or OGG.`);
      }
      resolvedCustomAudio = resolveSafe(flipDir, `custom_song.${aExt}`);
      await writeFile(resolvedCustomAudio, Buffer.from(await customAudioFile.arrayBuffer()));
    } else if (customAudioPathInput) {
      const cand = path.normalize(customAudioPathInput);
      if (!allowedRoots.some((r) => isWithinRoot(r, cand))) {
        throw forbidden("Custom audio path is outside registered media roots.");
      }
      if (!existsSync(cand)) {
        if (audioMode === "custom_audio") {
          throw badRequest("Selected custom audio file no longer exists.");
        }
      } else {
        resolvedCustomAudio = cand;
      }
    } else if (audioMode === "custom_audio") {
      throw badRequest("Please select or upload an MP3/WAV file for Custom Song Audio.");
    }
  }

  if (previewOnly) {
    const previewPath = resolveSafe(flipDir, "flipbook_preview.png");
    const prevRes = await renderFlipbookVideo({
      outputPath: previewPath,
      inputVideoPath,
      inputGridPath,
      gridCols,
      gridRows,
      startSec,
      endSec,
      flipFps,
      flipStyle,
      artStyle,
      aspect,
      isolateSubject,
      anonymizeFace,
      includeIntro: false,
      coverPhotoHook,
      pageLyrics,
      padShape,
      cropBottomPercent: sourceType === "grid" ? 0 : cropBottomPercent,
      previewOnly: true,
    });
    if (!prevRes.success || !existsSync(previewPath)) {
      throw badRequest(prevRes.error || "Flipbook preview generation failed.");
    }
    return {
      previewPath,
      sourceVideoPath: inputVideoPath ?? null,
    };
  }

  const outFilename = `flipbook-${flipStyle}-${artStyle}-v${Date.now()}.mp4`;
  const outputVideoPath = resolveSafe(flipDir, outFilename);
  const rendered = await renderFlipbookVideo({
    outputPath: outputVideoPath,
    inputVideoPath,
    inputGridPath,
    gridCols,
    gridRows,
    startSec,
    endSec,
    flipFps,
    flipStyle,
    artStyle,
    aspect,
    isolateSubject,
    anonymizeFace,
    includeIntro,
    coverPhotoHook,
    pageLyrics,
    padShape,
    cropBottomPercent: sourceType === "grid" ? 0 : cropBottomPercent,
    audioMode,
    customAudioPath: resolvedCustomAudio,
    isolationBackend: sourceType === "video" ? isolationBackend : "legacy",
    sam2Clicks: sourceType === "video" ? sam2Clicks : undefined,
  });

  if (!rendered.success || !existsSync(outputVideoPath)) {
    throw badRequest(rendered.error || "Flipbook rendering failed.");
  }

  // Persist into CinemaSceneSketch library so user sees it alongside their sketch clips & can Send to Video Editor
  const dims = SKETCH_ASPECT_DIMENSIONS[aspect];
  const dbAspectRatio = toDbAspectRatio(aspect);
  const series = await ensureSketchSeries(ownerId);
  const finalDuration = Math.round(rendered.durationSeconds ?? endSec - startSec);

  const created = await prisma.project.create({
    data: {
      ownerId,
      seriesId: series.id,
      title: `${titleInput} (Flipbook)`.slice(0, 80),
      sourceIdea: `Flipbook (${flipStyle}, ${artStyle}, ${flipFps}fps)`,
      genre: series.genre || "Tamil Cinema Flipbook Animation",
      tone: "Kinetic & Playful",
      visualStyle: "WATERCOLOR",
      dialogueMode: "NO_DIALOGUE",
      aspectRatio: dbAspectRatio,
      targetRuntime: finalDuration,
      storyLanguage: "Tamil",
      workflowModule: "general-cinema",
      creativeProfileJson: series.creativeProfileJson || undefined,
      currentStage: "COMPLETE",
      status: "ACTIVE",
      scenes: {
        create: {
          sceneNumber: 1,
          heading: `CINEMA FLIPBOOK — ${titleInput.toUpperCase()}`,
          actionSummary: `Stop-motion paper flipbook (${flipStyle}, ${artStyle}, ${flipFps}fps)`,
          estimatedDurationSeconds: finalDuration,
          approvalStatus: "APPROVED",
        },
      },
    },
    include: { scenes: true },
  });

  const shot = await prisma.shot.create({
    data: {
      projectId: created.id,
      sceneId: created.scenes[0].id,
      shotNumber: 1,
      actionDescription: `Flipbook animation (${flipStyle})`,
      shotSize: "Paper Desk Overhead",
      cameraMovement: "Sequential Stop-Motion",
      targetDurationSeconds: finalDuration,
      aspectRatio: dbAspectRatio,
      imagePrompt: `Flipbook (${artStyle})`,
      approvalStatus: "APPROVED",
    },
  });

  const videoMedia = await prisma.shotMedia.create({
    data: {
      shotId: shot.id,
      kind: "VIDEO_CLIP",
      versionNumber: 1,
      filename: outFilename,
      storagePath: outputVideoPath,
      mimeType: "video/mp4",
      fileSize: await fileSize(outputVideoPath),
      checksum: await sha256File(outputVideoPath),
      width: dims.width,
      height: dims.height,
      durationSeconds: rendered.durationSeconds ?? finalDuration,
      provenance: "GENERATED",
      approvalStatus: "APPROVED",
      providerId: "local:flipbook-renderer",
      modelId: `${flipStyle}:${artStyle}:${flipFps}fps`,
    },
  });

  await prisma.shot.update({
    where: { id: shot.id },
    data: { selectedVideoId: videoMedia.id },
  });

  return {
    projectId: created.id,
    shotId: shot.id,
    media: videoMedia,
    sourceVideoPath: inputVideoPath ?? null,
    durationSeconds: rendered.durationSeconds ?? finalDuration,
  };
});
