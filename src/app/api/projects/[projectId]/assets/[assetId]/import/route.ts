import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { fileSize, sha256File } from "@/lib/media/checksum";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import {
  emptyMediaTrackUnit,
  getProjectProductionSummary,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

const MAX_ASSET_IMAGE_BYTES = 50 * 1024 * 1024;
const ALLOWED_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp"]);

/**
 * POST /api/projects/[projectId]/assets/[assetId]/import
 * Imports an externally generated reference image for a Bible asset cleanly.
 * Importing sets source="MANUAL_IMPORT" without automatically approving the asset.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId, assetId } = await ctx.params;

  const project = await prisma.project.findUnique({ where: { id: projectId as string } });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const asset = await prisma.productionAsset.findFirst({
    where: { id: assetId as string, projectId: project.id },
  });
  if (!asset) throw notFound("Production asset not found");

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file) throw badRequest("file is required");

  if (!file.type.startsWith("image/")) {
    throw badRequest(`Unsupported file type: ${file.type}. Upload PNG, JPG, or WEBP.`);
  }
  if (file.size <= 0 || file.size > MAX_ASSET_IMAGE_BYTES) {
    throw badRequest("Asset image must be between 1 byte and 50 MB.");
  }

  const rawExt = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
  const ext = ALLOWED_IMAGE_EXT.has(rawExt) ? rawExt : "png";

  const externalToolRaw = formData.get("externalTool");
  const notesRaw = formData.get("notes");
  const selectOnImport = formData.get("selectOnImport") === "true";

  const externalTool =
    typeof externalToolRaw === "string" && externalToolRaw.trim()
      ? externalToolRaw.trim().slice(0, 80)
      : null;
  const notes =
    typeof notesRaw === "string" && notesRaw.trim() ? notesRaw.trim().slice(0, 1000) : null;

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }

  const normalizedRoot = normalizeRoot(root.path);
  const dir = resolveSafe(
    normalizedRoot,
    path.join("projects", project.id, "assets", asset.id),
  );
  await mkdir(dir, { recursive: true });

  const filename = `asset-ext-${Date.now()}.${ext}`;
  const absPath = resolveSafe(dir, filename);
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(absPath, buf);

  const [checksum, size] = await Promise.all([sha256File(absPath), fileSize(absPath)]);
  const nowIso = new Date().toISOString();

  if (selectOnImport) {
    await prisma.assetMedia.updateMany({
      where: { assetId: asset.id, isCanonical: true },
      data: { isCanonical: false },
    });
  }

  const media = await prisma.assetMedia.create({
    data: {
      assetId: asset.id,
      filename,
      storagePath: absPath,
      mimeType: file.type,
      fileSize: size,
      checksum,
      isCanonical: selectOnImport,
      source: "MANUAL_IMPORT",
      providerId: externalTool ? `external:${externalTool}` : null,
    },
  });

  if (selectOnImport) {
    await prisma.productionAsset.update({
      where: { id: asset.id },
      data: { canonicalMediaId: media.id },
    });
  }

  // Record import in tracker without auto-approving or auto-resolving open revisions
  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    changeSummary: `Imported external reference ${filename} for asset ${asset.name}`,
    auditEvent: {
      eventType: "PHASE6_ASSET_IMPORTED",
      entityType: "ProductionAsset",
      entityId: asset.id,
      details: { mediaId: media.id, filename, externalTool, selectOnImport },
    },
    mutate: (draft) => {
      const entry =
        draft.assetTrackers[asset.id] ?? {
          assetId: asset.id,
          tracker: emptyMediaTrackUnit(),
        };
      const hasOpenRevision = entry.tracker.revisions.some((r) => r.status === "OPEN");
      entry.tracker.lastImportedMediaId = media.id;
      entry.tracker.lastImportedAt = nowIso;
      if (externalTool) entry.tracker.externalTool = externalTool;
      if (notes) entry.tracker.notes = notes;
      entry.tracker.stage = hasOpenRevision
        ? "NEEDS_REVISION"
        : selectOnImport
          ? "SELECTED"
          : "IMPORTED";
      draft.assetTrackers[asset.id] = entry;
    },
  });

  const { summary } = await getProjectProductionSummary(project.id);

  return {
    media,
    assetTracking: summary.assetViews[asset.id] ?? null,
    summary,
  };
});
