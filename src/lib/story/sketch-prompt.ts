export type SketchPromptLayout = "single_scene" | "portrait" | "3panel";
export type SketchPromptArtStyle = "color_pencil" | "graphite" | "anime_ink" | "photo_to_sketch";
export type SketchThumbnailOption = "eyes_wip" | "diagonal_split" | "color_spotlight" | "hero_color_bloom";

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
      label: "1. One-Eye Brush Reveal over Graphite Sketch",
      hookAngle: "Zero camera photo look — monochrome graphite pencil sketch across left eye/mouth/hair with ONLY ~35% streaky hand-painted color over the right eye & cheek.",
      prompt: `Create a hyper-authentic ${aspectLabel} hand-drawn artist WIP thumbnail illustration of "${subject}" (${focus}) strictly ${surfaceClause} with ZERO photographic background or bokeh scenery (pure blank sketchbook paper around the head and shoulders): draw 65% of the portrait — including the left eye, mustache, mouth, jawline, and hair curls — as a crisp monochrome fine graphite pencil sketch fading softly into loose outlines below the chin, while ONLY a partial ~35% streaky diagonal brushstroke across the RIGHT eye, nose bridge, and cheek is actively colored in warm hand-painted colored-pencil & brush pigment showing visible paper grain and charcoal pencil contours right through the color. Place ${toolDesc} actively painting along the ragged bristle edge on the cheek. Strictly ZERO photo look, ZERO full-face coloring, ZERO background walls, ZERO text overlays.`,
    },
    {
      id: "diagonal_split",
      label: "2. Partial Angled Color Swath",
      hookAngle: "40% ragged colored-pencil brush sweep over 60% detailed monochrome pencil sketch on spotless paper.",
      prompt: `Create a striking ${aspectLabel} hand-drawn WIP thumbnail illustration of "${subject}" (${focus}) strictly ${surfaceClause} with ZERO background clutter or photo bokeh: render 60% of the main subject in crisp monochrome graphite pencil sketch dissolving gently into faint outline strokes at the bottom, with ONLY an angled 40% streaky brush-painted colored-pencil swath sweeping across the upper-right temple and eye — never coloring the full face or full object. Visible paper tooth and diagonal brush bristle edges under ${toolDesc}. Strictly ZERO camera photo texture, ZERO text overlays.`,
    },
    {
      id: "color_spotlight",
      label: "3. Focal Color Splash on Sketch",
      hookAngle: "Center-only partial brush pop (~30-40% color) surrounded by crisp monochrome sketch on blank paper.",
      prompt: `Create an eye-catching ${aspectLabel} hand-drawn sketch thumbnail of "${subject}" (${focus}) strictly ${surfaceClause} with spotless blank paper background: ${
        layout === "3panel"
          ? "keep TOP and BOTTOM panels as light unfinished monochrome pencil outlines, and paint ONLY a partial ~45% hand-brushed watercolor & colored-pencil swath over the hero couple inside the CENTER panel"
          : "draw the entire portrait as a crisp monochrome graphite pencil sketch and paint ONLY one focused ~30% streaky brush color splash over one eye and upper cheek"
      } with visible pencil crosshatching underneath. Place ${toolDesc} at the edge of the paint stroke. Strictly ZERO camera look, ZERO background walls, ZERO text overlays.`,
    },
    {
      id: "hero_color_bloom",
      label: "4. Hero Half-Subject Color Bloom & Neck/Drapery Seam",
      hookAngle: "Compared to Options 1-3's small eye splash: keeps the left figure/side 100% monochrome B&W graphite while blooming the entire focal right face, jewelry, neck, and bold lower garment streak in textured colored-pencil hatch with the nib working at the neck seam.",
      prompt: `Create an iconic ${aspectLabel} hand-drawn artist WIP thumbnail of "${subject}" (${focus}) strictly ${surfaceClause} with ZERO photographic background (spotless blank cream sketchbook paper framing the composition, softly dissolving into faint loose pencil strokes at the bottom): keep the LEFT character / left half 100% pure black-and-white fine graphite pencil shading (crisp hair waves, closed/expressive eyes, clothing folds), while bringing the ENTIRE FOCAL RIGHT SUBJECT (full face, eyes, bindis, vibrant cheeks, lips, gold jewelry, hair flowers, and down onto the throat) to life in warm textured diagonal colored-pencil hatching with visible pencil contours underneath; stop the color abruptly along a jagged diagonal raw-paper hatch gap at the lower neck & shoulder, adding a bold contrasting diagonal crimson/accent colored-pencil streak along the top drapery fold while leaving the foreground arm/shoulder as light unshaded pencil linework. Position ${toolDesc} poised right on the throat/clavicle transition seam actively laying down a fresh pigment stroke. Strictly ZERO photo look, ZERO full-frame coloring, ZERO background clutter, ZERO text overlays.`,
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
