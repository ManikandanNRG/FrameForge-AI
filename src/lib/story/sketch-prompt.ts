export type SketchPromptLayout = "single_scene" | "portrait" | "3panel";
export type SketchPromptArtStyle = "color_pencil" | "graphite" | "anime_ink" | "photo_to_sketch";
export type SketchThumbnailOption = "eyes_wip" | "diagonal_split" | "color_spotlight";

export interface ThumbnailPromptItem {
  id: SketchThumbnailOption;
  label: string;
  hookAngle: string;
  prompt: string;
}

/**
 * Instant (zero-LLM-wait) ChatGPT / Gemini art prompt + 3 High-CTR Curiosity Thumbnail prompts
 * + YouTube metadata generator supporting ANY image style across Single Scene, Hero Portrait, or 3-Panel layouts.
 */
export function buildCinemaSketchPromptPack(params: {
  songOrMovie: string;
  characterFocus?: string;
  panelLayout?: string;
  artStyle?: string;
  aspect?: string;
  surface?: string;
  pointer?: string;
}) {
  const subject =
    params.songOrMovie.trim() || "Ennai Kanavillaye Netrodu — Iconic Tamil Cinema Moment";
  const focus =
    params.characterFocus?.trim() || "expressive emotion, natural likeness, and nostalgic depth";

  const layout: SketchPromptLayout =
    params.panelLayout === "portrait"
      ? "portrait"
      : params.panelLayout === "3panel" || params.panelLayout === "3-panel"
      ? "3panel"
      : "single_scene";

  const artStyle: SketchPromptArtStyle =
    params.artStyle === "graphite"
      ? "graphite"
      : params.artStyle === "anime_ink"
      ? "anime_ink"
      : artStyleCheck(params.artStyle);

  const aspectLabel =
    params.aspect === "16:9"
      ? "widescreen 16:9 horizontal"
      : params.aspect === "1:1"
      ? "1:1 square"
      : "vertical 9:16 portrait";

  const surfaceClause =
    params.surface === "chalkboard"
      ? "on a clean matte dark-slate chalkboard with crisp chalk texture"
      : params.surface === "whiteboard"
      ? "on a pure flat bright-white studio background (#FFFFFF) with spotless negative space"
      : "on clean matte archival ivory sketchbook paper (#FAF8F2) with subtle tooth";

  const styleClause =
    artStyle === "graphite"
      ? "ultra-detailed black-and-white realistic graphite pencil & soft charcoal portrait illustration, crisp dark eye/hair/jawline contours, delicate tonal shading, spotless clean highlights"
      : artStyle === "anime_ink"
      ? "ultra-clean hand-drawn anime/editorial fine-liner ink & smooth vibrant cel-watercolor illustration with bold unambiguous black ink outlines, expressive eyes, and uncrowded clean shapes"
      : artStyle === "photo_to_sketch"
      ? "faithful hand-drawn colored-pencil & crisp ink sketch transformation of the attached reference image — preserve exact facial likeness, clothing folds, hair silhouette, and framing accurately while simplifying cluttered shadows into clean contour strokes"
      : "ultra-detailed hand-drawn colored-pencil & fine graphite illustration with crisp black fine-liner contours, gentle cross-hatching shadows, and warm muted pastel watercolor washes";

  let compositionClause: string;
  if (layout === "3panel") {
    compositionClause =
      "Compose THREE stacked horizontal cinema panels arranged neatly edge-to-edge inside one borderless frame: Top Panel shows an intimate emotional eye-level closeup; Middle Panel shows the iconic two-character cinema moment with authentic wardrobe and atmosphere; Bottom Panel shows a warm tender back/profile nostalgia angle";
  } else if (layout === "portrait") {
    compositionClause =
      "Compose ONE clean centered head-and-shoulders studio portrait with clear breathing room around the hair/head and spotless background behind the subject so foreground outlines pop immediately";
  } else {
    compositionClause =
      "Compose ONE full-bleed single cohesive cinematic scene illustration with clear foreground subject separation, iconic atmosphere, and uncluttered readable silhouettes";
  }

  const prefix =
    artStyle === "photo_to_sketch"
      ? `Convert the image I attach into a ${aspectLabel} ${styleClause} ${surfaceClause}, tailored around "${subject}" (${focus}).`
      : `Create a ${aspectLabel} ${styleClause} ${surfaceClause} inspired by "${subject}" (${focus}).`;

  const imagePrompt = `${prefix} ${compositionClause}. Keep foreground subject lines bold and unambiguous with generous clean contrast — strictly ZERO speech bubbles, ZERO text overlays, ZERO watermarks, ZERO borders cropping faces, and ZERO cartoon distortions.`;

  const toolDesc =
    params.pointer === "plotter"
      ? "a compact orange-and-aluminum pen plotter carriage gripping a fine-liner nib poised actively right along the drawing transition seam"
      : "a realistic artist hand gripping a slim natural wooden pencil/brush poised actively right at the drawing transition seam";

  const mediumLabel =
    artStyle === "graphite"
      ? "hyper-detailed shaded graphite portrait realism"
      : artStyle === "anime_ink"
      ? "vibrant cel-watercolor ink illustration"
      : "vibrant colored-pencil & realistic cinema shading";

  const thumbnailPrompts: ThumbnailPromptItem[] = [
    {
      id: "eyes_wip",
      label: "1. Eyes Finished → Raw Wireframe",
      hookAngle: "Highest curiosity CTR: expressive eyes are 100% done while mouth & lower face wait to be drawn.",
      prompt: `Create a high-CTR ${aspectLabel} YouTube thumbnail illustration of "${subject}" (${focus}) captured mid-drawing ${surfaceClause} as an intentional partial-finished artwork: the TOP 45% (hair and ultra-expressive photorealistic eyes/eyebrows) is 100% finished in ${mediumLabel}, while the BOTTOM 55% (nose tip, lips, jawline, neck, and lower clothes) remains ONLY clean, sparse unfinished raw pencil wireframe outlines on blank paper. Place ${toolDesc} smoothly bridging the transition seam across the mid-cheek. High contrast, razor-sharp eyes, strictly ZERO text overlays, ZERO logos, ZERO messy smudges.`,
    },
    {
      id: "diagonal_split",
      label: "2. 45° Diagonal WIP Split",
      hookAngle: "Bold geometric before/after readable even on tiny mobile Shorts shelves.",
      prompt: `Create a striking ${aspectLabel} YouTube thumbnail transformation of "${subject}" (${focus}) ${surfaceClause} divided cleanly by a crisp 40-degree diagonal WIP seam through the center: the UPPER-LEFT half is a vibrant 100% finished ${mediumLabel} masterpiece, while the LOWER-RIGHT half is raw minimal unshaded pencil contour outlines awaiting completion. Place ${toolDesc} right on the glowing diagonal seam line. Bold mobile thumbnail readability, crisp eye detail, strictly ZERO text overlays or borders.`,
    },
    {
      id: "color_spotlight",
      label: "3. B&W Sketch + Hero Color Pop",
      hookAngle: "Dramatic single focal pop against crisp monochrome sketch art.",
      prompt: `Create an eye-catching ${aspectLabel} YouTube thumbnail of "${subject}" (${focus}) ${surfaceClause}: 80% of the entire drawing is crisp, high-contrast black-and-white ink outline sketch lines, EXCEPT one vivid full-color painterly brush reveal spotlight illuminating only the hero eyes/face and focal garment directly under ${toolDesc}. Instant visual pop, clean paper margins, strictly ZERO text overlays or watermarks.`,
    },
  ];

  const isVertical = aspectLabel.includes("9:16");
  const youtubeTitle = `${subject} ✏️ Hand-Drawn Sketch Transformation ${isVertical ? "#shorts #sketchart" : "#sketch #drawing"}`;
  const youtubeDescription = [
    `✨ Watch "${subject}" come alive stroke by stroke — from blank sheet to crisp outlines and final shading!`,
    ``,
    `🎵 Audio Note: Add your licensed music/track via YouTube Shorts Audio Library before publishing for copyright safety.`,
    ``,
    `#cinemascenescetch #pencildrawing #sketchart #whiteboardart ${isVertical ? "#shorts #ytshorts" : "#speedpaint"}`,
  ].join("\n");
  const tags = `${subject}, Cinema Scene Sketch, pencil sketch drawing, speedpaint art, progressive drawing reveal, ${
    artStyle === "graphite" ? "realistic graphite portrait, " : ""
  }${layout === "3panel" ? "3 panel cinema art, " : ""}sketch timelapse`;

  return { imagePrompt, thumbnailPrompts, youtubeTitle, youtubeDescription, tags };
}

function artStyleCheck(raw?: string): SketchPromptArtStyle {
  if (raw === "anime_ink") return "anime_ink";
  if (raw === "photo_to_sketch") return "photo_to_sketch";
  return "color_pencil";
}
