import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { CreativeProfileOverridesSchema, resolveProjectCreativeProfile } from "@/lib/workflows";

const updateSchema = z.object({
  title:        z.string().min(1).max(200).optional(),
  description:  z.string().max(2000).optional(),
  sourceIdea:   z.string().min(1).max(5000).optional(),
  genre:        z.string().max(100).optional(),
  tone:         z.string().max(100).optional(),
  visualStyle:  z.string().optional(),
  dialogueMode: z.enum(["DIALOGUE", "VOICEOVER", "NO_DIALOGUE", "PURE_ASMR_FOLEY"]).optional(),
  targetRuntime: z.number().int().min(15).max(7200).optional(),
  aspectRatio:  z.string().optional(),
  audience:     z.string().max(200).optional(),
  storyLanguage: z.string().max(20).optional(),
  seriesId:     z.string().nullable().optional(),
  episodeNumber: z.number().int().nullable().optional(),
  studioEnvironment: z.string().max(500).nullable().optional(),
  chefWardrobeOverride: z.string().max(500).nullable().optional(),
  workflowModule: z.string().min(1).max(100).nullable().optional(),
  creativeProfile: CreativeProfileOverridesSchema.nullable().optional(),
  creativeProfileJson: z.string().max(20000).nullable().optional(),
});

export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;
  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      series: {
        include: {
          episodes: {
            select: { id: true, title: true, episodeNumber: true, status: true },
            orderBy: { episodeNumber: "asc" },
          },
        },
      },
      scenes: {
        include: { shots: true },
        orderBy: { sceneNumber: "asc" },
      },
      productionAssets: true,
    },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();
  return {
    project,
    creativeProfile: resolveProjectCreativeProfile(project, project.series).profile,
  };
});

export const PATCH = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;
  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const parsed = updateSchema.safeParse(await req.json());
  if (!parsed.success) throw badRequest("Invalid update", parsed.error.issues);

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

  const updated = await prisma.project.update({
    where: { id: projectId as string },
    data: updateData,
    include: { series: true },
  });
  return {
    project: updated,
    creativeProfile: resolveProjectCreativeProfile(updated, updated.series).profile,
  };
});

export const DELETE = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;
  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();
  await prisma.project.delete({ where: { id: projectId as string } });
  return { ok: true };
});
