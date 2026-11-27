import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { CreativeProfileOverridesSchema, resolveSeriesCreativeProfile } from "@/lib/workflows";

const updateSeriesSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  visualStyle: z.string().optional(),
  genre: z.string().max(100).optional(),
  tone: z.string().max(100).optional(),
  dialogueMode: z.string().optional(),
  aspectRatio: z.string().optional(),
  targetRuntime: z.number().int().min(15).max(7200).optional(),
  storyLanguage: z.string().max(20).optional(),
  defaultStudioEnvironment: z.string().max(500).optional(),
  defaultChefWardrobe: z.string().max(500).optional(),
  workflowModule: z.string().min(1).max(100).nullable().optional(),
  creativeProfile: CreativeProfileOverridesSchema.nullable().optional(),
  creativeProfileJson: z.string().max(20000).nullable().optional(),
});

export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { seriesId } = await ctx.params;
  const series = await prisma.series.findUnique({
    where: { id: seriesId as string },
    include: {
      episodes: {
        orderBy: { episodeNumber: "asc" },
      },
    },
  });

  if (!series) throw notFound("Series not found");
  if (series.ownerId !== ownerId) throw forbidden();

  return { series, creativeProfile: resolveSeriesCreativeProfile(series).profile };
});

export const PATCH = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { seriesId } = await ctx.params;
  const series = await prisma.series.findUnique({ where: { id: seriesId as string } });

  if (!series) throw notFound("Series not found");
  if (series.ownerId !== ownerId) throw forbidden();

  const parsed = updateSeriesSchema.safeParse(await req.json());
  if (!parsed.success) throw badRequest("Invalid series update", parsed.error.issues);

  const { creativeProfile, ...restData } = parsed.data;
  const updateData: Record<string, unknown> = { ...restData };
  if (creativeProfile !== undefined) {
    updateData.creativeProfileJson = creativeProfile ? JSON.stringify(creativeProfile) : null;
  } else if (typeof restData.creativeProfileJson === "string") {
    try {
      const check = CreativeProfileOverridesSchema.safeParse(JSON.parse(restData.creativeProfileJson));
      if (!check.success) throw badRequest("Invalid creativeProfileJson", check.error.issues);
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") throw err;
      throw badRequest("creativeProfileJson must be valid JSON");
    }
  }

  const updated = await prisma.series.update({
    where: { id: seriesId as string },
    data: updateData,
    include: {
      episodes: {
        orderBy: { episodeNumber: "asc" },
      },
    },
  });

  return { ok: true, series: updated, creativeProfile: resolveSeriesCreativeProfile(updated).profile };
});

export const DELETE = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { seriesId } = await ctx.params;
  const series = await prisma.series.findUnique({ where: { id: seriesId as string } });

  if (!series) throw notFound("Series not found");
  if (series.ownerId !== ownerId) throw forbidden();

  await prisma.series.delete({ where: { id: seriesId as string } });
  return { ok: true, deletedId: seriesId };
});
