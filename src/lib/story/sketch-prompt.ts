/**
 * Instant (zero-LLM-wait) ChatGPT/Gemini 9:16 cinema sketch art prompt + YouTube Shorts
 * metadata pack generator for the dedicated Cinema Scene Sketch Studio.
 */
export function buildCinemaSketchPromptPack(params: {
  songOrMovie: string;
  characterFocus?: string;
  panelLayout?: string;
}) {
  const subject =
    params.songOrMovie.trim() || "Ennai Kanavillaye Netrodu — Iconic Tamil Cinema Moment";
  const focus =
    params.characterFocus?.trim() || "expressive emotional closeup and nostalgic cinema framing";
  const isThreePanel = params.panelLayout !== "portrait";

  const imagePrompt = isThreePanel
    ? `Create a vertical 9:16 ultra-detailed hand-drawn colored-pencil & fine graphite cinema illustration on clean matte archival ivory sketchbook paper inspired by "${subject}" (${focus}). Compose THREE stacked horizontal cinema panels arranged neatly inside one borderless vertical 9:16 sheet: Top Panel shows an intimate emotional eye-level closeup; Middle Panel shows the iconic two-character cinema moment with authentic period wardrobe and film lighting; Bottom Panel shows a warm tender back/profile nostalgia angle. Crisp black fine-liner & soft pencil contours, delicate cross-hatching shadows, warm muted pastel colored-pencil washes, subtle cream paper tooth texture, strictly ZERO speech bubbles, ZERO text overlays, ZERO borders cropping faces, ZERO cartoon distortions.`
    : `Create a vertical 9:16 ultra-detailed hand-drawn charcoal & colored-pencil cinema portrait on clean matte archival ivory sketchbook paper inspired by "${subject}" (${focus}). Crisp ink & graphite cross-hatching lines paired with subtle warm cinema shading, faithful natural expression and classic film styling, clean off-white paper edges ready for progressive plotter stroke drawing, strictly ZERO text or watermarks.`;

  const youtubeTitle = `${subject} ✏️ Tamil Cinema Sketch Drawing #shorts #tamilcinema #art`;
  const youtubeDescription = [
    `✨ Watch "${subject}" come alive from blank sheet → pencil outlines → shaded color artwork!`,
    ``,
    `🎵 Audio Note: Select the original Tamil track from YouTube Shorts Audio Library before publishing for copyright safety.`,
    ``,
    `#cinemascenescetch #tamilcinema #pencildrawing #sketchart #shorts #tamilshorts #penplotter`,
  ].join("\n");
  const tags = `${subject}, Cinema Scene Sketch, Tamil cinema drawing, pencil sketch shorts, pen plotter art, ${isThreePanel ? "3 panel anime sketch, " : ""}Tamil movie aesthetic`;

  return { imagePrompt, youtubeTitle, youtubeDescription, tags };
}
