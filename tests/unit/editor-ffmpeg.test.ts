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

  it("clamps long unlooped audio tracks to remaining video duration and mixes extra A2 tracks", () => {
    const tl = emptyTimeline(30, 1080, 1920);
    tl.tracks[0]!.items.push({
      id: "v1",
      mediaId: "mv1",
      storagePath: "D:/media/sketch.mp4",
      timelineStartFrames: 0,
      sourceInFrames: 0,
      sourceOutFrames: 1500, // 50s
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 0,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 0,
      fadeOutFrames: 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: false,
      mediaKind: "video",
    });
    // Long 326s MP3 trimmed from 18s onward on A1
    tl.tracks[1]!.items.push({
      id: "a1",
      mediaId: "ma1",
      storagePath: "D:/media/long-song.mp3",
      timelineStartFrames: 0,
      sourceInFrames: 540, // 18s
      sourceOutFrames: 9780, // 326s
      sourceDurationFrames: 9780,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 0.85,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 0,
      fadeOutFrames: 30,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: false,
      mediaKind: "audio",
    });
    // Extra A2 SFX track dropped at bottom
    tl.tracks.push({
      id: "track-audio-2",
      type: "AUDIO",
      items: [
        {
          id: "a2",
          mediaId: "ma2",
          storagePath: "D:/media/sfx.wav",
          timelineStartFrames: 300, // 10s
          sourceInFrames: 0,
          sourceOutFrames: 150, // 5s
          layer: 0,
          transitionIn: null,
          transitionOut: null,
          transitionDurationFrames: 0,
          volume: 0.6,
          speed: 1,
          fitMode: "contain",
          fadeInFrames: 0,
          fadeOutFrames: 0,
          brightness: 0,
          contrast: 1,
          saturation: 1,
          loop: false,
          mediaKind: "audio",
        },
      ],
    });

    const parsed = TimelineSchema.parse(tl);
    const { args, totalDurationSeconds } = buildTimelineFfmpegArgs(parsed, { outputPath: "D:/media/out.mp4" }, [false]);
    expect(totalDurationSeconds).toBeCloseTo(50.0, 2);
    const fc = args[args.indexOf("-filter_complex") + 1]!;
    expect(fc).toContain("atrim=start=18.000:end=68.000"); // 18s + 50s video span!
    expect(fc).toContain("adelay=10000|10000");
    expect(fc).toContain("amix=inputs=3:duration=first");

    // Verify stray split audio clip sitting past video end (e.g. 145s on 50s video) is safely skipped
    parsed.tracks[1]!.items.push({
      id: "a-stray",
      mediaId: "ma3",
      storagePath: "D:/media/stray-part.mp3",
      timelineStartFrames: 4350, // 145s > 50s video end
      sourceInFrames: 4350,
      sourceOutFrames: 9780,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 0.85,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 0,
      fadeOutFrames: 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: false,
      mediaKind: "audio",
    });
    const res2 = buildTimelineFfmpegArgs(parsed, { outputPath: "D:/media/out2.mp4" }, [false]);
    expect(res2.args).not.toContain("D:/media/stray-part.mp3");
  });
});
