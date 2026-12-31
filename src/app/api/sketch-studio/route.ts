import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { DEFAULT_CHANNEL_PRESETS } from "@/lib/series/channel-presets";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { fileSize, sha256File } from "@/lib/media/checksum";
import {
  renderProgressiveSketchVideo,
  SKETCH_ASPECT_DIMENSIONS,
  type SketchAspectRatio,
  type SketchAudioStyle,
  type SketchColorOrder,
  type SketchDrawMode,
  type SketchDrawSequence,
  type SketchFitMode,
  type SketchPenHold,
  type SketchPointerVariant,
  type SketchSurface,
  type SketchThumbnailStyle,
  type SketchOpeningHook,
} from "@/lib/media/sketch-renderer";
import { buildCinemaSketchPromptPack } from "@/lib/story/sketch-prompt";

const ALLOWED_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);
const ALLOWED_AUDIO_EXT = new Set(["mp3", "wav", "m4a", "aac", "ogg"]);
const VALID_POINTERS = new Set<SketchPointerVariant>([
  "plotter",
  "hand",
  "hand_light",
  "hand_tan",
  "hand_dark",
  "feather_pen",
  "peacock_feather",
  "clean",
]);
const VALID_ASPECTS = new Set<SketchAspectRatio>(["9:16", "16:9", "1:1"]);
const VALID_FIT = new Set<SketchFitMode>(["contain", "cover"]);
const VALID_SURFACES = new Set<SketchSurface>(["paper", "whiteboard", "chalkboard"]);
const VALID_DRAW_MODES = new Set<SketchDrawMode>(["lines_color", "lines_only", "pencil_color"]);
const VALID_DRAW_SEQUENCES = new Set<SketchDrawSequence>(["full_bw_then_color", "vignette_by_vignette"]);
const VALID_COLOR_ORDERS = new Set<SketchColorOrder>(["subject_first", "background_first", "sweep"]);
const VALID_PEN_HOLD = new Set<SketchPenHold>(["light", "medium", "strong"]);
const VALID_AUDIO_STYLES = new Set<SketchAudioStyle>(["plotter", "marker", "chalk", "mute", "custom_audio"]);
const VALID_THUMB_STYLES = new Set<SketchThumbnailStyle>(["eyes_wip", "diagonal_split", "color_spotlight", "hero_color_bloom"]);
const VALID_OPENING_HOOKS = new Set<SketchOpeningHook>(["none", "reverse_erase", "robotic_angles", "confetti_crunch", "compare_wipe"]);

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
 * GET — lists the user's cinemascenescetch projects & rendered sketch videos cleanly,
 * completely isolated from Inedible Kitchen and TVKadviser multi-scene pipelines.
 */
export const GET = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const url = new URL(req.url);
  const progressId = url.searchParams.get("progressId")?.trim();
  if (progressId && /^[a-zA-Z0-9_-]{8,64}$/.test(progressId)) {
    const pFile = path.join(os.tmpdir(), "sketch-studio-progress", `${progressId}.json`);
    if (existsSync(pFile)) {
      try {
        const raw = await readFile(pFile, "utf-8");
        return { progress: JSON.parse(raw) };
      } catch {
        return { progress: null };
      }
    }
    return { progress: null };
  }
  const series = await ensureSketchSeries(ownerId);

  const projects = await prisma.project.findMany({
    where: { ownerId, seriesId: series.id },
    orderBy: { createdAt: "desc" },
    include: {
      scenes: {
        orderBy: { sceneNumber: "asc" },
        include: {
          shots: {
            orderBy: { shotNumber: "asc" },
            include: {
              mediaVersions: { orderBy: { versionNumber: "desc" } },
            },
          },
        },
      },
    },
  });

  return { series, projects };
});

/**
 * POST — dual action for dedicated Cinema Scene Sketch Studio:
 *   1) JSON body `{ action: "prompt" }` -> instant ChatGPT/Gemini Art Prompt + YouTube Shorts pack
 *   2) multipart/form-data `{ file?, projectId?, pointer, aspect, surface, drawMode, colorOrder, penHold, linesRatio, durationSeconds, audioStyle, previewOnly }`
 *      -> saves uploaded image (or reuses existing project image), renders fast 4-panel preview OR full progressive MP4.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const contentType = req.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body = (await req.json()) as {
      songOrMovie?: string;
      characterFocus?: string;
      panelLayout?: string;
      artStyle?: string;
      aspect?: string;
      surface?: string;
      pointer?: string;
    };
    return {
      promptPack: buildCinemaSketchPromptPack({
        songOrMovie: body.songOrMovie || "",
        characterFocus: body.characterFocus,
        panelLayout: body.panelLayout,
        artStyle: body.artStyle,
        aspect: body.aspect,
        surface: body.surface,
        pointer: body.pointer,
      }),
    };
  }

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const sourceImagePathInput = String(formData.get("sourceImagePath") || "").trim();
  const titleInput = String(formData.get("title") || "").trim();
  const songOrMovie = String(formData.get("songOrMovie") || titleInput || "Tamil Cinema Sketch").trim();
  const characterFocus = String(formData.get("characterFocus") || "").trim();
  const panelLayout = String(formData.get("panelLayout") || "single_scene").trim();
  const artStyle = String(formData.get("artStyle") || "color_pencil").trim();

  const rawPointer = String(formData.get("pointer") || formData.get("style") || "plotter").trim() as SketchPointerVariant;
  const rawAspect = String(formData.get("aspect") || "9:16").trim() as SketchAspectRatio;
  const rawFit = String(formData.get("fitMode") || "contain").trim() as SketchFitMode;
  const rawSurface = String(formData.get("surface") || "paper").trim() as SketchSurface;
  const rawDrawMode = String(formData.get("drawMode") || "lines_color").trim() as SketchDrawMode;
  const rawFocusPoints = String(formData.get("focusPoints") || "").trim();
  const rawProgressId = String(formData.get("progressId") || "").trim();
  const safeProgressId = /^[a-zA-Z0-9_-]{8,64}$/.test(rawProgressId) ? rawProgressId : "";
  let focusPoints: Array<{ x: number; y: number }> = [];
  if (rawFocusPoints) {
    try {
      const parsed = JSON.parse(rawFocusPoints);
      if (Array.isArray(parsed)) {
        focusPoints = parsed
          .slice(0, 6)
          .map((pt) => ({ x: Number(pt?.x), y: Number(pt?.y) }))
          .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))
          .map((pt) => ({ x: Math.max(0, Math.min(1, pt.x)), y: Math.max(0, Math.min(1, pt.y)) }));
      }
    } catch {
      throw badRequest("Invalid focusPoints JSON format.");
    }
  }
  const rawDrawSequence = String(formData.get("drawSequence") || "full_bw_then_color").trim() as SketchDrawSequence;
  const rawColorOrder = String(formData.get("colorOrder") || "subject_first").trim() as SketchColorOrder;
  const rawPenHold = String(formData.get("penHold") || "medium").trim() as SketchPenHold;
  const rawLinesRatio = Number(formData.get("linesRatio") || 0.6);
  const rawDuration = Number(formData.get("durationSeconds") || 50);
  const rawAudioStyle = formData.get("audioStyle")
    ? (String(formData.get("audioStyle")).trim() as SketchAudioStyle)
    : undefined;
  const rawIncludeAudio = formData.get("includeAudio");
  const previewOnly = formData.get("previewOnly") === "1" || formData.get("previewOnly") === "true";
  const thumbnailOnly = formData.get("thumbnailOnly") === "1" || formData.get("thumbnailOnly") === "true";
  const rawThumbStyle = String(formData.get("thumbStyle") || "eyes_wip").trim() as SketchThumbnailStyle;
  const thumbStyle: SketchThumbnailStyle = VALID_THUMB_STYLES.has(rawThumbStyle) ? rawThumbStyle : "eyes_wip";
  const rawOpeningHook = String(formData.get("openingHook") || "none").trim() as SketchOpeningHook;
  const openingHook: SketchOpeningHook = VALID_OPENING_HOOKS.has(rawOpeningHook) ? rawOpeningHook : "none";
  const customAudioFile = formData.get("customAudioFile") as File | null;
  const customAudioPathInput = String(formData.get("customAudioPath") || "").trim();
  const existingProjectId = String(formData.get("projectId") || "").trim();

  const pointer: SketchPointerVariant = VALID_POINTERS.has(rawPointer) ? rawPointer : "plotter";
  const drawMode: SketchDrawMode = VALID_DRAW_MODES.has(rawDrawMode) ? rawDrawMode : "lines_color";
  if (drawMode === "pencil_color" && (previewOnly || thumbnailOnly)) {
    throw badRequest("Trace preview and WIP thumbnails are not supported for Pencil then Colour mode.");
  }
  const aspect: SketchAspectRatio = drawMode === "pencil_color" ? "9:16" : (VALID_ASPECTS.has(rawAspect) ? rawAspect : "9:16");
  const fitMode: SketchFitMode = VALID_FIT.has(rawFit) ? rawFit : "contain";
  const surface: SketchSurface = VALID_SURFACES.has(rawSurface) ? rawSurface : "paper";
  const drawSequence: SketchDrawSequence = VALID_DRAW_SEQUENCES.has(rawDrawSequence)
    ? rawDrawSequence
    : "full_bw_then_color";
  const colorOrder: SketchColorOrder = VALID_COLOR_ORDERS.has(rawColorOrder) ? rawColorOrder : "subject_first";
  const penHold: SketchPenHold = VALID_PEN_HOLD.has(rawPenHold) ? rawPenHold : "medium";
  const linesRatio = Number.isFinite(rawLinesRatio) ? Math.max(0.35, Math.min(0.85, rawLinesRatio)) : 0.6;
  const durationSeconds = Number.isFinite(rawDuration) ? Math.max(8, Math.min(120, rawDuration)) : 50;
  const audioStyle: SketchAudioStyle =
    rawAudioStyle && VALID_AUDIO_STYLES.has(rawAudioStyle)
      ? rawAudioStyle
      : rawIncludeAudio === "false" || rawIncludeAudio === "0"
      ? "mute"
      : surface === "chalkboard"
      ? "chalk"
      : pointer === "plotter"
      ? "plotter"
      : "marker";

  const dbAspectRatio = toDbAspectRatio(aspect);
  const dims = SKETCH_ASPECT_DIMENSIONS[aspect];

  const series = await ensureSketchSeries(ownerId);
  const promptPack = buildCinemaSketchPromptPack({
    songOrMovie,
    characterFocus,
    panelLayout,
    artStyle,
    aspect,
    surface,
    pointer,
  });

  let project = existingProjectId
    ? await prisma.project.findUnique({
        where: { id: existingProjectId },
        include: { scenes: { include: { shots: { include: { mediaVersions: true } } } } },
      })
    : null;

  if (project && project.ownerId !== ownerId) throw forbidden();

  let shotId: string;
  let existingStillPath: string | null = null;

  if (!project) {
    if ((!file || file.size <= 0) && !sourceImagePathInput) {
      throw badRequest("Please upload an image file (JPG, PNG, or WEBP) or build a collage first.");
    }
    const cleanTitle = (titleInput || songOrMovie).slice(0, 80);
    const created = await prisma.project.create({
      data: {
        ownerId,
        seriesId: series.id,
        title: cleanTitle,
        sourceIdea: promptPack.imagePrompt,
        genre: series.genre || "Tamil Cinema Multi-Panel Sketch & Plotter Art",
        tone: series.tone || "Nostalgic & Artistic",
        visualStyle: "WATERCOLOR",
        dialogueMode: "NO_DIALOGUE",
        aspectRatio: dbAspectRatio,
        targetRuntime: durationSeconds,
        storyLanguage: "Tamil",
        workflowModule: "general-cinema",
        creativeProfileJson: series.creativeProfileJson || undefined,
        currentStage: "GENERATION",
        status: "ACTIVE",
        scenes: {
          create: {
            sceneNumber: 1,
            heading: `CINEMA SCENE SKETCH — ${cleanTitle.toUpperCase()}`,
            actionSummary: promptPack.imagePrompt,
            estimatedDurationSeconds: durationSeconds,
            approvalStatus: "APPROVED",
          },
        },
      },
      include: { scenes: true },
    });

    const createdShot = await prisma.shot.create({
      data: {
        projectId: created.id,
        sceneId: created.scenes[0].id,
        shotNumber: 1,
        actionDescription: promptPack.imagePrompt,
        shotSize: panelLayout === "portrait" ? "Portrait Sketch" : "Vertical 3-Panel Split",
        cameraMovement: "Top-Down Progressive Sketch",
        targetDurationSeconds: durationSeconds,
        aspectRatio: dbAspectRatio,
        imagePrompt: promptPack.imagePrompt,
        approvalStatus: "APPROVED",
      },
    });
    project = await prisma.project.findUnique({
      where: { id: created.id },
      include: { scenes: { include: { shots: { include: { mediaVersions: true } } } } },
    });
    shotId = createdShot.id;
  } else {
    const firstScene = project.scenes[0];
    const firstShot = firstScene?.shots?.[0];
    if (!firstShot) throw notFound("Sketch shot not found");
    shotId = firstShot.id;
    const prevStill =
      (firstShot.selectedStillId
        ? firstShot.mediaVersions.find((m) => m.id === firstShot.selectedStillId)
        : undefined) || firstShot.mediaVersions.find((m) => m.kind === "STORYBOARD_STILL");
    if (prevStill?.storagePath && existsSync(prevStill.storagePath)) {
      existingStillPath = prevStill.storagePath;
    }
  }

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }
  const normalizedRoot = normalizeRoot(root.path);

  let sourceImagePath = existingStillPath;
  let importedStill = null;

  if (file && file.size > 0) {
    if (!file.type.startsWith("image/")) {
      throw badRequest("Uploaded file must be PNG, JPG, or WEBP.");
    }
    const imgDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "images"));
    await mkdir(imgDir, { recursive: true });
    const rawExt = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const ext = ALLOWED_IMAGE_EXT.has(rawExt) ? rawExt : "png";
    const imgFilename = `sketch-source-v${Date.now()}.${ext}`;
    const imgPath = resolveSafe(imgDir, imgFilename);
    await writeFile(imgPath, Buffer.from(await file.arrayBuffer()));

    const stillCount = await prisma.shotMedia.count({ where: { shotId, kind: "STORYBOARD_STILL" } });
    importedStill = await prisma.shotMedia.create({
      data: {
        shotId,
        kind: "STORYBOARD_STILL",
        versionNumber: stillCount + 1,
        filename: imgFilename,
        storagePath: imgPath,
        mimeType: file.type,
        fileSize: await fileSize(imgPath),
        checksum: await sha256File(imgPath),
        provenance: "MANUAL_IMPORT",
        approvalStatus: "APPROVED",
        providerId: "upload:sketch-studio",
      },
    });
    await prisma.shot.update({
      where: { id: shotId },
      data: { selectedStillId: importedStill.id },
    });
    sourceImagePath = imgPath;
  } else if (sourceImagePathInput) {
    const userRoots = await prisma.mediaRoot.findMany({ where: { ownerId } });
    const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
    const legacyRoot = path.resolve("./media");
    const allowedRoots = [normalizedRoot, defaultMediaRoot, legacyRoot, ...userRoots.map((r) => r.path)];
    const candidate = path.normalize(sourceImagePathInput);
    if (!allowedRoots.some((r) => isWithinRoot(r, candidate))) {
      throw forbidden("Collage image path escapes registered media roots.");
    }
    if (!existsSync(candidate)) {
      throw badRequest("Selected collage image no longer exists on disk.");
    }
    const imgDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "images"));
    await mkdir(imgDir, { recursive: true });
    const rawExt = (path.extname(candidate).replace(".", "") || "png").toLowerCase();
    const ext = ALLOWED_IMAGE_EXT.has(rawExt) ? rawExt : "png";
    const imgFilename = `sketch-collage-v${Date.now()}.${ext}`;
    const imgPath = resolveSafe(imgDir, imgFilename);
    await copyFile(candidate, imgPath);

    const stillCount = await prisma.shotMedia.count({ where: { shotId, kind: "STORYBOARD_STILL" } });
    importedStill = await prisma.shotMedia.create({
      data: {
        shotId,
        kind: "STORYBOARD_STILL",
        versionNumber: stillCount + 1,
        filename: imgFilename,
        storagePath: imgPath,
        mimeType: ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png",
        fileSize: await fileSize(imgPath),
        checksum: await sha256File(imgPath),
        provenance: "MANUAL_IMPORT",
        approvalStatus: "APPROVED",
        providerId: "collage:sketch-studio",
      },
    });
    await prisma.shot.update({
      where: { id: shotId },
      data: { selectedStillId: importedStill.id },
    });
    sourceImagePath = imgPath;
  }

  if (!sourceImagePath) {
    throw badRequest("Please upload an image to render.");
  }

  if (previewOnly) {
    const previewDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "previews"));
    await mkdir(previewDir, { recursive: true });
    const previewPath = resolveSafe(previewDir, `trace-preview-${Date.now()}.png`);

    const previewRes = await renderProgressiveSketchVideo({
      inputImagePath: sourceImagePath,
      outputVideoPath: previewPath,
      pointer,
      aspect,
      fitMode,
      surface,
      drawMode,
      drawSequence,
      colorOrder,
      penHold,
      linesRatio,
      previewOnly: true,
    });

    if (!previewRes.success || !existsSync(previewPath)) {
      throw badRequest(previewRes.error || "Trace preview failed.");
    }

    return {
      projectId: project!.id,
      shotId,
      stillMedia: importedStill,
      previewPath,
      promptPack,
    };
  }

  if (thumbnailOnly) {
    const thumbDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "thumbnails"));
    await mkdir(thumbDir, { recursive: true });
    const thumbFilename = `wip-thumb-${thumbStyle}-v${Date.now()}.png`;
    const thumbPath = resolveSafe(thumbDir, thumbFilename);

    const thumbRes = await renderProgressiveSketchVideo({
      inputImagePath: sourceImagePath,
      outputVideoPath: thumbPath,
      pointer,
      aspect,
      fitMode,
      surface,
      penHold,
      thumbnailOnly: true,
      thumbStyle,
    });

    if (!thumbRes.success || !existsSync(thumbPath)) {
      throw badRequest(thumbRes.error || "Thumbnail generation failed.");
    }

    return {
      projectId: project!.id,
      shotId,
      stillMedia: importedStill,
      thumbnailPath: thumbPath,
      thumbnailFilename: thumbFilename,
      thumbStyle,
      promptPack,
    };
  }

  let resolvedCustomAudioPath: string | undefined;
  if (audioStyle === "custom_audio" && !previewOnly && !thumbnailOnly) {
    if (customAudioFile && customAudioFile.size > 0) {
      const aExtRaw = (customAudioFile.name.split(".").pop() || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!ALLOWED_AUDIO_EXT.has(aExtRaw)) {
        throw badRequest(`Unsupported audio format ".${aExtRaw}". Use MP3, WAV, M4A, AAC, or OGG.`);
      }
      const audioDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "audio"));
      await mkdir(audioDir, { recursive: true });
      const audioFilename = `sketch-song-v${Date.now()}.${aExtRaw}`;
      const audioDest = resolveSafe(audioDir, audioFilename);
      await writeFile(audioDest, Buffer.from(await customAudioFile.arrayBuffer()));
      resolvedCustomAudioPath = audioDest;
    } else if (customAudioPathInput) {
      const userRoots = await prisma.mediaRoot.findMany({ where: { ownerId } });
      const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
      const legacyRoot = path.resolve("./media");
      const allowedRoots = [normalizedRoot, defaultMediaRoot, legacyRoot, ...userRoots.map((r) => r.path)];
      const candidate = path.normalize(customAudioPathInput);
      if (!allowedRoots.some((r) => isWithinRoot(r, candidate))) {
        throw forbidden("Custom audio path escapes registered media roots.");
      }
      if (!existsSync(candidate)) {
        throw badRequest("Selected song audio file no longer exists on disk.");
      }
      resolvedCustomAudioPath = candidate;
    } else {
      throw badRequest("Please extract a song MP3 or upload a custom MP3/WAV audio file for Custom Song Audio.");
    }
  }

  const videoDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "videos"));
  await mkdir(videoDir, { recursive: true });
  const videoFilename = `cinema-sketch-${pointer}-${surface}-v${Date.now()}.mp4`;
  const videoPath = resolveSafe(videoDir, videoFilename);

  const progressDir = path.join(os.tmpdir(), "sketch-studio-progress");
  const progressJsonPath = safeProgressId && drawMode === "pencil_color" ? path.join(progressDir, `${safeProgressId}.json`) : undefined;
  if (progressJsonPath) {
    await mkdir(progressDir, { recursive: true });
  }

  let rendered;
  try {
    rendered = await renderProgressiveSketchVideo({
      inputImagePath: sourceImagePath,
      outputVideoPath: videoPath,
      pointer,
      aspect,
      fitMode,
      surface,
      drawMode,
      drawSequence,
      colorOrder,
      penHold,
      linesRatio,
      durationSeconds,
      fps: 30,
      audioStyle,
      customAudioPath: resolvedCustomAudioPath,
      openingHook,
      focusPoints: drawMode === "pencil_color" ? focusPoints : undefined,
      progressJsonPath,
    });
  } finally {
    if (progressJsonPath) {
      await rm(progressJsonPath, { force: true }).catch(() => {});
    }
  }

  if (!rendered.success || !existsSync(videoPath)) {
    throw badRequest(rendered.error || "Sketch rendering failed.");
  }

  const vidCount = await prisma.shotMedia.count({ where: { shotId, kind: "VIDEO_CLIP" } });
  const videoMedia = await prisma.shotMedia.create({
    data: {
      shotId,
      kind: "VIDEO_CLIP",
      versionNumber: vidCount + 1,
      filename: videoFilename,
      storagePath: videoPath,
      mimeType: "video/mp4",
      fileSize: await fileSize(videoPath),
      checksum: await sha256File(videoPath),
      width: dims.width,
      height: dims.height,
      durationSeconds: rendered.durationSeconds ?? durationSeconds,
      provenance: "GENERATED",
      approvalStatus: "APPROVED",
      providerId: "local:sketch-renderer",
      modelId: `${pointer}:${surface}:${drawMode}:${drawSequence}:${openingHook}`,
    },
  });

  await prisma.shot.update({
    where: { id: shotId },
    data: {
      selectedVideoId: videoMedia.id,
      aspectRatio: dbAspectRatio,
      targetDurationSeconds: durationSeconds,
      ...(importedStill ? { selectedStillId: importedStill.id } : {}),
    },
  });

  await prisma.project.update({
    where: { id: project!.id },
    data: {
      currentStage: "COMPLETE",
      aspectRatio: dbAspectRatio,
      targetRuntime: Math.round(rendered.durationSeconds ?? durationSeconds),
    },
  });

  return {
    projectId: project!.id,
    shotId,
    media: videoMedia,
    stillMedia: importedStill,
    durationSeconds: rendered.durationSeconds ?? durationSeconds,
    promptPack,
  };
});
