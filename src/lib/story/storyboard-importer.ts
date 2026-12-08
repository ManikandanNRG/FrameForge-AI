import { prisma } from "@/lib/db/client";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";
import { compileCinematicPrompt } from "./prompt-compiler";

export interface ParsedStoryboardCharacter {
  name: string;
  assetType: "CHARACTER" | "PROP" | "LOCATION";
  description: string;
  wardrobeLock?: string;
  voiceProfile?: string;
}

export interface ParsedStoryboardBeat {
  beatCode: string;
  title: string;
  visualAction: string;
  dialogueLines: string[];
  directionNote: string;
  speakers: string[];
  shotSize: string;
  cameraMovement: string;
  durationSeconds: number;
}

export interface ParsedStoryboardChapter {
  chapterNumber: number;
  title: string;
  heading: string;
  location: string;
  timeOfDay: "DAY" | "NIGHT";
  beats: ParsedStoryboardBeat[];
}

export interface ParsedMasterStoryboard {
  title: string;
  subtitle?: string;
  overview?: string;
  continuityNotes: string[];
  voiceNote?: string;
  formatNote?: string;
  aspectRatio?: "PORTRAIT_9_16" | "LANDSCAPE_16_9" | "SQUARE_1_1";
  storyLanguage?: string;
  disclaimer?: string;
  assets: ParsedStoryboardCharacter[];
  chapters: ParsedStoryboardChapter[];
}

const CHAPTER_HEADING_RE = /^(\d{1,2})\s*\/\s*(.+)$/;
const BEAT_HEADING_RE = /^(\d{1,2}\.\d{1,2})\s*\|\s*(.+)$/;
const DIALOGUE_ARROW_RE =
  /^([^\n:→]{2,48}?)\s*(?:\([^)]+\))?\s*(?:→|->)\s*([^\n:]{1,40}?)\s*:\s*(.+)$/;
const SIMPLE_SPEAKER_RE =
  /^(Commander|Officers?|Drone|Female officer|Officer|Mani|Selvam|Woman|Presenter|Narrator|Bystander|கருடன்(?:[–-]\d+)?(?:\s*\([^)]+\))?)\s*:\s*(.+)$/i;

/**
 * Returns true when raw user text looks like a structured multi-scene / multi-beat
 * Master Storyboard or screenplay document pasted directly into AI Director.
 */
export function hasMasterStoryboardStructure(rawText: string): boolean {
  const text = (rawText || "").trim();
  if (text.length < 250) return false;
  const beatMatches = text.match(/^\s*\d{1,2}\.\d{1,2}\s*\|\s*.+/gm) || [];
  const chapterMatches = text.match(/^\s*\d{1,2}\s*\/\s*.+/gm) || [];
  const visualMarkers = text.match(/\bVISUAL\s*\/\s*ACTION\s*:/gi) || [];
  return (
    (beatMatches.length >= 3 && visualMarkers.length >= 2) ||
    (chapterMatches.length >= 2 && beatMatches.length >= 2) ||
    (beatMatches.length >= 4)
  );
}

function cleanNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^Concept film\s*[•·]\s*Review draft$/i.test(t)) return true;
  if (/^TVKadviser\s*\/\s*GARUDAN FORCE\s*\/\s*MASTER STORYBOARD$/i.test(t)) return true;
  if (/^MASTER SCREENPLAY\s*&\s*TEXT STORYBOARD/i.test(t)) return true;
  return false;
}

function inferShotSize(visual: string, title: string): string {
  const combined = `${title} ${visual}`.toLowerCase();
  if (/\b(pov|drone pov|elevated drone pov)\b/i.test(combined)) return "Drone POV Shot";
  if (/\b(tablet|plate|reads plate|monitor|display|badge|logo|close|card|first-aid)\b/i.test(combined)) {
    return "Close-Up Shot";
  }
  if (/\b(parade|courtyard|montage|sky|street|approach|takeoff|docking)\b/i.test(combined)) {
    return "Wide Establishing Shot";
  }
  return "Medium Shot";
}

function inferCameraMovement(visual: string, title: string): string {
  const combined = `${title} ${visual}`.toLowerCase();
  if (/\b(glides|follows|chase|pursuit|patrol|approach)\b/i.test(combined)) {
    return "Smooth aerial tracking glide";
  }
  if (/\b(takeoff|lift off)\b/i.test(combined)) {
    return "Slow vertical tilt up following ascent";
  }
  if (/\b(looks up|look up|jokes|waves|turns)\b/i.test(combined)) {
    return "Locked natural cinematic eye-level frame";
  }
  return "Steady photorealistic cinematic framing";
}

function normalizeSpeakerName(rawSpeaker: string): string {
  const cleaned = rawSpeaker.replace(/\s*\([^)]+\)\s*/g, "").trim();
  if (/^கருடன்/i.test(cleaned) || /^drone/i.test(cleaned)) {
    return "GARUDAN";
  }
  if (/^female\s+officer/i.test(cleaned)) return "Female Officer";
  if (/^officers?$/i.test(cleaned)) return "Commander";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Deterministically parses a structured Master Storyboard document (preserving chapters,
 * numbered beats, VISUAL / ACTION, multi-language dialogue, DIRECTION notes, and
 * Continuity Bible characters) with zero culinary/cooking contamination.
 */
export function parseMasterStoryboardText(
  rawText: string,
  fallbackTitle = "Imported Master Storyboard",
): ParsedMasterStoryboard {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");

  let detectedTitle = fallbackTitle;
  let subtitle: string | undefined;
  let overview = "";
  const continuityNotes: string[] = [];
  let voiceNote: string | undefined;
  let formatNote: string | undefined;
  let disclaimer: string | undefined;

  type SectionMode =
    | "PREAMBLE"
    | "OVERVIEW"
    | "CONTINUITY"
    | "STATUS"
    | "BODY"
    | "DISCLAIMER"
    | "REVIEW";

  let mode: SectionMode = "PREAMBLE";
  const chapterMap = new Map<number, ParsedStoryboardChapter>();
  let currentChapter: ParsedStoryboardChapter | null = null;
  let currentBeat: ParsedStoryboardBeat | null = null;

  const ensureChapter = (num: number, rawTitle: string): ParsedStoryboardChapter => {
    const cleanChapTitle = rawTitle
      .replace(/\s*[—–-]\s*(?:Discovery & reveal|Investigation|Pursuit & resolution|Proposed)\s*$/i, "")
      .trim();
    const existing = chapterMap.get(num);
    if (existing) {
      return existing;
    }
    const isNight =
      /\b(night|sleeping|dark|irutt|இருட்டா|பேட்ரோல்|விழித்திருக்கும்)\b/i.test(
        `${rawTitle} ${overview}`,
      );
    const created: ParsedStoryboardChapter = {
      chapterNumber: num,
      title: cleanChapTitle || rawTitle.trim(),
      heading: `${isNight ? "EXT./INT." : "EXT."} ${(cleanChapTitle || rawTitle).toUpperCase()} - ${isNight ? "NIGHT" : "DAY"}`,
      location: cleanChapTitle || `Location ${num}`,
      timeOfDay: isNight ? "NIGHT" : "DAY",
      beats: [],
    };
    chapterMap.set(num, created);
    return created;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (cleanNoiseLine(line)) continue;

    // Preamble / document headers before chapters start
    if (/^Story overview$/i.test(line)) {
      mode = "OVERVIEW";
      continue;
    }
    if (/^Continuity bible$/i.test(line)) {
      mode = "CONTINUITY";
      continue;
    }
    if (/^On-screen disclaimer$/i.test(line)) {
      mode = "DISCLAIMER";
      continue;
    }
    if (/^Production review$/i.test(line)) {
      mode = "REVIEW";
      continue;
    }

    const chapMatch = line.match(CHAPTER_HEADING_RE);
    if (chapMatch && parseInt(chapMatch[1], 10) >= 1) {
      mode = "BODY";
      const chapNum = parseInt(chapMatch[1], 10);
      currentChapter = ensureChapter(chapNum, chapMatch[2]);
      currentBeat = null;
      continue;
    }

    const beatMatch = line.match(BEAT_HEADING_RE);
    if (beatMatch) {
      mode = "BODY";
      const beatCode = beatMatch[1];
      const chapNum = parseInt(beatCode.split(".")[0], 10) || 1;
      if (!currentChapter || currentChapter.chapterNumber !== chapNum) {
        currentChapter = ensureChapter(chapNum, `Scene ${chapNum}`);
      }
      currentBeat = {
        beatCode,
        title: beatMatch[2].trim(),
        visualAction: "",
        dialogueLines: [],
        directionNote: "",
        speakers: [],
        shotSize: "Medium Shot",
        cameraMovement: "Steady photorealistic cinematic framing",
        durationSeconds: 8,
      };
      currentChapter.beats.push(currentBeat);
      continue;
    }

    if (mode === "PREAMBLE") {
      if (line.includes("•") && !subtitle) {
        subtitle = line;
      } else if (
        detectedTitle === fallbackTitle &&
        line.length >= 4 &&
        line.length <= 60 &&
        !/storyboard|screenplay|pasted/i.test(line)
      ) {
        detectedTitle = line;
      }
      continue;
    }

    if (mode === "OVERVIEW") {
      overview = overview ? `${overview} ${line}` : line;
      continue;
    }

    if (mode === "CONTINUITY") {
      if (/^Status\s*:/i.test(line)) {
        mode = "STATUS";
        continue;
      }
      continuityNotes.push(line);
      if (/^Voice\s*:/i.test(line)) voiceNote = line.replace(/^Voice\s*:\s*/i, "");
      if (/^Format\s*:/i.test(line)) formatNote = line.replace(/^Format\s*:\s*/i, "");
      continue;
    }

    if (mode === "STATUS" || mode === "REVIEW") {
      continue;
    }

    if (mode === "DISCLAIMER") {
      disclaimer = disclaimer ? `${disclaimer} ${line}` : line;
      continue;
    }

    if (mode === "BODY" && currentBeat) {
      if (/^VISUAL\s*\/\s*ACTION\s*:/i.test(line)) {
        const content = line.replace(/^VISUAL\s*\/\s*ACTION\s*:\s*/i, "").trim();
        currentBeat.visualAction = currentBeat.visualAction
          ? `${currentBeat.visualAction} ${content}`
          : content;
        currentBeat.shotSize = inferShotSize(currentBeat.visualAction, currentBeat.title);
        currentBeat.cameraMovement = inferCameraMovement(currentBeat.visualAction, currentBeat.title);
        continue;
      }

      if (/^DIRECTION\s*:/i.test(line)) {
        const dir = line.replace(/^DIRECTION\s*:\s*/i, "").trim();
        currentBeat.directionNote = currentBeat.directionNote
          ? `${currentBeat.directionNote} ${dir}`
          : dir;
        continue;
      }

      const arrowMatch = line.match(DIALOGUE_ARROW_RE);
      if (arrowMatch) {
        const speakerRaw = arrowMatch[1].trim();
        const recipient = arrowMatch[2].trim();
        const spoken = arrowMatch[3].trim();
        const canonicalSpeaker = normalizeSpeakerName(speakerRaw);
        if (!currentBeat.speakers.includes(canonicalSpeaker)) {
          currentBeat.speakers.push(canonicalSpeaker);
        }
        currentBeat.dialogueLines.push(`${speakerRaw} (to ${recipient}): "${spoken}"`);
        continue;
      }

      const simpleMatch = line.match(SIMPLE_SPEAKER_RE);
      if (simpleMatch) {
        const speakerRaw = simpleMatch[1].trim();
        const spoken = simpleMatch[2].trim();
        const canonicalSpeaker = normalizeSpeakerName(speakerRaw);
        if (!currentBeat.speakers.includes(canonicalSpeaker)) {
          currentBeat.speakers.push(canonicalSpeaker);
        }
        currentBeat.dialogueLines.push(`${speakerRaw}: "${spoken}"`);
        continue;
      }

      // Append continuation lines if visual action was already opened
      if (currentBeat.visualAction && currentBeat.dialogueLines.length === 0) {
        currentBeat.visualAction = `${currentBeat.visualAction} ${line}`;
      }
    }
  }

  // Build Continuity Bible ProductionAssets from continuity notes + detected speakers
  const expandedContinuityEntries: Array<{ key: string; val: string }> = [];
  for (const note of continuityNotes) {
    // Support single-paragraph multiple character definitions like:
    // "Mani: checked shirt... Selvam: dark charcoal T-shirt... Commander: khaki uniform..."
    const multiSegments = note.split(/(?=(?:^|\s)[A-Z][A-Za-z0-9\s–-]{1,28}:\s)/);
    for (const seg of multiSegments) {
      const trimmedSeg = seg.trim();
      const colonIdx = trimmedSeg.indexOf(":");
      if (colonIdx <= 1) continue;
      const key = trimmedSeg.slice(0, colonIdx).trim();
      const val = trimmedSeg.slice(colonIdx + 1).trim();
      if (key && val) expandedContinuityEntries.push({ key, val });
    }
  }

  const assets: ParsedStoryboardCharacter[] = [];
  const seenNames = new Set<string>();
  for (const { key, val } of expandedContinuityEntries) {
    if (/^(voice|format|status|flight)$/i.test(key)) continue;

    if (/^garudan$/i.test(key)) {
      seenNames.add("GARUDAN");
      assets.push({
        name: "GARUDAN (TNPD-N1)",
        assetType: "PROP",
        description: val,
        voiceProfile: voiceNote,
      });
    } else {
      seenNames.add(key);
      assets.push({
        name: key,
        assetType: "CHARACTER",
        description: val,
        wardrobeLock: val,
      });
    }
  }

  // Ensure main human speakers not listed individually in Continuity Bible get clean assets
  const chapters = Array.from(chapterMap.values()).sort((a, b) => a.chapterNumber - b.chapterNumber);
  for (const ch of chapters) {
    for (const b of ch.beats) {
      for (const sp of b.speakers) {
        if (!seenNames.has(sp) && sp !== "Narrator") {
          seenNames.add(sp);
          assets.push({
            name: sp,
            assetType: sp === "GARUDAN" ? "PROP" : "CHARACTER",
            description:
              sp === "Female Officer"
                ? "Tamil Nadu Police female control-room officer in khaki uniform at monitor console."
                : sp === "Woman"
                  ? "South Indian working woman returning from late shift in modest everyday attire."
                  : sp === "Presenter"
                    ? "Confident Tamil presenter addressing the audience clearly in photorealistic studio framing."
                    : `${sp} in realistic Tamil Nadu photorealistic cinematic appearance.`,
          });
        }
      }
    }
  }

  const fullContinuity = `${formatNote || ""} ${rawText}`;
  const aspectRatio: "PORTRAIT_9_16" | "LANDSCAPE_16_9" | "SQUARE_1_1" | undefined =
    /9\s*:\s*16|vertical/i.test(fullContinuity)
      ? "PORTRAIT_9_16"
      : /16\s*:\s*9|landscape/i.test(fullContinuity)
        ? "LANDSCAPE_16_9"
        : undefined;

  const hasTamil = /[\u0B80-\u0BFF]/.test(rawText);

  return {
    title: detectedTitle,
    subtitle,
    overview: overview || undefined,
    continuityNotes,
    voiceNote,
    formatNote,
    aspectRatio,
    storyLanguage: hasTamil ? "Tamil" : undefined,
    disclaimer,
    assets,
    chapters,
  };
}

/**
 * Replaces a non-Inedible project's Storyboard, Screenplay, and Bible assets
 * using the creator's pasted Master Storyboard document cleanly (zero cooking/ASMR contamination).
 */
export async function importMasterStoryboardToProject(params: {
  projectId: string;
  rawStoryboard: string;
  overrideTitle?: string;
}): Promise<{
  chaptersCount: number;
  shotsCount: number;
  assetsCount: number;
  title: string;
}> {
  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: { productionAssets: true, series: true },
  });
  if (!project) throw new Error(`Project not found: ${params.projectId}`);

  const resolvedChannel = resolveProjectCreativeProfile(project, project.series);
  const channelRules = formatChannelPromptRules(resolvedChannel.profile, project.series?.title);

  const parsed = parseMasterStoryboardText(params.rawStoryboard, project.title);
  const effectiveTitle = params.overrideTitle || project.title || parsed.title;
  const effectiveAspect = parsed.aspectRatio || project.aspectRatio || "PORTRAIT_9_16";
  const effectiveLang = parsed.storyLanguage || project.storyLanguage || "Tamil";

  // Remove any corrupted chef / cooking artifacts or mismatched old assets
  await prisma.shotAssetReference.deleteMany({ where: { shot: { projectId: project.id } } });
  await prisma.shot.deleteMany({ where: { projectId: project.id } });
  await prisma.scene.deleteMany({ where: { projectId: project.id } });
  await prisma.productionAsset.deleteMany({ where: { projectId: project.id } });

  const formatLine = parsed.formatNote || "Photorealistic Tamil Nadu cinematic style, 9:16 vertical.";
  const audioBaseline =
    parsed.voiceNote ||
    "Native Tamil speech, subtle electric drone fan hum (no helicopter chopping), realistic ambient night sound, no background music.";

  await prisma.project.update({
    where: { id: project.id },
    data: {
      title: effectiveTitle,
      sourceIdea: parsed.overview || project.sourceIdea,
      aspectRatio: effectiveAspect,
      storyLanguage: effectiveLang,
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      dialogueMode: "DIALOGUE",
      workflowModule: "general-cinema",
      studioEnvironment: formatLine,
      currentStage: "STORYBOARD",
      status: "ACTIVE",
    },
  });

  // Create Production Bible Assets directly from Continuity Bible
  const createdAssetsByName = new Map<string, string>();
  for (const asset of parsed.assets) {
    const row = await prisma.productionAsset.create({
      data: {
        projectId: project.id,
        assetType: asset.assetType,
        name: asset.name,
        description: asset.description,
        attributes: JSON.stringify({
          wardrobe: asset.wardrobeLock || asset.description,
          wardrobeLock: asset.wardrobeLock || "",
          voiceProfile: asset.voiceProfile || "",
        }),
        continuityRules: JSON.stringify([asset.description]),
        approvalStatus: "APPROVED",
      },
    });
    createdAssetsByName.set(asset.name.toLowerCase(), row.id);
  }

  let totalShots = 0;
  const screenplayScenes: Array<{
    sceneNumber: number;
    heading: string;
    location: string;
    timeOfDay: string;
    action: string;
    dialogue?: string;
    estimatedDurationSeconds: number;
  }> = [];

  for (const ch of parsed.chapters) {
    const combinedSummary = ch.beats
      .map((b) => `[${b.beatCode} ${b.title}] ${b.visualAction}`)
      .join(" ");
    const combinedDialogue = ch.beats
      .flatMap((b) => b.dialogueLines)
      .join(" | ");
    const sceneDuration = Math.max(8, ch.beats.length * 8);

    const dbScene = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: ch.chapterNumber,
        heading: ch.heading,
        location: ch.location,
        timeOfDay: ch.timeOfDay,
        actionSummary: combinedSummary,
        estimatedDurationSeconds: sceneDuration,
        approvalStatus: "APPROVED",
      },
    });

    screenplayScenes.push({
      sceneNumber: ch.chapterNumber,
      heading: ch.heading,
      location: ch.location,
      timeOfDay: ch.timeOfDay,
      action: combinedSummary,
      ...(combinedDialogue ? { dialogue: combinedDialogue } : {}),
      estimatedDurationSeconds: sceneDuration,
    });

    for (let idx = 0; idx < ch.beats.length; idx++) {
      const beat = ch.beats[idx];
      const shotNumber = idx + 1;
      const dialogueText = beat.dialogueLines.join(" ");
      const primarySpeaker = beat.speakers.find((s) => s !== "GARUDAN") || beat.speakers[0] || "";
      const matchedCharAsset = parsed.assets.find(
        (a) => a.name.toLowerCase() === primarySpeaker.toLowerCase(),
      );
      const isNight = ch.timeOfDay === "NIGHT";
      const lighting = isNight
        ? "Photorealistic Tamil Nadu night cinema lighting — warm amber streetlamps, police red/blue lightbar accent, crisp white spotlight beam"
        : "Natural Tamil Nadu cinematic daylight";
      const actionLine = `${beat.beatCode} (${beat.title}): ${beat.visualAction}${beat.directionNote ? ` [Direction: ${beat.directionNote}]` : ""}`;

      const compiled = compileCinematicPrompt({
        actionDescription: actionLine,
        shotSize: beat.shotSize,
        cameraMovement: beat.cameraMovement,
        lighting,
        dialogue: dialogueText || undefined,
        audioPrompt: audioBaseline,
        characterName: matchedCharAsset?.name || undefined,
        characterDescription: matchedCharAsset?.description || undefined,
        wardrobeLock: matchedCharAsset?.wardrobeLock || undefined,
        locationDescription: `${ch.location}, Pudukkottai, Tamil Nadu (${formatLine})`,
        aspectRatio: effectiveAspect,
        storyLanguage: effectiveLang,
        targetDurationSeconds: beat.durationSeconds,
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        sourceIdea: parsed.overview || project.sourceIdea,
        genre: project.genre || "Public Safety Concept Film",
        tone: project.tone || "Authoritative & Photorealistic",
        channelName: project.series?.title,
        channelRules,
      });

      const dbShot = await prisma.shot.create({
        data: {
          sceneId: dbScene.id,
          projectId: project.id,
          shotNumber,
          actionDescription: actionLine,
          shotSize: beat.shotSize,
          cameraAngle: beat.shotSize.includes("POV") ? "Aerial Drone Angle" : "Eye-Level",
          cameraMovement: beat.cameraMovement,
          lighting,
          mood: isNight ? "Suspenseful & Authoritative" : "Hopeful & Civic",
          imagePrompt: compiled.fluxStillPrompt,
          videoPrompt: compiled.googleFlowPrompt,
          negativeConstraints: JSON.stringify({
            dialogue: dialogueText,
            audioPrompt: audioBaseline,
            universalNegativePrompt: compiled.universalNegativePrompt,
          }),
          targetDurationSeconds: beat.durationSeconds,
          aspectRatio: effectiveAspect,
          approvalStatus: "APPROVED",
        },
      });

      // Link matching assets
      const refAssetIds = new Set<string>();
      for (const sp of beat.speakers) {
        const id = createdAssetsByName.get(sp.toLowerCase());
        if (id) refAssetIds.add(id);
      }
      if (/\b(garudan|drone|tnpd|கருடன்|spotlight|rotor)\b/i.test(`${beat.visualAction} ${dialogueText}`)) {
        const gId = createdAssetsByName.get("garudan (tnpd-n1)");
        if (gId) refAssetIds.add(gId);
      }
      if (refAssetIds.size > 0) {
        await prisma.shotAssetReference.createMany({
          data: Array.from(refAssetIds).map((assetId) => ({
            shotId: dbShot.id,
            assetId,
            role: "FEATURED",
          })),
        });
      }

      totalShots++;
    }
  }

  // Persist structured SCREENPLAY artifact cleanly
  const screenplayArtifact = await prisma.storyArtifact.upsert({
    where: {
      projectId_artifactType: { projectId: project.id, artifactType: "SCREENPLAY" },
    },
    create: {
      projectId: project.id,
      artifactType: "SCREENPLAY",
      approvalStatus: "APPROVED",
    },
    update: { approvalStatus: "APPROVED" },
  });
  const verCount = await prisma.artifactVersion.count({ where: { artifactId: screenplayArtifact.id } });
  const newVer = await prisma.artifactVersion.create({
    data: {
      artifactId: screenplayArtifact.id,
      versionNumber: verCount + 1,
      contentText: JSON.stringify(
        {
          title: effectiveTitle,
          overview: parsed.overview,
          continuityBible: parsed.continuityNotes,
          disclaimer: parsed.disclaimer,
          scenes: screenplayScenes,
        },
        null,
        2,
      ),
      source: "USER",
    },
  });
  await prisma.storyArtifact.update({
    where: { id: screenplayArtifact.id },
    data: { currentVersionId: newVer.id },
  });

  return {
    chaptersCount: parsed.chapters.length,
    shotsCount: totalShots,
    assetsCount: parsed.assets.length,
    title: effectiveTitle,
  };
}
