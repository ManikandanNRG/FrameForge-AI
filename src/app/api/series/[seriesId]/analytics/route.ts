import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  AnalyticsMetricsSchema,
  getSeriesAnalyticsComparison,
  previewAnalyticsCsv,
  saveEpisodeAnalyticsTx,
  type CsvEpisodeCandidate,
} from "@/lib/analytics/service";

const csvPreviewSchema = z.object({
  mode: z.literal("CSV_PREVIEW"),
  csvText: z.string().min(1).max(2_000_000),
});

const csvCommitRowSchema = z.object({
  projectId: z.string().min(1),
  youtubeVideoId: z.string().max(64).nullable().optional(),
  videoTitle: z.string().max(300).nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  metrics: AnalyticsMetricsSchema,
  overwriteExisting: z.boolean().default(false),
  allowDuplicate: z.boolean().default(false),
});

const csvCommitSchema = z.object({
  mode: z.literal("CSV_COMMIT"),
  sourceFilename: z.string().max(255).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  rows: z.array(csvCommitRowSchema).min(1).max(200),
});

const seriesPostSchema = z.discriminatedUnion("mode", [
  csvPreviewSchema,
  csvCommitSchema,
]);

/**
 * GET /api/series/[seriesId]/analytics
 * Returns batched comparison metrics, 7-dimension pattern buckets, observations,
 * and recommendations strictly grounded in actual recorded episode metrics.
 */
export const GET = apiHandler(async (_req, ctx) => {
  const ownerId = await requireUserId();
  const { seriesId } = await ctx.params;

  const series = await prisma.series.findUnique({ where: { id: seriesId as string } });
  if (!series) throw notFound("Series not found");
  if (series.ownerId !== ownerId) throw forbidden();

  const comparison = await getSeriesAnalyticsComparison(series.id);
  return { comparison };
});

/**
 * POST /api/series/[seriesId]/analytics
 * Supports two-step CSV ingestion:
 *  - mode="CSV_PREVIEW": normalizes YouTube headers, validates rows, detects duplicates/conflicts, suggests episode matches without mutating DB.
 *  - mode="CSV_COMMIT": verifies every matched projectId belongs to this series & owner, commits validated rows safely inside transactions.
 */
export const POST = apiHandler(async (req, ctx) => {
  const ownerId = await requireUserId();
  const { seriesId } = await ctx.params;

  const series = await prisma.series.findUnique({ where: { id: seriesId as string } });
  if (!series) throw notFound("Series not found");
  if (series.ownerId !== ownerId) throw forbidden();

  let rawBody: unknown;
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file") as File | null;
    if (!file) throw badRequest("CSV file is required");
    if (file.size <= 0 || file.size > 2_000_000) {
      throw badRequest("CSV file must be between 1 byte and 2 MB.");
    }
    const text = await file.text();
    rawBody = { mode: "CSV_PREVIEW", csvText: text };
  } else {
    rawBody = await req.json().catch(() => ({}));
  }

  const parsed = seriesPostSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw badRequest("Invalid series analytics request", parsed.error.issues);
  }

  if (parsed.data.mode === "CSV_PREVIEW") {
    const comp = await getSeriesAnalyticsComparison(series.id);
    const candidates: CsvEpisodeCandidate[] = comp.episodes.map((ep) => ({
      projectId: ep.projectId,
      title: ep.title,
      episodeNumber: ep.episodeNumber,
      existingYoutubeVideoId: ep.analytics?.metadata.youtubeVideoId ?? null,
      existingSignature: ep.analytics?.metadata.importSignature ?? null,
      hasExistingAnalytics: ep.hasAnalytics,
    }));

    const preview = previewAnalyticsCsv(parsed.data.csvText, candidates);
    return {
      mode: "CSV_PREVIEW",
      preview,
      episodes: comp.episodes.map((ep) => ({
        projectId: ep.projectId,
        episodeNumber: ep.episodeNumber,
        title: ep.title,
        hasAnalytics: ep.hasAnalytics,
      })),
    };
  }

  // CSV_COMMIT — strictly validate every row's target projectId belongs to this Series & Owner
  const seriesEpisodes = await prisma.project.findMany({
    where: { seriesId: series.id, ownerId },
    select: { id: true, title: true },
  });
  const allowedIds = new Set(seriesEpisodes.map((e) => e.id));

  for (const row of parsed.data.rows) {
    if (!allowedIds.has(row.projectId)) {
      throw forbidden(
        `Project ${row.projectId} does not belong to series ${series.title} owned by you.`,
      );
    }
  }

  const results: Array<{
    projectId: string;
    status: "CREATED" | "UPDATED" | "DUPLICATE_SKIPPED" | "CONFLICT_SKIPPED";
    versionNumber?: number;
    message?: string;
  }> = [];

  for (const row of parsed.data.rows) {
    try {
      const saved = await saveEpisodeAnalyticsTx({
        projectId: row.projectId,
        userId: ownerId,
        input: {
          metrics: row.metrics,
          publishedAt: row.publishedAt ?? null,
          youtubeVideoId: row.youtubeVideoId ?? null,
          recordedTitle: row.videoTitle ?? null,
          importMethod: "CSV",
          sourceFilename: parsed.data.sourceFilename ?? "youtube-analytics.csv",
          notes: parsed.data.notes ?? null,
          allowOverwrite: row.overwriteExisting,
          allowDuplicate: row.allowDuplicate,
        },
      });
      results.push({
        projectId: row.projectId,
        status: saved.status,
        versionNumber: saved.versionNumber,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AppError" && (err as { status?: number }).status === 409) {
        results.push({
          projectId: row.projectId,
          status: "CONFLICT_SKIPPED",
          message: err.message,
        });
      } else {
        throw err;
      }
    }
  }

  const comparison = await getSeriesAnalyticsComparison(series.id);
  return {
    mode: "CSV_COMMIT",
    results,
    comparison,
  };
});
