import { inflateRawSync } from "node:zlib";
import { prisma } from "@/lib/db/client";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";
import { compileCinematicPrompt } from "./prompt-compiler";

export interface ExtractedZipEntry {
  name: string;
  content: string;
}

export interface ParsedClipPromptEntry {
  beatCode: string;
  title?: string;
  visualMotion: string;
  spokenDialogue?: string;
  audioFoley?: string;
  continuityRules?: string;
  speakerName?: string;
}

/**
 * Pure Node ZIP reader supporting Stored (method 0) and Deflated (method 8) entries.
 * Works both for standard `.zip` clip prompt bundles and `.docx` archives (`word/document.xml`).
 */
export function extractFilesFromZipBuffer(buffer: Buffer): Array<{ name: string; data: Buffer }> {
  const results: Array<{ name: string; data: Buffer }> = [];

  // Prefer End of Central Directory (0x06054b50) for accurate sizes/offsets even when data descriptors are used
  let eocdOffset = -1;
  for (let i = Math.max(0, buffer.length - 65_557); i <= buffer.length - 22; i++) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
    }
  }

  if (eocdOffset >= 0) {
    const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
    const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
    let offset = centralDirOffset;

    for (let idx = 0; idx < totalEntries && offset + 46 <= buffer.length; idx++) {
      if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

      const method = buffer.readUInt16LE(offset + 10);
      const compressedSize = buffer.readUInt32LE(offset + 20);
      const nameLen = buffer.readUInt16LE(offset + 28);
      const extraLen = buffer.readUInt16LE(offset + 30);
      const commentLen = buffer.readUInt16LE(offset + 32);
      const localHeaderOffset = buffer.readUInt32LE(offset + 42);
      const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLen);
      offset += 46 + nameLen + extraLen + commentLen;

      if (!name || name.endsWith("/")) continue;
      if (localHeaderOffset + 30 > buffer.length) continue;
      if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) continue;

      const rawSlice = buffer.subarray(dataStart, dataEnd);
      try {
        const data = method === 0 ? Buffer.from(rawSlice) : method === 8 ? inflateRawSync(rawSlice) : null;
        if (data) {
          results.push({ name, data });
        }
      } catch {
        // Skip unreadable entry rather than failing the whole bundle
      }
    }

    if (results.length > 0) return results;
  }

  // Fallback linear scan of Local File Headers (0x04034b50)
  let pos = 0;
  while (pos + 30 <= buffer.length) {
    if (buffer.readUInt32LE(pos) !== 0x04034b50) {
      pos++;
      continue;
    }
    const method = buffer.readUInt16LE(pos + 8);
    const compressedSize = buffer.readUInt32LE(pos + 18);
    const nameLen = buffer.readUInt16LE(pos + 26);
    const extraLen = buffer.readUInt16LE(pos + 28);
    const name = buffer.toString("utf8", pos + 30, pos + 30 + nameLen);
    const dataStart = pos + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;
    if (compressedSize > 0 && dataEnd <= buffer.length && !name.endsWith("/")) {
      const rawSlice = buffer.subarray(dataStart, dataEnd);
      try {
        const data = method === 0 ? Buffer.from(rawSlice) : method === 8 ? inflateRawSync(rawSlice) : null;
        if (data) results.push({ name, data });
      } catch {}
    }
    pos = Math.max(pos + 30, dataEnd);
  }

  return results;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

/**
 * Extracts readable paragraph-structured UTF-8 text from a Word `.docx` buffer.
 */
export function extractTextFromDocxBuffer(buffer: Buffer): string {
  const entries = extractFilesFromZipBuffer(buffer);
  const docEntry = entries.find((e) => /(?:^|\/)word\/document\.xml$/i.test(e.name));
  if (!docEntry) {
    throw new Error("Could not find word/document.xml inside uploaded .docx file.");
  }

  const xml = docEntry.data.toString("utf8");
  const paragraphs = xml.split(/<\/w:p>/i);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const withBreaks = para
      .replace(/<w:tab[^>]*\/>/gi, "\t")
      .replace(/<w:br[^>]*\/>/gi, "\n")
      .replace(/<\/w:tc>/gi, " | ");
    const textMatches = Array.from(withBreaks.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi))
      .map((m) => decodeXmlEntities(m[1]))
      .join("");
    const cleaned = textMatches.replace(/\r/g, "").trim();
    if (cleaned) {
      lines.push(cleaned);
    }
  }

  return lines.join("\n");
}

/**
 * Extracts text files from an uploaded `.zip`, `.docx`, `.txt`, or `.md` attachment buffer.
 */
export function extractTextDocumentFromUpload(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): { extractedText: string; zipEntries: ExtractedZipEntry[] } {
  const lowerName = params.filename.toLowerCase();
  const lowerMime = params.mimeType.toLowerCase();

  if (
    lowerName.endsWith(".docx") ||
    lowerMime.includes("wordprocessingml.document")
  ) {
    const docText = extractTextFromDocxBuffer(params.buffer);
    return {
      extractedText: docText,
      zipEntries: [{ name: params.filename, content: docText }],
    };
  }

  if (lowerName.endsWith(".zip") || lowerMime.includes("zip")) {
    const rawEntries = extractFilesFromZipBuffer(params.buffer);
    const textEntries: ExtractedZipEntry[] = [];
    for (const entry of rawEntries) {
      const n = entry.name.toLowerCase();
      if (n.endsWith(".txt") || n.endsWith(".md") || n.endsWith(".csv") || n.endsWith(".json")) {
        textEntries.push({
          name: entry.name,
          content: entry.data.toString("utf8").replace(/^\uFEFF/, ""),
        });
      } else if (n.endsWith(".docx")) {
        try {
          textEntries.push({
            name: entry.name,
            content: extractTextFromDocxBuffer(entry.data),
          });
        } catch {}
      }
    }
    textEntries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const combined = textEntries
      .map((e) => `=== FILE: ${e.name} ===\n${e.content.trim()}`)
      .join("\n\n");
    return {
      extractedText: combined,
      zipEntries: textEntries,
    };
  }

  // Plain text / Markdown / JSON
  const plain = params.buffer.toString("utf8").replace(/^\uFEFF/, "");
  return {
    extractedText: plain,
    zipEntries: [{ name: params.filename, content: plain }],
  };
}

/**
 * Splits spoken quote/speaker instruction from ambient Foley sentences in `Audio:` blocks.
 */
function parseAudioBlock(audioBody: string): {
  spokenDialogue?: string;
  audioFoley?: string;
  speakerHint?: string;
} {
  const clean = audioBody.replace(/\s+/g, " ").trim();
  if (!clean) return {};

  if (/^No speech\b|^No dialogue\b/i.test(clean)) {
    const afterPeriod = clean.replace(/^No speech(?:,\s*no vocalizations)?\.?\s*/i, "").trim();
    return {
      spokenDialogue: "",
      audioFoley: afterPeriod || clean,
    };
  }

  // Normalize curly quotes to straight quotes for clean parsing while keeping exact Tamil text
  const normalizedQuotes = clean.replace(/[“”]/g, '"');
  const quoteMatch = normalizedQuotes.match(/^([^"]+?:\s*"[^"]+")(?:\s*(.*))?$/);
  if (quoteMatch) {
    const spokenDialogue = quoteMatch[1].trim();
    const rest = (quoteMatch[2] || "").replace(/^\s*\.\s*/, "").trim();
    const cleanedFoley = rest
      .replace(/\bSpeak only the quoted Tamil words verbatim[^.]*\./gi, "")
      .replace(/\bNo translation, ad-lib or second voice\./gi, "")
      .trim();
    const speakerHint = spokenDialogue.split(":")[0]?.trim();
    return {
      spokenDialogue,
      audioFoley: cleanedFoley || undefined,
      speakerHint,
    };
  }

  return {
    spokenDialogue: normalizedQuotes,
  };
}

function parseSingleClipText(text: string, hintName?: string): ParsedClipPromptEntry | null {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;

  // Detect beat code such as 2.8, 3.1, 6.3 from file name or header line
  let beatCode = "";
  let title: string | undefined;

  if (hintName) {
    const fileMatch = hintName.match(/(?:Clip[_\s-]*)?(\d{1,2}\.\d{1,2})(?:[_\s-]+([^\n.]+))?/i);
    if (fileMatch) {
      beatCode = fileMatch[1];
      title = fileMatch[2]
        ?.replace(/\.(txt|md)$/i, "")
        .replace(/_/g, " ")
        .trim();
    }
  }

  const headerMatch = normalized.match(
    /(?:^|\n)\s*(?:###\s*)?(?:Clip\s*)?(\d{1,2}\.\d{1,2})\s*(?:[-|–:]\s*([^\n]+))?/i,
  );
  if (!beatCode && headerMatch) {
    beatCode = headerMatch[1];
    title = headerMatch[2]?.trim();
  }

  if (!beatCode) return null;

  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^===\s*FILE:/i.test(l) && !/^(?:###\s*)?(?:Clip\s*)?\d{1,2}\.\d{1,2}\b/i.test(l));

  const body = lines.join("\n");
  const audioMatch = body.match(/(?:^|\n)Audio\s*:\s*([^\n]+(?:\n(?!Continuity\s*:)[^\n]+)*)/i);
  const continuityMatch = body.match(/(?:^|\n)Continuity\s*:\s*([^\n]+(?:\n(?!Audio\s*:)[^\n]+)*)/i);

  let visualMotion = body;
  if (audioMatch?.[0]) visualMotion = visualMotion.replace(audioMatch[0], "");
  if (continuityMatch?.[0]) visualMotion = visualMotion.replace(continuityMatch[0], "");
  visualMotion = visualMotion
    .replace(/^Use the uploaded image as frame 1 of one continuous (?:portrait 9:16|landscape 16:9|square 1:1) video\.\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

  const parsedAudio = audioMatch ? parseAudioBlock(audioMatch[1]) : {};

  return {
    beatCode,
    ...(title ? { title } : {}),
    visualMotion,
    ...(parsedAudio.spokenDialogue !== undefined ? { spokenDialogue: parsedAudio.spokenDialogue } : {}),
    ...(parsedAudio.audioFoley ? { audioFoley: parsedAudio.audioFoley } : {}),
    ...(continuityMatch?.[1] ? { continuityRules: continuityMatch[1].replace(/\s+/g, " ").trim() } : {}),
    ...(parsedAudio.speakerHint ? { speakerName: parsedAudio.speakerHint } : {}),
  };
}

/**
 * Extracts structured per-clip prompt entries (`Clip 2.8 .. 6.3`) from uploaded ZIP entries
 * or pasted multi-clip prompt text.
 */
export function parseClipPromptPack(params: {
  rawText?: string;
  zipEntries?: ExtractedZipEntry[];
}): ParsedClipPromptEntry[] {
  const results: ParsedClipPromptEntry[] = [];
  const seenBeats = new Set<string>();

  if (params.zipEntries && params.zipEntries.length > 0) {
    for (const entry of params.zipEntries) {
      if (/read_me/i.test(entry.name)) continue;
      const parsed = parseSingleClipText(entry.content, entry.name);
      if (parsed && !seenBeats.has(parsed.beatCode)) {
        seenBeats.add(parsed.beatCode);
        results.push(parsed);
      }
    }
  }

  if (params.rawText && results.length === 0) {
    const sections = params.rawText
      .split(/(?=(?:^|\n)\s*(?:===\s*FILE:\s*|(?:###\s*)?(?:Clip\s+|🎬\s*)?\d{1,2}\.\d{1,2}(?:\s*[-|–:]|\s+_)))/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sec of sections) {
      const fileLine = sec.match(/^===\s*FILE:\s*([^\n=]+)===/i);
      const hint = fileLine?.[1]?.trim();
      const body = fileLine ? sec.slice(fileLine[0].length).trim() : sec;
      const parsed = parseSingleClipText(body, hint);
      if (parsed && !seenBeats.has(parsed.beatCode)) {
        seenBeats.add(parsed.beatCode);
        results.push(parsed);
      }
    }
  }

  return results;
}

/**
 * Detects whether text or uploaded entries contain a multi-clip Google Flow prompt pack
 * (as opposed to a Master Storyboard document).
 */
export function hasClipPromptPackStructure(rawText: string, zipEntries?: ExtractedZipEntry[]): boolean {
  if (zipEntries && zipEntries.length > 0) {
    const matched = zipEntries.filter(
      (e) => !/read_me/i.test(e.name) && /\d{1,2}\.\d{1,2}/.test(e.name) && /\bAudio\s*:/i.test(e.content),
    );
    if (matched.length >= 2) return true;
  }

  const clipHeaders = rawText.match(/(?:^|\n)\s*(?:###\s*)?(?:Clip\s*)?\d{1,2}\.\d{1,2}\b/gi) || [];
  const audioBlocks = rawText.match(/(?:^|\n)\s*Audio\s*:/gi) || [];
  return clipHeaders.length >= 2 && audioBlocks.length >= 2;
}

/**
 * Finds the best matching CHARACTER / PROP asset using the earliest mention in the speaking clause
 * (e.g. `"Selvam, on camera, addressing Mani"` resolves to `Selvam`, not `Mani`).
 */
export function findPrimarySpeakingCharacter<
  T extends { id: string; name: string; assetType: string; description: string; attributes?: string | null },
>(assets: T[], dialogueText: string, visualText: string): T | undefined {
  const charAssets = assets.filter((a) => a.assetType === "CHARACTER");
  if (charAssets.length === 0) return undefined;

  const dialogueTrimmed = (dialogueText || "").trim();
  const speakerClause = dialogueTrimmed.split(/[:“"]/)[0] || "";

  const rankedMatches = charAssets
    .map((c) => {
      const escaped = c.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\b${escaped}\\b`, "i");
      const m = re.exec(speakerClause);
      return { char: c, idx: m ? m.index : 99999 };
    })
    .filter((item) => item.idx < 99999)
    .sort((a, b) => a.idx - b.idx);

  if (rankedMatches.length > 0) {
    return rankedMatches[0].char;
  }

  const lowerAll = `${dialogueText} ${visualText}`.toLowerCase();
  if (/\b(?:female officer|female control-?room officer|control-?room officer|woman officer)\b/i.test(lowerAll)) {
    const f = charAssets.find((c) => /female officer/i.test(c.name));
    if (f) return f;
  }
  if (/\bpurchas|presenter\b/i.test(lowerAll) || /\bpresent(er)?\b/i.test(lowerAll)) {
    const p = charAssets.find((c) => /presenter/i.test(c.name));
    if (p) return p;
  }
  if (/\bbystander\b/i.test(lowerAll)) {
    const b = charAssets.find((c) => /bystander/i.test(c.name));
    if (b) return b;
  }
  if (/\bwoman\b/i.test(lowerAll)) {
    const w = charAssets.find((c) => /\bwoman\b/i.test(c.name));
    if (w) return w;
  }
  if (/\bcommander\b|\bnearer officer\b|\bofficer\b/i.test(lowerAll)) {
    const c = charAssets.find((a) => /commander|officer/i.test(a.name));
    if (c) return c;
  }
  if (/\bboth men\b|\btwo men\b/i.test(lowerAll)) {
    const m = charAssets.find((c) => /^mani$/i.test(c.name));
    if (m) return m;
  }

  return charAssets.find((c) => lowerAll.includes(c.name.toLowerCase()));
}

/**
 * Merges a parsed clip prompt pack (`Clip 2.8 .. 6.3`) into an existing project's Storyboard shots,
 * preserving beats that aren't in the pack (e.g. `1.1 .. 2.7`) and recompiling all prompts with
 * channel rules and speaking-character wardrobe locks.
 */
export async function mergeClipPromptPackIntoProject(params: {
  projectId: string;
  entries: ParsedClipPromptEntry[];
}): Promise<{ updatedCount: number; createdCount: number; matchedBeats: string[] }> {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: {
      series: true,
      productionAssets: true,
      scenes: {
        orderBy: { sceneNumber: "asc" },
        include: { shots: { orderBy: { shotNumber: "asc" } } },
      },
    },
  });
  if (!project) {
    throw new Error(`Project not found: ${params.projectId}`);
  }

  const resolvedWf = resolveProjectCreativeProfile(project, project.series);
  const channelRules = formatChannelPromptRules(resolvedWf.profile, project.series?.title);

  let updatedCount = 0;
  let createdCount = 0;
  const matchedBeats: string[] = [];

  for (const entry of params.entries) {
    const [sceneNumStr, shotNumStr] = entry.beatCode.split(".");
    const sceneNum = parseInt(sceneNumStr, 10) || 1;
    const shotNum = parseInt(shotNumStr, 10) || 1;

    let targetScene = project.scenes.find((s) => s.sceneNumber === sceneNum);
    if (!targetScene) {
      targetScene = await prisma.scene.create({
        data: {
          projectId: project.id,
          sceneNumber: sceneNum,
          heading: `EXT. SCENE ${sceneNum} - ${project.storyLanguage === "Tamil" ? "TAMIL NADU" : "LOCATION"}`,
          location: project.studioEnvironment || `Scene ${sceneNum}`,
          timeOfDay: "NIGHT",
          actionSummary: `[${entry.beatCode}${entry.title ? ` ${entry.title}` : ""}] ${entry.visualMotion}`,
          estimatedDurationSeconds: 8,
          approvalStatus: "APPROVED",
        },
        include: { shots: { orderBy: { shotNumber: "asc" } } },
      }) as typeof project.scenes[number];
      project.scenes.push(targetScene);
    }

    const prefixRe = new RegExp(`^\\s*${entry.beatCode.replace(".", "\\.")}(?:\\s|\\(|$)`);
    let targetShot =
      targetScene.shots.find((sh) => prefixRe.test(sh.actionDescription)) ||
      targetScene.shots.find((sh) => sh.shotNumber === shotNum);

    const nextAction = `${entry.beatCode}${entry.title ? ` (${entry.title})` : ""}: ${entry.visualMotion}${
      entry.continuityRules ? ` [Continuity: ${entry.continuityRules}]` : ""
    }`;

    const dialogueText =
      entry.spokenDialogue !== undefined ? entry.spokenDialogue : "";

    const matchedChar = findPrimarySpeakingCharacter(
      project.productionAssets,
      dialogueText,
      nextAction,
    );
    let wardrobeLock = "";
    if (matchedChar?.attributes) {
      try {
        const attr = JSON.parse(matchedChar.attributes);
        wardrobeLock = attr.wardrobeLock || attr.wardrobe || "";
      } catch {}
    }

    const compiled = compileCinematicPrompt({
      actionDescription: nextAction,
      shotSize: targetShot?.shotSize || "Medium Shot",
      cameraMovement:
        /lock the camera/i.test(nextAction)
          ? "Static locked camera frame preserving exact still composition"
          : targetShot?.cameraMovement || "Steady photorealistic cinematic framing",
      lighting:
        targetShot?.lighting ||
        (targetScene.timeOfDay === "NIGHT"
          ? "Photorealistic Tamil Nadu night cinema lighting — warm amber streetlamps, police red/blue lightbar accent, crisp white spotlight beam"
          : "Natural Tamil Nadu cinematic daylight"),
      dialogue: dialogueText || undefined,
      audioPrompt:
        entry.audioFoley ||
        "Native Tamil speech, subtle electric drone fan hum (no helicopter chopping), realistic ambient night sound, no background music.",
      characterName: matchedChar?.name,
      characterDescription: matchedChar?.description,
      wardrobeLock: wardrobeLock || undefined,
      locationDescription: targetScene.location || project.studioEnvironment || undefined,
      aspectRatio: project.aspectRatio,
      visualStyle: project.visualStyle,
      sourceIdea: project.sourceIdea,
      genre: project.genre || "Civic & Public Grievance Cinema",
      tone: project.tone || "Authoritative & Photorealistic",
      storyLanguage: project.storyLanguage || "Tamil",
      targetDurationSeconds: targetShot?.targetDurationSeconds || 8,
      channelName: project.series?.title,
      channelRules,
    });

    if (targetShot) {
      await prisma.shot.update({
        where: { id: targetShot.id },
        data: {
          actionDescription: nextAction,
          cameraMovement:
            /lock the camera/i.test(nextAction)
              ? "Static locked camera frame preserving exact still composition"
              : targetShot.cameraMovement,
          imagePrompt: compiled.fluxStillPrompt,
          videoPrompt: compiled.googleFlowPrompt,
          negativeConstraints: JSON.stringify({
            dialogue: dialogueText,
            audioPrompt:
              entry.audioFoley ||
              "Native Tamil speech, subtle electric drone fan hum, no background music.",
            universalNegativePrompt: compiled.universalNegativePrompt,
          }),
        },
      });
      if (matchedChar) {
        await prisma.shotAssetReference.deleteMany({ where: { shotId: targetShot.id } });
        await prisma.shotAssetReference.create({
          data: { shotId: targetShot.id, assetId: matchedChar.id, role: "FEATURED" },
        });
      }
      updatedCount++;
    } else {
      const created = await prisma.shot.create({
        data: {
          sceneId: targetScene.id,
          projectId: project.id,
          shotNumber: Math.max(shotNum, targetScene.shots.length + 1),
          actionDescription: nextAction,
          shotSize: "Medium Shot",
          cameraAngle: "Eye-Level",
          cameraMovement: /lock the camera/i.test(nextAction)
            ? "Static locked camera frame preserving exact still composition"
            : "Steady photorealistic cinematic framing",
          lighting:
            targetScene.timeOfDay === "NIGHT"
              ? "Photorealistic Tamil Nadu night cinema lighting"
              : "Natural Tamil Nadu cinematic daylight",
          mood: targetScene.timeOfDay === "NIGHT" ? "Suspenseful & Authoritative" : "Hopeful & Civic",
          imagePrompt: compiled.fluxStillPrompt,
          videoPrompt: compiled.googleFlowPrompt,
          negativeConstraints: JSON.stringify({
            dialogue: dialogueText,
            audioPrompt:
              entry.audioFoley ||
              "Native Tamil speech, subtle electric drone fan hum, no background music.",
            universalNegativePrompt: compiled.universalNegativePrompt,
          }),
          targetDurationSeconds: 8,
          aspectRatio: project.aspectRatio,
          approvalStatus: "APPROVED",
        },
      });
      if (matchedChar) {
        await prisma.shotAssetReference.create({
          data: { shotId: created.id, assetId: matchedChar.id, role: "FEATURED" },
        });
      }
      createdCount++;
    }

    matchedBeats.push(entry.beatCode);
  }

  return { updatedCount, createdCount, matchedBeats };
}
