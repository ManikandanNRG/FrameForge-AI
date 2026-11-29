import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockAuth = vi.hoisted(() => ({ userId: "" }));

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockAuth.userId,
}));

import { prisma } from "@/lib/db/client";
import {
  GET as getOriginality,
  POST as postOriginality,
} from "@/app/api/projects/[projectId]/originality/route";
import {
  DELETE as deleteAnalytics,
  GET as getProjectAnalytics,
  POST as postProjectAnalytics,
} from "@/app/api/projects/[projectId]/analytics/route";
import {
  GET as getSeriesAnalytics,
  POST as postSeriesAnalytics,
} from "@/app/api/series/[seriesId]/analytics/route";

describe("Phase 7 — Originality & Analytics API Contract", () => {
  let ownerId = "";
  let intruderId = "";
  let seriesId = "";
  let ep1Id = "";
  let ep2Id = "";
  let otherSeriesProjId = "";

  beforeAll(async () => {
    const owner = await prisma.user.upsert({
      where: { email: "phase7-owner@local" },
      update: {},
      create: { email: "phase7-owner@local", displayName: "Phase 7 Owner" },
    });
    ownerId = owner.id;
    mockAuth.userId = ownerId;

    const intruder = await prisma.user.upsert({
      where: { email: "phase7-intruder@local" },
      update: {},
      create: { email: "phase7-intruder@local", displayName: "Phase 7 Intruder" },
    });
    intruderId = intruder.id;

    const series = await prisma.series.create({
      data: {
        ownerId,
        slug: `phase7-series-${Date.now()}`,
        title: "Phase 7 Culinary Lab",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        workflowModule: "inedible-kitchen",
      },
    });
    seriesId = series.id;

    const ep1 = await prisma.project.create({
      data: {
        ownerId,
        seriesId,
        episodeNumber: 1,
        title: "Cast Iron Compass Pastry",
        sourceIdea: "Brass maritime compass into caramelized puff pastry",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 36,
      },
    });
    ep1Id = ep1.id;

    await prisma.scene.create({
      data: {
        projectId: ep1Id,
        sceneNumber: 1,
        heading: "HOOK",
        actionSummary: "Jeweler chisel cracks brass compass bezel smoothly",
      },
    });

    const ep2 = await prisma.project.create({
      data: {
        ownerId,
        seriesId,
        episodeNumber: 2,
        title: "Porcelain Violin Noodles",
        sourceIdea: "Antique violin strings and spruce bridge into crimson broth noodles",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 22,
      },
    });
    ep2Id = ep2.id;

    await prisma.scene.create({
      data: {
        projectId: ep2Id,
        sceneNumber: 1,
        heading: "HOOK",
        actionSummary: "Tuning peg snap followed by violin resin shatter across marble block",
      },
    });

    const rogueProj = await prisma.project.create({
      data: {
        ownerId: intruderId,
        title: "Intruder Private Film",
        sourceIdea: "Private story",
      },
    });
    otherSeriesProjId = rogueProj.id;
  });

  afterAll(async () => {
    await prisma.project.deleteMany({
      where: { id: { in: [ep1Id, ep2Id, otherSeriesProjId].filter(Boolean) } },
    }).catch(() => {});
    if (seriesId) {
      await prisma.series.deleteMany({ where: { id: seriesId } }).catch(() => {});
    }
  });

  it("evaluates originality read-only on GET and saves versioned ORIGINALITY_REPORT on POST", async () => {
    mockAuth.userId = ownerId;
    const getRes = await getOriginality(
      new NextRequest(`http://localhost/api/projects/${ep2Id}/originality`),
      { params: Promise.resolve({ projectId: ep2Id }) },
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.data.versionNumber).toBe(0);
    expect(getJson.data.liveEvaluation.comparedEpisodeCount).toBe(1);

    const postRes = await postOriginality(
      new NextRequest(`http://localhost/api/projects/${ep2Id}/originality`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersionNumber: 0 }),
      }),
      { params: Promise.resolve({ projectId: ep2Id }) },
    );
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json();
    expect(postJson.data.versionNumber).toBe(1);
    expect(postJson.data.report.checks.length).toBeGreaterThanOrEqual(6);

    // Concurrent check fails cleanly on stale expectedVersionNumber
    const staleRes = await postOriginality(
      new NextRequest(`http://localhost/api/projects/${ep2Id}/originality`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersionNumber: 0 }),
      }),
      { params: Promise.resolve({ projectId: ep2Id }) },
    );
    expect(staleRes.status).toBe(409);
  });

  it("enforces manual analytics overwrite protection, CSV preview/commit, and history-preserving archive delete", async () => {
    mockAuth.userId = ownerId;

    // 1. Save Ep 1 manual metrics
    const createRes = await postProjectAnalytics(
      new NextRequest(`http://localhost/api/projects/${ep1Id}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metrics: { views: 14000, viewedPercent: 71.2, avgViewDurationSeconds: 31 },
          youtubeVideoId: "yt_ep1",
          importMethod: "MANUAL",
        }),
      }),
      { params: Promise.resolve({ projectId: ep1Id }) },
    );
    expect(createRes.status).toBe(200);
    const createJson = await createRes.json();
    expect(createJson.data.versionNumber).toBe(1);

    // 2. Reject silent overwrite without allowOverwrite=true
    const conflictRes = await postProjectAnalytics(
      new NextRequest(`http://localhost/api/projects/${ep1Id}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metrics: { views: 19000, viewedPercent: 75.0 },
          youtubeVideoId: "yt_ep1",
          importMethod: "MANUAL",
        }),
      }),
      { params: Promise.resolve({ projectId: ep1Id }) },
    );
    expect(conflictRes.status).toBe(409);

    // 3. Explicit overwrite creates v2 cleanly
    const overwriteRes = await postProjectAnalytics(
      new NextRequest(`http://localhost/api/projects/${ep1Id}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metrics: { views: 19000, viewedPercent: 75.0 },
          youtubeVideoId: "yt_ep1",
          importMethod: "MANUAL",
          expectedVersionNumber: 1,
          allowOverwrite: true,
        }),
      }),
      { params: Promise.resolve({ projectId: ep1Id }) },
    );
    expect(overwriteRes.status).toBe(200);
    expect((await overwriteRes.json()).data.versionNumber).toBe(2);

    // 4. Series CSV Preview & Commit for Ep 2
    const csvText = [
      "Content,Video title,Views,Viewed (vs. swiped away) (%),Average view duration,Likes",
      "yt_ep2,Porcelain Violin Noodles,42000,82.5%,0:24,3100",
    ].join("\n");

    const previewRes = await postSeriesAnalytics(
      new NextRequest(`http://localhost/api/series/${seriesId}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "CSV_PREVIEW", csvText }),
      }),
      { params: Promise.resolve({ seriesId }) },
    );
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json();
    expect(previewJson.data.preview.rows[0].suggestedProjectId).toBe(ep2Id);
    expect(previewJson.data.preview.rows[0].metrics.avgViewDurationSeconds).toBe(24);

    const commitRes = await postSeriesAnalytics(
      new NextRequest(`http://localhost/api/series/${seriesId}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "CSV_COMMIT",
          sourceFilename: "yt-export.csv",
          rows: [
            {
              projectId: ep2Id,
              youtubeVideoId: "yt_ep2",
              videoTitle: "Porcelain Violin Noodles",
              metrics: previewJson.data.preview.rows[0].metrics,
            },
          ],
        }),
      }),
      { params: Promise.resolve({ seriesId }) },
    );
    expect(commitRes.status).toBe(200);
    const commitJson = await commitRes.json();
    expect(commitJson.data.comparison.episodesWithAnalytics).toBe(2);

    // 5. Reject CSV_COMMIT targeting non-series/other-owner projectId
    const crossOwnerCommit = await postSeriesAnalytics(
      new NextRequest(`http://localhost/api/series/${seriesId}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "CSV_COMMIT",
          rows: [
            {
              projectId: otherSeriesProjId,
              metrics: previewJson.data.preview.rows[0].metrics,
            },
          ],
        }),
      }),
      { params: Promise.resolve({ seriesId }) },
    );
    expect(crossOwnerCommit.status).toBe(403);

    // 6. Explicit soft-archive DELETE keeps historical ArtifactVersion snapshots intact
    const delRes = await deleteAnalytics(
      new NextRequest(`http://localhost/api/projects/${ep1Id}/analytics`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Reset test baseline", expectedVersionNumber: 2 }),
      }),
      { params: Promise.resolve({ projectId: ep1Id }) },
    );
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json();
    expect(delJson.data.archived).toBe(true);
    expect(delJson.data.versionNumber).toBe(3);

    const historyRes = await getProjectAnalytics(
      new NextRequest(`http://localhost/api/projects/${ep1Id}/analytics?includeHistory=true`),
      { params: Promise.resolve({ projectId: ep1Id }) },
    );
    const historyJson = await historyRes.json();
    expect(historyJson.data.versionSummaries).toHaveLength(3);

    // 7. Cross-owner access blocked cleanly
    mockAuth.userId = intruderId;
    const forbiddenSeries = await getSeriesAnalytics(
      new NextRequest(`http://localhost/api/series/${seriesId}/analytics`),
      { params: Promise.resolve({ seriesId }) },
    );
    expect(forbiddenSeries.status).toBe(403);
  });
});
