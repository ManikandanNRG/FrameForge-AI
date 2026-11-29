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
  storyLanguage: z.string().max(10).optional(),
  workflowModule: z.string().min(1).max(100).optional(),
  creativeProfile: CreativeProfileOverridesSchema.optional(),
  creativeProfileJson: z.string().max(20000).optional(),
});

import { getProjectProductionSummary } from "@/lib/production/external-tracker";

export const GET = apiHandler(async () => {
  const ownerId = await requireUserId();
  const projects = await prisma.project.findMany({
    where: { ownerId },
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
    targetRuntime, aspectRatio, audience, storyLanguage, workflowModule,
    creativeProfile, creativeProfileJson,
  } = parsed.data;

  const moduleDefaults = workflowModule
    ? getWorkflowModule(workflowModule)?.defaultProfile
    : undefined;

  let serializedProfileJson: string | undefined = creativeProfileJson;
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

  const project = await prisma.project.create({
    data: {
      ownerId,
      title,
      sourceIdea,
      description,
      genre: genre ?? moduleDefaults?.genre,
      tone,
      visualStyle: visualStyle ?? moduleDefaults?.visualStyle,
      dialogueMode: dialogueMode ?? (moduleDefaults?.legacyDialogueMode as any),
      targetRuntime: targetRuntime ?? moduleDefaults?.durationPolicy.defaultEpisodeSeconds,
      aspectRatio: aspectRatio ?? moduleDefaults?.platformAspectRatio,
      audience: audience ?? moduleDefaults?.targetAudience,
      storyLanguage,
      workflowModule,
      creativeProfileJson: serializedProfileJson,
    },
  });
  return {
    project,
    creativeProfile: resolveProjectCreativeProfile(project).profile,
  };
});
