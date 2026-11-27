import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  CreativeProfileOverridesSchema,
  getWorkflowModule,
  resolveSeriesCreativeProfile,
} from "@/lib/workflows";

const createSeriesSchema = z.object({
  title: z.string().min(1).max(200),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/i, "Slug must be alphanumeric and dashes only"),
  description: z.string().max(2000).optional(),
  visualStyle: z.string().optional(),
  genre: z.string().max(100).optional(),
  tone: z.string().max(100).optional(),
  dialogueMode: z.string().optional(),
  aspectRatio: z.string().optional(),
  targetRuntime: z.number().int().min(15).max(7200).optional(),
  storyLanguage: z.string().optional(),
  defaultStudioEnvironment: z.string().max(500).optional(),
  defaultChefWardrobe: z.string().max(500).optional(),
  workflowModule: z.string().min(1).max(100).optional(),
  creativeProfile: CreativeProfileOverridesSchema.optional(),
  creativeProfileJson: z.string().max(20000).optional(),
});

export const GET = apiHandler(async () => {
  const ownerId = await requireUserId();
  const seriesList = await prisma.series.findMany({
    where: { ownerId },
    include: {
      episodes: {
        select: {
          id: true,
          title: true,
          episodeNumber: true,
          status: true,
          currentStage: true,
          studioEnvironment: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { episodeNumber: "asc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return { series: seriesList };
});

export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const body = await req.json();
  const parsed = createSeriesSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest("Invalid series data", parsed.error.issues);
  }

  const existing = await prisma.series.findFirst({
    where: { ownerId, slug: parsed.data.slug.toLowerCase() },
  });
  if (existing) {
    throw badRequest(`A series with slug "${parsed.data.slug}" already exists.`);
  }

  const moduleDefaults = parsed.data.workflowModule
    ? getWorkflowModule(parsed.data.workflowModule)?.defaultProfile
    : undefined;

  let serializedProfileJson: string | undefined = parsed.data.creativeProfileJson;
  if (parsed.data.creativeProfile) {
    serializedProfileJson = JSON.stringify(parsed.data.creativeProfile);
  } else if (serializedProfileJson) {
    try {
      const check = CreativeProfileOverridesSchema.safeParse(JSON.parse(serializedProfileJson));
      if (!check.success) throw badRequest("Invalid creativeProfileJson", check.error.issues);
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") throw err;
      throw badRequest("creativeProfileJson must be valid JSON");
    }
  }

  const series = await prisma.series.create({
    data: {
      ownerId,
      title: parsed.data.title,
      slug: parsed.data.slug.toLowerCase(),
      description: parsed.data.description,
      visualStyle: parsed.data.visualStyle ?? moduleDefaults?.visualStyle ?? "CULINARY_MACRO_ASMR",
      genre: parsed.data.genre ?? moduleDefaults?.genre ?? "Culinary & Cooking ASMR",
      tone: parsed.data.tone ?? "Satisfying, Crisp & Hypnotic",
      dialogueMode: parsed.data.dialogueMode ?? moduleDefaults?.legacyDialogueMode ?? "PURE_ASMR_FOLEY",
      aspectRatio: parsed.data.aspectRatio ?? moduleDefaults?.platformAspectRatio ?? "PORTRAIT_9_16",
      targetRuntime: parsed.data.targetRuntime ?? moduleDefaults?.durationPolicy.defaultEpisodeSeconds ?? 20,
      storyLanguage: parsed.data.storyLanguage ?? "en",
      defaultStudioEnvironment: parsed.data.defaultStudioEnvironment,
      defaultChefWardrobe: parsed.data.defaultChefWardrobe,
      workflowModule: parsed.data.workflowModule,
      creativeProfileJson: serializedProfileJson,
    },
    include: { episodes: true },
  });

  const resolved = resolveSeriesCreativeProfile(series);
  return { ok: true, series, creativeProfile: resolved.profile };
});
