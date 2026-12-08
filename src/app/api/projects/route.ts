import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  CreativeProfileOverridesSchema,
  getWorkflowModule,
  resolveProjectCreativeProfile,
} from "@/lib/workflows";

const createSchema = z.object({
  title:         z.string().min(1, "title is required").max(200),
  sourceIdea:    z.string().min(1, "sourceIdea is required"),
  description:   z.string().max(2000).optional(),
  genre:         z.string().max(100).optional(),
  tone:          z.string().max(100).optional(),
  visualStyle:   z.string().optional(),
  dialogueMode:  z.enum(["DIALOGUE", "VOICEOVER", "NO_DIALOGUE", "PURE_ASMR_FOLEY", "HYBRID"]).optional(),
  targetRuntime: z.number().int().min(15).max(7200).optional(),
  aspectRatio:   z.string().optional(),
  audience:      z.string().max(200).optional(),
  storyLanguage: z.string().max(30).optional(),
  seriesId:      z.string().min(1).max(100).optional().nullable(),
  studioEnvironment: z.string().max(1000).optional(),
  workflowModule: z.string().min(1).max(100).optional(),
  creativeProfile: CreativeProfileOverridesSchema.optional(),
  creativeProfileJson: z.string().max(20000).optional(),
});

import { getProjectProductionSummary } from "@/lib/production/external-tracker";

export const GET = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const seriesIdFilter = new URL(req.url).searchParams.get("seriesId");
  const projects = await prisma.project.findMany({
    where: {
      ownerId,
      ...(seriesIdFilter ? { seriesId: seriesIdFilter } : {}),
    },
    include: {
      series: {
        select: {
          id: true,
          title: true,
          slug: true,
          workflowModule: true,
          visualStyle: true,
          genre: true,
          storyLanguage: true,
          aspectRatio: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const summaries = await Promise.all(
    projects.map(async (p) => {
      try {
        const { summary } = await getProjectProductionSummary(p.id);
        return [
          p.id,
          {
            completionPercent: summary.completionPercent,
            isCompleted: summary.isCompleted,
            shotsTotal: summary.shotsTotal,
            shotsApproved: summary.shotsApproved,
            openRevisionsCount: summary.openRevisionsCount,
            hasFinalMaster: summary.hasFinalMaster,
            nextRecommendedAction: summary.nextRecommendedAction,
          },
        ] as const;
      } catch {
        return [p.id, null] as const;
      }
    }),
  );
  const summaryMap = new Map(summaries);

  return {
    projects: projects.map((p) => ({
      ...p,
      productionSummary: summaryMap.get(p.id) ?? null,
    })),
  };
});

export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) throw badRequest("Invalid project", parsed.error.issues);
  const {
    title, sourceIdea, description, genre, tone, visualStyle, dialogueMode,
    targetRuntime, aspectRatio, audience, storyLanguage, seriesId, studioEnvironment,
    workflowModule, creativeProfile, creativeProfileJson,
  } = parsed.data;

  const channelSeries = seriesId
    ? await prisma.series.findFirst({
        where: { id: seriesId, ownerId },
        include: {
          episodes: {
            select: { episodeNumber: true },
            orderBy: { episodeNumber: "desc" },
            take: 1,
          },
        },
      })
    : null;
  if (seriesId && !channelSeries) {
    throw badRequest("Selected YouTube channel (series) not found");
  }

  const effectiveWorkflowModule = workflowModule ?? channelSeries?.workflowModule ?? undefined;
  const moduleDefaults = effectiveWorkflowModule
    ? getWorkflowModule(effectiveWorkflowModule)?.defaultProfile
    : undefined;

  let serializedProfileJson: string | undefined =
    creativeProfileJson ?? channelSeries?.creativeProfileJson ?? undefined;
  if (creativeProfile) {
    serializedProfileJson = JSON.stringify(creativeProfile);
  } else if (serializedProfileJson) {
    try {
      const check = CreativeProfileOverridesSchema.safeParse(JSON.parse(serializedProfileJson));
      if (!check.success) throw badRequest("Invalid creativeProfileJson", check.error.issues);
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") throw err;
      throw badRequest("creativeProfileJson must be valid JSON");
    }
  }

  const nextEpisodeNumber = channelSeries
    ? (channelSeries.episodes[0]?.episodeNumber ?? 0) + 1
    : undefined;

  const project = await prisma.project.create({
    data: {
      ownerId,
      seriesId: channelSeries?.id ?? null,
      episodeNumber: nextEpisodeNumber ?? null,
      title,
      sourceIdea,
      description,
      genre: genre || channelSeries?.genre || moduleDefaults?.genre,
      tone: tone || channelSeries?.tone || undefined,
      visualStyle: visualStyle ?? channelSeries?.visualStyle ?? moduleDefaults?.visualStyle,
      dialogueMode: dialogueMode ?? (channelSeries?.dialogueMode as any) ?? (moduleDefaults?.legacyDialogueMode as any),
      targetRuntime: targetRuntime ?? channelSeries?.targetRuntime ?? moduleDefaults?.durationPolicy.defaultEpisodeSeconds,
      aspectRatio: aspectRatio ?? channelSeries?.aspectRatio ?? moduleDefaults?.platformAspectRatio,
      audience: audience || moduleDefaults?.targetAudience,
      storyLanguage: storyLanguage || channelSeries?.storyLanguage || undefined,
      studioEnvironment: studioEnvironment || channelSeries?.defaultStudioEnvironment || undefined,
      chefWardrobeOverride: channelSeries?.defaultChefWardrobe || undefined,
      workflowModule: effectiveWorkflowModule,
      creativeProfileJson: serializedProfileJson,
    },
    include: {
      series: {
        select: {
          id: true,
          title: true,
          slug: true,
          workflowModule: true,
          visualStyle: true,
        },
      },
    },
  });
  return {
    project,
    creativeProfile: resolveProjectCreativeProfile(project, channelSeries).profile,
  };
});
