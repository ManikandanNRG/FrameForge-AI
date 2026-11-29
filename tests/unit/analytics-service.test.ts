import { describe, expect, it } from "vitest";
import {
  classifyTitleApproach,
  computeAnalyticsSignature,
  computeSeriesAnalyticsComparison,
  emptyAnalyticsMetrics,
  parseDurationCellSeconds,
  previewAnalyticsCsv,
  type CsvEpisodeCandidate,
  type EpisodeComparisonItem,
} from "@/lib/analytics/service";

describe("Phase 7 — Analytics CSV Parser & Empirical Comparison", () => {
  it("parses durations cleanly across raw seconds, MM:SS, and HH:MM:SS formats", () => {
    expect(parseDurationCellSeconds("34")).toBe(34);
    expect(parseDurationCellSeconds("0:42")).toBe(42);
    expect(parseDurationCellSeconds("1:15")).toBe(75);
    expect(parseDurationCellSeconds("00:01:05")).toBe(65);
    expect(parseDurationCellSeconds("-")).toBeNull();
    expect(parseDurationCellSeconds("bad-time")).toBeNaN();
  });

  it("normalizes YouTube Studio CSV aliases, skips Total row, preserves missing metrics as null, and flags conflicts/duplicates/errors", () => {
    const existingMetrics = {
      ...emptyAnalyticsMetrics(),
      views: 15000,
      subscribersGained: 120,
      viewedPercent: 72.5,
      likes: 850,
    };
    const existingSig = computeAnalyticsSignature(existingMetrics, "vid_ep1", "2026-11-20");

    const candidates: CsvEpisodeCandidate[] = [
      {
        projectId: "proj-1",
        title: "Nokia 3310 Into Glass Kothu Parotta",
        episodeNumber: 1,
        existingYoutubeVideoId: "vid_ep1",
        existingSignature: existingSig,
        hasExistingAnalytics: true,
      },
      {
        projectId: "proj-2",
        title: "Mechanical Keyboard Into Neon Sushi",
        episodeNumber: 2,
        existingYoutubeVideoId: null,
        existingSignature: "old-sig-diff",
        hasExistingAnalytics: true,
      },
      {
        projectId: "proj-3",
        title: "Vintage Watch Into Clockwork Biryani",
        episodeNumber: 3,
        existingYoutubeVideoId: null,
        existingSignature: null,
        hasExistingAnalytics: false,
      },
    ];

    const csv = [
      "Content,Video title,Video publish time,Views,Subscribers gained,Viewed (vs. swiped away) (%),Likes,Random Custom Col,CTR",
      "Total,,,,15000,120,,,",
      "vid_ep1,Nokia 3310 Into Glass Kothu Parotta,2026-11-20,15000,120,72.5%,850,foo,5.2%",
      ",Episode 2 - Mechanical Keyboard Into Neon Sushi,,28400,240,81.0%,1900,bar,6.1%",
      ",Vintage Watch Into Clockwork Biryani,,9200,,64.0%,410,baz,4.0%",
      ",Unknown Mystery Video,,not-a-number,,145%,10,qux,1.0%",
    ].join("\n");

    const preview = previewAnalyticsCsv(csv, candidates);

    expect(preview.unsupportedColumns).toContain("Random Custom Col");
    expect(preview.ambiguousColumns).toContain("CTR");

    // Row 1: Total skipped
    expect(preview.rows[0].status).toBe("SKIPPED_TOTAL");

    // Row 2: Duplicate snapshot detected
    expect(preview.rows[1].suggestedProjectId).toBe("proj-1");
    expect(preview.rows[1].matchConfidence).toBe("EXACT_VIDEO_ID");
    expect(preview.rows[1].status).toBe("DUPLICATE");

    // Row 3: Conflict with existing episode analytics
    expect(preview.rows[2].suggestedProjectId).toBe("proj-2");
    expect(preview.rows[2].status).toBe("CONFLICT_EXISTING");
    expect(preview.rows[2].metrics.views).toBe(28400);
    // Omitted Shown in feed stays null, never synthesized or 0!
    expect(preview.rows[2].metrics.shownInFeed).toBeNull();
    expect(preview.rows[2].metrics.swipedAwayPercent).toBeNull();

    // Row 4: Ready new episode import with missing subscribers kept null
    expect(preview.rows[3].suggestedProjectId).toBe("proj-3");
    expect(preview.rows[3].status).toBe("READY");
    expect(preview.rows[3].metrics.subscribersGained).toBeNull();

    // Row 5: Invalid numeric & >100% percentage flagged
    expect(preview.rows[4].status).toBe("INVALID");
    expect(preview.rows[4].validationErrors.length).toBeGreaterThanOrEqual(2);
  });

  it("aggregates comparison metrics using only non-null recorded values and flags insufficient samples without predictions", () => {
    const baseDims = {
      workflowModule: "inedible-kitchen",
      openingHookType: "PHYSICAL_IMPACT_SLAM",
      openingHookSummary: "Cleaver slam on board",
      objectCategory: "Electronics",
      transformationConcept: "Crystal extrusion",
      finalReveal: "Quartz Biryani",
      thumbnailConcept: "EXTREME_MACRO_TRANSFORMATION",
      titleApproach: classifyTitleApproach("How 1 Keyboard Turned Into Biryani?"),
      durationSeconds: 38,
      durationBucket: "26-45s (Standard Short)",
    };

    const episodes: EpisodeComparisonItem[] = [
      {
        projectId: "p1",
        episodeNumber: 1,
        title: "Ep 1",
        status: "COMPLETED",
        workflowModule: "inedible-kitchen",
        hasAnalytics: true,
        isArchived: false,
        versionNumber: 1,
        dimensions: { ...baseDims, thumbnailConcept: "EXTREME_MACRO_TRANSFORMATION" },
        analytics: {
          snapshotId: "s1",
          dimensions: { ...baseDims, thumbnailConcept: "EXTREME_MACRO_TRANSFORMATION" },
          metadata: {
            recordedAt: "2026-11-28T00:00:00Z",
            publishedAt: null,
            youtubeVideoId: null,
            recordedTitle: null,
            importMethod: "MANUAL",
            sourceFilename: null,
            importSignature: "sig1",
            notes: null,
          },
          metrics: {
            ...emptyAnalyticsMetrics(),
            views: 30000,
            viewedPercent: null, // Intentionally missing! Should NOT count as 0!
          },
        },
      },
      {
        projectId: "p2",
        episodeNumber: 2,
        title: "Ep 2",
        status: "COMPLETED",
        workflowModule: "inedible-kitchen",
        hasAnalytics: true,
        isArchived: false,
        versionNumber: 1,
        dimensions: {
          ...baseDims,
          thumbnailConcept: "CHARACTER_PRESENTATION",
          openingHookType: "SENSORY_COOK_TEASE",
        },
        analytics: {
          snapshotId: "s2",
          dimensions: {
            ...baseDims,
            thumbnailConcept: "CHARACTER_PRESENTATION",
            openingHookType: "SENSORY_COOK_TEASE",
          },
          metadata: {
            recordedAt: "2026-11-29T00:00:00Z",
            publishedAt: null,
            youtubeVideoId: null,
            recordedTitle: null,
            importMethod: "MANUAL",
            sourceFilename: null,
            importSignature: "sig2",
            notes: null,
          },
          metrics: {
            ...emptyAnalyticsMetrics(),
            views: 10000,
            viewedPercent: 60,
          },
        },
      },
      {
        projectId: "p3",
        episodeNumber: 3,
        title: "Ep 3 (Unpublished)",
        status: "ACTIVE",
        workflowModule: "inedible-kitchen",
        hasAnalytics: false,
        isArchived: false,
        versionNumber: 0,
        dimensions: baseDims,
        analytics: null,
      },
    ];

    const comp = computeSeriesAnalyticsComparison({
      scope: "SERIES",
      seriesId: "ser-1",
      seriesTitle: "Test Series",
      episodes,
    });

    expect(comp.totalEpisodes).toBe(3);
    expect(comp.episodesWithAnalytics).toBe(2);

    const macroBucket = comp.patterns.thumbnailConcept.find(
      (b) => b.bucketValue === "EXTREME_MACRO_TRANSFORMATION",
    );
    expect(macroBucket?.averages.views.avg).toBe(30000);
    expect(macroBucket?.averages.views.n).toBe(1);
    // Missing viewedPercent in Ep 1 remained null and n=0 (never 0%!)
    expect(macroBucket?.averages.viewedPercent.avg).toBeNull();
    expect(macroBucket?.averages.viewedPercent.n).toBe(0);
    expect(macroBucket?.isSufficientSample).toBe(false);

    expect(comp.truthfulnessNotice).toMatch(/no future view predictions or monetization guarantees/i);
    expect(comp.observations.length).toBeGreaterThan(0);
  });

  it("validates structured audienceRetention curves, rejects bad order/duplicates/ranges, and retains CSV curves", () => {
    const validPreview = previewAnalyticsCsv(
      [
        "Video title,Views,Audience retention,Retention notes",
        "Nokia 3310 Into Glass Kothu Parotta,12000,0s:100%; 3s:86%; 20s:58%,Sharp 3s hold",
      ].join("\n"),
      [
        {
          projectId: "p1",
          title: "Nokia 3310 Into Glass Kothu Parotta",
          episodeNumber: 1,
          existingYoutubeVideoId: null,
          existingSignature: null,
          hasExistingAnalytics: false,
        },
      ],
    );

    expect(validPreview.rows[0].status).toBe("READY");
    expect(validPreview.rows[0].metrics.audienceRetention).toEqual([
      { timeSeconds: 0, label: "0s", percentRemaining: 100 },
      { timeSeconds: 3, label: "3s", percentRemaining: 86 },
      { timeSeconds: 20, label: "20s", percentRemaining: 58 },
    ]);
    expect(validPreview.rows[0].metrics.retentionNotes).toBe("Sharp 3s hold");

    const invalidCurveCsv = previewAnalyticsCsv(
      [
        "Video title,Views,Audience retention",
        "Ep A,5000,0s:100%; 20s:70%; 10s:80%",
        "Ep B,5000,0s:100%; 0:00=90",
        "Ep C,5000,0s:250%",
        "Ep D,5000,0s:",
      ].join("\n"),
      [],
    );

    expect(invalidCurveCsv.rows[0].status).toBe("INVALID");
    expect(invalidCurveCsv.rows[0].validationErrors[0]).toMatch(/strictly increasing/i);

    expect(invalidCurveCsv.rows[1].status).toBe("INVALID");
    expect(invalidCurveCsv.rows[1].validationErrors[0]).toMatch(/Duplicate retention timestamp/i);

    expect(invalidCurveCsv.rows[2].status).toBe("INVALID");
    expect(invalidCurveCsv.rows[2].validationErrors[0]).toMatch(/between 0 and 200/i);

    expect(invalidCurveCsv.rows[3].status).toBe("INVALID");
    expect(invalidCurveCsv.rows[3].validationErrors[0]).toMatch(/Incomplete retention point/i);
  });
});
