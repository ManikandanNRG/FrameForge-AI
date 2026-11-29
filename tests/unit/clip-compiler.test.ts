import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db/client";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { discoverTransformationDesignDeterministic } from "@/lib/workflows/inedible/transformation-graph";
import {
  saveTransformationDraftVersion,
  approveTransformationVersion,
} from "@/lib/workflows/inedible/transformation-service";
import {
  compileTransformationClipsToProductionPlan,
  inferShotAssetReferences,
  snapToWorkflowDuration,
} from "@/lib/production/clip-compiler";
import { generateShotPlan } from "@/lib/shots/service";
import { MockTextProvider } from "@/lib/providers/mock-text";

describe("Phase 3 Stage 2 — Clip Compiler & Workflow-Aware Shot Planning", () => {
  let ownerId = "";
  const createdProjectIds: string[] = [];

  beforeAll(async () => {
    const user = await prisma.user.upsert({
      where: { email: "phase3-clip-test@local" },
      update: {},
      create: { email: "phase3-clip-test@local", displayName: "Phase 3 Clip Test Owner" },
    });
    ownerId = user.id;
  });

  afterAll(async () => {
    if (createdProjectIds.length > 0) {
      await prisma.project.deleteMany({ where: { id: { in: createdProjectIds } } });
    }
    if (ownerId) {
      await prisma.user.deleteMany({ where: { id: ownerId } });
    }
  });

  it("compiles approved GenerationClipPlans into grouped shots, respects durationPolicy, and assigns ShotAssetReferences", async () => {
    const proj = await prisma.project.create({
      data: {
        ownerId,
        title: "Phase 3 Keyboard Ramen",
        sourceIdea: "Transform a gaming mechanical keyboard into noodles",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 25,
      },
    });
    createdProjectIds.push(proj.id);

    const leadChar = await prisma.productionAsset.create({
      data: {
        projectId: proj.id,
        assetType: "CHARACTER",
        name: "The Shadow Alchemist",
        description: "Masked culinary hardware artisan",
        attributes: JSON.stringify({ wardrobeLock: "brass goggles, black half-mask, leather apron" }),
      },
    });
    const wokProp = await prisma.productionAsset.create({
      data: {
        projectId: proj.id,
        assetType: "PROP",
        name: "Seasoned carbon-steel wok",
        description: "Heavy flat-bottom wok",
      },
    });

    const design = discoverTransformationDesignDeterministic({
      title: proj.title,
      sourceIdea: proj.sourceIdea,
      targetRuntimeSeconds: 25,
    });
    const draft = await saveTransformationDraftVersion({
      projectId: proj.id,
      userId: ownerId,
      design,
      source: "USER",
    });
    const approved = await approveTransformationVersion({
      projectId: proj.id,
      userId: ownerId,
      expectedVersionId: draft.latestVersion!.id,
    });
    expect(approved.isLatestVersionApproved).toBe(true);

    // generateShotPlan for approved Inedible Kitchen uses clip-compiler cleanly
    await generateShotPlan(new MockTextProvider(), "mock-model", proj.id, "");

    const scenes = await prisma.scene.findMany({
      where: { projectId: proj.id },
      include: {
        shots: {
          include: { assetRefs: true },
          orderBy: { shotNumber: "asc" },
        },
      },
      orderBy: { sceneNumber: "asc" },
    });

    expect(scenes.length).toBe(design.scenePlan.length);
    const totalClipsPlanned = design.scenePlan.reduce((s, u) => s + u.clipUnits.length, 0);
    const createdShots = scenes.flatMap((s) => s.shots);
    expect(createdShots.length).toBe(totalClipsPlanned);
    expect(createdShots.some((sh) => sh.assetRefs.some((r) => r.assetId === leadChar.id || r.assetId === wokProp.id))).toBe(true);

    const traceArt = await prisma.storyArtifact.findFirst({
      where: { projectId: proj.id, artifactType: "CLIP_PLAN_TRACE" },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
    });
    expect(traceArt?.versions[0]?.contentJson).toContain(draft.latestVersion!.id);
  });

  it("uses MockTextProvider and WorkflowModule directives cleanly for Ghibli projects without Inedible rules", async () => {
    const ghibli = await prisma.project.create({
      data: {
        ownerId,
        title: "Phase 3 Wind Glider",
        sourceIdea: "Two kids build a paper glider on a windy hillside",
        workflowModule: "ghibli-storytelling",
        visualStyle: "GHIBLI_ANIME",
        dialogueMode: "VOICEOVER",
        targetRuntime: 24,
      },
    });
    createdProjectIds.push(ghibli.id);

    await prisma.productionAsset.create({
      data: {
        projectId: ghibli.id,
        assetType: "LOCATION",
        name: "Windy Meadow",
        description: "Sunny green hillside",
      },
    });

    await generateShotPlan(new MockTextProvider(), "mock-model", ghibli.id, "Scene 1: Kids run on hillside.");

    const shots = await prisma.shot.findMany({
      where: { projectId: ghibli.id },
      include: { assetRefs: true },
    });
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0].assetRefs.length).toBeGreaterThan(0);
    expect(shots[0].videoPrompt || "").not.toContain("Shadow Alchemist");
  });

  it("snaps durations to workflow policy and infers asset references deterministically", () => {
    expect(
      snapToWorkflowDuration(5, {
        minShotSeconds: 3,
        maxShotSeconds: 10,
        defaultShotSeconds: 5,
        allowedShotDurations: [4, 5, 6, 8, 10],
      }),
    ).toBe(5);
    expect(
      snapToWorkflowDuration(7, {
        minShotSeconds: 4,
        maxShotSeconds: 12,
        defaultShotSeconds: 8,
        allowedShotDurations: [4, 6, 8, 10],
      }),
    ).toBe(6);

    const resolved = resolveProjectCreativeProfile({
      workflowModule: "inedible-kitchen",
      title: "Keyboard",
      sourceIdea: "Keyboard into stir-fry",
    });
    const design = discoverTransformationDesignDeterministic({
      title: "Keyboard",
      sourceIdea: "Keyboard into stir-fry",
    });
    const compiled = compileTransformationClipsToProductionPlan({
      design,
      sourceTransformationVersionId: "ver-1",
      resolvedProfile: resolved,
      assets: [],
      project: { id: "p1", title: "Keyboard", aspectRatio: "PORTRAIT_9_16" },
    });
    expect(compiled.scenes.length).toBe(design.scenePlan.length);

    const refs = inferShotAssetReferences({
      assets: [
        { id: "a1", assetType: "PROP", name: "Damascus knife", description: "Sharp cleaver" },
        { id: "a2", assetType: "LOCATION", name: "Kitchen", description: "Oak counter" },
      ],
      actionDescription: "Chef slices keycaps with Damascus knife",
    });
    expect(refs.map((r) => r.assetId)).toEqual(["a1", "a2"]);
  });
});
