import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/db/client";
import { compileCinematicPrompt } from "@/lib/story/prompt-compiler";
import { detectPhysicalEntities } from "@/lib/story/world-engine";
import {
  hasMasterStoryboardStructure,
  parseMasterStoryboardText,
} from "@/lib/story/storyboard-importer";
import { handleDirectorChat } from "@/lib/story/chat-director";

const SAMPLE_MASTER_STORYBOARD = `TVKadviser  /  GARUDAN FORCE  /  MASTER STORYBOARD

GARUDAN FORCE

TNPD–N1  •  Pudukkottai  •  Cinematic public-safety concept film

Story overview

A night briefing introduces human patrol teams and an autonomous aerial support fleet in Pudukkottai.

Continuity bible

GARUDAN: navy and metallic silver TNPD-N1 patrol drone with cyan camera eye and police lightbar.
Mani: checked shirt, brown trousers, left of frame. Selvam: dark charcoal T-shirt, dark trousers, right of frame. Commander: khaki uniform and face.
Format: vertical 9:16, photorealistic Tamil Nadu.

01 / Headquarters — Night deployment

1.1  |  Human parade
VISUAL / ACTION: Night headquarters courtyard. Officers stand at attention; commander faces the formation.
Commander → officers: அட்டென்ஷன்! நைட் பேட்ரோலுக்கு எல்லாரும் ரெடியா?
Officers → commander: ரெடி, சார்!

02 / Motorcycle mystery — Discovery & reveal

2.1  |  Night patrol
VISUAL / ACTION: Drone POV glides past a black motorcycle on Kamarajapuram street, camera pan left.
கருடன் → control room: கண்ட்ரோல் ரூம், கருடன் ஒன். காமராஜபுரம் பேட்ரோல் ஆரம்பம்!

2.2  |  Police reveal
VISUAL / ACTION: Both men look up at the patrol lightbar while holding dark handlebars.
Selvam → Mani: மச்சான், போலீஸையும் பறக்க விட்டுட்டாங்களே!

03 / Night-time public assistance — Proposed

3.1  |  A woman returning from work
VISUAL / ACTION: Woman pauses on poorly lit road and waves toward the drone.
Woman → கருடன்: சார், இந்த ரோடு ரொம்ப இருட்டா இருக்கு.`;

describe("Global Multi-Genre Isolation & Master Storyboard Import", () => {
  const testOwnerId = "test-owner-global-iso";
  const testProjectId = "test-proj-global-iso";

  beforeEach(async () => {
    await prisma.directorMessage.deleteMany({ where: { thread: { ownerId: testOwnerId } } });
    await prisma.directorThread.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.projectChatMessage.deleteMany({ where: { project: { ownerId: testOwnerId } } });
    await prisma.shotAssetReference.deleteMany({ where: { shot: { projectId: testProjectId } } });
    await prisma.shot.deleteMany({ where: { projectId: testProjectId } });
    await prisma.scene.deleteMany({ where: { projectId: testProjectId } });
    await prisma.productionAsset.deleteMany({ where: { projectId: testProjectId } });
    await prisma.storyArtifact.deleteMany({ where: { projectId: testProjectId } });
    await prisma.project.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.user.deleteMany({ where: { id: testOwnerId } });

    await prisma.user.create({
      data: { id: testOwnerId, email: "global-iso@test.local", displayName: "Creator" },
    });
    await prisma.project.create({
      data: {
        id: testProjectId,
        ownerId: testOwnerId,
        title: "Garudan TVK Test",
        sourceIdea: "Public safety drone patrol concept film in Pudukkottai",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        genre: "Sci-Fi / Public Safety Procedural",
        dialogueMode: "DIALOGUE",
        workflowModule: "general-cinema",
        aspectRatio: "PORTRAIT_9_16",
        storyLanguage: "Tamil",
      },
    });
  });

  afterEach(async () => {
    await prisma.directorMessage.deleteMany({ where: { thread: { ownerId: testOwnerId } } });
    await prisma.directorThread.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.projectChatMessage.deleteMany({ where: { project: { ownerId: testOwnerId } } });
    await prisma.shotAssetReference.deleteMany({ where: { shot: { projectId: testProjectId } } });
    await prisma.shot.deleteMany({ where: { projectId: testProjectId } });
    await prisma.scene.deleteMany({ where: { projectId: testProjectId } });
    await prisma.productionAsset.deleteMany({ where: { projectId: testProjectId } });
    await prisma.storyArtifact.deleteMany({ where: { projectId: testProjectId } });
    await prisma.project.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.user.deleteMany({ where: { id: testOwnerId } });
  });

  it("never triggers culinary ASMR or Shadow Alchemist on PHOTOREALISTIC_CINEMATIC drone/motorcycle scenes", () => {
    const entities = detectPhysicalEntities(
      "Slow camera pan over black motorcycle and patrol drone near police control board.",
      "Public safety patrol film",
    );
    expect(entities.isInedibleCooking).toBe(false);

    const compiled = compileCinematicPrompt({
      actionDescription:
        "Drone POV glides past a black motorcycle on Kamarajapuram street, camera pan left (no inedible cooking kitchen).",
      shotSize: "Drone POV Shot",
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      genre: "Sci-Fi / Public Safety Procedural",
      dialogue: 'Commander (to officers): "ரெடி, சார்!"',
      storyLanguage: "Tamil",
      characterName: "Commander",
      characterDescription: "khaki uniform and face",
    });

    expect(compiled.fluxStillPrompt).not.toContain("The Shadow Alchemist");
    expect(compiled.fluxStillPrompt.toLowerCase()).not.toContain("culinary");
    expect(compiled.fluxStillPrompt.toLowerCase()).not.toContain("gripping one active tool");
    expect(compiled.fluxStillPrompt.toLowerCase()).not.toContain("draft animals");
    expect(compiled.googleFlowPrompt).toContain("ரெடி, சார்!");
  });

  it("parses and imports structured multi-chapter Master Storyboard cleanly inside AI Director without cooking contamination", async () => {
    expect(hasMasterStoryboardStructure(SAMPLE_MASTER_STORYBOARD)).toBe(true);
    const parsed = parseMasterStoryboardText(SAMPLE_MASTER_STORYBOARD);
    expect(parsed.chapters.length).toBe(3);
    expect(parsed.assets.some((a) => a.name === "Mani" && a.description.includes("checked shirt"))).toBe(true);
    expect(parsed.assets.some((a) => a.name === "Selvam" && a.description.includes("dark charcoal T-shirt"))).toBe(true);
    expect(parsed.assets.some((a) => a.name === "Commander" && a.description.includes("khaki uniform"))).toBe(true);

    // 1. Pasting storyboard in AI Director proposes clean import (no ASMR/cooking)
    const proposalRes = await handleDirectorChat({
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: SAMPLE_MASTER_STORYBOARD,
      useMock: true,
    });
    expect(proposalRes.proposedEpisodePlan).toBeDefined();
    expect(proposalRes.proposedEpisodePlan?.workflowModule).toBe("general-cinema");
    expect(proposalRes.proposedEpisodePlan?.transformationDesign).toBeUndefined();
    expect(proposalRes.reply.toLowerCase()).not.toContain("kitchen");

    // 2. Approving executes IMPORT_CINEMA_STORYBOARD cleanly
    const approveRes = await handleDirectorChat({
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "Approved! Update Storyboard.",
      approvePlan: proposalRes.proposedEpisodePlan,
      useMock: true,
    });
    expect(approveRes.actionsTaken.some((a) => a.type === "IMPORT_CINEMA_STORYBOARD")).toBe(true);
    expect(approveRes.qcReport).toBeUndefined();

    const scenes = await prisma.scene.findMany({
      where: { projectId: testProjectId },
      orderBy: { sceneNumber: "asc" },
      include: { shots: { orderBy: { shotNumber: "asc" } } },
    });
    expect(scenes.length).toBe(3);
    expect(scenes[1]?.shots.length).toBe(2);
    expect(scenes[0]?.shots[0]?.videoPrompt).toContain("அட்டென்ஷன்!");
    expect(scenes[0]?.shots[0]?.imagePrompt).not.toContain("The Shadow Alchemist");
    expect(scenes[1]?.shots[1]?.imagePrompt).toContain("dark charcoal T-shirt");
  });
});
