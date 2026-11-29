import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { probeMedia } from "@/lib/edit/ffmpeg";
import { fileSize, sha256File } from "@/lib/media/checksum";
import { normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { getProjectStorageDir } from "@/lib/media/storage-paths";
import {
  getProjectProductionSummary,
  updateExternalTrackerTx,
} from "@/lib/production/external-tracker";

const MAX_MASTER_BYTES = 500 * 1024 * 1024;
const ALLOWED_VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm", "mkv", "m4v"]);

/**
 * POST /api/projects/[projectId]/production-tracking/master-import
 * Registers an externally edited final film master (e.g. Premiere Pro, DaVinci Resolve, CapCut)
 * without automatically marking the project COMPLETED (creator completes explicitly).
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { projectId } = await ctx.params;

  const project = await prisma.project.findUnique({
    where: { id: projectId as string },
    include: { series: true },
  });
  if (!project) throw notFound("Project not found");
  if (project.ownerId !== ownerId) throw forbidden();

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file) throw badRequest("file is required");

  if (!file.type.startsWith("video/")) {
    throw badRequest(`Unsupported master file type: ${file.type}. Upload MP4, MOV, or WEBM.`);
  }
  if (file.size <= 0 || file.size > MAX_MASTER_BYTES) {
    throw badRequest("Master file must be between 1 byte and 500 MB.");
  }

  const rawExt = (file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "");
  const ext = ALLOWED_VIDEO_EXTENSIONS.has(rawExt) ? rawExt : "mp4";

  const externalToolRaw = formData.get("externalTool");
  const notesRaw = formData.get("notes");
  const expectedVersionRaw = formData.get("expectedVersionNumber");
  const externalTool =
    typeof externalToolRaw === "string" && externalToolRaw.trim()
      ? externalToolRaw.trim().slice(0, 80)
      : "External Editor";
  const notes =
    typeof notesRaw === "string" && notesRaw.trim() ? notesRaw.trim().slice(0, 1000) : null;
  const expectedVersionNumber =
    typeof expectedVersionRaw === "string" && /^\d+$/.test(expectedVersionRaw)
      ? Number(expectedVersionRaw)
      : undefined;

  let root = await prisma.mediaRoot.findFirst({ where: { ownerId } });
  if (!root) {
    root = await prisma.mediaRoot.create({
      data: { ownerId, label: "Default", path: normalizeRoot("./media"), isDefault: true },
    });
  }

  const normalizedRoot = normalizeRoot(root.path);
  const projectDir = getProjectStorageDir(project, normalizedRoot);
  const relativeProjectSubdir = path.relative(normalizedRoot, projectDir);
  const exportsDir = resolveSafe(normalizedRoot, path.join(relativeProjectSubdir, "exports"));
  await mkdir(exportsDir, { recursive: true });

  const filename = `external-master-v${Date.now()}.${ext}`;
  const absPath = resolveSafe(exportsDir, filename);
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(absPath, buf);

  const [checksum, size] = await Promise.all([sha256File(absPath), fileSize(absPath)]);
  let durationSeconds: number | null = null;
  try {
    const probed = (await probeMedia(absPath)) as Record<string, Record<string, unknown>> | null;
    const dur = probed?.format ? Number(probed.format.duration) : NaN;
    if (Number.isFinite(dur) && dur > 0) {
      durationSeconds = Math.round(dur * 100) / 100;
    }
  } catch {}

  const masterId = `master_${nanoid(10)}`;
  const nowIso = new Date().toISOString();

  await updateExternalTrackerTx({
    projectId: project.id,
    userId: ownerId,
    expectedVersionNumber,
    changeSummary: `Imported external master ${filename} (${externalTool})`,
    projectUpdate:
      project.currentStage !== "COMPLETE" && project.currentStage !== "EXPORT"
        ? {
            currentStage: "EXPORT",
            ...(project.status === "DRAFT" ? { status: "ACTIVE" } : {}),
          }
        : project.status === "DRAFT"
          ? { status: "ACTIVE" }
          : undefined,
    auditEvent: {
      eventType: "PHASE6_EXTERNAL_MASTER_IMPORTED",
      entityType: "Project",
      entityId: project.id,
      details: { masterId, filename, externalTool, checksum, durationSeconds },
    },
    mutate: (draft) => {
      draft.editing.mode = "EXTERNAL_NLE";
      draft.editing.externalTool = externalTool;
      draft.editing.stage = "MASTER_IMPORTED";
      if (notes) draft.editing.notes = notes;
      draft.editing.externalMasters.push({
        id: masterId,
        filename,
        storagePath: absPath,
        mimeType: file.type,
        fileSize: size,
        checksum,
        durationSeconds,
        externalTool,
        notes,
        importedAt: nowIso,
      });
      draft.editing.activeMasterId = masterId;
    },
  });

  const { summary, tracker } = await getProjectProductionSummary(project.id);

  return {
    ok: true,
    master: tracker.editing.externalMasters.find((m) => m.id === masterId),
    summary,
    tracker,
  };
});
