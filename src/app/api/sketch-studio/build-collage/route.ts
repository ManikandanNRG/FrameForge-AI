import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import { isWithinRoot, normalizeRoot, resolveSafe } from "@/lib/media/paths";
import { findPython } from "@/lib/media/sketch-renderer";

const buildCollageSchema = z.object({
  framePaths: z.array(z.string().min(1)).min(2).max(4),
  stylizeMode: z.enum(["oil_paint", "doodle_ink", "clean_photo"]).default("oil_paint"),
  aspect: z.enum(["9:16", "16:9", "1:1"]).default("9:16"),
  cropBottomPercent: z.number().min(0).max(28).default(11),
  songOrMovie: z.string().trim().max(200).optional(),
  audioPath: z.string().optional().nullable(),
});

function buildCollagePromptSet(songLabel: string, frameCount: number) {
  const subject = songLabel || "this classic Tamil movie song";
  const oilPaintPrompt = [
    `Using the attached numbered #1 to #${frameCount} reference video frames in exact top-to-bottom sequence from "${subject}",`,
    `re-illustrate ONLY those exact ${frameCount} character likenesses, expressions, poses, and outfits into ONE vertical 9:16 white-paper editorial Oil-Paint Story Collage Poster.`,
    `Layout & Composition:`,
    `- Crisp warm-white paper background with ${frameCount} staggered overlapping diagonal brush-stroke vignettes flowing down the page (#1 at top -> #${frameCount} close-up hero face at bottom).`,
    `- Rich expressive colored-pencil + painterly oil-brush texture, vibrant cinematic lighting, luminous skin tones and glossy hair strands.`,
    `- STRICT CLEANUP: Completely remove all video compression blur, dark low-res noise, and any burned-in channel logos/watermarks (e.g. text watermarks). Do NOT add text titles or subtitles inside the artwork.`,
  ].join("\n");

  const doodlePrompt = [
    `Using the attached numbered #1 to #${frameCount} reference frames from "${subject}",`,
    `turn those exact ${frameCount} moments into ONE clean 9:16 "Story Doodling Sticker Collage" poster on a PURE CLEAN WHITE / LIGHT IVORY sketchbook paper background:`,
    `- Draw each moment as a sharp, clean flat-color digital doodle illustration with crisp bold black ink outlines and subtle thin soft-gray drop shadows around white sticker edges so it blends cleanly onto whiteboard paper.`,
    `- Arrange #1 through #${frameCount} staggered vertically (top-left -> upper-right -> lower-left -> bottom-right) with clean white space between stickers so a drawing pen/plotter can sketch and color them one by one.`,
    `- STRICT CLEANUP: Keep pure white background (NO dark maroon/brown background), remove all blur, pixelation, and watermarks completely.`,
  ].join("\n");

  return { oilPaintPrompt, doodlePrompt };
}

/**
 * POST /api/sketch-studio/build-collage
 * Builds an instant overlapping diagonal-brush poster PNG (with optional oil-paint/doodle stylize)
 * PLUS a numbered 2x2 AI Reference Sheet & prompts from the user's selected video keyframes.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const body = await req.json();
  const parsed = buildCollageSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest("Invalid collage request", parsed.error.issues);
  }

  const pythonBin = findPython();
  if (!pythonBin) {
    throw badRequest("Python 3 executable not found on system PATH.");
  }

  const scriptPath = path.resolve(process.cwd(), "scripts", "sketch_collage.py");
  if (!existsSync(scriptPath)) {
    throw badRequest("Missing collage builder script scripts/sketch_collage.py");
  }

  const roots = await prisma.mediaRoot.findMany({ where: { ownerId } });
  const defaultMediaRoot = normalizeRoot(process.env.MEDIA_ROOT || "./media");
  const legacyDefaultRoot = path.resolve("./media");
  const allowedRoots = [defaultMediaRoot, legacyDefaultRoot, ...roots.map((r) => r.path)];

  const safeFrames: string[] = [];
  for (const fp of parsed.data.framePaths) {
    const normalized = path.normalize(fp);
    if (!allowedRoots.some((root) => isWithinRoot(root, normalized))) {
      throw forbidden("One or more frame paths are outside registered media roots.");
    }
    if (!existsSync(normalized)) {
      throw badRequest(`Frame file not found: ${path.basename(normalized)}`);
    }
    safeFrames.push(normalized);
  }

  const id = `collage-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const outDir = resolveSafe(
    defaultMediaRoot,
    path.join("projects", "cinemascenescetch", "collages", id),
  );
  await mkdir(outDir, { recursive: true });

  const collagePath = resolveSafe(outDir, "collage_poster.png");
  const referenceSheetPath = resolveSafe(outDir, "ai_reference_sheet.png");

  const cropRatio = (parsed.data.cropBottomPercent / 100).toFixed(3);
  const pyArgs = [
    ...(pythonBin === "py" ? ["-3"] : []),
    scriptPath,
    "--frames",
    ...safeFrames,
    "--output-collage",
    collagePath,
    "--output-sheet",
    referenceSheetPath,
    "--stylize",
    parsed.data.stylizeMode,
    "--aspect",
    parsed.data.aspect,
    "--crop-bottom",
    cropRatio,
  ];

  const pyResult = await new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawn(pythonBin, pyArgs, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.on("error", (err) => resolve({ code: 1, stderr: err.message }));
  });

  if (pyResult.code !== 0 || !existsSync(collagePath)) {
    throw badRequest(`Collage builder failed: ${pyResult.stderr.slice(-300)}`);
  }

  const { oilPaintPrompt, doodlePrompt } = buildCollagePromptSet(
    parsed.data.songOrMovie || "",
    safeFrames.length,
  );

  return {
    collagePath,
    referenceSheetPath,
    audioPath: parsed.data.audioPath ?? null,
    frameCount: safeFrames.length,
    oilPaintPrompt,
    doodlePrompt,
  };
});
