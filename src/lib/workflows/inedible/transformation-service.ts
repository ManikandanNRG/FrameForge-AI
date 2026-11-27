import { prisma } from "@/lib/db/client";
import { conflict } from "@/lib/errors";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import {
  discoverTransformationDesign,
  formatTransformationSummaryText,
  planScenesAndClipsFromTransformation,
  TransformationDesignSchema,
  validateTransformationDesign,
  withDesignHash,
  type TransformationDesign,
  type TransformationValidationReport,
} from "./transformation-graph";
import type { TextGenerationProvider } from "@/lib/providers/types";

export const TRANSFORMATION_ARTIFACT_TYPE = "TRANSFORMATION_DESIGN";

export interface TransformationArtifactState {
  artifactId: string | null;
  approvalStatus: "DRAFT" | "APPROVED" | "NONE";
  currentVersionId: string | null;
  latestVersion: {
    id: string;
    versionNumber: number;
    source: string;
    createdAt: Date;
    approvedAt: Date | null;
    approvedByUserId: string | null;
    changeSummary: string | null;
  } | null;
  design: TransformationDesign | null;
  validation: TransformationValidationReport | null;
  isLatestVersionApproved: boolean;
  versions: Array<{
    id: string;
    versionNumber: number;
    source: string;
    createdAt: Date;
    approvedAt: Date | null;
    approvedByUserId: string | null;
    changeSummary: string | null;
  }>;
}

function parseDesignJson(raw?: string | null): TransformationDesign | null {
  if (!raw || raw.trim() === "" || raw.trim() === "{}") return null;
  try {
    const parsed = TransformationDesignSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Loads the current TRANSFORMATION_DESIGN StoryArtifact & ArtifactVersions for a project/episode.
 * Enforces strict version-specific approval verification.
 */
export async function getTransformationArtifactState(
  projectId: string,
): Promise<TransformationArtifactState> {
  const artifact = await prisma.storyArtifact.findFirst({
    where: { projectId, artifactType: TRANSFORMATION_ARTIFACT_TYPE },
    include: {
      versions: {
        orderBy: { versionNumber: "desc" },
      },
    },
  });

  if (!artifact || artifact.versions.length === 0) {
    return {
      artifactId: artifact?.id ?? null,
      approvalStatus: "NONE",
      currentVersionId: artifact?.currentVersionId ?? null,
      latestVersion: null,
      design: null,
      validation: null,
      isLatestVersionApproved: false,
      versions: [],
    };
  }

  const latest = artifact.versions[0];
  const design = parseDesignJson(latest.contentJson);
  const validation = design ? validateTransformationDesign(design) : null;

  // Version-specific approval predicate:
  // Only the exact latest version pointed to by currentVersionId, with APPROVED status
  // and non-null approvedAt + approvedByUserId, can authorize downstream generation.
  const isLatestVersionApproved = Boolean(
    latest &&
      artifact.currentVersionId === latest.id &&
      artifact.approvalStatus === "APPROVED" &&
      latest.approvedAt !== null &&
      latest.approvedByUserId !== null &&
      validation?.isValid &&
      !validation?.hasUnknownFields,
  );

  return {
    artifactId: artifact.id,
    approvalStatus: isLatestVersionApproved ? "APPROVED" : "DRAFT",
    currentVersionId: artifact.currentVersionId,
    latestVersion: {
      id: latest.id,
      versionNumber: latest.versionNumber,
      source: latest.source,
      createdAt: latest.createdAt,
      approvedAt: latest.approvedAt,
      approvedByUserId: latest.approvedByUserId,
      changeSummary: latest.changeSummary,
    },
    design,
    validation,
    isLatestVersionApproved,
    versions: artifact.versions.map((v) => ({
      id: v.id,
      versionNumber: v.versionNumber,
      source: v.source,
      createdAt: v.createdAt,
      approvedAt: v.approvedAt,
      approvedByUserId: v.approvedByUserId,
      changeSummary: v.changeSummary,
    })),
  };
}

/**
 * Saves a new DRAFT ArtifactVersion of TransformationDesign inside a transaction,
 * immediately invalidating any previous approval.
 */
export async function saveTransformationDraftVersion(params: {
  projectId: string;
  userId: string;
  design: TransformationDesign;
  source?: "AI" | "USER";
  providerId?: string | null;
  modelId?: string | null;
  changeSummary?: string;
  targetRuntimeSeconds?: number;
}): Promise<TransformationArtifactState> {
  const normalizedDesign = withDesignHash({
    ...params.design,
    scenePlan:
      params.design.scenePlan && params.design.scenePlan.length > 0
        ? params.design.scenePlan
        : planScenesAndClipsFromTransformation(params.design, {
            targetRuntimeSeconds: params.targetRuntimeSeconds,
          }),
  });

  const validated = TransformationDesignSchema.parse(normalizedDesign);
  const contentText = formatTransformationSummaryText(validated);
  const contentJson = JSON.stringify(validated);

  await prisma.$transaction(async (tx) => {
    const artifact = await tx.storyArtifact.upsert({
      where: {
        projectId_artifactType: {
          projectId: params.projectId,
          artifactType: TRANSFORMATION_ARTIFACT_TYPE,
        },
      },
      create: {
        projectId: params.projectId,
        artifactType: TRANSFORMATION_ARTIFACT_TYPE,
        approvalStatus: "DRAFT",
      },
      update: {
        approvalStatus: "DRAFT",
      },
    });

    const latest = await tx.artifactVersion.findFirst({
      where: { artifactId: artifact.id },
      orderBy: { versionNumber: "desc" },
    });

    const newVersion = await tx.artifactVersion.create({
      data: {
        artifactId: artifact.id,
        versionNumber: (latest?.versionNumber ?? 0) + 1,
        contentText,
        contentJson,
        source: params.source ?? "USER",
        providerId: params.providerId ?? null,
        modelId: params.modelId ?? null,
        createdByUserId: params.userId,
        changeSummary: params.changeSummary ?? null,
        approvedAt: null,
        approvedByUserId: null,
      },
    });

    await tx.storyArtifact.update({
      where: { id: artifact.id },
      data: {
        currentVersionId: newVersion.id,
        approvalStatus: "DRAFT",
      },
    });
  });

  return getTransformationArtifactState(params.projectId);
}

/**
 * Atomically approves the exact expected ArtifactVersion if and only if it is the
 * latest version and passes all structural, traceability, and fictional-safety checks.
 */
export async function approveTransformationVersion(params: {
  projectId: string;
  userId: string;
  expectedVersionId: string;
  expectedVersionNumber?: number;
  changeSummary?: string;
}): Promise<TransformationArtifactState> {
  await prisma.$transaction(async (tx) => {
    const artifact = await tx.storyArtifact.findFirst({
      where: {
        projectId: params.projectId,
        artifactType: TRANSFORMATION_ARTIFACT_TYPE,
      },
    });
    if (!artifact) {
      throw conflict("No TransformationDesign draft exists to approve.");
    }

    const latest = await tx.artifactVersion.findFirst({
      where: { artifactId: artifact.id },
      orderBy: { versionNumber: "desc" },
    });

    if (!latest || artifact.currentVersionId !== latest.id) {
      throw conflict("TransformationDesign state is stale; please reload the latest version.");
    }

    if (
      latest.id !== params.expectedVersionId ||
      (params.expectedVersionNumber !== undefined &&
        latest.versionNumber !== params.expectedVersionNumber)
    ) {
      throw conflict(
        "STALE_VERSION: A newer TransformationDesign version was saved before your approval. Please review and approve the latest version.",
      );
    }

    const design = parseDesignJson(latest.contentJson);
    if (!design) {
      throw conflict("Latest TransformationDesign version contains invalid structured data.");
    }

    const validation = validateTransformationDesign(design);
    if (!validation.isValid || validation.hasUnknownFields) {
      const reasons = [
        ...validation.errors.map((e) => e.message),
        ...validation.warnings.map((w) => w.message),
      ];
      throw conflict(
        `TransformationDesign validation failed: ${reasons.join("; ")}`,
      );
    }

    if (latest.approvedAt !== null && artifact.approvalStatus === "APPROVED") {
      return;
    }

    await tx.artifactVersion.update({
      where: { id: latest.id },
      data: {
        approvedAt: new Date(),
        approvedByUserId: params.userId,
        ...(params.changeSummary ? { changeSummary: params.changeSummary } : {}),
      },
    });

    await tx.storyArtifact.update({
      where: { id: artifact.id },
      data: {
        approvalStatus: "APPROVED",
      },
    });
  });

  return getTransformationArtifactState(params.projectId);
}

export interface TransformationGateResult {
  required: boolean;
  authorized: boolean;
  design: TransformationDesign | null;
  state: TransformationArtifactState | null;
}

/**
 * Enforces the Phase 2 Object-to-Dish Transformation gate before screenplay/story-option generation.
 *
 * Non-Inedible workflows bypass this check completely.
 * For `inedible-kitchen`:
 * - Default is MANUAL_APPROVAL (requires creator-approved latest ArtifactVersion).
 * - Explicit autoApprove executes full validation -> approves exact latest version -> re-verifies approval;
 *   if validation fails (including UNKNOWN_NEEDS_INPUT) or version becomes stale, it stops in DRAFT.
 */
export async function enforceTransformationGateForProject(params: {
  projectId: string;
  userId: string;
  autoApproveRequested?: boolean;
  provider?: TextGenerationProvider | null;
  modelId?: string | null;
}): Promise<TransformationGateResult> {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: { series: true },
  });
  if (!project) {
    throw conflict("Project not found.");
  }

  const resolved = resolveProjectCreativeProfile(project, project.series);
  if (resolved.module.id !== "inedible-kitchen") {
    return {
      required: false,
      authorized: true,
      design: null,
      state: null,
    };
  }

  let state = await getTransformationArtifactState(project.id);

  // Check explicit auto-approval setting from request or CreativeProfile
  let profileAutoApprove = false;
  if (project.creativeProfileJson) {
    try {
      const raw = JSON.parse(project.creativeProfileJson) as Record<string, unknown>;
      profileAutoApprove = raw?.transformationApprovalMode === "EXPLICIT_AUTO_APPROVE";
    } catch {}
  }
  const explicitAutoApprove = Boolean(params.autoApproveRequested || profileAutoApprove);

  // 1. If latest version is already validly approved, authorize immediately
  if (state.isLatestVersionApproved && state.design) {
    return {
      required: true,
      authorized: true,
      design: state.design,
      state,
    };
  }

  // 2. Manual mode (default): block unless latest version is approved
  if (!explicitAutoApprove) {
    throw conflict(
      state.latestVersion
        ? "TRANSFORMATION_APPROVAL_REQUIRED: Please review and approve the latest Object-to-Dish Transformation Design before generating the screenplay."
        : "TRANSFORMATION_APPROVAL_REQUIRED: Please discover, review, and approve an Object-to-Dish Transformation Design before generating the screenplay.",
    );
  }

  // 3. Explicit Auto-Approve 5-step sequence (never bypasses approval):
  // Step 1: Retrieve existing draft or discover a new draft
  if (!state.latestVersion || !state.design) {
    const discovered = await discoverTransformationDesign({
      title: project.title,
      sourceIdea: project.sourceIdea,
      targetRuntimeSeconds: project.targetRuntime,
      provider: params.provider ?? null,
      modelId: params.modelId ?? null,
    });
    state = await saveTransformationDraftVersion({
      projectId: project.id,
      userId: params.userId,
      design: discovered.design,
      source: discovered.usedAI ? "AI" : "USER",
      providerId: discovered.usedAI ? params.provider?.id ?? null : null,
      modelId: discovered.usedAI ? params.modelId ?? null : null,
      changeSummary: "Generated draft for explicit auto-approval check",
      targetRuntimeSeconds: project.targetRuntime,
    });
  }

  // Step 2: Run all structural, traceability, uncertainty, and fictional-safety validations
  if (!state.latestVersion || !state.design || !state.validation) {
    throw conflict("TRANSFORMATION_APPROVAL_REQUIRED: Unable to construct TransformationDesign draft.");
  }
  if (!state.validation.canAutoApprove) {
    const reasons = [
      ...state.validation.errors.map((e) => e.message),
      ...state.validation.warnings.map((w) => w.message),
    ].join("; ");
    throw conflict(
      `TRANSFORMATION_APPROVAL_REQUIRED: Explicit auto-approval stopped for manual review (${reasons}).`,
    );
  }

  // Step 3: Approve the exact latest version via CAS
  const approvedState = await approveTransformationVersion({
    projectId: project.id,
    userId: params.userId,
    expectedVersionId: state.latestVersion.id,
    expectedVersionNumber: state.latestVersion.versionNumber,
    changeSummary: "Explicitly auto-approved after passing all validations",
  });

  // Step 4: Re-verify that the latest version is still approved
  if (!approvedState.isLatestVersionApproved || !approvedState.design) {
    throw conflict("TRANSFORMATION_APPROVAL_REQUIRED: Version approval verification failed; please review manually.");
  }

  // Step 5: Authorized
  return {
    required: true,
    authorized: true,
    design: approvedState.design,
    state: approvedState,
  };
}
