import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { deflateRawSync } from "node:zlib";
import { prisma } from "@/lib/db/client";
import * as resolveProviderMod from "@/lib/providers/resolve";
import {
  extractTextDocumentFromUpload,
  hasClipPromptPackStructure,
  parseClipPromptPack,
} from "@/lib/story/document-extractor";
import { chatPostSchema } from "@/lib/story/director-memory";
import { handleDirectorChat } from "@/lib/story/chat-director";
import { detectPhysicalEntities } from "@/lib/story/world-engine";
import { buildBinauralAsmrSoundDirective, compileCinematicPrompt } from "@/lib/story/prompt-compiler";
import { generateInediblePipelineScenes } from "@/lib/story/inedible-pipeline";
import { discoverTransformationDesignDeterministic } from "@/lib/workflows/inedible/transformation-graph";
import { getWorkflowModule } from "@/lib/workflows";

/**
 * Builds a minimal valid Stored/Deflated ZIP buffer for testing both .zip prompt packs and .docx files.
 */
function buildTestZip(entries: Array<{ name: string; data: Buffer; compress?: boolean }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const method = entry.compress ? 8 : 0;
    const payload = entry.compress ? deflateRawSync(entry.data) : entry.data;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, payload);
    centralParts.push(central);
    offset += local.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const SAMPLE_DOCX_PARAGRAPHS = [
  "TVKadviser / GARUDAN FORCE / MASTER STORYBOARD",
  "GARUDAN FORCE",
  "Story overview",
  "A night briefing introduces human patrol teams and an autonomous aerial fleet in Pudukkottai.",
  "Continuity bible",
  "GARUDAN: approved navy and silver TNPD-N1 patrol drone.",
  "Mani: checked shirt, brown trousers, left of frame. Selvam: dark charcoal T-shirt, dark trousers, right of frame. Commander: khaki uniform.",
  "Format: vertical 9:16, photorealistic Tamil Nadu.",
  "01 / Headquarters — Night deployment",
  "1.1 | Human parade",
  "VISUAL / ACTION: Night headquarters courtyard. Officers stand at attention.",
  "Commander → officers: அட்டென்ஷன்! நைட் பேட்ரோலுக்கு எல்லாரும் ரெடியா?",
  "02 / Motorcycle mystery — Discovery & pursuit",
  "2.7 | Control room alert",
  "VISUAL / ACTION: Female officer checks monitor match.",
  "Female officer → கருடன்: கருடன் ஒன், செல்வத்தோட பழைய கேஸ் ரெக்கார்டு மேட்ச் ஆகுது.",
  "2.8 | Truth Revealed",
  "VISUAL / ACTION: Selvam turns toward Mani beside motorcycle.",
  "Selvam → Mani: ஐயய்யோ… மச்சான், ஓட்றா!",
  "2.9 | Night Street Chase",
  "VISUAL / ACTION: Both run away as Garudan spotlight tracks.",
  "கருடன் → both: தம்பிகளா, ஓடாதீங்க!",
];

function buildTestDocx(paragraphs: string[]): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.map((p) => `<w:p><w:r><w:t>${p.replace(/&/g, "&amp;")}</w:t></w:r></w:p>`).join("\n")}
  </w:body>
</w:document>`;
  return buildTestZip([{ name: "word/document.xml", data: Buffer.from(xml, "utf8"), compress: true }]);
}

describe("AI Director Live Full Control (Long Docs, ZIP/DOCX, Clip Edits & Channel Rules)", () => {
  const testOwnerId = "test-owner-dir-ctrl";
  const testChannelId = "test-series-tvkadviser-ctrl";
  const testProjectId = "test-proj-dir-ctrl";

  async function cleanupTestOwner() {
    const ownedIds = (
      await prisma.project.findMany({ where: { ownerId: testOwnerId }, select: { id: true } })
    ).map((p) => p.id);
    await prisma.directorMessage.deleteMany({ where: { thread: { ownerId: testOwnerId } } });
    await prisma.directorThread.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.projectChatMessage.deleteMany({ where: { project: { ownerId: testOwnerId } } });
    if (ownedIds.length > 0) {
      await prisma.shotAssetReference.deleteMany({ where: { shot: { projectId: { in: ownedIds } } } });
      await prisma.shot.deleteMany({ where: { projectId: { in: ownedIds } } });
      await prisma.scene.deleteMany({ where: { projectId: { in: ownedIds } } });
      await prisma.productionAsset.deleteMany({ where: { projectId: { in: ownedIds } } });
      await prisma.storyArtifact.deleteMany({ where: { projectId: { in: ownedIds } } });
    }
    await prisma.project.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.series.deleteMany({ where: { ownerId: testOwnerId } });
    await prisma.user.deleteMany({ where: { id: testOwnerId } });
  }

  beforeEach(async () => {
    await cleanupTestOwner();

    await prisma.user.create({
      data: { id: testOwnerId, email: "dir-ctrl@test.local", displayName: "Creator" },
    });
    await prisma.series.create({
      data: {
        id: testChannelId,
        ownerId: testOwnerId,
        title: "TVKadviser",
        slug: "tvkadviser",
        workflowModule: "general-cinema",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        genre: "Civic & Public Grievance Cinema",
        dialogueMode: "DIALOGUE",
        aspectRatio: "PORTRAIT_9_16",
        storyLanguage: "Tamil",
      },
    });
    await prisma.project.create({
      data: {
        id: testProjectId,
        ownerId: testOwnerId,
        title: "Garudan Force Draft",
        sourceIdea: "Public safety concept film",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        genre: "Civic & Public Grievance Cinema",
        dialogueMode: "DIALOGUE",
        workflowModule: "general-cinema",
        aspectRatio: "PORTRAIT_9_16",
        storyLanguage: "Tamil",
      },
    });
  });

  afterEach(async () => {
    await cleanupTestOwner();
  });

  it("allows pasting large storyboards (> 2,000 chars) in chatPostSchema", () => {
    const longMessage = "VISUAL / ACTION: Tamil script beat.\n".repeat(300);
    expect(longMessage.length).toBeGreaterThan(10000);
    const parsed = chatPostSchema.safeParse({ message: longMessage });
    expect(parsed.success).toBe(true);
  });

  it("extracts text cleanly from .docx and .zip clip prompt packs", () => {
    const docxBuf = buildTestDocx(SAMPLE_DOCX_PARAGRAPHS);
    const docxOut = extractTextDocumentFromUpload({
      filename: "GARUDAN_FORCE_Master_Storyboard.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: docxBuf,
    });
    expect(docxOut.extractedText).toContain("02 / Motorcycle mystery");
    expect(docxOut.extractedText).toContain("Selvam → Mani");

    const clip28Txt = `Use the uploaded image as frame 1 of one continuous portrait 9:16 video. Lock the camera. Only Selvam's lips move.

Audio: Selvam, on camera, addressing Mani, urgent: “ஐயய்யோ… மச்சான், ஓட்றா!” Night ambience, sandal scuff.

Continuity: Keep Garudan's exact silhouette.`;
    const clip29Txt = `Use the uploaded image as frame 1 of one continuous portrait 9:16 video. Both men start running.

Audio: Only Garudan, off-screen on its speaker, firm: “தம்பிகளா, ஓடாதீங்க!”`;

    const zipBuf = buildTestZip([
      { name: "01_Clip_2.8_Truth_Revealed.txt", data: Buffer.from(clip28Txt, "utf8"), compress: true },
      { name: "02_Clip_2.9_Night_Street_Chase.txt", data: Buffer.from(clip29Txt, "utf8"), compress: true },
    ]);
    const zipOut = extractTextDocumentFromUpload({
      filename: "GARUDAN_Prompts.zip",
      mimeType: "application/zip",
      buffer: zipBuf,
    });
    expect(hasClipPromptPackStructure(zipOut.extractedText, zipOut.zipEntries)).toBe(true);
    const parsedClips = parseClipPromptPack({ zipEntries: zipOut.zipEntries });
    expect(parsedClips).toHaveLength(2);
    expect(parsedClips[0].beatCode).toBe("2.8");
    expect(parsedClips[0].spokenDialogue).toContain("ஐயய்யோ… மச்சான், ஓட்றா!");
    expect(parsedClips[1].beatCode).toBe("2.9");
  });

  it("handles full episode setup (.docx + .zip), per-clip dialogue UPDATE_SHOT, and dialogue-safe RECOMPILE_PROMPTS directly via AI Director", async () => {
    const docxBuf = buildTestDocx(SAMPLE_DOCX_PARAGRAPHS);
    const clip28Txt = `Use the uploaded image as frame 1 of one continuous portrait 9:16 video. Lock the camera. Only Selvam's lips move.

Audio: Selvam, on camera, addressing Mani, urgent: “ஐயய்யோ… மச்சான், ஓட்றா!” Night ambience, sandal scuff.

Continuity: Keep Garudan's exact silhouette.`;
    const clip29Txt = `Use the uploaded image as frame 1 of one continuous portrait 9:16 video. Both men start running.

Audio: Only Garudan, off-screen on its speaker, firm: “தம்பிகளா, ஓடாதீங்க!”`;
    const zipBuf = buildTestZip([
      { name: "01_Clip_2.8_Truth_Revealed.txt", data: Buffer.from(clip28Txt, "utf8"), compress: true },
      { name: "02_Clip_2.9_Night_Street_Chase.txt", data: Buffer.from(clip29Txt, "utf8"), compress: true },
    ]);

    // 1. User attaches both .docx storyboard + .zip prompts in AI Director and says apply
    const importRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "Apply this storyboard and prompt pack to Episode 1 under TVKadviser channel.",
      attachments: [
        {
          filename: "Master_Storyboard.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          base64Data: docxBuf.toString("base64"),
        },
        {
          filename: "Copy_Ready_Prompts.zip",
          mimeType: "application/zip",
          base64Data: zipBuf.toString("base64"),
        },
      ],
    });

    expect(importRes.actionsTaken.some((a) => a.type === "UPDATE_PROJECT_SETTINGS")).toBe(true);
    expect(importRes.actionsTaken.some((a) => a.type === "IMPORT_CINEMA_STORYBOARD")).toBe(true);
    expect(importRes.actionsTaken.some((a) => a.type === "IMPORT_CLIP_PROMPTS")).toBe(true);

    const afterImportProj = await prisma.project.findUnique({
      where: { id: testProjectId },
      include: { scenes: { include: { shots: { include: { assetRefs: { include: { asset: true } } } } } } },
    });
    expect(afterImportProj?.seriesId).toBe(testChannelId);
    expect(afterImportProj?.episodeNumber).toBe(1);

    const shot28 = afterImportProj?.scenes
      .flatMap((s) => s.shots)
      .find((sh) => sh.actionDescription.startsWith("2.8"));
    expect(shot28).toBeDefined();
    expect(shot28?.videoPrompt).toContain("[@Selvam]");
    expect(shot28?.videoPrompt).toContain("ஐயய்யோ… மச்சான், ஓட்றா!");
    expect(shot28?.assetRefs[0]?.asset?.name).toBe("Selvam");

    // 2. Edit a single clip dialogue via AI Director without touching sibling Clip 2.9
    const editRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: 'Update Clip 2.8 dialogue for Selvam to "மச்சான், சீக்கிரம் ஓடு!"',
    });
    expect(editRes.actionsTaken.some((a) => a.type === "UPDATE_SHOT")).toBe(true);

    const afterEditShots = await prisma.shot.findMany({ where: { projectId: testProjectId } });
    const updated28 = afterEditShots.find((sh) => sh.actionDescription.startsWith("2.8"));
    const intact29 = afterEditShots.find((sh) => sh.actionDescription.startsWith("2.9"));
    expect(updated28?.videoPrompt).toContain("மச்சான், சீக்கிரம் ஓடு!");
    expect(updated28?.videoPrompt).toContain("[@Selvam]");
    expect(intact29?.videoPrompt).toContain("தம்பிகளா, ஓடாதீங்க!");

    // 3. Recompile all prompts via AI Director preserves custom Tamil dialogue & speaker lock
    const recompileRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "Recompile all prompts.",
    });
    expect(recompileRes.actionsTaken.some((a) => a.type === "RECOMPILE_PROMPTS")).toBe(true);
    expect(recompileRes.reply).not.toContain("-1dB ASMR");

    const afterRecompileShots = await prisma.shot.findMany({ where: { projectId: testProjectId } });
    const recompiled28 = afterRecompileShots.find((sh) => sh.actionDescription.startsWith("2.8"));
    expect(recompiled28?.videoPrompt).toContain("மச்சான், சீக்கிரம் ஓடு!");
    expect(recompiled28?.videoPrompt).toContain("[@Selvam]");
  });

  it("compiles clean Google Flow I2V prompts without speaker contradictions or disclaimer leakage", async () => {
    const { compileCinematicPrompt } = await import("@/lib/story/prompt-compiler");

    const garudanOnly = compileCinematicPrompt({
      actionDescription: "3.2 (Garudan Answers): Preserve its people. Stay on reverse angle. [Direction: Pause briefly.]",
      cameraMovement: "Locked camera frame",
      dialogue: 'Only Garudan, through its speaker, reassuring: "கவலைப்படாதீங்க. நான் வழியை வெளிச்சம் போட்டுக் காட்டுறேன்."',
      characterName: "Woman",
      storyLanguage: "Tamil",
      channelName: "TVKadviser",
      channelRules: 'Channel "TVKadviser" | Later episodes demonstrate assistance to a woman travelling at night. | Visual & Camera Rule: 35mm photorealistic cinematic film framing.',
    });
    expect(garudanOnly.videoMotionPrompt).toContain("keep their mouths calmly closed");
    expect(garudanOnly.videoMotionPrompt).toContain("metallic electronic voice effect");
    expect(garudanOnly.videoMotionPrompt).not.toContain("Woman moves lips");
    expect(garudanOnly.videoMotionPrompt).not.toContain("AI conceptual disclaimer");
    expect(garudanOnly.videoMotionPrompt).not.toContain("[Direction:");

    const tamilGarudanLine = compileCinematicPrompt({
      actionDescription: "2.2 (Mysterious voice): Both men look down at bike.",
      dialogue: 'கருடன் (to both): "தம்பி! என்ன பண்றீங்க?"',
      characterName: "Mani",
      storyLanguage: "Tamil",
      channelName: "TVKadviser",
      channelRules: 'Channel "TVKadviser" | Later episodes demonstrate assistance to a woman travelling at night. | Visual & Camera Rule: 35mm photorealistic cinematic film framing.',
    });
    expect(tamilGarudanLine.fluxStillPrompt).not.toContain("woman travelling at night");
    expect(tamilGarudanLine.videoMotionPrompt).toContain("keep their mouths calmly closed");
    expect(tamilGarudanLine.videoMotionPrompt).toContain("human-like adult male Tamil robotic voice");

    const maniTurn = compileCinematicPrompt({
      actionDescription: "2.6 (Registration mismatch): Beat 1 Garudan asks; Beat 2 only Mani replies.",
      cameraMovement: "Locked camera frame",
      dialogue: 'கருடன் (to Mani): "வண்டி குமார் பேர்ல இருக்கே?" Mani (to கருடன்): "ஃபிரண்ட் வண்டி சார்!"',
      characterName: "Mani",
      storyLanguage: "Tamil",
      channelName: "TVKadviser",
      channelRules: 'Channel "TVKadviser" | AI conceptual disclaimer.',
    });
    expect(maniTurn.videoMotionPrompt).toContain("Only Mani moves lips");
    expect(maniTurn.videoMotionPrompt).not.toContain("AI conceptual disclaimer");
  });

  it("isolates Studio channel selection so TVKadviser never poisons theinediblekitchen episodes (Film Projector regression)", async () => {
    // Seed both channels AND touch TVKadviser most recently (simulating editing Garudan right before planning Episode 10)
    await prisma.series.create({
      data: {
        id: "test-series-inedible-ctrl",
        ownerId: testOwnerId,
        title: "theinediblekitchen",
        slug: "inedible-tech-asmr",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        genre: "Culinary & Cooking ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        aspectRatio: "PORTRAIT_9_16",
        storyLanguage: "English",
      },
    });
    await prisma.project.update({
      where: { id: testProjectId },
      data: { seriesId: testChannelId, updatedAt: new Date(Date.now() + 5000) },
    });

    const pitch = await handleDirectorChat({
      scope: "STUDIO",
      ownerId: testOwnerId,
      userMessage:
        "Plan Episode 10: A vintage 35mm film projector transformed into Black Truffle Celluloid Tagliatelle & Gear Meatballs for theinediblekitchen channel",
    });

    expect(pitch.proposedEpisodePlan?.workflowModule).toBe("inedible-kitchen");
    expect(pitch.proposedEpisodePlan?.visualStyle).toBe("CULINARY_MACRO_ASMR");
    expect(pitch.proposedEpisodePlan?.dialogueMode).toBe("PURE_ASMR_FOLEY");
    expect(pitch.proposedEpisodePlan?.storyLanguage).toBe("English");

    const approved = await handleDirectorChat({
      scope: "STUDIO",
      threadId: pitch.threadId,
      ownerId: testOwnerId,
      userMessage: "Approved! Please create Episode 10 with this plan.",
      approvePlan: pitch.proposedEpisodePlan,
    });

    expect(approved.createdEpisode).toBeDefined();
    const createdEp = await prisma.project.findUnique({
      where: { id: approved.createdEpisode!.id },
      include: { series: true, productionAssets: true, scenes: { include: { shots: true } } },
    });
    expect(createdEp?.series?.title).toBe("theinediblekitchen");
    expect(createdEp?.workflowModule).toBe("inedible-kitchen");
    expect(createdEp?.visualStyle).toBe("CULINARY_MACRO_ASMR");
    expect(createdEp?.dialogueMode).toBe("PURE_ASMR_FOLEY");
    expect(createdEp?.storyLanguage).toBe("English");
    expect(createdEp?.productionAssets.some((a) => a.name === "The Shadow Alchemist")).toBe(true);
    expect(createdEp?.scenes[0]?.shots[0]?.imagePrompt).toContain("[@TheShadowAlchemist]");
  });

  it("answers read-only cinema questions without firing RECOMPILE_PROMPTS or Approve & Update Storyboard, and supports 'scene X.Y' edits", async () => {
    const docxBuf = buildTestDocx(SAMPLE_DOCX_PARAGRAPHS);
    await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "Apply this storyboard to Episode 1 under TVKadviser channel.",
      attachments: [
        {
          filename: "Master_Storyboard.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          base64Data: docxBuf.toString("base64"),
        },
      ],
    });

    // 1. Heuristic/fallback read-only questions must NEVER return actions or proposedEpisodePlan
    const readRes1 = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "Have you fully read the storyboard in this app by scene by scene ?",
    });
    expect(readRes1.actionsTaken).toHaveLength(0);
    expect(readRes1.proposedEpisodePlan).toBeUndefined();
    expect(readRes1.reply).toContain("Scene 1");

    const readRes2 = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "in the garudan force episode 1 project. Have you analysised full script ?",
    });
    expect(readRes2.actionsTaken).toHaveLength(0);
    expect(readRes2.proposedEpisodePlan).toBeUndefined();

    // 1b. Preparing to edit / fetching s2.8 shows exact Clip 2.8 story cleanly with zero mutations
    const helpRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "I want to edit the script of s2.8 in the garudan project. can you help me",
    });
    expect(helpRes.actionsTaken).toHaveLength(0);
    expect(helpRes.proposedEpisodePlan).toBeUndefined();
    expect(helpRes.reply).toContain("Clip 2.8");
    expect(helpRes.reply).not.toContain("Ask me to coordinate your screenplay");

    const fetchRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: "fetch the s2.8 clip story here. then i will tell you what we can change in that",
    });
    expect(fetchRes.actionsTaken).toHaveLength(0);
    expect(fetchRes.proposedEpisodePlan).toBeUndefined();
    expect(fetchRes.reply).toContain("Clip 2.8");

    // 2. Polite question-form edit targeting "scene 2.8" works and does not spawn a whole-storyboard proposal
    const sceneEditRes = await handleDirectorChat({
      scope: "PROJECT",
      projectId: testProjectId,
      ownerId: testOwnerId,
      userMessage: 'Can you change scene 2.8 dialogue for Selvam to "டேய் மச்சான் சீக்கிரம் வா!"?',
    });
    expect(sceneEditRes.actionsTaken.some((a) => a.type === "UPDATE_SHOT")).toBe(true);
    expect(sceneEditRes.proposedEpisodePlan).toBeUndefined();
    const shot28After = await prisma.shot.findFirst({
      where: { projectId: testProjectId, actionDescription: { startsWith: "2.8" } },
    });
    expect(shot28After?.videoPrompt).toContain("டேய் மச்சான் சீக்கிரம் வா!");

    // 3. Even if a live LLM returns spurious RECOMPILE_PROMPTS + proposedEpisodePlan on a question, server strips them
    const spy = vi.spyOn(resolveProviderMod, "resolveTextProvider").mockResolvedValue({
      provider: {
        generateStructured: async (input: { userPrompt: string }) => ({
          data: {
            reply: /change scene 2\.9/i.test(input.userPrompt)
              ? "Updated Scene 2.9 cleanly."
              : "Yes, I read every scene of Garudan Force Episode 1.",
            proposedEpisodePlan: {
              episodeNumber: 1,
              title: "Ep 1: Sci-Fi / Public Safety Procedural",
              sourceIdea: "Garudan Force",
              dishName: "Sci-Fi Public Safety Procedural",
              targetRuntime: 180,
              sceneCount: 6,
            },
            actions: /change scene 2\.9/i.test(input.userPrompt)
              ? [{ type: "UPDATE_SHOT", beatCode: "2.9", actionDescription: "2.9 (Street stop): Selvam freezes in place beside the motorcycle." }]
              : [{ type: "RECOMPILE_PROMPTS" }],
          },
        }),
      } as any,
      modelId: "mock-gemini",
    });

    try {
      const llmReadGuard = await handleDirectorChat({
        scope: "PROJECT",
        projectId: testProjectId,
        ownerId: testOwnerId,
        userMessage: "Have you fully read the storyboard in this app by scene by scene ?",
      });
      expect(llmReadGuard.reply).toContain("Garudan Force");
      expect(llmReadGuard.actionsTaken).toHaveLength(0);
      expect(llmReadGuard.proposedEpisodePlan).toBeUndefined();

      // And an LLM-assisted scene 2.9 UPDATE_SHOT executes cleanly and suppresses unrequested proposedEpisodePlan
      const llmShotEdit = await handleDirectorChat({
        scope: "PROJECT",
        projectId: testProjectId,
        ownerId: testOwnerId,
        userMessage: "Change scene 2.9 script so Selvam freezes in place",
      });
      expect(llmShotEdit.actionsTaken.some((a) => a.type === "UPDATE_SHOT")).toBe(true);
      expect(llmShotEdit.actionsTaken.some((a) => a.type === "RECOMPILE_PROMPTS")).toBe(false);
      expect(llmShotEdit.proposedEpisodePlan).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("never misclassifies Vintage Mechanical Typewriter Chocolate Dessert as Quartz Idiyappam stones even when tool names mention granite", () => {
    const idea =
      "A 1940s Royal cast-iron mechanical typewriter transformed using chilled granite conche rollers into Obsidian Typewriter Chocolate Ganache & Crystal Shards dessert.";
    const entities = detectPhysicalEntities("Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)", idea);
    expect(entities.inedibleHeroObject).toBe("Vintage Mechanical Typewriter");

    const bundle = compileCinematicPrompt({
      actionDescription:
        "Beat 1 (0-2s): Hot mirror-gloss obsidian Rich Dark Chocolate Ganache pours cleanly into twin chilled steel casting rollers.",
      heroObject: entities.inedibleHeroObject,
      sourceIdea: idea,
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(bundle.fluxStillPrompt.toLowerCase()).not.toContain("noodle");
    expect(bundle.fluxStillPrompt.toLowerCase()).not.toContain("banana leaf");
    expect(bundle.fluxStillPrompt.toLowerCase()).not.toContain("extruder");
  });

  it("preserves custom Comparison Table vessels & counterparts for registry objects and builds hyper-close binaural ASMR sound directives", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
      sourceIdea: "A 1940s mechanical typewriter transformed into chocolate dessert.",
      targetRuntimeSeconds: 60,
      dishNameOverride: "Obsidian Typewriter Chocolate Ganache & Crystal Shards",
      comparisonTable: [
        {
          realElement: "Rich Dark Chocolate Ganache",
          inedibleCounterpart: "Enameled Cast-Iron Typewriter Frame",
          cookingMethod: "Thermal melting inside vacuum boiler",
          cookingVessel: "Borosilicate Vacuum-Vortex Boiler over Copper Induction Coil",
        },
        {
          realElement: "Amber Sugar Crystal Shards",
          inedibleCounterpart: "Circular Brass-Rimmed Glass Keys",
          cookingMethod: "High-torque bronze jaw crushing",
          cookingVessel: "Bronze-Roller Jaw Crusher",
        },
      ],
    });

    expect(design.components[0]?.name).toBe("Enameled Cast-Iron Typewriter Frame");
    expect(design.components[0]?.extractionTools).toContain(
      "Borosilicate Vacuum-Vortex Boiler over Copper Induction Coil",
    );
    expect(design.components[1]?.name).toBe("Circular Brass-Rimmed Glass Keys");
    expect(design.components[1]?.extractionTools).toContain("Bronze-Roller Jaw Crusher");

    const asmrDir = buildBinauralAsmrSoundDirective(
      "Beat 1: Forged jaw crusher snaps glass keys (*CRUNCH-SNAP!*) -> copper coil sizzle (*FSSSHT!*).",
      "Crushing keys and dark cacao nibs",
    );
    expect(asmrDir).toContain("HYPER-CLOSE BINAURAL ASMR FOLEY (-1dB peak)");
    expect(asmrDir).toContain("CRUNCH-SNAP!");
    expect(asmrDir).toContain("ZERO natural ambient room murmur");

    const industrialBundle = compileCinematicPrompt({
      actionDescription:
        "Beat 1 (0-2s): Bronze-Roller Jaw Crusher snaps glass typewriter keys and cacao nibs (*CRUNCH-SNAP!*).",
      heroObject: "Vintage Mechanical Typewriter",
      assetBibleBlock: "Bronze-Roller Jaw Crusher: Industrial exposed bronze jaw teeth.",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(industrialBundle.videoMotionPrompt).toContain("HYPER-CLOSE BINAURAL ASMR FOLEY");
    expect(industrialBundle.videoMotionPrompt).not.toContain("Indian kitchen mixie");
    expect(industrialBundle.fluxStillPrompt).toContain("Bronze-Roller Jaw Crusher");

    // Non-Indian-street industrial comparison table preserves custom industrial vessels across all 8 scenes
    // and never leaks Indian kitchen mixie / box grater / brass dum handi or typewriter chocolate plating text
    const seashellPipeline = generateInediblePipelineScenes({
      heroObject: "Giant Striped Pink-Ivory Conch Seashells",
      sourceIdea: "Giant Conch Seashells transformed into Saffron Appam Lace Bowl",
      studioEnvironment: "Luxury Obsidian Engineering Studio",
      targetRuntime: 60,
      dishName: "Iridescent Pearl-Lace Saffron Appam Bowl",
      sceneCount: 8,
      comparisonTable: [
        {
          inedibleCounterpart: "Iridescent Pink-Ivory Conch Shell",
          realElement: "Pearlescent crispy rice-coconut lace appam bowl",
          cookingMethod: "Diamond core-drilling and compression steaming",
          cookingVessel: "Rotary Diamond Core-Drill & Cast-Iron Domed Compression Press",
        },
        {
          inedibleCounterpart: "Crusted White Barnacles",
          realElement: "Smoked turquoise sea-salt brittle",
          cookingMethod: "Hydraulic jaw-crushing and torch glazing",
          cookingVessel: "Cast-Steel Hydraulic Jaw-Crusher & Culinary Brass Blowtorch",
        },
        {
          inedibleCounterpart: "Sun-Bleached Ocean Driftwood",
          realElement: "Caramelized amber wafer curls",
          cookingMethod: "Industrial micro-planing and drum crisping",
          cookingVessel: "Industrial Woodworking Micro-Planer",
        },
        {
          inedibleCounterpart: "Trapped Ocean Brine",
          realElement: "Luminous crimson-gold saffron reduction glaze",
          cookingMethod: "Centrifugal separation & copper-coil vacuum boiling",
          cookingVessel: "Glass Benchtop Lab Centrifuge & Borosilicate Vacuum Siphon",
        },
      ],
    });
    expect(seashellPipeline.scenes).toHaveLength(8);
    const allSeashellActions = seashellPipeline.scenes.map((s) => `${s.heading} ${s.action}`).join(" ");
    expect(allSeashellActions).toContain("Cast-Steel Hydraulic Jaw-Crusher");
    expect(allSeashellActions).toContain("Glass Benchtop Lab Centrifuge");
    expect(allSeashellActions).not.toMatch(/indian kitchen mixie|box grater|brass dum handi birista/i);

    const nonChocPlatingBundle = compileCinematicPrompt({
      actionDescription: seashellPipeline.scenes[6].action,
      shotSize: "Top-Down Flat Lay",
      heroObject: "Giant Striped Pink-Ivory Conch Seashells",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "PURE_ASMR_FOLEY",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(nonChocPlatingBundle.fluxStillPrompt).not.toMatch(/chocolate ganache bars|typewriter/i);

    // "Glass Benchtop Centrifuge" or arrow titles never hijack heroObject as "Crystal Glass"
    const garmentIdea =
      "50-Layer High-Density Rainbow Tiruppur Knitted T-Shirt Fabric Lay Stack -> Rainbow 20-Layer Mille-Crepe Torte.\nCulinary transformation processed with Glass Benchtop Dye-Extractor Centrifuge.";
    const garmentEntities = detectPhysicalEntities("Episode 11: Rainbow Knitted T-Shirt Lays", garmentIdea);
    expect(garmentEntities.inedibleHeroObject).toBe(
      "50-Layer High-Density Rainbow Tiruppur Knitted T-Shirt Fabric Lay Stack",
    );

    // "cooking abundance" never gets split into "Bundance"
    const abundanceEntities = detectPhysicalEntities(
      "Episode 11: 50-Layer Rainbow Knitted T-Shirt Bale",
      "50-Layer High-Density Rainbow Tiruppur Knitted T-Shirt Bale — extreme mass-cooking abundance on obsidian bench",
    );
    expect(abundanceEntities.inedibleHeroObject?.toLowerCase()).not.toContain("bundance");

    // "X transformed into Y" never leaves trailing "Transformed" on heroObject
    const pocketWatchIdea =
      "An ornate Victorian brass pocket watch with delicate internal cogs, glass face, and winding crown transformed into a golden saffron caramelized honeycomb tart with spun-sugar clock springs.";
    const watchEntities = detectPhysicalEntities("Episode 12: Pocket Watch Tart", pocketWatchIdea);
    expect(watchEntities.inedibleHeroObject).toBe("Mechanical Watch");

    // Pocket Watch Clock Tart uses custom pastry/candy cookware without Indian masala leakage
    const tartPipeline = generateInediblePipelineScenes({
      heroObject: "Ornate Victorian Brass Pocket Watch",
      sourceIdea: pocketWatchIdea,
      studioEnvironment: "Luxury Obsidian Engineering Studio",
      targetRuntime: 60,
      dishName: "Golden Saffron Caramelized Honeycomb Tart & Spun-Sugar Clock Springs",
      sceneCount: 8,
      equipmentKit: {
        prepTools: "Jeweler precision tools, stone mortar & cold marble tray",
        searingVessel: "Cast-iron griddle for caramel ribbon forming.",
        mainCookingVessel: "Heavy-duty polished copper candy saucepan.",
        utensils: "Miniature brass tongs and delicate wire whisk.",
        servingPlatter: "Oversized antique silver pocket watch case back resting on a dark velvet display slate.",
      },
      comparisonTable: [
        {
          inedibleCounterpart: "Polished brass pocket watch casing",
          realElement: "Shimmering golden honeycomb crust",
          cookingMethod: "Thermal melting & caramelizing in copper candy saucepan",
          cookingVessel: "Heavy-duty polished copper candy saucepan.",
        },
        {
          inedibleCounterpart: "Mainspring tension coils & hairspring wires",
          realElement: "Crisp brittle caramel ribbon coils",
          cookingMethod: "Precision heating and uncoiling on iron plate",
          cookingVessel: "Cast-iron griddle for caramel ribbon forming.",
        },
        {
          inedibleCounterpart: "Delicate internal brass cogs",
          realElement: "Crystallized spun-sugar filigree",
          cookingMethod: "High-heat sugar spinning over brass gear forms",
          cookingVessel: "Rotary caramel sugar spinner",
        },
        {
          inedibleCounterpart: "Glass watch crystal face",
          realElement: "Velvet amber saffron custard filling",
          cookingMethod: "Silky emulsion whisking over bain-marie",
          cookingVessel: "Double-walled copper bain-marie & whisk",
        },
      ],
    });
    expect(tartPipeline.scenes).toHaveLength(8);
    const tartAllText = tartPipeline.scenes.map((s) => `${s.heading} ${s.action}`).join(" ");
    expect(tartAllText).not.toMatch(/indian kitchen mixie|masala gravy|brass dum handi|box grater/i);
    expect(tartAllText).not.toContain("forming..");

    // Middle scenes S2-S6 get distinct shot sizes and camera locks so frames don't look identical
    const midShotSizes = tartPipeline.scenes.slice(1, 6).map((s) => s.shotSize);
    expect(new Set(midShotSizes).size).toBe(5);
    const s3SideBundle = compileCinematicPrompt({
      actionDescription: tartPipeline.scenes[2].action,
      shotSize: tartPipeline.scenes[2].shotSize,
      heroObject: "Ornate Victorian Brass Pocket Watch",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "PURE_ASMR_FOLEY",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    const s5RimBundle = compileCinematicPrompt({
      actionDescription: tartPipeline.scenes[4].action,
      shotSize: tartPipeline.scenes[4].shotSize,
      heroObject: "Ornate Victorian Brass Pocket Watch",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "PURE_ASMR_FOLEY",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(s3SideBundle.fluxStillPrompt).toContain("horizontal side-profile");
    expect(s5RimBundle.fluxStillPrompt).toContain("low-angle rim-skimming");

    // Cauldron/Wok Halwa avoids clamping rollers, jaw shatters, duplicate prefixes, and "layers/bowls"
    const halwaPipeline = generateInediblePipelineScenes({
      heroObject: "Giant Vintage Indian Brass Oil Lamp",
      sourceIdea: "Transforming a giant vintage Indian brass oil lamp into golden saffron-brass halwa.",
      studioEnvironment: "Luxury Obsidian Engineering Studio",
      targetRuntime: 60,
      dishName: "Saffron-Infused Honey-Brass Halwa",
      sceneCount: 8,
      equipmentKit: {
        prepTools: "Hydraulic press, Stone Mortar & Pestle",
        searingVessel: "Commercial Cast-Iron Wok",
        mainCookingVessel: "50-Gallon Custom-Welded Brass Cauldron",
        utensils: "Industrial stainless steel paddle, heavy brass tongs",
        servingPlatter: "Giant 3-Tier Carved Granite Banquet Pedestal",
      },
      comparisonTable: [
        {
          inedibleCounterpart: "Shredded Red Cotton Wicks",
          realElement: "Saffron Threads",
          cookingMethod: "High-Heat Infusion",
          cookingVessel: "50-Gallon Brass Cauldron",
        },
        {
          inedibleCounterpart: "Industrial Liquid Silicone Blend",
          realElement: "Clarified Butter (Ghee)",
          cookingMethod: "High-Temp Emulsification",
          cookingVessel: "Commercial Cast-Iron Wok",
        },
        {
          inedibleCounterpart: "Fine Crushed Brass Filings",
          realElement: "Roasted Semolina (Rava)",
          cookingMethod: "Rapid Sear & Dry-Roasting",
          cookingVessel: "50-Gallon Brass Cauldron",
        },
        {
          inedibleCounterpart: "Ground Brass Nuts & Bolts",
          realElement: "Cardamom & Nutmeg Spices",
          cookingMethod: "Heavy Pulverization",
          cookingVessel: "Stone Mortar & Pestle",
        },
      ],
    });
    const halwaText = halwaPipeline.scenes.map((s) => `${s.heading} ${s.action}`).join(" ");
    expect(halwaText).not.toMatch(/Industrial Industrial|COLOSSAL COLOSSAL|layers\/bowls/i);
    expect(halwaText).not.toMatch(/clamps onto|hydraulic steel jaws|rotary brass drum/i);
    expect(halwaText.toLowerCase()).toContain("halwa banquet blocks");

    // "Granite Banquet Pedestal" never triggers quartz silica Idiyappam noodles, and non-chocolate tart stove video never says chocolate ganache
    const halwaS8Prompt = compileCinematicPrompt({
      actionDescription: halwaPipeline.scenes[7].action,
      shotSize: halwaPipeline.scenes[7].shotSize,
      heroObject: "Giant Vintage Indian Brass Oil Lamp",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "PURE_ASMR_FOLEY",
      sourceIdea: "Giant Vintage Indian Brass Oil Lamp -> Saffron-Infused Honey-Brass Halwa",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(halwaS8Prompt.fluxStillPrompt.toLowerCase()).not.toContain("quartz");
    expect(halwaS8Prompt.fluxStillPrompt.toLowerCase()).not.toContain("idiyappam");

    const nonChocTartStoveMotion = compileCinematicPrompt({
      actionDescription: "Whisking golden saffron honeycomb syrup bubbling inside heavy-duty copper candy saucepan.",
      shotSize: "Low-Angle Rim-Level Macro",
      heroObject: "Ornate Victorian Brass Pocket Watch",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogue: "PURE_ASMR_FOLEY",
      sourceIdea: "Pocket Watch -> Golden Saffron Caramelized Honeycomb Tart",
      storyLanguage: "English",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(nonChocTartStoveMotion.videoMotionPrompt.toLowerCase()).not.toContain("chocolate tempering");
    expect(nonChocTartStoveMotion.videoMotionPrompt.toLowerCase()).not.toContain("copper kettle ganache");

    // 8-scene minimum rule applies to theinediblekitchen ASMR ONLY — non-ASMR cinema channels remain untouched
    const asmrChProfile = getWorkflowModule("inedible-kitchen");
    expect(asmrChProfile?.defaultProfile.durationPolicy.defaultEpisodeSeconds).toBeGreaterThanOrEqual(60);
    expect(
      asmrChProfile
        ?.getPromptDirectives(asmrChProfile.defaultProfile)
        .shotPlanningDirectives.join(" ")
        .toLowerCase(),
    ).toContain("minimum 8");
    const cinemaProfile = getWorkflowModule("general-cinema");
    expect(cinemaProfile?.defaultProfile.durationPolicy.defaultEpisodeSeconds).toBe(60);
    expect(
      cinemaProfile
        ?.getPromptDirectives(cinemaProfile.defaultProfile)
        .shotPlanningDirectives.join(" ")
        .toLowerCase(),
    ).not.toContain("theinediblekitchen");

    // Viral ASMR rules: S1 opens on intact recognizable hero before cut, S6 uses clear-glass layering, S2-S7 stay hands-only POV, binaural sound includes quiet-to-peak contrast
    expect(tartPipeline.scenes[0].action).toContain("intact");
    expect(tartPipeline.scenes[3].shotSize).toBe("Tight Macro Hands 45-Degree");
    expect(tartPipeline.scenes[5].action).toContain("crystal-clear borosilicate glass");
    expect(s5RimBundle.videoMotionPrompt).toContain("0.2s quiet micro-pauses");
    expect(s5RimBundle.videoMotionPrompt).toContain("1.0s-1.5s rhythmic ASMR jump-cut");

    // Stage-Gate + Frame-Chaining rules (ADR-065): mid-prep scenes never reset to OBJECT_SOURCING whole drops or leak finished plated dishes
    const midPrepBundle = compileCinematicPrompt({
      actionDescription: tartPipeline.scenes[4].action,
      shotSize: tartPipeline.scenes[4].shotSize,
      cameraMovement: tartPipeline.scenes[4].cameraMovement,
      heroObject: "Antique Brass Pocket Watches",
      assetBibleBlock: "HERO OBJECT LOCK: used for Spun-Sugar Clock Tart | Serving platter: white porcelain pedestal.",
      visualStyle: "CULINARY_MACRO_ASMR",
      targetDurationSeconds: 8,
      sceneNumber: 5,
      isFrameChained: true,
    });
    expect(midPrepBundle.fluxStillPrompt).toContain("Stage-Gate Lock");
    expect(midPrepBundle.fluxStillPrompt).not.toContain("Serving platter:");
    expect(midPrepBundle.fluxStillPrompt).not.toContain("used for Spun-Sugar Clock Tart");
    expect(midPrepBundle.videoMotionPrompt).toContain("End-Frame Bridge");
    expect(midPrepBundle.videoMotionPrompt).toContain("Captured Final Frame Continuity");
    expect(midPrepBundle.videoMotionPrompt).not.toContain("starts and remains 100% whole");
  });
});
