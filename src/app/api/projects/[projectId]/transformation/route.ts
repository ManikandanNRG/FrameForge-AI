import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import {
  discoverTransformationDesign,
  planScenesAndClipsFromTransformation,
  TransformationDesignSchema,
  validateTransformationDesign,
  withDesignHash,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  approveTransformationVersion,
  enforceTransformationGateForProject,
  getTransformationArtifactState,
  saveTransformationDraftVersion,
} from "@/lib/workflows/inedible/transformation-service";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("discover"),
    title: z.string().optional(),
    sourceIdea: z.string().optional(),
    useAI: z.boolean().optional().default(true),
    autoApprove: z.boolean().optional().default(false),
    changeSummary: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal("approve"),
    expectedVersionId: z.string().min(1),
    expectedVersionNumber: z.number().int().positive().optional(),
    changeSummary: z.string().max(300).optional(),
  }),
]);

const patchSchema = z.object({
  design: TransformationDesignSchema,
  changeSummary: z.string().max(300).optional(),
  recomputeScenePlan: z.boolean().optional().default(true),
});

export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const resolved = resolveProjectCreativeProfile(project, project.series);
  const state = await getTransformationArtifactState(project.id);

  return {
    workflowModuleId: resolved.module.id,
    requiresTransformationDesign: resolved.module.id === "inedible-kitchen",
    state,
  };
});

export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const body = await req.json().catch(() => ({ action: "discover" }));
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest("Invalid transformation action payload", parsed.error.issues);
  }

  if (parsed.data.action === "approve") {
    const approvedState = await approveTransformationVersion({
      projectId: project.id,
      userId: ownerId,
      expectedVersionId: parsed.data.expectedVersionId,
      expectedVersionNumber: parsed.data.expectedVersionNumber,
      changeSummary: parsed.data.changeSummary,
    });
    return { ok: true, state: approvedState };
  }

  // Discover / Regenerate Draft Version
  let provider = null;
  let modelId: string | null = null;
  if (parsed.data.useAI) {
    try {
      const resolvedProv = await resolveTextProvider(ownerId, false);
      provider = resolvedProv.provider;
      modelId = resolvedProv.modelId;
    } catch {
      // No AI provider configured: falls back transparently to deterministic discovery
    }
  }

  const discovered = await discoverTransformationDesign({
    title: parsed.data.title || project.title,
    sourceIdea: parsed.data.sourceIdea || project.sourceIdea,
    targetRuntimeSeconds: project.targetRuntime,
    provider,
    modelId,
  });

  let state = await saveTransformationDraftVersion({
    projectId: project.id,
    userId: ownerId,
    design: discovered.design,
    source: discovered.usedAI ? "AI" : "USER",
    providerId: discovered.usedAI ? provider?.id ?? null : null,
    modelId: discovered.usedAI ? modelId : null,
    changeSummary:
      parsed.data.changeSummary ||
      (discovered.usedAI ? "AI-discovered transformation design" : "Deterministic draft discovery"),
    targetRuntimeSeconds: project.targetRuntime,
  });

  let autoApproveNotice: string | undefined;
  if (parsed.data.autoApprove) {
    try {
      const gate = await enforceTransformationGateForProject({
        projectId: project.id,
        userId: ownerId,
        autoApproveRequested: true,
        provider,
        modelId,
      });
      if (gate.state) state = gate.state;
    } catch (err) {
      autoApproveNotice = err instanceof Error ? err.message : "Auto-approval stopped for manual review.";
    }
  }

  return {
    ok: true,
    usedAI: discovered.usedAI,
    autoApproveNotice,
    state,
  };
});

export const PATCH = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const body = await req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest("Invalid transformation design update", parsed.error.issues);
  }

  const incoming = parsed.data.design;
  const updatedDesign = withDesignHash({
    ...incoming,
    scenePlan: parsed.data.recomputeScenePlan
      ? planScenesAndClipsFromTransformation(incoming, {
          targetRuntimeSeconds: project.targetRuntime,
        })
      : incoming.scenePlan,
  });

  // Validate safety & schema synchronously while allowing creator to save draft edits
  const validation = validateTransformationDesign(updatedDesign);
  if (validation.safetyIssues.length > 0) {
    throw conflict(
      `Fictional safety policy violation: ${validation.safetyIssues.map((s) => s.reason).join("; ")}`,
    );
  }

  const state = await saveTransformationDraftVersion({
    projectId: project.id,
    userId: ownerId,
    design: updatedDesign,
    source: "USER",
    changeSummary: parsed.data.changeSummary || "Creator edited transformation design (requires approval)",
    targetRuntimeSeconds: project.targetRuntime,
  });

  return { ok: true, state };
});
