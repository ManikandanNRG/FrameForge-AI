import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  emptyMediaTrackUnit,
  getProjectProductionSummary,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

export const POST = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, assetId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound();
  if (project.ownerId !== ownerId) throw forbidden();

  const asset = await prisma.productionAsset.findFirst({
    where: { id: assetId as string, projectId: project.id },
  });
  if (!asset) throw notFound("Production asset not found");

  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    changeSummary: `Approved Bible asset ${asset.name}`,
    auditEvent: {
      eventType: "PHASE6_ASSET_APPROVED",
      entityType: "ProductionAsset",
      entityId: asset.id,
    },
    mutate: async (draft, tx) => {
      const entry =
        draft.assetTrackers[asset.id] ?? {
          assetId: asset.id,
          tracker: emptyMediaTrackUnit(),
        };
      if (entry.tracker.revisions.some((r) => r.status === "OPEN")) {
        throw badRequest(
          "Resolve open revision on this Bible asset before approving.",
        );
      }

      await tx.productionAsset.update({
        where: { id: asset.id },
        data: { approvalStatus: "APPROVED" },
      });

      entry.tracker.stage = "APPROVED";
      draft.assetTrackers[asset.id] = entry;
    },
  });

  const { summary } = await getProjectProductionSummary(project.id);
  return { ok: true, assetTracking: summary.assetViews[asset.id] ?? null, summary };
});
