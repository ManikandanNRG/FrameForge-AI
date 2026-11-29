import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { quickAuditScript, polishScreenplayWithAI, type RawSceneInput } from "@/lib/story/script-doctor";

const requestSchema = z.object({
  action: z.enum(["audit", "polish"]).default("audit"),
  scenes: z.array(
    z.object({
      sceneNumber: z.number().optional(),
      num: z.number().optional(),
      heading: z.string().optional().default("SCENE"),
      location: z.string().optional().default("Main Location"),
      timeOfDay: z.string().optional().default("DAY"),
      action: z.string().optional(),
      actionSummary: z.string().optional(),
      dialogue: z.string().nullable().optional().default(""),
      voiceover: z.string().nullable().optional().default(""),
      audioScript: z.string().nullable().optional().default(""),
      foley: z.string().nullable().optional().default(""),
      estimatedDurationSeconds: z.number().nullable().optional().default(8),
    })
  ).optional(),
});

export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: {
      storyArtifacts: {
        include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
      },
      scenes: { orderBy: { sceneNumber: "asc" } },
      series: true,
    },
  });

  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const body = await req.json().catch(() => ({}));
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) throw badRequest("Invalid script doctor parameters", parsed.error.issues);

  const { action, scenes: rawIncomingScenes } = parsed.data;

  // 1. Resolve scenes: normalize incoming (handling legacy { num, foley } shape) OR from SCREENPLAY artifact OR DB scenes
  let scenes: RawSceneInput[] = (rawIncomingScenes || []).map((s, idx) => ({
    sceneNumber: s.sceneNumber ?? s.num ?? idx + 1,
    heading: s.heading || `SCENE ${idx + 1}`,
    location: s.location || "Main Location",
    timeOfDay: s.timeOfDay || "DAY",
    action: s.action ?? s.actionSummary ?? "",
    dialogue: s.dialogue ?? "",
    voiceover: s.voiceover ?? "",
    audioScript: (s.audioScript || s.foley) ?? "",
    estimatedDurationSeconds: s.estimatedDurationSeconds ?? 8,
  }));
  if (scenes.length === 0) {
    const spArtifact = project.storyArtifacts.find((a) => a.artifactType === "SCREENPLAY");
    const spVersion = spArtifact?.versions[0];
    if (spVersion?.contentText) {
      try {
        const parsedJson = JSON.parse(spVersion.contentText);
        if (Array.isArray(parsedJson.scenes) && parsedJson.scenes.length > 0) {
          scenes = parsedJson.scenes;
        }
      } catch {}
    }
  }

  // Fallback to DB scenes if artifact was empty
  if (scenes.length === 0 && project.scenes.length > 0) {
    scenes = project.scenes.map((s) => ({
      sceneNumber: s.sceneNumber,
      heading: s.heading,
      location: s.location || "Main Location",
      timeOfDay: s.timeOfDay || "DAY",
      action: s.actionSummary,
      dialogue: "",
      voiceover: "",
      audioScript: "",
      estimatedDurationSeconds: s.estimatedDurationSeconds,
    }));
  }

  if (scenes.length === 0) {
    throw badRequest("No scenes found to audit. Please generate story options or scenes first.");
  }

  // 2. Perform Quick Audit
  const auditReport = quickAuditScript(scenes, {
    title: project.title,
    description: project.description,
    genre: project.genre,
    tone: project.tone,
    visualStyle: project.visualStyle,
    storyLanguage: project.storyLanguage,
    dialogueMode: project.dialogueMode,
    sourceIdea: project.sourceIdea,
    seriesSlug: project.series?.slug,
  });

  if (action === "audit") {
    return {
      report: auditReport,
      sceneCount: scenes.length,
    };
  }

  // 3. Action = "polish"
  const { provider, modelId } = await resolveTextProvider(ownerId, false);
  const polishedScenes = await polishScreenplayWithAI(
    provider,
    modelId,
    scenes,
    {
      title: project.title,
      genre: project.genre,
      tone: project.tone,
      visualStyle: project.visualStyle,
      storyLanguage: project.storyLanguage,
      dialogueMode: project.dialogueMode,
      sourceIdea: project.sourceIdea,
    },
    auditReport
  );

  // Save new SCREENPLAY artifact version
  const spArtifact = await prisma.storyArtifact.upsert({
    where: { projectId_artifactType: { projectId: project.id, artifactType: "SCREENPLAY" } },
    create: { projectId: project.id, artifactType: "SCREENPLAY", approvalStatus: "APPROVED" },
    update: { approvalStatus: "APPROVED" },
  });

  const count = await prisma.artifactVersion.count({ where: { artifactId: spArtifact.id } });
  const screenplayJson = {
    title: project.title,
    scenes: polishedScenes,
    totalEstimatedDurationSeconds: polishedScenes.reduce((acc, s) => acc + (s.estimatedDurationSeconds || 8), 0),
  };

  const newVersion = await prisma.artifactVersion.create({
    data: {
      artifactId: spArtifact.id,
      versionNumber: count + 1,
      contentText: JSON.stringify(screenplayJson, null, 2),
      source: "AI",
      createdByUserId: ownerId,
    },
  });

  await prisma.storyArtifact.update({
    where: { id: spArtifact.id },
    data: { currentVersionId: newVersion.id },
  });

  // Re-run quick audit on the polished screenplay
  const updatedReport = quickAuditScript(polishedScenes, {
    genre: project.genre,
    tone: project.tone,
    visualStyle: project.visualStyle,
    storyLanguage: project.storyLanguage,
    dialogueMode: project.dialogueMode,
    sourceIdea: project.sourceIdea,
  });

  return {
    success: true,
    polishedScenes,
    report: updatedReport,
  };
});
