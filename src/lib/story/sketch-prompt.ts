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
      label: "1. 75% Finished Hero → Faint Pencil Dissolve",
      hookAngle: "Highest curiosity CTR: 75% of hero characters are vibrant finished art dissolving softly into loose faint pencil lines on clean blank paper.",
      prompt: `Create a high-CTR ${aspectLabel} YouTube thumbnail illustration of "${subject}" (${focus}) ${surfaceClause} as an artist WIP reveal matching real drawing progression: the UPPER 70-75% (expressive faces, eyes, hair, and hero upper clothing) is 100% vivid finished ${mediumLabel}, while ONLY the LOWER 25-30% dissolves gently through a soft feathered gradient into very light, loose, faint graphite pencil construction lines fading away into clean blank paper — strictly NO heavy black ink clutter and NO background details drawn in the bottom unfinished area. Place ${toolDesc} actively sketching along the lower feathered seam. High contrast faces, strictly ZERO text overlays, ZERO borders.`,
    },
    {
      id: "diagonal_split",
      label: "2. 45° Diagonal WIP Dissolve",
      hookAngle: "72% upper-left finished masterpiece fading smoothly at bottom-right into minimal ghost-pencil lines.",
      prompt: `Create a striking ${aspectLabel} YouTube thumbnail transformation of "${subject}" (${focus}) ${surfaceClause}: the MAIN 72% (upper-left hero characters and focal expression) is 100% finished vibrant ${mediumLabel}, smoothly blending along a slanted WIP brush seam into ONLY light, minimal, faint graphite pencil construction contours in the bottom-right 28% fading cleanly onto spotless blank paper. Place ${toolDesc} actively sketching right on the slanted transition edge. Clean negative space, crisp eyes, strictly ZERO text overlays.`,
    },
    {
      id: "color_spotlight",
      label: "3. Center-Only Color Pop → Faint Pencil Rest",
      hookAngle: "Center panel / main hero pops in vibrant color while outer top & bottom panels stay clean faint pencil sketches.",
      prompt: `Create an eye-catching ${aspectLabel} YouTube thumbnail of "${subject}" (${focus}) ${surfaceClause}: ${
        layout === "3panel"
          ? "ONLY the MIDDLE cinema panel (center hero moment) is fully painted in vivid " + mediumLabel + ", while the TOP and BOTTOM panels remain ONLY light, clean, unfinished faint graphite pencil outlines on spotless paper"
          : "ONLY the main central hero subject focus is vividly finished in " + mediumLabel + ", while the surrounding bottom/side areas dissolve smoothly into very basic, light, faint pencil construction strokes on clean blank paper"
      }. Place ${toolDesc} finishing the edge of the colored center focus. Instant contrast pop, zero dark B&W clutter, strictly ZERO text overlays or watermarks.`,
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
