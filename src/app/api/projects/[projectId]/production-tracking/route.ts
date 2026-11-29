import { nanoid } from "nanoid";
import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  emptyMediaTrackUnit,
  getProjectProductionSummary,
  hashProductionPrompt,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

const handoffSchema = z.object({
  action: z.literal("MARK_HANDOFF"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  targetType: z.enum(["SHOT_STILL", "SHOT_VIDEO", "ASSET"]),
  targetId: z.string().min(1),
  externalTool: z.string().min(1).max(80).optional(),
  notes: z.string().max(1000).optional(),
});

const confirmGenSchema = z.object({
  action: z.literal("CONFIRM_EXTERNAL_GENERATION"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  targetType: z.enum(["SHOT_STILL", "SHOT_VIDEO", "ASSET"]),
  targetId: z.string().min(1),
  externalTool: z.string().min(1).max(80).optional(),
  notes: z.string().max(1000).optional(),
});

const selectMediaSchema = z.object({
  action: z.literal("SELECT_MEDIA"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  targetType: z.enum(["SHOT_STILL", "SHOT_VIDEO", "ASSET"]),
  targetId: z.string().min(1),
  mediaId: z.string().min(1),
});

const approveMediaSchema = z.object({
  action: z.literal("APPROVE_MEDIA"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  targetType: z.enum(["SHOT_STILL", "SHOT_VIDEO", "ASSET"]),
  targetId: z.string().min(1),
  mediaId: z.string().min(1).optional(),
});

const requestRevisionSchema = z.object({
  action: z.literal("REQUEST_REVISION"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  targetKind: z.enum(["STILL", "VIDEO", "ASSET", "EDIT"]),
  targetId: z.string().min(1).optional(),
  reason: z.string().trim().min(1).max(1000),
  mediaId: z.string().min(1).optional(),
});

const resolveRevisionSchema = z.object({
  action: z.literal("RESOLVE_REVISION"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  targetKind: z.enum(["STILL", "VIDEO", "ASSET", "EDIT"]),
  targetId: z.string().min(1).optional(),
  revisionId: z.string().min(1),
  resolvedMediaId: z.string().min(1).optional(),
  resolutionNote: z.string().max(1000).optional(),
});

const updateEditingSchema = z.object({
  action: z.literal("UPDATE_EDITING"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  mode: z.enum(["IN_APP_NLE", "EXTERNAL_NLE", "HYBRID"]).optional(),
  externalTool: z.string().max(80).nullable().optional(),
  stage: z
    .enum([
      "NOT_STARTED",
      "IN_EXTERNAL_EDIT",
      "EDIT_REVISION",
      "MASTER_IMPORTED",
      "READY_FOR_COMPLETION",
    ])
    .optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const completeSchema = z.object({
  action: z.literal("COMPLETE_PRODUCTION"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  completionMode: z.enum(["IN_APP_EXPORT", "EXTERNAL_MASTER", "MANUAL"]).optional(),
  summaryNotes: z.string().max(1000).optional(),
  deliverablePath: z.string().max(500).optional(),
});

const reopenSchema = z.object({
  action: z.literal("REOPEN_PRODUCTION"),
  expectedVersionNumber: z.number().int().nonnegative().optional(),
  reason: z.string().trim().min(1).max(1000),
  resumeStage: z.enum(["GENERATION", "EDITING", "EXPORT"]).default("EDITING"),
});

const patchActionSchema = z.discriminatedUnion("action", [
  handoffSchema,
  confirmGenSchema,
  selectMediaSchema,
  approveMediaSchema,
  requestRevisionSchema,
  resolveRevisionSchema,
  updateEditingSchema,
  completeSchema,
  reopenSchema,
]);

function getAssetPromptText(asset: { description: string; attributes: string }): string {
  try {
    const attrs = JSON.parse(asset.attributes || "{}") as Record<string, unknown>;
    if (
      typeof attrs.googleFlowCharacterPrompt === "string" &&
      attrs.googleFlowCharacterPrompt.trim()
    ) {
      return attrs.googleFlowCharacterPrompt;
    }
  } catch {}
  return asset.description;
}

export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const [{ summary, tracker }, recentAuditEvents] = await Promise.all([
    getProjectProductionSummary(project.id),
    prisma.auditEvent.findMany({
      where: {
        projectId: project.id,
        eventType: { startsWith: "PHASE6_" },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
  ]);

  return {
    summary,
    tracker,
    recentAuditEvents,
  };
});

export const PATCH = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const rawBody = await req.json().catch(() => ({}));
  const parsed = patchActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw badRequest("Invalid production tracking request", parsed.error.issues);
  }

  const input = parsed.data;
  const nowIso = new Date().toISOString();

  // Verify ownership of referenced shot / asset / media before mutating tracker
  if (
    input.action === "MARK_HANDOFF" ||
    input.action === "CONFIRM_EXTERNAL_GENERATION" ||
    input.action === "SELECT_MEDIA" ||
    input.action === "APPROVE_MEDIA"
  ) {
    if (input.targetType === "ASSET") {
      const asset = await prisma.productionAsset.findFirst({
        where: { id: input.targetId, projectId: project.id },
        include: { mediaAssets: true },
      });
      if (!asset) throw notFound("Production asset not found in project");

      const promptText = getAssetPromptText(asset);

      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `${input.action} for asset ${asset.name}`,
        auditEvent: {
          eventType: `PHASE6_${input.action}`,
          entityType: "ProductionAsset",
          entityId: asset.id,
          details: { targetType: input.targetType, externalTool: (input as { externalTool?: string }).externalTool },
        },
        mutate: async (draft, tx) => {
          const entry =
            draft.assetTrackers[asset.id] ?? {
              assetId: asset.id,
              tracker: emptyMediaTrackUnit(),
            };
          const unit = entry.tracker;

          if (input.action === "MARK_HANDOFF") {
            unit.stage = unit.revisions.some((r) => r.status === "OPEN")
              ? "NEEDS_REVISION"
              : "PROMPT_COPIED";
            unit.externalTool = input.externalTool ?? unit.externalTool ?? null;
            unit.handoffPromptSnapshot = promptText.slice(0, 7500);
            unit.handoffPromptHash = hashProductionPrompt(promptText);
            unit.handoffAt = nowIso;
            if (input.notes !== undefined) unit.notes = input.notes;
          } else if (input.action === "CONFIRM_EXTERNAL_GENERATION") {
            unit.stage = unit.revisions.some((r) => r.status === "OPEN")
              ? "NEEDS_REVISION"
              : "GENERATING_EXTERNAL";
            unit.externalTool = input.externalTool ?? unit.externalTool ?? null;
            unit.generationConfirmedAt = nowIso;
            if (!unit.handoffPromptHash) {
              unit.handoffPromptSnapshot = promptText.slice(0, 7500);
              unit.handoffPromptHash = hashProductionPrompt(promptText);
            }
            if (input.notes !== undefined) unit.notes = input.notes;
          } else if (input.action === "SELECT_MEDIA") {
            const targetMedia = asset.mediaAssets.find((m) => m.id === input.mediaId);
            if (!targetMedia) throw notFound("Asset media version not found");

            await tx.assetMedia.updateMany({
              where: { assetId: asset.id, isCanonical: true },
              data: { isCanonical: false },
            });
            await tx.assetMedia.update({
              where: { id: targetMedia.id },
              data: { isCanonical: true },
            });
            await tx.productionAsset.update({
              where: { id: asset.id },
              data: {
                canonicalMediaId: targetMedia.id,
              },
            });
            unit.stage = unit.revisions.some((r) => r.status === "OPEN")
              ? "NEEDS_REVISION"
              : "SELECTED";
          } else if (input.action === "APPROVE_MEDIA") {
            if (unit.revisions.some((r) => r.status === "OPEN")) {
              throw badRequest("Resolve open revision on this asset before approving.");
            }
            const mediaToApprove = input.mediaId
              ? asset.mediaAssets.find((m) => m.id === input.mediaId)
              : asset.mediaAssets.find((m) => m.id === asset.canonicalMediaId) ??
                asset.mediaAssets[0];
            if (!mediaToApprove) {
              throw badRequest("Import or generate a reference image before approving this asset.");
            }
            await tx.assetMedia.updateMany({
              where: { assetId: asset.id, isCanonical: true },
              data: { isCanonical: false },
            });
            await tx.assetMedia.update({
              where: { id: mediaToApprove.id },
              data: { isCanonical: true },
            });
            await tx.productionAsset.update({
              where: { id: asset.id },
              data: {
                canonicalMediaId: mediaToApprove.id,
                approvalStatus: "APPROVED",
              },
            });
            unit.stage = "APPROVED";
          }

          draft.assetTrackers[asset.id] = entry;
        },
      });
    } else {
      const shot = await prisma.shot.findFirst({
        where: { id: input.targetId, projectId: project.id },
        include: { mediaVersions: true },
      });
      if (!shot) throw notFound("Shot not found in project");

      const isStill = input.targetType === "SHOT_STILL";
      const kind = isStill ? "STORYBOARD_STILL" : "VIDEO_CLIP";
      const promptText = (isStill ? shot.imagePrompt : shot.videoPrompt) || shot.actionDescription;

      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `${input.action} for shot ${shot.shotNumber} (${kind})`,
        auditEvent: {
          eventType: `PHASE6_${input.action}`,
          entityType: "Shot",
          entityId: shot.id,
          details: { targetType: input.targetType, externalTool: (input as { externalTool?: string }).externalTool },
        },
        mutate: async (draft, tx) => {
          const entry =
            draft.shotTrackers[shot.id] ?? {
              shotId: shot.id,
              still: emptyMediaTrackUnit(),
              video: emptyMediaTrackUnit(),
            };
          const unit = isStill ? entry.still : entry.video;

          if (input.action === "MARK_HANDOFF") {
            unit.stage = unit.revisions.some((r) => r.status === "OPEN")
              ? "NEEDS_REVISION"
              : "PROMPT_COPIED";
            unit.externalTool = input.externalTool ?? unit.externalTool ?? null;
            unit.handoffPromptSnapshot = promptText.slice(0, 7500);
            unit.handoffPromptHash = hashProductionPrompt(promptText);
            unit.handoffAt = nowIso;
            if (input.notes !== undefined) unit.notes = input.notes;
          } else if (input.action === "CONFIRM_EXTERNAL_GENERATION") {
            unit.stage = unit.revisions.some((r) => r.status === "OPEN")
              ? "NEEDS_REVISION"
              : "GENERATING_EXTERNAL";
            unit.externalTool = input.externalTool ?? unit.externalTool ?? null;
            unit.generationConfirmedAt = nowIso;
            if (!unit.handoffPromptHash) {
              unit.handoffPromptSnapshot = promptText.slice(0, 7500);
              unit.handoffPromptHash = hashProductionPrompt(promptText);
            }
            if (input.notes !== undefined) unit.notes = input.notes;
          } else if (input.action === "SELECT_MEDIA") {
            const media = shot.mediaVersions.find(
              (m) => m.id === input.mediaId && m.kind === kind,
            );
            if (!media) throw notFound(`Shot media (${kind}) not found`);

            await tx.shot.update({
              where: { id: shot.id },
              data: {
                ...(isStill ? { selectedStillId: media.id } : { selectedVideoId: media.id }),
                ...(!isStill && media.approvalStatus !== "APPROVED"
                  ? { approvalStatus: "DRAFT" }
                  : {}),
              },
            });
            unit.stage = unit.revisions.some((r) => r.status === "OPEN")
              ? "NEEDS_REVISION"
              : media.approvalStatus === "APPROVED"
                ? "APPROVED"
                : "SELECTED";
          } else if (input.action === "APPROVE_MEDIA") {
            if (unit.revisions.some((r) => r.status === "OPEN")) {
              throw badRequest(`Resolve open revision on ${kind} before approving.`);
            }
            const kindVersions = shot.mediaVersions.filter((m) => m.kind === kind);
            const selectedId = isStill ? shot.selectedStillId : shot.selectedVideoId;
            const targetMedia = input.mediaId
              ? kindVersions.find((m) => m.id === input.mediaId)
              : (selectedId ? kindVersions.find((m) => m.id === selectedId) : undefined) ??
                kindVersions[0];

            if (!targetMedia) {
              throw badRequest(`No ${kind} version exists to approve for this shot.`);
            }

            await tx.shotMedia.update({
              where: { id: targetMedia.id },
              data: { approvalStatus: "APPROVED", approvedAt: new Date() },
            });
            await tx.shot.update({
              where: { id: shot.id },
              data: {
                ...(isStill ? { selectedStillId: targetMedia.id } : { selectedVideoId: targetMedia.id }),
                ...(!isStill ? { approvalStatus: "APPROVED" } : {}),
              },
            });
            unit.stage = "APPROVED";
          }

          draft.shotTrackers[shot.id] = entry;
        },
      });
    }
  } else if (input.action === "REQUEST_REVISION") {
    if (input.targetKind === "EDIT") {
      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `Edit revision requested: ${input.reason}`,
        auditEvent: {
          eventType: "PHASE6_REQUEST_REVISION",
          entityType: "EditSequence",
          details: { targetKind: "EDIT", reason: input.reason },
        },
        mutate: (draft) => {
          const nextRound =
            draft.editing.revisions.reduce((max, r) => Math.max(max, r.round), 0) + 1;
          draft.editing.revisions.push({
            id: `rev_${nanoid(8)}`,
            targetKind: "EDIT",
            round: nextRound,
            status: "OPEN",
            reason: input.reason,
            requestedByMediaId: input.mediaId ?? null,
            requestedAt: nowIso,
          });
          draft.editing.stage = "EDIT_REVISION";
        },
      });
    } else if (input.targetKind === "ASSET") {
      if (!input.targetId) throw badRequest("targetId is required for asset revision");
      const asset = await prisma.productionAsset.findFirst({
        where: { id: input.targetId, projectId: project.id },
      });
      if (!asset) throw notFound("Production asset not found in project");

      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `Asset revision requested for ${asset.name}`,
        auditEvent: {
          eventType: "PHASE6_REQUEST_REVISION",
          entityType: "ProductionAsset",
          entityId: asset.id,
          details: { targetKind: "ASSET", reason: input.reason },
        },
        mutate: async (draft, tx) => {
          const entry =
            draft.assetTrackers[asset.id] ?? {
              assetId: asset.id,
              tracker: emptyMediaTrackUnit(),
            };
          const nextRound =
            entry.tracker.revisions.reduce((max, r) => Math.max(max, r.round), 0) + 1;
          entry.tracker.revisions.push({
            id: `rev_${nanoid(8)}`,
            targetKind: "ASSET",
            round: nextRound,
            status: "OPEN",
            reason: input.reason,
            requestedByMediaId: input.mediaId ?? asset.canonicalMediaId ?? null,
            requestedAt: nowIso,
          });
          entry.tracker.stage = "NEEDS_REVISION";
          draft.assetTrackers[asset.id] = entry;

          await tx.productionAsset.update({
            where: { id: asset.id },
            data: { approvalStatus: "DRAFT" },
          });
        },
      });
    } else {
      if (!input.targetId) throw badRequest("targetId is required for shot revision");
      const shot = await prisma.shot.findFirst({
        where: { id: input.targetId, projectId: project.id },
      });
      if (!shot) throw notFound("Shot not found in project");
      const isStill = input.targetKind === "STILL";

      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `Shot revision requested (${input.targetKind}) for Shot ${shot.shotNumber}`,
        auditEvent: {
          eventType: "PHASE6_REQUEST_REVISION",
          entityType: "Shot",
          entityId: shot.id,
          details: { targetKind: input.targetKind, reason: input.reason },
        },
        mutate: async (draft, tx) => {
          const entry =
            draft.shotTrackers[shot.id] ?? {
              shotId: shot.id,
              still: emptyMediaTrackUnit(),
              video: emptyMediaTrackUnit(),
            };
          const unit = isStill ? entry.still : entry.video;
          const nextRound = unit.revisions.reduce((max, r) => Math.max(max, r.round), 0) + 1;
          unit.revisions.push({
            id: `rev_${nanoid(8)}`,
            targetKind: input.targetKind,
            round: nextRound,
            status: "OPEN",
            reason: input.reason,
            requestedByMediaId:
              input.mediaId ?? (isStill ? shot.selectedStillId : shot.selectedVideoId) ?? null,
            requestedAt: nowIso,
          });
          unit.stage = "NEEDS_REVISION";
          draft.shotTrackers[shot.id] = entry;

          if (!isStill) {
            await tx.shot.update({
              where: { id: shot.id },
              data: { approvalStatus: "DRAFT" },
            });
          }
          if (input.mediaId) {
            await tx.shotMedia.updateMany({
              where: { id: input.mediaId, shotId: shot.id },
              data: { approvalStatus: "NEEDS_REVISION" },
            });
          }
        },
      });
    }
  } else if (input.action === "RESOLVE_REVISION") {
    if (input.targetKind === "EDIT") {
      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `Resolved edit revision ${input.revisionId}`,
        auditEvent: {
          eventType: "PHASE6_RESOLVE_REVISION",
          entityType: "EditSequence",
          details: { revisionId: input.revisionId, resolvedMediaId: input.resolvedMediaId },
        },
        mutate: (draft) => {
          const rev = draft.editing.revisions.find((r) => r.id === input.revisionId);
          if (!rev) throw notFound("Revision not found");
          rev.status = "RESOLVED";
          rev.resolvedAt = nowIso;
          rev.resolvedMediaId = input.resolvedMediaId ?? rev.resolvedMediaId ?? null;
          rev.resolutionNote = input.resolutionNote ?? null;

          const stillHasOpen = draft.editing.revisions.some((r) => r.status === "OPEN");
          if (!stillHasOpen) {
            draft.editing.stage =
              draft.editing.externalMasters.length > 0 ? "MASTER_IMPORTED" : "IN_EXTERNAL_EDIT";
          }
        },
      });
    } else if (input.targetKind === "ASSET") {
      if (!input.targetId) throw badRequest("targetId is required");
      const asset = await prisma.productionAsset.findFirst({
        where: { id: input.targetId, projectId: project.id },
      });
      if (!asset) throw notFound("Asset not found in project");

      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `Resolved asset revision ${input.revisionId}`,
        auditEvent: {
          eventType: "PHASE6_RESOLVE_REVISION",
          entityType: "ProductionAsset",
          entityId: asset.id,
          details: { revisionId: input.revisionId },
        },
        mutate: (draft) => {
          const entry = draft.assetTrackers[asset.id];
          const rev = entry?.tracker.revisions.find((r) => r.id === input.revisionId);
          if (!entry || !rev) throw notFound("Revision not found");
          rev.status = "RESOLVED";
          rev.resolvedAt = nowIso;
          rev.resolvedMediaId = input.resolvedMediaId ?? null;
          rev.resolutionNote = input.resolutionNote ?? null;

          const stillOpen = entry.tracker.revisions.some((r) => r.status === "OPEN");
          if (!stillOpen) {
            entry.tracker.stage = entry.tracker.lastImportedMediaId ? "IMPORTED" : "NOT_STARTED";
          }
        },
      });
    } else {
      if (!input.targetId) throw badRequest("targetId is required");
      const shot = await prisma.shot.findFirst({
        where: { id: input.targetId, projectId: project.id },
      });
      if (!shot) throw notFound("Shot not found in project");
      const isStill = input.targetKind === "STILL";

      await updateExternalTrackerTx({
        projectId: project.id,
        userId: ownerId,
        expectedVersionNumber: input.expectedVersionNumber,
        changeSummary: `Resolved shot revision ${input.revisionId}`,
        auditEvent: {
          eventType: "PHASE6_RESOLVE_REVISION",
          entityType: "Shot",
          entityId: shot.id,
          details: { revisionId: input.revisionId, targetKind: input.targetKind },
        },
        mutate: (draft) => {
          const entry = draft.shotTrackers[shot.id];
          const unit = isStill ? entry?.still : entry?.video;
          const rev = unit?.revisions.find((r) => r.id === input.revisionId);
          if (!unit || !rev) throw notFound("Revision not found");

          rev.status = "RESOLVED";
          rev.resolvedAt = nowIso;
          rev.resolvedMediaId = input.resolvedMediaId ?? null;
          rev.resolutionNote = input.resolutionNote ?? null;

          const stillOpen = unit.revisions.some((r) => r.status === "OPEN");
          if (!stillOpen) {
            const selectedId = isStill ? shot.selectedStillId : shot.selectedVideoId;
            unit.stage = selectedId
              ? "SELECTED"
              : unit.lastImportedMediaId
                ? "IMPORTED"
                : "NOT_STARTED";
          }
        },
      });
    }
  } else if (input.action === "UPDATE_EDITING") {
    await updateExternalTrackerTx({
      projectId: project.id,
      userId: ownerId,
      expectedVersionNumber: input.expectedVersionNumber,
      changeSummary: `Updated editing workflow tracking (${input.stage || input.mode || "notes"})`,
      projectUpdate:
        project.currentStage === "BRIEF" ||
        project.currentStage === "STORY" ||
        project.currentStage === "BIBLE" ||
        project.currentStage === "STORYBOARD" ||
        project.currentStage === "GENERATION"
          ? { currentStage: "EDITING" }
          : undefined,
      auditEvent: {
        eventType: "PHASE6_UPDATE_EDITING",
        entityType: "EditSequence",
        details: { mode: input.mode, externalTool: input.externalTool, stage: input.stage },
      },
      mutate: (draft) => {
        if (input.mode !== undefined) draft.editing.mode = input.mode;
        if (input.externalTool !== undefined) draft.editing.externalTool = input.externalTool;
        if (input.stage !== undefined) draft.editing.stage = input.stage;
        if (input.notes !== undefined) draft.editing.notes = input.notes;
        if (
          input.stage === "IN_EXTERNAL_EDIT" &&
          !draft.editing.handoffAt
        ) {
          draft.editing.handoffAt = nowIso;
        }
      },
    });
  } else if (input.action === "COMPLETE_PRODUCTION") {
    await updateExternalTrackerTx({
      projectId: project.id,
      userId: ownerId,
      expectedVersionNumber: input.expectedVersionNumber,
      changeSummary: "Creator explicitly marked production COMPLETED",
      projectUpdate: {
        status: "COMPLETED",
        currentStage: "COMPLETE",
      },
      auditEvent: {
        eventType: "PHASE6_PRODUCTION_COMPLETED",
        entityType: "Project",
        entityId: project.id,
        details: {
          completionMode: input.completionMode ?? "MANUAL",
          summaryNotes: input.summaryNotes,
        },
      },
      mutate: (draft) => {
        const activeMaster = draft.editing.activeMasterId
          ? draft.editing.externalMasters.find((m) => m.id === draft.editing.activeMasterId)
          : draft.editing.externalMasters[draft.editing.externalMasters.length - 1];

        const mode =
          input.completionMode ??
          (activeMaster ? "EXTERNAL_MASTER" : "IN_APP_EXPORT");

        draft.completion.isCompleted = true;
        draft.completion.currentCompletedAt = nowIso;
        draft.completion.history.push({
          id: `cmp_${nanoid(8)}`,
          status: "COMPLETED",
          completionMode: mode,
          completedAt: nowIso,
          completedByUserId: ownerId,
          summaryNotes: input.summaryNotes ?? null,
          deliverablePath: input.deliverablePath ?? activeMaster?.storagePath ?? null,
        });
      },
    });
  } else if (input.action === "REOPEN_PRODUCTION") {
    await updateExternalTrackerTx({
      projectId: project.id,
      userId: ownerId,
      expectedVersionNumber: input.expectedVersionNumber,
      changeSummary: `Reopened production for revisions: ${input.reason}`,
      projectUpdate: {
        status: "ACTIVE",
        currentStage: input.resumeStage,
      },
      auditEvent: {
        eventType: "PHASE6_PRODUCTION_REOPENED",
        entityType: "Project",
        entityId: project.id,
        details: { reason: input.reason, resumeStage: input.resumeStage },
      },
      mutate: (draft) => {
        draft.completion.isCompleted = false;
        const latestCompleted = [...draft.completion.history]
          .reverse()
          .find((h) => h.status === "COMPLETED" && !h.reopenedAt);
        if (latestCompleted) {
          latestCompleted.reopenedAt = nowIso;
          latestCompleted.reopenReason = input.reason;
        }
        draft.completion.history.push({
          id: `reopen_${nanoid(8)}`,
          status: "REOPENED",
          completionMode: "MANUAL",
          completedAt: nowIso,
          completedByUserId: ownerId,
          reopenedAt: nowIso,
          reopenReason: input.reason,
        });
      },
    });
  }

  const [{ summary, tracker }, recentAuditEvents] = await Promise.all([
    getProjectProductionSummary(project.id),
    prisma.auditEvent.findMany({
      where: {
        projectId: project.id,
        eventType: { startsWith: "PHASE6_" },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
  ]);

  return {
    ok: true,
    summary,
    tracker,
    recentAuditEvents,
  };
});
