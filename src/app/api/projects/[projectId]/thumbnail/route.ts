import { z } from "zod";
import path from "node:path";
import fs from "node:fs/promises";
import { mkdir, rename } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveImageProvider } from "@/lib/providers/resolve-image";
import { downloadImageToFile } from "@/lib/providers/openai-image";
import { normalizeRoot } from "@/lib/media/paths";
import { sha256File, fileSize } from "@/lib/media/checksum";
import { logger } from "@/lib/logger";
import {
  generateSocialLaunchKit,
  selectThumbnailPromptForConcept,
  THUMBNAIL_CONCEPT_IDS,
  type LaunchKitOptions,
  type ThumbnailConceptId,
} from "@/lib/story/launch-kit";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { findFfmpeg } from "@/lib/edit/ffmpeg";

const execFileAsync = promisify(execFile);

const launchOptionsSchema = z
  .object({
    selectedConcept: z.enum(THUMBNAIL_CONCEPT_IDS).optional(),
    confirmedCredits: z.array(z.string()).optional(),
    safetyDisclaimer: z
      .object({
        enabled: z.boolean().optional(),
        customText: z.string().optional(),
      })
      .optional(),
    syntheticDisclosure: z
      .object({
        enabled: z.boolean().optional(),
        reminderText: z.string().optional(),
      })
      .optional(),
    expectedQuantity: z.string().optional(),
    dishNameOverride: z.string().optional(),
  })
  .optional();

const thumbnailRequestSchema = z.object({
  concept: z.enum(THUMBNAIL_CONCEPT_IDS).optional(),
  style: z
    .enum(["CURIOSITY_SHOCK", "EPIC_CINEMATIC", "DRAMATIC_CONFLICT", "OBJECT_COOKING_HOOK"])
    .default("OBJECT_COOKING_HOOK"),
  aspectRatio: z.enum(["16:9", "9:16"]).default("16:9"),
  customPrompt: z.string().optional(),
  headlineText: z.string().optional(),
  headlineStyle: z.string().optional(),
  headlineSize: z.string().optional(),
  headlineYOffset: z.number().optional(),
  overlayPosition: z.string().optional(),
  overlayTheme: z.string().optional(),
  fontFamily: z.string().optional(),
  quoteText: z.string().optional(),
  launchOptions: launchOptionsSchema,
});

const patchThumbnailSchema = z
  .object({
    concept: z.enum(THUMBNAIL_CONCEPT_IDS).optional(),
    aspectRatio: z.enum(["16:9", "9:16"]).optional(),
    launchOptions: launchOptionsSchema,
  })
  .passthrough();

function resolveThumbnailConcept(
  explicitConcept?: ThumbnailConceptId,
  persistedConcept?: unknown,
): ThumbnailConceptId {
  if (explicitConcept) return explicitConcept;
  if (
    typeof persistedConcept === "string" &&
    (THUMBNAIL_CONCEPT_IDS as readonly string[]).includes(persistedConcept)
  ) {
    return persistedConcept as ThumbnailConceptId;
  }
  return "CHARACTER_PRESENTATION";
}

/**
 * GET /api/projects/[projectId]/thumbnail
 * Fetches the latest saved YouTube thumbnail artifact and full social launch kit.
 */
export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      productionAssets: true,
      scenes: {
        include: { shots: true },
        orderBy: { sceneNumber: "asc" },
      },
    },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const resolvedProfile = resolveProjectCreativeProfile(project);
  const isInedibleWorkflow = resolvedProfile.module.id === "inedible-kitchen";

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  let approvedMasterUrl: string | null = null;
  if (root && isInedibleWorkflow) {
    const approvedPath = path.join(root.path, "projects", projectId as string, "thumbnails", "approved-master-chef.jpg");
    try {
      await fs.access(approvedPath);
      approvedMasterUrl = `/api/media/file?path=${encodeURIComponent(approvedPath)}`;
    } catch {}
  }

  const artifact = await prisma.storyArtifact.findFirst({
    where: { projectId: projectId as string, artifactType: "YOUTUBE_THUMBNAIL" },
    include: {
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
      },
    },
  });

  let thumbnailData: Record<string, any> | null = null;
  if (artifact && artifact.versions[0]) {
    try {
      thumbnailData = JSON.parse(artifact.versions[0].contentText);
    } catch {}
  }

  const persistedLaunchOptions: LaunchKitOptions | undefined = thumbnailData?.launchOptions;
  const activeConcept = resolveThumbnailConcept(
    persistedLaunchOptions?.selectedConcept,
    thumbnailData?.concept,
  );
  const launchKit = generateSocialLaunchKit({
    ...project,
    launchOptions: {
      ...(persistedLaunchOptions || {}),
      selectedConcept: activeConcept,
    },
  });

  const aspect: "16:9" | "9:16" =
    thumbnailData?.aspectRatio === "9:16" || project.aspectRatio === "PORTRAIT_9_16"
      ? "9:16"
      : "16:9";
  const defaultPrompt = selectThumbnailPromptForConcept(launchKit, activeConcept, aspect);

  if (!thumbnailData) {
    thumbnailData = {
      concept: activeConcept,
      prompt: defaultPrompt,
      aspectRatio: aspect,
      style: isInedibleWorkflow ? "OBJECT_COOKING_HOOK" : "EPIC_CINEMATIC",
      headlineText: isInedibleWorkflow ? launchKit.overlayPresentation.defaultHeadline : project.title.toUpperCase().slice(0, 32),
      overlayStyle: "viral-header",
      fontSize: "large",
      fontFamily: "Impact",
      gradient: "sunset",
      verticalPos: 5,
      horizontalPos: "top-center",
      launchOptions: launchKit.confirmedCredits.length > 0 || persistedLaunchOptions ? persistedLaunchOptions : undefined,
    };
  } else {
    // Preserve historical artifacts cleanly; only repair cross-object keyboard prompt leakage without injecting headline text
    thumbnailData.concept = activeConcept;
    if (isInedibleWorkflow) {
      const combined = `${project.title} ${project.description || ""} ${project.sourceIdea || ""}`.toLowerCase();
      const isKeyboardProject = /keyboard|keycap|cherry\s*mx|switch/i.test(combined);
      const hasStaleKeyboard =
        !isKeyboardProject &&
        typeof thumbnailData.prompt === "string" &&
        /mechanical keyboard|cherry mx|keycap/i.test(thumbnailData.prompt);
      if (hasStaleKeyboard || !thumbnailData.prompt) {
        thumbnailData.prompt = defaultPrompt;
      }
    }
  }

  return {
    ok: true,
    thumbnail: thumbnailData,
    approvedMasterUrl,
    launchKit,
    metadataValidation: launchKit.metadataValidation,
  };
});

/**
 * PATCH /api/projects/[projectId]/thumbnail
 * Updates thumbnail concept, overlay presentation settings, or launch disclosure/credit options.
 */
export const PATCH = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;
  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      productionAssets: true,
      scenes: {
        include: { shots: true },
        orderBy: { sceneNumber: "asc" },
      },
    },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const rawBody = await req.json().catch(() => ({}));
  const parsedBody = patchThumbnailSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    throw badRequest("Invalid thumbnail update payload");
  }
  const body = parsedBody.data;

  let artifact = await prisma.storyArtifact.findFirst({
    where: { projectId: projectId as string, artifactType: "YOUTUBE_THUMBNAIL" },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });

  let currentData: Record<string, any> = {};
  if (artifact && artifact.versions[0]) {
    try { currentData = JSON.parse(artifact.versions[0].contentText); } catch {}
  }

  const mergedLaunchOptions: LaunchKitOptions = {
    ...(currentData.launchOptions || {}),
    ...(body.launchOptions || {}),
    ...(body.concept ? { selectedConcept: body.concept } : {}),
  };

  const activeConcept = resolveThumbnailConcept(body.concept, mergedLaunchOptions.selectedConcept ?? currentData.concept);

  const launchKit = generateSocialLaunchKit({
    ...project,
    launchOptions: {
      ...mergedLaunchOptions,
      selectedConcept: activeConcept,
    },
  });

  const aspect: "16:9" | "9:16" =
    body.aspectRatio === "9:16" || currentData.aspectRatio === "9:16" || project.aspectRatio === "PORTRAIT_9_16"
      ? "9:16"
      : "16:9";

  const updatedData = {
    ...currentData,
    ...body,
    concept: activeConcept,
    launchOptions: mergedLaunchOptions,
    prompt:
      body.concept || !currentData.prompt
        ? selectThumbnailPromptForConcept(launchKit, activeConcept, aspect)
        : currentData.prompt,
    updatedAt: new Date().toISOString(),
  };

  let artifactId = artifact?.id;
  if (!artifactId) {
    const created = await prisma.storyArtifact.create({
      data: {
        projectId: projectId as string,
        artifactType: "YOUTUBE_THUMBNAIL",
        approvalStatus: "APPROVED",
      },
    });
    artifactId = created.id;
  }

  const nextVersion = (await prisma.artifactVersion.count({ where: { artifactId } })) + 1;
  const version = await prisma.artifactVersion.create({
    data: {
      artifactId,
      versionNumber: nextVersion,
      contentText: JSON.stringify(updatedData),
    },
  });

  await prisma.storyArtifact.update({
    where: { id: artifactId },
    data: { currentVersionId: version.id },
  });

  return {
    ok: true,
    thumbnail: updatedData,
    launchKit,
    metadataValidation: launchKit.metadataValidation,
  };
});

/**
 * POST /api/projects/[projectId]/thumbnail
 * Generates text-free thumbnail artwork using FLUX.1 (Free) for the selected concept.
 * Typography overlays remain a separate presentation layer.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      productionAssets: true,
      scenes: {
        include: { shots: true },
        orderBy: { sceneNumber: "asc" },
      },
    },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const body = await req.json().catch(() => ({}));
  const parsed = thumbnailRequestSchema.safeParse(body);
  if (!parsed.success) throw badRequest("Invalid thumbnail request");

  const resolvedProfile = resolveProjectCreativeProfile(project);
  const isInedibleWorkflow = resolvedProfile.module.id === "inedible-kitchen";

  const existingArtifact = await prisma.storyArtifact.findFirst({
    where: { projectId: projectId as string, artifactType: "YOUTUBE_THUMBNAIL" },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
  });
  let existingData: Record<string, any> = {};
  if (existingArtifact?.versions[0]) {
    try { existingData = JSON.parse(existingArtifact.versions[0].contentText); } catch {}
  }

  const { concept, style, aspectRatio, customPrompt, headlineText, launchOptions } = parsed.data;
  const activeConcept = resolveThumbnailConcept(concept, existingData.concept);
  const mergedLaunchOptions: LaunchKitOptions = {
    ...(existingData.launchOptions || {}),
    ...(launchOptions || {}),
    selectedConcept: activeConcept,
  };

  const launchKit = generateSocialLaunchKit({
    ...project,
    launchOptions: mergedLaunchOptions,
  });

  // 1. Identify key character and location anchors from the Production Bible
  const characters = project.productionAssets.filter((a) => a.assetType === "CHARACTER");
  const locations = project.productionAssets.filter((a) => a.assetType === "LOCATION");

  const leadChar = characters[0];
  let leadCharDesc = "";
  if (leadChar) {
    let attr: Record<string, unknown> = {};
    try { attr = JSON.parse(leadChar.attributes || "{}"); } catch {}
    leadCharDesc = `${leadChar.name}, ${leadChar.description}${attr.wardrobe ? `, wearing ${String(attr.wardrobe)}` : ""}`;
  }

  const leadLoc = locations[0];
  const leadLocDesc = leadLoc ? leadLoc.description : "cinematic world";

  // 2. Synthesize text-free artwork prompt driven by selected concept (or explicit non-Inedible style preset)
  let styleModifier = "";
  if (concept || style === "OBJECT_COOKING_HOOK" || isInedibleWorkflow) {
    styleModifier = selectThumbnailPromptForConcept(launchKit, activeConcept, aspectRatio);
  } else if (style === "CURIOSITY_SHOCK") {
    styleModifier = `hyper-viral YouTube thumbnail, ${aspectRatio === "9:16" ? "720x1280 9:16 vertical" : "1280x720 16:9 widescreen"} composition, tight medium close-up of ${leadCharDesc || "lead protagonist"}, intense confident eye contact directly looking into the camera lens, dramatic high-contrast golden-yellow rim lighting, vibrant saturated cinematic grading, deep volumetric shadows, tack-sharp 8k uhd photorealistic, cinematic depth of field, strictly text-free artwork, zero text, zero watermarks, zero distorted anatomy`;
  } else if (style === "EPIC_CINEMATIC") {
    styleModifier = `epic cinematic YouTube thumbnail, ${aspectRatio === "9:16" ? "720x1280 9:16 vertical" : "1280x720 16:9 widescreen"} composition, heroic dynamic composition of ${leadCharDesc || "lead protagonist"} standing amidst ${leadLocDesc}, breathtaking golden hour atmosphere, deep dramatic shadows, volumetric sun rays, anamorphic lens flare, 8k uhd, ultra-detailed tactile textures, vibrant color saturation, strictly text-free artwork, zero text, zero watermarks`;
  } else {
    styleModifier = `high-tension dramatic conflict YouTube thumbnail, ${aspectRatio === "9:16" ? "720x1280 9:16 vertical" : "1280x720 16:9 widescreen"} composition, urgent high-stakes moment, ${leadCharDesc || "lead protagonist"} in high emotional intensity, dramatic teal and orange cinematic color grading, atmospheric smoke and dust particles in the air, intense focused gaze, tack-sharp 8k, strictly text-free artwork, zero text, zero watermarks`;
  }

  const finalPrompt = customPrompt && customPrompt.trim().length > 10
    ? `high-CTR viral thumbnail, ${aspectRatio === "9:16" ? "9:16 vertical" : "16:9 widescreen"}, ${customPrompt.trim()}, bright 5600K high-visibility studio lighting, crisp object clarity, vibrant saturated grading, tack-sharp 8k uhd, strictly text-free artwork, NO text, NO typography, NO watermarks`
    : styleModifier;

  const targetWidth = aspectRatio === "9:16" ? 720 : 1280;
  const targetHeight = aspectRatio === "9:16" ? 1280 : 720;

  logger.info({ projectId, concept: activeConcept, style, aspectRatio, prompt: finalPrompt.slice(0, 120) }, "generating YouTube/Reels thumbnail");

  // 3. Resolve Image Provider (Defaults to 100% Free FLUX.1)
  const { provider, modelId } = await resolveImageProvider(ownerId);

  // 4. Generate Thumbnail
  const jobRef = await provider.generate({
    modelId,
    prompt: finalPrompt,
    width: targetWidth,
    height: targetHeight,
  });

  const results = await provider.fetchResults(jobRef.providerJobId);
  const result = results[0];
  if (!result) throw new Error("Image provider returned no results for thumbnail");

  // 5. Ensure media root exists
  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    const rootPath = normalizeRoot("./media");
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: rootPath, isDefault: true },
    });
  }

  // 6. Download and store locally
  const dir = path.join(root.path, "projects", projectId as string, "thumbnails");
  await mkdir(dir, { recursive: true });

  const ext = result.mimeType === "image/jpeg" ? "jpg" : "png";
  const filename = `yt-thumbnail-${aspectRatio.replace(":", "x")}-${Date.now()}.${ext}`;
  const absPath = path.join(dir, filename);

  await downloadImageToFile(result.storageKey, absPath);

  // 7. Auto-crop Pollinations corner watermark using FFmpeg if available
  const ffmpeg = findFfmpeg();
  if (ffmpeg) {
    try {
      const tempPath = `${absPath}.clean.jpg`;
      const scaleFilter = `scale=${targetWidth}:${targetHeight}:flags=lanczos`;
      await execFileAsync(ffmpeg, [
        "-y",
        "-i", absPath,
        "-vf", `crop=in_w:in_h-42:0:0,${scaleFilter}`,
        "-q:v", "2",
        tempPath,
      ]);
      await rename(tempPath, absPath);
    } catch (cropErr) {
      logger.warn({ err: cropErr }, "Thumbnail watermark crop skipped or failed");
    }
  }

  const checksum = await sha256File(absPath);
  const size = await fileSize(absPath);

  const fileUrl = `/api/media/file?path=${encodeURIComponent(absPath)}`;

  const thumbnailData = {
    ...existingData,
    thumbnailPath: absPath,
    thumbnailUrl: fileUrl,
    concept: activeConcept,
    prompt: finalPrompt,
    style,
    aspectRatio,
    headlineText: headlineText ?? existingData.headlineText ?? "",
    headlineStyle: parsed.data.headlineStyle ?? existingData.headlineStyle,
    headlineSize: parsed.data.headlineSize ?? existingData.headlineSize,
    headlineYOffset: parsed.data.headlineYOffset ?? existingData.headlineYOffset,
    overlayPosition: parsed.data.overlayPosition ?? existingData.overlayPosition,
    overlayTheme: parsed.data.overlayTheme ?? existingData.overlayTheme,
    fontFamily: parsed.data.fontFamily ?? existingData.fontFamily,
    quoteText: parsed.data.quoteText ?? existingData.quoteText,
    launchOptions: mergedLaunchOptions,
    checksum,
    fileSize: size,
    createdAt: new Date().toISOString(),
  };

  // 8. Save or update StoryArtifact
  let artifact = await prisma.storyArtifact.findFirst({
    where: { projectId: projectId as string, artifactType: "YOUTUBE_THUMBNAIL" },
  });

  if (!artifact) {
    artifact = await prisma.storyArtifact.create({
      data: {
        projectId: projectId as string,
        artifactType: "YOUTUBE_THUMBNAIL",
        approvalStatus: "APPROVED",
      },
    });
  }

  const nextVersion = await prisma.artifactVersion.count({ where: { artifactId: artifact.id } }) + 1;
  const version = await prisma.artifactVersion.create({
    data: {
      artifactId: artifact.id,
      versionNumber: nextVersion,
      contentText: JSON.stringify(thumbnailData),
    },
  });

  await prisma.storyArtifact.update({
    where: { id: artifact.id },
    data: { currentVersionId: version.id },
  });

  return {
    ok: true,
    thumbnail: thumbnailData,
    launchKit,
    metadataValidation: launchKit.metadataValidation,
  };
});
