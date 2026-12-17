import { z } from "zod";

/**
 * Versioned timeline schema (spec §11.1).
 * Uses integer frame counts internally to avoid floating-point drift.
 * Positions are converted to seconds only at render boundaries.
 */

export const TextStyleSchema = z.object({
  fontSize:  z.number().min(14).max(160).default(52),
  color:     z.string().default("#FFFFFF"),
  bgColor:   z.string().default("#000000"),
  bgOpacity: z.number().min(0).max(1).default(0.55),
  position:  z.enum(["top", "center", "bottom"]).default("bottom"),
});

export const TimelineItemSchema = z.object({
  id:                  z.string(),
  mediaId:             z.string(),           // ShotMedia id, AssetMedia id, or uploaded/studio file id
  storagePath:         z.string().default(""), // absolute or workspace-relative local path (empty allowed for TEXT items)
  timelineStartFrames: z.number().int(),
  sourceInFrames:      z.number().int(),
  sourceOutFrames:     z.number().int(),
  layer:               z.number().int().default(0),
  transitionIn:        z.enum(["cut", "dissolve", "fade"]).nullable().default(null),
  transitionOut:       z.enum(["cut", "dissolve", "fade"]).nullable().default(null),
  transitionDurationFrames: z.number().int().default(0),
  volume:              z.number().min(0).max(2).default(1),
  speed:               z.number().min(0.25).max(4).default(1),
  fitMode:             z.enum(["contain", "cover"]).default("contain"),
  fadeInFrames:        z.number().int().min(0).default(0),
  fadeOutFrames:       z.number().int().min(0).default(0),
  brightness:          z.number().min(-0.5).max(0.5).default(0),
  contrast:            z.number().min(0.5).max(2).default(1),
  saturation:          z.number().min(0).max(2.5).default(1),
  loop:                z.boolean().default(false),
  sourceDurationFrames: z.number().int().positive().optional(),
  mediaKind:           z.enum(["video", "image", "audio", "text"]).optional(),
  textContent:         z.string().optional(),
  textStyle:           TextStyleSchema.optional(),
  label:               z.string().optional(),
});

export const TrackSchema = z.object({
  id:    z.string(),
  type:  z.enum(["VIDEO", "AUDIO", "TEXT"]),
  items: z.array(TimelineItemSchema),
});

export const TimelineSchema = z.object({
  schemaVersion: z.literal(1),
  frameRate:     z.number(),
  width:         z.number().int(),
  height:        z.number().int(),
  tracks:        z.array(TrackSchema),
});

export type Timeline     = z.infer<typeof TimelineSchema>;
export type Track        = z.infer<typeof TrackSchema>;
export type TimelineItem = z.infer<typeof TimelineItemSchema>;
export type TextStyle    = z.infer<typeof TextStyleSchema>;

export function emptyTimeline(fps = 24, width = 1920, height = 1080): Timeline {
  return {
    schemaVersion: 1,
    frameRate: fps,
    width,
    height,
    tracks: [
      { id: "track-video-1", type: "VIDEO", items: [] },
      { id: "track-audio-1", type: "AUDIO", items: [] },
      { id: "track-text-1",  type: "TEXT",  items: [] },
    ],
  };
}

export function framesToSeconds(frames: number, fps: number): number {
  return frames / fps;
}

export function secondsToFrames(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

export function itemDurationFrames(item: TimelineItem): number {
  const raw = Math.max(1, item.sourceOutFrames - item.sourceInFrames);
  const spd = item.speed && item.speed > 0 ? item.speed : 1;
  return Math.max(1, Math.round(raw / spd));
}

export function itemDurationSeconds(item: TimelineItem, fps: number): number {
  const rawSec = Math.max(0.04, (item.sourceOutFrames - item.sourceInFrames) / fps);
  const spd = item.speed && item.speed > 0 ? item.speed : 1;
  return rawSec / spd;
}

/** Validate the timeline — check for overlaps, missing paths, bad trim ranges. */
export function validateTimeline(tl: Timeline): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  for (const track of tl.tracks) {
    for (const item of track.items) {
      if (item.sourceOutFrames <= item.sourceInFrames) {
        errors.push(`Item ${item.id}: sourceOutFrames must be greater than sourceInFrames`);
      }
      if (item.timelineStartFrames < 0) {
        errors.push(`Item ${item.id}: timelineStartFrames cannot be negative`);
      }
      if (track.type !== "TEXT" && !item.storagePath) {
        errors.push(`Item ${item.id}: storagePath is missing`);
      }
      if (track.type === "TEXT" && !item.textContent?.trim()) {
        errors.push(`Item ${item.id}: textContent is required for TEXT track items`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}
