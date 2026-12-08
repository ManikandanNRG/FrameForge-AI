import type { GenerationJob } from "@prisma/client";
import path from "node:path";
import { prisma } from "@/lib/db/client";
import { resolveImageProvider } from "@/lib/providers/resolve-image";
import { downloadImageToFile } from "@/lib/providers/openai-image";
import { sha256File, fileSize } from "@/lib/media/checksum";
import { normalizeRoot } from "@/lib/media/paths";
import { getProjectStorageDir } from "@/lib/media/storage-paths";
import { mkdir } from "node:fs/promises";
import { compileCinematicPrompt } from "@/lib/story/prompt-compiler";
import { logger } from "@/lib/logger";
import { resolveShotProductionContext } from "@/lib/production/continuity-resolver";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";

export async function imageGenerationHandler(
  job: GenerationJob,
): Promise<{ ok: true; mediaId: string }> {
  const payload = JSON.parse(job.requestPayload || "{}") as {
    projectId: string;
    shotId: string;
  };
  const { projectId, shotId } = payload;

  const shot = await prisma.shot.findUnique({ where: { id: shotId } });
  if (!shot) throw new Error(`Shot not found: ${shotId}`);

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { series: true },
  });
  if (!project) throw new Error(`Project not found: ${projectId}`);

  const ctx = await resolveShotProductionContext({ projectId, shotId });
  const { provider, modelId } = await resolveImageProvider(project.ownerId);
  const caps = await provider.getCapabilities(modelId);

  logger.info(
    {
      projectId,
      shotId,
      model: modelId,
      workflowModule: ctx.resolvedProfile.module.id,
      supportsImageInput: caps.supportsImageInput,
      refCount: ctx.referenceMedia.length,
    },
    "image generation starting",
  );

  // Determine aspect ratio dimensions (vertical 9:16 for mobile, 16:9 for cinematic, or 1:1)
  let width = 1024;
  let height = 1024;
  if (project.aspectRatio === "PORTRAIT_9_16") {
    width = 768;
    height = 1360;
  } else if (project.aspectRatio === "LANDSCAPE_16_9") {
    width = 1280;
    height = 720;
  }

  const bundle = compileCinematicPrompt({
    actionDescription: shot.actionDescription || shot.imagePrompt || "",
    shotSize: shot.shotSize,
    cameraMovement: shot.cameraMovement,
    lighting: ctx.lighting,
    characterName: ctx.characterName,
    characterDescription: ctx.characterDescription,
    wardrobeLock: ctx.wardrobeLock,
    locationDescription: ctx.locationDescription,
    heroPropLock: ctx.heroPropLock || undefined,
    heroObject: ctx.heroObject || undefined,
    aspectRatio: project.aspectRatio,
    storyLanguage: project.storyLanguage,
    visualStyle: ctx.profile.visualStyle,
    sourceIdea: project.sourceIdea,
    genre: ctx.profile.genre,
    tone: project.tone,
    channelName: project.series?.title,
    channelRules: formatChannelPromptRules(ctx.profile, project.series?.title),
  });

  // Preserve Google Flow / FLUX still prompt structure; append canonical fallback anchors when
  // the image provider does not support image-reference inputs natively.
  const fallbackAnchors: string[] = [];
  if (!caps.supportsImageInput && ctx.propLocks.length > 0) {
    fallbackAnchors.push(`Locked Props & Assets: ${ctx.propLocks.slice(0, 3).join("; ")}`);
  }
  if (ctx.continuityRules.length > 0) {
    fallbackAnchors.push(ctx.continuityRules[0]);
  }
  const promptToUse =
    fallbackAnchors.length > 0
      ? `${bundle.fluxStillPrompt}\nContinuity Anchors: ${fallbackAnchors.join(" | ")}`
      : bundle.fluxStillPrompt;

  const negativePrompt = Array.from(
    new Set([
      ...bundle.universalNegativePrompt.split(",").map((s) => s.trim()).filter(Boolean),
      ...ctx.negativeGuards,
    ]),
  ).join(", ");

  const jobRef = await provider.generate({
    modelId,
    prompt: promptToUse,
    negativePrompt,
    width,
    height,
    ...(caps.supportsImageInput && ctx.referenceMedia.length > 0
      ? { referenceImageStorageKeys: ctx.referenceMedia.map((r) => r.storagePath) }
      : {}),
  });

  // Fetch result URL
  const results = await provider.fetchResults(jobRef.providerJobId);
  const result = results[0];
  if (!result) throw new Error("Image provider returned no results");

  // Find or create media root
  let root = await prisma.mediaRoot.findFirst({ where: { ownerId: project.ownerId } });
  if (!root) {
    const rootPath = normalizeRoot("./media");
    root = await prisma.mediaRoot.create({
      data: { ownerId: project.ownerId, label: "Default", path: rootPath, isDefault: true },
    });
  }

  // Save file locally in isolated project/channel directory
  const projectStorageDir = getProjectStorageDir(project, root.path);
  const dir = path.join(projectStorageDir, "shots", shotId, "images");
  await mkdir(dir, { recursive: true });

  const count = await prisma.shotMedia.count({ where: { shotId, kind: "STORYBOARD_STILL" } });
  const ext = result.mimeType === "image/jpeg" ? "jpg" : "png";
  const filename = `image-v${count + 1}-${Date.now()}.${ext}`;
  const absPath = path.join(dir, filename);

  await downloadImageToFile(result.storageKey, absPath);

  // Clean corner watermark automatically with FFmpeg if present
  const ffmpeg = process.env.FFMPEG_PATH || "C:\\ffmpeg-9.0.2-essentials_build\\bin\\ffmpeg.exe";
  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const { rename } = await import("node:fs/promises");
    const execFileAsync = promisify(execFile);
    const tempPath = `${absPath}.clean.jpg`;
    await execFileAsync(ffmpeg, [
      "-y",
      "-i", absPath,
      "-vf", `crop=in_w:in_h-42:0:0,scale=${width}:${height}:flags=lanczos`,
      "-q:v", "2",
      tempPath,
    ]);
    await rename(tempPath, absPath);
  } catch (cropErr) {
    logger.warn({ err: cropErr }, "Watermark crop skipped or failed");
  }

  const checksum = await sha256File(absPath);
  const size = await fileSize(absPath);

  const media = await prisma.shotMedia.create({
    data: {
      shotId,
      kind: "STORYBOARD_STILL",
      versionNumber: count + 1,
      filename,
      storagePath: absPath,
      mimeType: result.mimeType ?? "image/jpeg",
      fileSize: size,
      checksum,
      width: result.width ?? width,
      height: result.height ?? height,
      prompt: promptToUse,
      providerId: provider.id,
      modelId,
      providerJobId: jobRef.providerJobId,
      provenance: "AI_GENERATED",
      approvalStatus: "DRAFT",
    },
  });

  logger.info({ projectId, shotId, mediaId: media.id }, "image generation succeeded");
  return { ok: true, mediaId: media.id };
}
