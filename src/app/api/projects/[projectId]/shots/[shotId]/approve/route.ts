import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { forbidden, notFound, badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  emptyMediaTrackUnit,
  getProjectProductionSummary,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

const bodySchema = z.object({
  mediaId: z.string().min(1).optional(),
  kind: z.enum(["STORYBOARD_STILL", "VIDEO_CLIP"]).optional(),
});

export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, shotId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound();
  if (project.ownerId !== ownerId) throw forbidden();

  const shot = await prisma.shot.findFirst({
    where: { id: shotId as string, projectId: projectId as string },
    include: { mediaVersions: { orderBy: { versionNumber: "desc" } } },
  });
  if (!shot) throw notFound("Shot not found");

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw badRequest("Invalid body");

  let targetMedia = parsed.data.mediaId
    ? shot.mediaVersions.find((m) => m.id === parsed.data.mediaId)
    : undefined;
  if (parsed.data.mediaId && !targetMedia) {
    throw notFound("Shot media version not found on this shot");
  }

  if (!targetMedia && parsed.data.kind) {
    const selectedId =
      parsed.data.kind === "STORYBOARD_STILL" ? shot.selectedStillId : shot.selectedVideoId;
    targetMedia =
      (selectedId
        ? shot.mediaVersions.find((m) => m.id === selectedId)
        : undefined) ?? shot.mediaVersions.find((m) => m.kind === parsed.data.kind);
  }

  if (!targetMedia && !parsed.data.kind) {
    const videoPreferred =
      (shot.selectedVideoId
        ? shot.mediaVersions.find((m) => m.id === shot.selectedVideoId)
        : undefined) ?? shot.mediaVersions.find((m) => m.kind === "VIDEO_CLIP");
    targetMedia = videoPreferred;
  }

  const resolvedKind = targetMedia?.kind ?? parsed.data.kind ?? "VIDEO_CLIP";
  const isStill = resolvedKind === "STORYBOARD_STILL";

  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    changeSummary: `Approved shot ${shot.shotNumber} (${resolvedKind})`,
    auditEvent: {
      eventType: "PHASE6_SHOT_APPROVED",
      entityType: "Shot",
      entityId: shot.id,
      details: { mediaId: targetMedia?.id ?? null, kind: resolvedKind },
    },
    mutate: async (draft, tx) => {
      const entry =
        draft.shotTrackers[shot.id] ?? {
          shotId: shot.id,
          still: emptyMediaTrackUnit(),
          video: emptyMediaTrackUnit(),
        };
      const unit = isStill ? entry.still : entry.video;
      if (unit.revisions.some((r) => r.status === "OPEN")) {
        throw badRequest(
          `Cannot approve ${resolvedKind} while an open revision request exists. Resolve the revision explicitly first.`,
        );
      }

      if (targetMedia) {
        await tx.shotMedia.update({
          where: { id: targetMedia.id },
          data: { approvalStatus: "APPROVED", approvedAt: new Date() },
        });
      }

      await tx.shot.update({
        where: { id: shot.id },
        data: {
          ...(!isStill ? { approvalStatus: "APPROVED" } : {}),
          ...(targetMedia
            ? isStill
              ? { selectedStillId: targetMedia.id }
              : { selectedVideoId: targetMedia.id }
            : {}),
        },
      });

      unit.stage = "APPROVED";
      draft.shotTrackers[shot.id] = entry;
    },
  });

  const { summary } = await getProjectProductionSummary(project.id);

  return { ok: true, externalTracking: summary.shotViews[shot.id] ?? null, summary };
});
