import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db/client";
import { executeDirectorActions } from "@/lib/story/chat-director";
import {
  discoverTransformationDesignDeterministic,
} from "@/lib/workflows/inedible/transformation-graph";
import {
  getTransformationArtifactState,
  enforceTransformationGateForProject,
} from "@/lib/workflows/inedible/transformation-service";

describe("Phase 3 Stage 5 — AI Director Creative Decision Ownership & Gate Preservation", () => {
  let ownerId = "";
  let seriesId = "";
  const createdProjectIds: string[] = [];

  beforeAll(async () => {
    const user = await prisma.user.upsert({
      where: { email: "phase3-director-test@local" },
      update: {},
      create: { email: "phase3-director-test@local", displayName: "Phase 3 Director Owner" },
    });
    ownerId = user.id;

    const series = await prisma.series.create({
      data: {
        ownerId,
        title: "Phase 3 Director Series",
        slug: `phase3-dir-${Date.now()}`,
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
    });
    seriesId = series.id;
  });

  afterAll(async () => {
    if (createdProjectIds.length > 0) {
      await prisma.project.deleteMany({ where: { id: { in: createdProjectIds } } });
    }
    if (seriesId) {
      await prisma.series.deleteMany({ where: { id: seriesId } });
    }
    if (ownerId) {
      await prisma.user.deleteMany({ where: { id: ownerId } });
    }
  });

  it("auto-validates and CAS-approves complete known-object TransformationDesigns during AI Director episode creation", async () => {
    const knownDesign = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Noodles",
      sourceIdea: "Transform a gaming mechanical keyboard into wok stir-fry noodles",
      targetRuntimeSeconds: 20,
    });

    const res = await executeDirectorActions(
      null,
      [
        {
          type: "CREATE_EPISODE",
          episodeNumber: 201,
          episodeTitle: "Ep 201 Known Keyboard",
          episodeIdea: "Transform a gaming mechanical keyboard into wok stir-fry noodles",
          dishName: knownDesign.dish.dishName,
          targetRuntime: 20,
          transformationDesign: knownDesign,
        },
      ],
      ownerId,
      seriesId,
    );
    if (res.createdEpisode) createdProjectIds.push(res.createdEpisode.id);

    expect(res.createdEpisode).toBeDefined();
    const state = await getTransformationArtifactState(res.createdEpisode!.id);
    expect(state.isLatestVersionApproved).toBe(true);
    expect(state.latestVersion?.approvedAt).not.toBeNull();
  });

  it("holds unfamiliar UNKNOWN_NEEDS_INPUT objects in DRAFT and emits one clarification instead of inventing properties", async () => {
    const unknownDesign = discoverTransformationDesignDeterministic({
      title: "Antique Brass Gramophone",
      sourceIdea: "Transform a vintage brass gramophone into golden spirals",
      targetRuntimeSeconds: 20,
    });

    const res = await executeDirectorActions(
      null,
      [
        {
          type: "CREATE_EPISODE",
          episodeNumber: 202,
          episodeTitle: "Ep 202 Brass Gramophone",
          episodeIdea: "Transform a vintage brass gramophone into golden spirals",
          dishName: unknownDesign.dish.dishName,
          targetRuntime: 20,
          transformationDesign: unknownDesign,
        },
      ],
      ownerId,
      seriesId,
    );
    if (res.createdEpisode) createdProjectIds.push(res.createdEpisode.id);

    expect(res.createdEpisode).toBeDefined();
    const state = await getTransformationArtifactState(res.createdEpisode!.id);
    expect(state.isLatestVersionApproved).toBe(false);
    expect(state.approvalStatus).toBe("DRAFT");
    expect((res as { clarificationNote?: string }).clarificationNote).toBeTruthy();
  });

  it("never exposes TransformationDesign gating to Ghibli or Wildlife Documentary workflows", async () => {
    const ghibli = await prisma.project.create({
      data: {
        ownerId,
        title: "Phase 3 Non-Inedible Ghibli",
        sourceIdea: "Two friends build a wind glider in alpine meadows",
        workflowModule: "ghibli-storytelling",
        visualStyle: "GHIBLI_ANIME",
        dialogueMode: "VOICEOVER",
      },
    });
    createdProjectIds.push(ghibli.id);

    const gate = await enforceTransformationGateForProject({
      projectId: ghibli.id,
      userId: ownerId,
    });
    expect(gate.required).toBe(false);
    expect(gate.authorized).toBe(true);
  });
});
