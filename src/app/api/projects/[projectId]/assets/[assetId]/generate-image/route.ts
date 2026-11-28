import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound, badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveImageProvider } from "@/lib/providers/resolve-image";
import { downloadImageToFile } from "@/lib/providers/openai-image";
import { sha256File, fileSize } from "@/lib/media/checksum";
import { normalizeRoot } from "@/lib/media/paths";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { logger } from "@/lib/logger";
import { resolveProjectCreativeProfile } from "@/lib/workflows";

/**
 * POST /api/projects/[projectId]/assets/[assetId]/generate-image
 * Generates a high-definition character, location, or prop canonical reference image
 * tailored to the project's WorkflowModule & CreativeProfile, and saves it as canonical AssetMedia.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, assetId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const asset = await prisma.productionAsset.findUnique({
    where: { id: assetId as string },
    include: { mediaAssets: true },
  });
  if (!asset || asset.projectId !== projectId) throw notFound("Asset not found");

  const body = (await req.json().catch(() => ({}))) as { customPrompt?: string };

  let attr: any = {};
  try {
    attr = JSON.parse(asset.attributes || "{}");
  } catch {}

  const resolved = resolveProjectCreativeProfile(project, project.series);
  const { profile, module } = resolved;
  const directives = module.getPromptDirectives(profile);
  const isInedibleOrCulinary = module.id === "inedible-kitchen" || directives.allowCulinaryAsmrRules;
  const isVintage =
    module.id === "historical-documentary" ||
    profile.visualStyle === "VINTAGE_FILM" ||
    (project.sourceIdea && /\b(1900|vintage|old years|historical|retro|ancient|heritage)\b/i.test(project.sourceIdea));

  let promptToUse = body.customPrompt?.trim();

  if (!promptToUse) {
    const assetName = asset.name;
    const assetDesc = (asset.description || "distinct visual reference").replace(/\.+$/, "");
    const wardrobe = attr.wardrobe || profile.characterIdentity.wardrobeLock || "";
    const styleNote = `${profile.visualStyle.toLowerCase().replace(/_/g, " ")}, ${profile.lighting.subjectExposure}, ${profile.lighting.keyLight}`;
    const guardsNote =
      directives.negativeGuards.length > 0
        ? `Avoid: ${directives.negativeGuards.join(", ")}.`
        : "";

    if (asset.assetType === "LOCATION") {
      promptToUse = `Architectural and atmospheric environment reference still of ${assetName}: ${assetDesc}. Lighting: ${attr.lighting || profile.lighting.subjectExposure}. Visual Style: ${styleNote}. Empty environment set reference with crisp depth and zero text or watermarks. ${guardsNote}`;
    } else if (asset.assetType === "PROP" || asset.assetType === "COSTUME" || asset.assetType === "VEHICLE") {
      promptToUse = `Isolated hero ${asset.assetType.toLowerCase()} production reference still of ${assetName}: ${assetDesc}. Clean studio or workshop lighting (${profile.lighting.subjectExposure}), razor-sharp material texture detail, Visual Style: ${styleNote}. Zero text or watermarks. ${guardsNote}`;
    } else if (isVintage) {
      promptToUse = `Authentic archival 35mm photographic character portrait of ${assetName}, ${assetDesc}, strictly wearing ${wardrobe || "period-accurate hand-spun khadi garments"}. Warm sepia/natural archival lighting, authentic textile weave, zero modern clothes or digital sheen.`;
    } else if (isInedibleOrCulinary) {
      promptToUse = `Master artisan culinary portrait of ${assetName}, ${assetDesc}, wearing ${wardrobe || "clean dark rolled-sleeve work shirt and apron"}. Bright 5600K high-visibility daylight lighting, zero murky shadows, 85mm portrait lens, crisp realism. ${guardsNote}`;
    } else {
      promptToUse =
        attr.googleFlowCharacterPrompt ||
        `Character reference sheet portrait of ${assetName}: ${assetDesc}${wardrobe ? `, wearing ${wardrobe}` : ""}. Visual Style: ${styleNote}. Consistent silhouette and expressive detail, zero text or watermarks. ${guardsNote}`;
    }
  }

  const finalPrompt: string = promptToUse || "Master cinematic reference image";

  const { provider, modelId } = await resolveImageProvider(project.ownerId);

  logger.info({ projectId, assetId, assetType: asset.assetType, workflowModule: module.id, model: modelId }, "asset reference image generation starting");

  const width = asset.assetType === "LOCATION" && project.aspectRatio === "LANDSCAPE_16_9" ? 1280 : 1024;
  const height = asset.assetType === "LOCATION" && project.aspectRatio === "LANDSCAPE_16_9" ? 720 : 1024;

  const jobRef = await provider.generate({
    modelId,
    prompt: finalPrompt,
    width,
    height,
  });

  const results = await provider.fetchResults(jobRef.providerJobId);
  const result = results[0];
  if (!result) throw new Error("Image provider returned no results");

  // Locate or create media root
  let root = await prisma.mediaRoot.findFirst({ where: { ownerId: project.ownerId } });
  if (!root) {
    const rootPath = normalizeRoot("./media");
    root = await prisma.mediaRoot.create({
      data: { ownerId: project.ownerId, label: "Default", path: rootPath, isDefault: true },
    });
  }

  // Ensure storage folder exists
  const dir = path.join(root.path, "projects", projectId as string, "characters", assetId as string);
  await mkdir(dir, { recursive: true });

  const ext = result.mimeType === "image/jpeg" ? "jpg" : "png";
  const filename = `character-${asset.name.toLowerCase().replace(/[^a-z0-9]/g, "_")}-${Date.now()}.${ext}`;
  const absPath = path.join(dir, filename);

  await downloadImageToFile(result.storageKey, absPath);

  // Clean corner watermark with FFmpeg if available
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
      "-vf", "crop=in_w:in_h-42:0:0,scale=1024:1024:flags=lanczos",
      "-q:v", "2",
      tempPath,
    ]);
    await rename(tempPath, absPath);
  } catch (cropErr) {
    logger.warn({ err: cropErr }, "Watermark crop skipped or failed");
  }

  const [csum, size] = await Promise.all([sha256File(absPath), fileSize(absPath)]);

  // Reset previously canonical media
  await prisma.assetMedia.updateMany({
    where: { assetId: assetId as string, isCanonical: true },
    data: { isCanonical: false },
  });

  // Create new canonical AssetMedia record
  const media = await prisma.assetMedia.create({
    data: {
      assetId: assetId as string,
      filename,
      storagePath: absPath,
      mimeType: ext === "jpg" ? "image/jpeg" : "image/png",
      fileSize: size,
      checksum: csum,
      isCanonical: true,
      source: "AI_GENERATED",
      providerId: provider.id,
      modelId,
      prompt: finalPrompt,
    },
  });

  // Attach canonicalMediaId to production asset
  await prisma.productionAsset.update({
    where: { id: assetId as string },
    data: { canonicalMediaId: media.id },
  });

  const imageUrl = `/api/media/file?path=${encodeURIComponent(absPath)}&v=${media.id}`;

  return {
    ok: true,
    mediaId: media.id,
    storagePath: absPath,
    imageUrl,
    prompt: finalPrompt,
  };
});
