import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { DEFAULT_CHANNEL_PRESETS } from "@/lib/series/channel-presets";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { fileSize, sha256File } from "@/lib/media/checksum";
import {
  renderProgressiveSketchVideo,
  type SketchRendererStyle,
} from "@/lib/media/sketch-renderer";
import { buildCinemaSketchPromptPack } from "@/lib/story/sketch-prompt";

const ALLOWED_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);
const VALID_STYLES = new Set<SketchRendererStyle>(["plotter", "hand", "clean"]);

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
export const GET = apiHandler(async () => {
  const ownerId = await requireUserId();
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
 * POST — JSON mode returns instant ChatGPT/Gemini 9:16 Sketch Prompt + YouTube Shorts pack;
 * multipart/form-data mode uploads ANY image, creates/updates a clean 1-shot Sketch Studio
 * project (< 1s setup), and renders a 1080x1920 progressive plotter/pencil MP4.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const contentType = req.headers.get("content-type") || "";

  if (!contentType.includes("multipart/form-data")) {
    const body = await req.json().catch(() => ({}));
    const songOrMovie = typeof body?.songOrMovie === "string" ? body.songOrMovie : "";
    const characterFocus = typeof body?.characterFocus === "string" ? body.characterFocus : "";
    const panelLayout = typeof body?.panelLayout === "string" ? body.panelLayout : "3panel";
    return {
      promptPack: buildCinemaSketchPromptPack({ songOrMovie, characterFocus, panelLayout }),
    };
  }

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const titleInput = String(formData.get("title") || "").trim();
  const songOrMovie = String(formData.get("songOrMovie") || titleInput || "Tamil Cinema Sketch").trim();
  const characterFocus = String(formData.get("characterFocus") || "").trim();
  const panelLayout = String(formData.get("panelLayout") || "3panel").trim();
  const rawStyle = String(formData.get("style") || "plotter").trim() as SketchRendererStyle;
  const rawDuration = Number(formData.get("durationSeconds") || 50);
  const rawAudio = formData.get("includeAudio");
  const existingProjectId = String(formData.get("projectId") || "").trim();

  const style: SketchRendererStyle = VALID_STYLES.has(rawStyle) ? rawStyle : "plotter";
  const durationSeconds = Number.isFinite(rawDuration) ? Math.max(15, Math.min(90, rawDuration)) : 50;
  const includeAudio = rawAudio !== "false" && rawAudio !== "0";

  const series = await ensureSketchSeries(ownerId);
  const promptPack = buildCinemaSketchPromptPack({ songOrMovie, characterFocus, panelLayout });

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
    if (!file || file.size <= 0) {
      throw badRequest("Please upload an image file (JPG, PNG, or WEBP) to render your Cinema Sketch video.");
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
        aspectRatio: "PORTRAIT_9_16",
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
        aspectRatio: "PORTRAIT_9_16",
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
    sourceImagePath = imgPath;
  }

  if (!sourceImagePath) {
    throw badRequest("Please upload an image to render.");
  }

  const videoDir = resolveSafe(normalizedRoot, path.join("projects", project!.id, "shots", shotId, "videos"));
  await mkdir(videoDir, { recursive: true });
  const videoFilename = `cinema-sketch-${style}-v${Date.now()}.mp4`;
  const videoPath = resolveSafe(videoDir, videoFilename);

  const rendered = await renderProgressiveSketchVideo({
    inputImagePath: sourceImagePath,
    outputVideoPath: videoPath,
    style,
    durationSeconds,
    fps: 30,
    includeAudio,
  });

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
      width: 1080,
      height: 1920,
      durationSeconds: rendered.durationSeconds ?? durationSeconds,
      provenance: "GENERATED",
      approvalStatus: "APPROVED",
      providerId: "local:sketch-renderer",
      modelId: `sketch-${style}`,
    },
  });

  await prisma.shot.update({
    where: { id: shotId },
    data: {
      selectedVideoId: videoMedia.id,
      ...(importedStill ? { selectedStillId: importedStill.id } : {}),
    },
  });

  await prisma.project.update({
    where: { id: project!.id },
    data: { currentStage: "COMPLETE", targetRuntime: Math.round(rendered.durationSeconds ?? durationSeconds) },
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
