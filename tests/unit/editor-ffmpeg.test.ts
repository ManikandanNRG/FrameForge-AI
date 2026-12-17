import { describe, expect, it } from "vitest";
import {
  TimelineSchema,
  validateTimeline,
  emptyTimeline,
  itemDurationSeconds,
} from "@/lib/edit/timeline";
import { buildAtempoChain, buildTimelineFfmpegArgs } from "@/lib/edit/ffmpeg";

describe("CapCut Multi-Track Editor Schema & FFmpeg Filter Builder", () => {
  it("stays backwards-compatible with legacy Timeline JSON missing CapCut extensions", () => {
    const legacy = {
      schemaVersion: 1,
      frameRate: 24,
      width: 1080,
      height: 1920,
      tracks: [
        {
          id: "track-video-1",
          type: "VIDEO",
          items: [
            {
              id: "clip-1",
              mediaId: "m-1",
              storagePath: "D:/media/clip1.mp4",
              timelineStartFrames: 0,
              sourceInFrames: 0,
              sourceOutFrames: 120,
            },
          ],
        },
        { id: "track-audio-1", type: "AUDIO", items: [] },
      ],
    };

    const parsed = TimelineSchema.parse(legacy);
    const clip = parsed.tracks[0]!.items[0]!;
    expect(clip.speed).toBe(1);
    expect(clip.fitMode).toBe("contain");
    expect(clip.loop).toBe(false);
    expect(validateTimeline(parsed).valid).toBe(true);
    expect(itemDurationSeconds(clip, 24)).toBeCloseTo(5.0, 3);
  });

  it("chains FFmpeg atempo stages safely across 0.25x to 4.0x speeds", () => {
    expect(buildAtempoChain(1)).toBe("");
    expect(buildAtempoChain(0.25)).toBe(",atempo=0.5,atempo=0.5000");
    expect(buildAtempoChain(3)).toBe(",atempo=2.0,atempo=1.5000");
    expect(buildAtempoChain(4)).toBe(",atempo=2.0,atempo=2.0000");
  });

  it("validates TEXT track rules cleanly", () => {
    const tl = emptyTimeline(30, 1080, 1920);
    const textTrack = tl.tracks.find((t) => t.type === "TEXT")!;
    textTrack.items.push({
      id: "txt-1",
      mediaId: "t-1",
      storagePath: "",
      timelineStartFrames: 0,
      sourceInFrames: 0,
      sourceOutFrames: 90,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 1,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 0,
      fadeOutFrames: 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: false,
      mediaKind: "text",
      textContent: "Wait till the end!",
    });
    expect(validateTimeline(tl).valid).toBe(true);

    textTrack.items[0]!.textContent = "   ";
    expect(validateTimeline(tl).valid).toBe(false);
  });

  it("builds filter_complex merging muted V1 + looped Song AUDIO + speed + eq + drawtext", () => {
    const tl = emptyTimeline(30, 1080, 1920);
    tl.tracks[0]!.items.push({
      id: "v1",
      mediaId: "mv1",
      storagePath: "D:/media/sketch.mp4",
      timelineStartFrames: 0,
      sourceInFrames: 0,
      sourceOutFrames: 300,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 0, // User muted original audio to use only song!
      speed: 2,
      fitMode: "cover",
      fadeInFrames: 15,
      fadeOutFrames: 15,
      brightness: 0.1,
      contrast: 1.2,
      saturation: 1.3,
      loop: false,
      mediaKind: "video",
    });
    tl.tracks[1]!.items.push({
      id: "a1",
      mediaId: "ma1",
      storagePath: "D:/media/tamil-song.mp3",
      timelineStartFrames: 0,
      sourceInFrames: 0,
      sourceOutFrames: 150,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 0.9,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 15,
      fadeOutFrames: 30,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: true,
      mediaKind: "audio",
    });
    tl.tracks[2]!.items.push({
      id: "t1",
      mediaId: "mt1",
      storagePath: "",
      timelineStartFrames: 0,
      sourceInFrames: 0,
      sourceOutFrames: 90,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 1,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 0,
      fadeOutFrames: 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: false,
      mediaKind: "text",
      textContent: "Ajith Sketch",
    });

    const { args, totalDurationSeconds } = buildTimelineFfmpegArgs(
      tl,
      { outputPath: "D:/media/final-out.mp4" },
      [true],
    );

    expect(totalDurationSeconds).toBeCloseTo(5.0, 2); // 300f @ 30fps / 2x speed = 5s
    expect(args).toContain("-stream_loop");
    const filterIdx = args.indexOf("-filter_complex");
    expect(filterIdx).toBeGreaterThan(-1);
    const fc = args[filterIdx + 1]!;
    expect(fc).toContain("setpts=(PTS-STARTPTS)/2.0000");
    expect(fc).toContain("eq=brightness=0.10:contrast=1.20:saturation=1.30");
    expect(fc).toContain("drawtext=text='Ajith Sketch'");
    expect(fc).toContain("anullsrc=channel_layout=stereo");
    expect(fc).toContain("amix=inputs=2:duration=first");
  });
});
