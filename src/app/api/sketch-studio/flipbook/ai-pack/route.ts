import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { requireUserId } from "@/lib/auth/session";
import { resolveTextProvider } from "@/lib/providers/resolve";
import { logger } from "@/lib/logger";

const aiPackSchema = z.object({
  titles: z.array(z.string().min(4)).min(1).max(5),
  description: z.string().min(10),
  hashtags: z.string().min(3),
  openingHookCaption: z.string().min(3),
  thumbnailPrompts: z.array(z.string().min(10)).min(1).max(3),
});

function buildLocalFallbackPack(params: {
  title: string;
  flipStyle: string;
  artStyle: string;
  stickmanType: string;
  durationSec: number;
  lyricHint: string;
}) {
  const isStick = params.artStyle === "stickman" || params.flipStyle === "solo_stickman";
  const styleLabel = isStick
    ? `2D Stickman (${params.stickmanType.replace(/_/g, " ")})`
    : `${params.artStyle.replace(/_/g, " ")} ${params.flipStyle.replace(/_/g, " ")}`;
  const cleanTitle = params.title.trim() || (isStick ? "Viral Dance Step" : "Cinema Dance Flipbook");
  return {
    titles: [
      `${cleanTitle} Turned Into a ${isStick ? "2D Stickman Dance" : "Real Paper Flipbook"}! 🔥 #Shorts`,
      `Wait For The Beat Drop… ${cleanTitle} (${styleLabel})`,
      `I Animated ${cleanTitle} Frame By Frame in ${Math.round(params.durationSec)}s!`,
    ],
    description: `${cleanTitle} recreated frame-by-frame as a ${styleLabel} animation (${Math.round(params.durationSec)}s Short).${
      params.lyricHint ? `\n\nSong / Lyric cue: ${params.lyricHint}` : ""
    }\n\nWhich song or hook step should I animate next? Comment below!`,
    hashtags: isStick
      ? "#stickman #stickmananimation #2danimation #dance #shorts #flipbook #viral"
      : "#flipbook #flipbookanimation #papersketch #dance #shorts #art #stopmotion",
    openingHookCaption: params.lyricHint.trim()
      ? params.lyricHint.trim().slice(0, 64)
      : isStick
      ? "WATCH THIS STEP AS A STICKMAN!"
      : "GUESS THIS SONG FROM CARD #1!",
    thumbnailPrompts: [
      `9:16 vertical split-screen YouTube Shorts thumbnail: left half blurred cinematic dance frame, right half crisp hand-drawn ${styleLabel} character matching the exact pose on warm ivory paper, clean bold contrast, zero text, zero watermark.`,
      `9:16 vertical YouTube Shorts cover showing a dramatic mid-dance ${styleLabel} hero frame with subtle soft spotlight background and crisp ink contours, zero text, zero watermark.`,
    ],
  };
}

/**
 * POST /api/sketch-studio/flipbook/ai-pack
 * Uses the configured server-side text provider (Gemini key in Settings) to generate
 * Flipbook / Stickman Shorts titles, description, hashtags, hook caption & thumbnail prompts.
 * Falls back cleanly to a local template and reports `source` honestly.
 */
export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const body = (await req.json()) as {
    title?: string;
    flipStyle?: string;
    artStyle?: string;
    stickmanType?: string;
    durationSec?: number;
    lyricHint?: string;
  };

  const title = String(body.title || "Dance Flipbook").slice(0, 120);
  const flipStyle = String(body.flipStyle || "desk_cards").slice(0, 40);
  const artStyle = String(body.artStyle || "flat_comic").slice(0, 40);
  const stickmanType = String(body.stickmanType || "classic_hollow").slice(0, 40);
  const durationSec = Math.max(2, Math.min(180, Number(body.durationSec ?? 10) || 10));
  const lyricHint = String(body.lyricHint || "").slice(0, 300);

  const isStick = artStyle === "stickman" || flipStyle === "solo_stickman";
  const styleDesc = isStick
    ? `2D Stickman dance animation (style: ${stickmanType.replace(/_/g, " ")}, staging: ${flipStyle})`
    : `Paper flipbook stop-motion (staging: ${flipStyle}, look: ${artStyle.replace(/_/g, " ")})`;

  try {
    const resolved = await resolveTextProvider(ownerId);
    if (resolved.provider.id === "mock") {
      return {
        source: "local_fallback" as const,
        providerId: "local",
        modelId: "template",
        notice: "No live Gemini/OpenAI API key configured in Settings — showing local template pack.",
        pack: buildLocalFallbackPack({ title, flipStyle, artStyle, stickmanType, durationSec, lyricHint }),
      };
    }

    const res = await resolved.provider.generateStructured({
      modelId: resolved.modelId,
      systemPrompt:
        "You are a viral YouTube Shorts strategist specializing in hand-drawn flipbook stop-motion and 2D stickman dance animations. Keep titles punchy (<75 chars), curiosity-driven, and clean. Return strict JSON matching the schema.",
      userPrompt: [
        `Create a YouTube Shorts metadata pack for:`,
        `- Video topic / song: "${title}"`,
        `- Format: ${styleDesc}`,
        `- Duration: ~${Math.round(durationSec)} seconds (9:16 vertical Short)`,
        lyricHint ? `- Lyric / moment cue: "${lyricHint}"` : "",
        `Include: 3 distinct viral titles, 1 concise description with CTA, 1 space-separated hashtag string (6-8 tags), 1 short openingHookCaption (max 7 words for page #1), and 2 crisp thumbnailPrompts (9:16, zero text inside image).`,
      ]
        .filter(Boolean)
        .join("\n"),
      schema: aiPackSchema,
    });

    return {
      source: "ai" as const,
      providerId: resolved.provider.id,
      modelId: resolved.modelId,
      notice: null,
      pack: res.data,
    };
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "flipbook ai-pack fallback used");
    return {
      source: "local_fallback" as const,
      providerId: "local",
      modelId: "template",
      notice: `Live AI request unavailable (${err instanceof Error ? err.message.slice(0, 120) : "error"}) — showing local template pack.`,
      pack: buildLocalFallbackPack({ title, flipStyle, artStyle, stickmanType, durationSec, lyricHint }),
    };
  }
});
