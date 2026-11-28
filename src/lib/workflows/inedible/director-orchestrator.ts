import {
  approveTransformationVersion,
  getTransformationArtifactState,
  type TransformationArtifactState,
} from "./transformation-service";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { prisma } from "@/lib/db/client";

export interface DirectorTransformationResult {
  required: boolean;
  approved: boolean;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  state: TransformationArtifactState | null;
}

/**
 * Orchestrates Phase 2 versioned TransformationDesign validation & CAS approval
 * inside AI Director's workflow.
 *
 * Security & Creative Integrity Rules:
 * - Never bypasses `validateTransformationDesign`, `FictionalSafetyPolicy`, or version CAS.
 * - Never invents unknown physical object properties or approves while `UNKNOWN_NEEDS_INPUT` remains.
 * - Asks at most ONE focused clarification question in chat when important creative or
 *   material details are missing.
 */
export async function orchestrateDirectorTransformationApproval(params: {
  projectId: string;
  userId: string;
}): Promise<DirectorTransformationResult> {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: { series: true },
  });
  if (!project) {
    return {
      required: false,
      approved: true,
      needsClarification: false,
      clarificationQuestion: null,
      state: null,
    };
  }

  const resolved = resolveProjectCreativeProfile(project, project.series);
  if (resolved.module.id !== "inedible-kitchen") {
    return {
      required: false,
      approved: true,
      needsClarification: false,
      clarificationQuestion: null,
      state: null,
    };
  }

  const draftState = await getTransformationArtifactState(params.projectId);
  if (!draftState.latestVersion || !draftState.design || !draftState.validation) {
    return {
      required: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion:
        "Before we lock the scene and clip plan, which physical object and fictional dish direction should this episode transform?",
      state: draftState,
    };
  }

  if (draftState.isLatestVersionApproved) {
    return {
      required: true,
      approved: true,
      needsClarification: false,
      clarificationQuestion: null,
      state: draftState,
    };
  }

  // Check safety & structural validity first
  if (draftState.validation.safetyIssues.length > 0 || !draftState.validation.isValid) {
    const firstIssue =
      draftState.validation.errors[0]?.message ||
      draftState.validation.safetyIssues[0]?.reason ||
      "Transformation validation requires revision.";
    return {
      required: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `I saved the episode as a draft, but it needs one adjustment before locking: ${firstIssue} Would you like me to fix that mapping?`,
      state: draftState,
    };
  }

  // Do not invent unknown object attributes silently: ask one focused question
  if (draftState.validation.hasUnknownFields) {
    const heroName = draftState.design.heroObject.name;
    return {
      required: true,
      approved: false,
      needsClarification: true,
      clarificationQuestion: `I created your episode draft for **${heroName}**, and held the Transformation Design in **Draft** because its physical materials/sub-components are unfamiliar (` +
        "`UNKNOWN_NEEDS_INPUT`" +
        `). Reply with its main outer material, internal parts, and dish style (or edit them in **Story → Transformation Design**), and I will validate and approve it right away.`,
      state: draftState,
    };
  }

  // Validated and unambiguous: perform exact versioned CAS approval via the transformation service
  const approvedState = await approveTransformationVersion({
    projectId: params.projectId,
    userId: params.userId,
    expectedVersionId: draftState.latestVersion.id,
    expectedVersionNumber: draftState.latestVersion.versionNumber,
    changeSummary: "Validated and approved via AI Director workflow",
  });

  return {
    required: true,
    approved: approvedState.isLatestVersionApproved,
    needsClarification: !approvedState.isLatestVersionApproved,
    clarificationQuestion: null,
    state: approvedState,
  };
}
