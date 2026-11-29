"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Archive,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Info,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  TrendingUp,
  Upload,
} from "lucide-react";

interface RetentionDraftRow {
  timeInput: string;
  percentInput: string;
}

interface ParsedRetentionPoint {
  timeSeconds?: number;
  label: string;
  percentRemaining: number;
}

function parseClientRetentionTime(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  const secMatch = t.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?$/);
  if (secMatch) {
    const val = Number(secMatch[1]);
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : null;
  }
  const colonMatch = t.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (colonMatch) {
    const first = Number(colonMatch[1]);
    const second = Number(colonMatch[2]);
    const third = colonMatch[3] !== undefined ? Number(colonMatch[3]) : null;
    return third !== null ? first * 3600 + second * 60 + third : first * 60 + second;
  }
  return null;
}

function buildValidatedRetentionCurve(rows: RetentionDraftRow[]): {
  points: ParsedRetentionPoint[] | null;
  error: string | null;
} {
  const nonEmpty = rows.filter(
    (r) => r.timeInput.trim().length > 0 || r.percentInput.trim().length > 0,
  );
  if (nonEmpty.length === 0) return { points: null, error: null };

  const points: ParsedRetentionPoint[] = [];
  const seenLabels = new Set<string>();
  const seenTimes = new Set<number>();
  let prevTime: number | null = null;

  for (let i = 0; i < nonEmpty.length; i += 1) {
    const row = nonEmpty[i];
    const label = row.timeInput.trim();
    const pctStr = row.percentInput.trim();
    if (!label || !pctStr) {
      return {
        points: null,
        error: `Retention row #${i + 1} is incomplete (both time and % remaining are required).`,
      };
    }
    const normLabel = label.toLowerCase();
    if (seenLabels.has(normLabel)) {
      return { points: null, error: `Duplicate retention time "${label}".` };
    }
    seenLabels.add(normLabel);

    const pct = Number(pctStr.replace(/%$/, ""));
    if (!Number.isFinite(pct) || pct < 0 || pct > 200) {
      return {
        points: null,
        error: `Retention percentage at "${label}" must be between 0 and 200.`,
      };
    }

    const timeSec = parseClientRetentionTime(label);
    if (timeSec !== null) {
      if (seenTimes.has(timeSec)) {
        return { points: null, error: `Duplicate retention timestamp at ${timeSec}s.` };
      }
      if (prevTime !== null && timeSec <= prevTime) {
        return {
          points: null,
          error: `Retention timestamps must increase monotonically (${timeSec}s came after ${prevTime}s).`,
        };
      }
      seenTimes.add(timeSec);
      prevTime = timeSec;
    }

    points.push({
      ...(timeSec !== null ? { timeSeconds: timeSec } : {}),
      label,
      percentRemaining: Math.round(pct * 100) / 100,
    });
  }

  return { points, error: null };
}

function summarizeRetention(points: ParsedRetentionPoint[] | null | undefined): string {
  if (!points || points.length === 0) return "—";
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length === 1) return `${first.label}: ${first.percentRemaining}%`;
  return `${first.label}: ${first.percentRemaining}% → ${last.label}: ${last.percentRemaining}% (${points.length} pts)`;
}

interface MetricsFormState {
  views: string;
  subscribersGained: string;
  shownInFeed: string;
  viewedPercent: string;
  swipedAwayPercent: string;
  avgViewDurationSeconds: string;
  avgPercentageViewed: string;
  likes: string;
  comments: string;
  retentionNotes: string;
  trafficSourcesText: string;
  youtubeVideoId: string;
  recordedTitle: string;
  notes: string;
}

function emptyFormState(): MetricsFormState {
  return {
    views: "",
    subscribersGained: "",
    shownInFeed: "",
    viewedPercent: "",
    swipedAwayPercent: "",
    avgViewDurationSeconds: "",
    avgPercentageViewed: "",
    likes: "",
    comments: "",
    retentionNotes: "",
    trafficSourcesText: "",
    youtubeVideoId: "",
    recordedTitle: "",
    notes: "",
  };
}

function toOptInt(val: string): number | null {
  const t = val.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function toOptNum(val: string): number | null {
  const t = val.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseTrafficInput(text: string): Record<string, number> | null {
  const t = text.trim();
  if (!t) return null;
  const out: Record<string, number> = {};
  for (const seg of t.split(";").map((s) => s.trim()).filter(Boolean)) {
    const idx = seg.lastIndexOf(":");
    if (idx > 0) {
      const k = seg.slice(0, idx).trim();
      const v = Number(seg.slice(idx + 1).trim());
      if (k && Number.isFinite(v) && v >= 0) out[k] = v;
    } else {
      out[seg] = 100;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function formatNullableMetric(v: number | null | undefined, suffix = ""): string {
  if (v === null || v === undefined) return "—";
  return `${v.toLocaleString()}${suffix}`;
}

export function AnalyticsAndComparisonHub({
  projectId,
  seriesId,
  projectTitle,
}: {
  projectId: string;
  seriesId: string | null;
  projectTitle: string;
}) {
  const [tab, setTab] = useState<"manual" | "csv" | "compare">("manual");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [doc, setDoc] = useState<any>(null);
  const [versionNumber, setVersionNumber] = useState(0);
  const [versionSummaries, setVersionSummaries] = useState<any[]>([]);
  const [dimensions, setDimensions] = useState<any>(null);
  const [comparison, setComparison] = useState<any>(null);
  const [form, setForm] = useState<MetricsFormState>(emptyFormState);
  const [retentionRows, setRetentionRows] = useState<RetentionDraftRow[]>([]);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [needsOverwritePrompt, setNeedsOverwritePrompt] = useState(false);

  // CSV Import State
  const [csvText, setCsvText] = useState("");
  const [csvFilename, setCsvFilename] = useState("youtube-studio-export.csv");
  const [csvPreview, setCsvPreview] = useState<any>(null);
  const [rowMatches, setRowMatches] = useState<Record<number, string>>({});
  const [rowOverwrites, setRowOverwrites] = useState<Record<number, boolean>>({});
  const [csvCommitResults, setCsvCommitResults] = useState<any[] | null>(null);

  // Pattern dimension tab
  const [activeDim, setActiveDim] = useState<
    | "openingHookType"
    | "objectCategory"
    | "transformationConcept"
    | "finalReveal"
    | "thumbnailConcept"
    | "titleApproach"
    | "durationBucket"
  >("thumbnailConcept");

  async function loadAll() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const r = await fetch(
        `/api/projects/${projectId}/analytics?includeHistory=true&includeComparison=true`,
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrorMsg(d.error?.message || "Failed to load episode analytics");
        return;
      }
      const payload = d.data || d;
      setDoc(payload.document);
      setVersionNumber(payload.versionNumber ?? 0);
      setVersionSummaries(payload.versionSummaries ?? []);
      setDimensions(payload.extractedDimensions ?? null);
      setComparison(payload.comparison ?? null);

      const cur = payload.document?.current;
      if (cur && !payload.document?.isArchived) {
        const m = cur.metrics || {};
        const md = cur.metadata || {};
        setForm({
          views: m.views ?? "",
          subscribersGained: m.subscribersGained ?? "",
          shownInFeed: m.shownInFeed ?? "",
          viewedPercent: m.viewedPercent ?? "",
          swipedAwayPercent: m.swipedAwayPercent ?? "",
          avgViewDurationSeconds: m.avgViewDurationSeconds ?? "",
          avgPercentageViewed: m.avgPercentageViewed ?? "",
          likes: m.likes ?? "",
          comments: m.comments ?? "",
          retentionNotes: m.retentionNotes || "",
          trafficSourcesText: m.trafficSources
            ? Object.entries(m.trafficSources)
                .map(([k, v]) => `${k}:${v}`)
                .join("; ")
            : "",
          youtubeVideoId: md.youtubeVideoId || "",
          recordedTitle: md.recordedTitle || "",
          notes: md.notes || "",
        });
        setRetentionRows(
          Array.isArray(m.audienceRetention)
            ? m.audienceRetention.map((pt: any) => ({
                timeInput: pt.label || (pt.timeSeconds != null ? `${pt.timeSeconds}s` : ""),
                percentInput:
                  pt.percentRemaining !== null && pt.percentRemaining !== undefined
                    ? String(pt.percentRemaining)
                    : "",
              }))
            : [],
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [projectId]);

  async function saveManualMetrics(forceOverwrite = false) {
    setErrorMsg(null);
    setSuccessMsg(null);
    setNeedsOverwritePrompt(false);

    const validatedRetention = buildValidatedRetentionCurve(retentionRows);
    if (validatedRetention.error) {
      setErrorMsg(validatedRetention.error);
      return;
    }

    setBusy(true);
    try {
      const payload = {
        metrics: {
          views: toOptInt(String(form.views)),
          subscribersGained: toOptInt(String(form.subscribersGained)),
          shownInFeed: toOptInt(String(form.shownInFeed)),
          viewedPercent: toOptNum(String(form.viewedPercent)),
          swipedAwayPercent: toOptNum(String(form.swipedAwayPercent)),
          viewedCount: null,
          swipedAwayCount: null,
          avgViewDurationSeconds: toOptNum(String(form.avgViewDurationSeconds)),
          avgPercentageViewed: toOptNum(String(form.avgPercentageViewed)),
          audienceRetention: validatedRetention.points,
          retentionNotes: form.retentionNotes.trim() || null,
          trafficSources: parseTrafficInput(form.trafficSourcesText),
          likes: toOptInt(String(form.likes)),
          comments: toOptInt(String(form.comments)),
        },
        youtubeVideoId: form.youtubeVideoId.trim() || null,
        recordedTitle: form.recordedTitle.trim() || null,
        notes: form.notes.trim() || null,
        importMethod: "MANUAL",
        expectedVersionNumber: versionNumber,
        allowOverwrite: forceOverwrite || confirmOverwrite,
        allowDuplicate: forceOverwrite,
      };

      const r = await fetch(`/api/projects/${projectId}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 409) {
        setNeedsOverwritePrompt(true);
        setErrorMsg(
          d.error?.message ||
            "Existing metrics exist. Confirm overwrite to save a new versioned snapshot.",
        );
        return;
      }
      if (!r.ok) {
        setErrorMsg(d.error?.message || "Failed to save analytics");
        return;
      }
      setConfirmOverwrite(false);
      setSuccessMsg("Episode analytics saved cleanly as a new versioned snapshot.");
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function archiveActiveMetrics() {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/analytics`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Creator archived active metrics snapshot",
          expectedVersionNumber: versionNumber,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrorMsg(d.error?.message || "Failed to archive metrics");
        return;
      }
      setForm(emptyFormState());
      setRetentionRows([]);
      setSuccessMsg("Active analytics archived. Historical versions and audit logs remain preserved.");
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function runCsvPreview() {
    if (!seriesId || !csvText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setCsvCommitResults(null);
    try {
      const r = await fetch(`/api/series/${seriesId}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "CSV_PREVIEW", csvText }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrorMsg(d.error?.message || "CSV preview failed");
        return;
      }
      const payload = d.data || d;
      const preview = payload.preview;
      setCsvPreview(preview);
      const initialMatches: Record<number, string> = {};
      const initialOverwrites: Record<number, boolean> = {};
      for (const row of preview.rows || []) {
        if (row.suggestedProjectId) {
          initialMatches[row.rowIndex] = row.suggestedProjectId;
        }
        initialOverwrites[row.rowIndex] = false;
      }
      setRowMatches(initialMatches);
      setRowOverwrites(initialOverwrites);
    } finally {
      setBusy(false);
    }
  }

  async function commitCsvImport() {
    if (!seriesId || !csvPreview?.rows) return;
    const rowsToCommit = (csvPreview.rows as any[])
      .filter(
        (r) =>
          r.status !== "INVALID" &&
          r.status !== "SKIPPED_TOTAL" &&
          r.status !== "DUPLICATE" &&
          Boolean(rowMatches[r.rowIndex]),
      )
      .map((r) => ({
        projectId: rowMatches[r.rowIndex],
        youtubeVideoId: r.youtubeVideoId,
        videoTitle: r.videoTitle,
        publishedAt: r.publishedAt,
        metrics: r.metrics,
        overwriteExisting: Boolean(rowOverwrites[r.rowIndex]),
        allowDuplicate: false,
      }));

    if (rowsToCommit.length === 0) {
      setErrorMsg("No matched valid rows ready to import.");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const r = await fetch(`/api/series/${seriesId}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "CSV_COMMIT",
          sourceFilename: csvFilename,
          rows: rowsToCommit,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrorMsg(d.error?.message || "CSV commit failed");
        return;
      }
      const payload = d.data || d;
      setCsvCommitResults(payload.results || []);
      if (payload.comparison) setComparison(payload.comparison);
      setSuccessMsg(`Processed ${rowsToCommit.length} CSV row(s).`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  const hasActiveMetrics = Boolean(doc && !doc.isArchived && doc.current);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-blue-600" />
            <span>Performance Analytics &amp; Episode Comparison</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Record real YouTube metrics, import YouTube Studio CSV exports, and compare what actually performed across {seriesId ? "this series" : "standalone workflow episodes"}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <Link
            href={`/projects/${projectId}`}
            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
          >
            ← Overview
          </Link>
        </div>
      </div>

      {/* Truthfulness Notice */}
      <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
        <Info className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
        <span>
          {comparison?.truthfulnessNotice ||
            "Comparisons use strictly recorded metrics. Unrecorded metrics remain blank (never zero-filled) and no synthetic view predictions or monetization guarantees are generated."}
        </span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200 w-fit">
        <button
          type="button"
          onClick={() => setTab("manual")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
            tab === "manual"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          1. Episode Metrics ({projectTitle})
        </button>
        <button
          type="button"
          onClick={() => setTab("csv")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
            tab === "csv"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          2. YouTube CSV Import
        </button>
        <button
          type="button"
          onClick={() => setTab("compare")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
            tab === "compare"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          3. Comparison &amp; Insights ({comparison?.episodesWithAnalytics ?? 0}/{comparison?.totalEpisodes ?? 0})
        </button>
      </div>

      {/* TAB 1: Manual Episode Metrics */}
      {tab === "manual" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Record / Update Metrics</h2>
                <p className="text-[11px] text-slate-500">
                  Leave unrecorded metrics empty — unknown values are preserved cleanly instead of becoming zero.
                </p>
              </div>
              {versionNumber > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-700">
                  Snapshot v{versionNumber} {doc?.isArchived ? "(Archived)" : ""}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Views</span>
                <input
                  type="number"
                  min={0}
                  value={form.views}
                  onChange={(e) => setForm({ ...form, views: e.target.value })}
                  placeholder="e.g. 24500"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Subscribers Gained</span>
                <input
                  type="number"
                  value={form.subscribersGained}
                  onChange={(e) => setForm({ ...form, subscribersGained: e.target.value })}
                  placeholder="e.g. 180"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Shown in Feed</span>
                <input
                  type="number"
                  min={0}
                  value={form.shownInFeed}
                  onChange={(e) => setForm({ ...form, shownInFeed: e.target.value })}
                  placeholder="e.g. 42000"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Viewed (%)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={form.viewedPercent}
                  onChange={(e) => setForm({ ...form, viewedPercent: e.target.value })}
                  placeholder="e.g. 74.5"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Swiped Away (%)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={form.swipedAwayPercent}
                  onChange={(e) => setForm({ ...form, swipedAwayPercent: e.target.value })}
                  placeholder="e.g. 25.5"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Avg View Duration (sec)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={form.avgViewDurationSeconds}
                  onChange={(e) => setForm({ ...form, avgViewDurationSeconds: e.target.value })}
                  placeholder="e.g. 34"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Avg Percentage Viewed (%)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={300}
                  value={form.avgPercentageViewed}
                  onChange={(e) => setForm({ ...form, avgPercentageViewed: e.target.value })}
                  placeholder="e.g. 92.4"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Likes</span>
                <input
                  type="number"
                  min={0}
                  value={form.likes}
                  onChange={(e) => setForm({ ...form, likes: e.target.value })}
                  placeholder="e.g. 1420"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Comments</span>
                <input
                  type="number"
                  min={0}
                  value={form.comments}
                  onChange={(e) => setForm({ ...form, comments: e.target.value })}
                  placeholder="e.g. 64"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
            </div>

            {/* Structured Audience Retention Curve */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-800 block">
                    Structured Audience Retention Curve
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Add timestamp &amp; % remaining points in ascending order (e.g. 0s → 100%, 3s → 82%, 30s → 54%).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRetentionRows([...retentionRows, { timeInput: "", percentInput: "" }])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-800"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Retention Point</span>
                </button>
              </div>

              {retentionRows.length === 0 ? (
                <p className="text-[11px] text-slate-500 italic">
                  No structured retention points recorded yet (preserved as unrecorded/null, never zero).
                </p>
              ) : (
                <div className="space-y-1.5">
                  {retentionRows.map((row, idx) => {
                    const pctVal = Number(row.percentInput);
                    const barWidth =
                      row.percentInput.trim() && Number.isFinite(pctVal) && pctVal >= 0
                        ? Math.min(100, pctVal)
                        : 0;
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          aria-label={`Retention time point ${idx + 1}`}
                          value={row.timeInput}
                          onChange={(e) => {
                            const next = [...retentionRows];
                            next[idx] = { ...next[idx], timeInput: e.target.value };
                            setRetentionRows(next);
                          }}
                          placeholder="e.g. 0s or 0:15"
                          className="col-span-4 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                        />
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={200}
                          aria-label={`Retention percent point ${idx + 1}`}
                          value={row.percentInput}
                          onChange={(e) => {
                            const next = [...retentionRows];
                            next[idx] = { ...next[idx], percentInput: e.target.value };
                            setRetentionRows(next);
                          }}
                          placeholder="% remaining (0–200)"
                          className="col-span-3 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                        />
                        <div className="col-span-4 h-2.5 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className="h-full bg-blue-600 transition-all"
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove retention point ${idx + 1}`}
                          onClick={() =>
                            setRetentionRows(retentionRows.filter((_, i) => i !== idx))
                          }
                          className="col-span-1 p-1 text-slate-400 hover:text-rose-600 flex justify-end"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">
                  Traffic Sources (e.g. Shorts feed:18000; Search:1200)
                </span>
                <input
                  type="text"
                  value={form.trafficSourcesText}
                  onChange={(e) => setForm({ ...form, trafficSourcesText: e.target.value })}
                  placeholder="Shorts feed:18000; Search:1200"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Audience Retention Notes</span>
                <input
                  type="text"
                  value={form.retentionNotes}
                  onChange={(e) => setForm({ ...form, retentionNotes: e.target.value })}
                  placeholder="e.g. 88% retained past 0:03 slam hook"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">YouTube Video ID (Optional)</span>
                <input
                  type="text"
                  value={form.youtubeVideoId}
                  onChange={(e) => setForm({ ...form, youtubeVideoId: e.target.value })}
                  placeholder="e.g. dQw4w9WgXcQ"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 block">Published Title Used (Optional)</span>
                <input
                  type="text"
                  value={form.recordedTitle}
                  onChange={(e) => setForm({ ...form, recordedTitle: e.target.value })}
                  placeholder="Title published on YouTube"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                />
              </label>
            </div>

            {hasActiveMetrics && (
              <label className="flex items-center gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                <input
                  type="checkbox"
                  checked={confirmOverwrite}
                  onChange={(e) => setConfirmOverwrite(e.target.checked)}
                />
                <span>
                  Overwrite active snapshot explicitly (prior version v{versionNumber} stays preserved in history)
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void saveManualMetrics(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{busy ? "Saving..." : "Save Episode Metrics"}</span>
                </button>
                {needsOverwritePrompt && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void saveManualMetrics(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold"
                  >
                    Confirm Overwrite &amp; Save
                  </button>
                )}
              </div>

              {hasActiveMetrics && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void archiveActiveMetrics()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>Archive Metrics</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Creative Dimension Snapshot & History */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
                Creative Dimensions Snapshot
              </h3>
              {dimensions ? (
                <dl className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Opening Hook:</dt>
                    <dd className="font-mono font-semibold text-slate-900 text-right">
                      {dimensions.openingHookType}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Object / Genre:</dt>
                    <dd className="font-semibold text-slate-900 text-right truncate max-w-[180px]">
                      {dimensions.objectCategory || "UNSPECIFIED"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Thumbnail:</dt>
                    <dd className="font-mono font-semibold text-slate-900 text-right">
                      {dimensions.thumbnailConcept || "UNSPECIFIED"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Title Approach:</dt>
                    <dd className="font-mono font-semibold text-slate-900 text-right">
                      {dimensions.titleApproach}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Duration:</dt>
                    <dd className="font-mono font-semibold text-slate-900 text-right">
                      {dimensions.durationBucket}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-slate-500">Loading dimensions...</p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-slate-500" />
                <span>Snapshot Version History</span>
              </h3>
              {versionSummaries.length === 0 ? (
                <p className="text-[11px] text-slate-500">No analytics snapshots recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {versionSummaries.map((v: any) => (
                    <div
                      key={v.versionNumber}
                      className="p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px]"
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                        <span className="font-bold text-slate-800">v{v.versionNumber}</span>
                        <span>{new Date(v.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="text-slate-700 mt-0.5">{v.changeSummary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CSV Upload & Preview */}
      {tab === "csv" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          {!seriesId ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Batch CSV matching operates across episodes in a Series. For standalone projects, record metrics directly in Tab 1 (Episode Metrics) and compare across same-workflow standalone projects in Tab 3.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    <span>Import YouTube Studio CSV</span>
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Supports YouTube Studio exports and custom CSVs with partial columns. Preview matches and duplicates before committing.
                  </p>
                </div>

                <label className="cursor-pointer">
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setCsvFilename(f.name);
                      setCsvText(await f.text());
                    }}
                  />
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload CSV File</span>
                  </span>
                </label>
              </div>

              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Paste YouTube CSV here (e.g. Video title,Views,Subscribers gained,Shown in feed,Viewed (vs. swiped away) (%),Average view duration,Likes,Comments)"
                className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-slate-800"
              />

              <button
                type="button"
                disabled={busy || !csvText.trim()}
                onClick={() => void runCsvPreview()}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
              >
                Preview CSV Match &amp; Validation
              </button>

              {csvPreview && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                      Recognized: {csvPreview.recognizedColumns.map((c: any) => c.header).join(", ")}
                    </span>
                    {csvPreview.unsupportedColumns.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                        Unsupported: {csvPreview.unsupportedColumns.join(", ")}
                      </span>
                    )}
                    {csvPreview.ambiguousColumns.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800">
                        Ambiguous: {csvPreview.ambiguousColumns.join(", ")}
                      </span>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-2 pr-3">CSV Video / Row</th>
                          <th className="py-2 pr-3">Metrics</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3">Matched Episode</th>
                          <th className="py-2">Overwrite?</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(csvPreview.rows || []).map((row: any) => (
                          <tr key={row.rowIndex}>
                            <td className="py-2 pr-3 font-medium text-slate-800">
                              {row.videoTitle || row.youtubeVideoId || `Row ${row.rowIndex}`}
                            </td>
                            <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">
                              {row.metrics.views ?? "—"} views · {row.metrics.viewedPercent ?? "—"}% viewed ·{" "}
                              {row.metrics.likes ?? "—"} likes
                              {row.metrics.audienceRetention?.length
                                ? ` · ${row.metrics.audienceRetention.length} retention pts`
                                : ""}
                            </td>
                            <td className="py-2 pr-3">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 border border-slate-200">
                                {row.status}
                              </span>
                              {row.validationErrors?.length > 0 && (
                                <p className="text-[10px] text-rose-600 mt-0.5">
                                  {row.validationErrors.join(" ")}
                                </p>
                              )}
                            </td>
                            <td className="py-2 pr-3">
                              {row.status !== "SKIPPED_TOTAL" && row.status !== "INVALID" ? (
                                <select
                                  value={rowMatches[row.rowIndex] || ""}
                                  onChange={(e) =>
                                    setRowMatches({ ...rowMatches, [row.rowIndex]: e.target.value })
                                  }
                                  className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px]"
                                >
                                  <option value="">-- Skip / Unmatched --</option>
                                  {(comparison?.episodes || []).map((ep: any) => (
                                    <option key={ep.projectId} value={ep.projectId}>
                                      {ep.episodeNumber != null ? `Ep ${ep.episodeNumber}: ` : ""}
                                      {ep.title}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2">
                              {row.status === "CONFLICT_EXISTING" && (
                                <input
                                  type="checkbox"
                                  checked={Boolean(rowOverwrites[row.rowIndex])}
                                  onChange={(e) =>
                                    setRowOverwrites({
                                      ...rowOverwrites,
                                      [row.rowIndex]: e.target.checked,
                                    })
                                  }
                                />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void commitCsvImport()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    Commit Selected CSV Rows
                  </button>

                  {csvCommitResults && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                      <span className="font-bold text-slate-800 block">Import Summary:</span>
                      {csvCommitResults.map((res, i) => (
                        <div key={`${res.projectId}-${i}`} className="font-mono text-slate-600">
                          {res.projectId}: <strong>{res.status}</strong>{" "}
                          {res.message ? `(${res.message})` : ""}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: Episode Comparison & Pattern Analysis */}
      {tab === "compare" && comparison && (
        <div className="space-y-6">
          {/* Empirical Observations & Recommendations */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-blue-600" />
                <span>Recorded Observations</span>
              </h3>
              <div className="space-y-2">
                {(comparison.observations || []).map((obs: any, i: number) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700"
                  >
                    <p>{obs.summary}</p>
                    <span className="text-[10px] font-mono text-slate-500">
                      Sample count: n={obs.sampleCount} ·{" "}
                      {obs.isSufficientSample ? "Comparative sample" : "Insufficient sample"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Data-Backed Creative Recommendations
              </h3>
              <div className="space-y-2">
                {(comparison.recommendations || []).map((rec: any, i: number) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1"
                  >
                    <div className="font-bold text-slate-900">{rec.title}</div>
                    <p className="text-[11px] text-slate-700">{rec.suggestion}</p>
                    <p className="text-[10px] font-mono text-amber-900">
                      Basis ({rec.sampleCount} episodes): {rec.basis}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 7-Dimension Pattern Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Pattern Breakdown by Dimension</h3>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ["thumbnailConcept", "Thumbnail Concept"],
                    ["openingHookType", "Opening Hook"],
                    ["objectCategory", "Object Category"],
                    ["transformationConcept", "Transformation"],
                    ["finalReveal", "Final Reveal"],
                    ["titleApproach", "Title Approach"],
                    ["durationBucket", "Duration"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveDim(key)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      activeDim === key
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {(comparison.patterns?.[activeDim] || []).length === 0 ? (
              <p className="text-xs text-slate-500">No recorded episodes in this dimension yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                      <th className="py-2 pr-3">Bucket</th>
                      <th className="py-2 pr-3">Episodes (n)</th>
                      <th className="py-2 pr-3">Avg Views</th>
                      <th className="py-2 pr-3">Avg Viewed %</th>
                      <th className="py-2 pr-3">Avg % Viewed</th>
                      <th className="py-2">Sample Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(comparison.patterns[activeDim] || []).map((b: any) => (
                      <tr key={b.bucketValue}>
                        <td className="py-2 pr-3 font-semibold text-slate-900">{b.bucketValue}</td>
                        <td className="py-2 pr-3 font-mono">{b.episodeCount}</td>
                        <td className="py-2 pr-3 font-mono">
                          {formatNullableMetric(b.averages.views.avg)} (n={b.averages.views.n})
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {formatNullableMetric(b.averages.viewedPercent.avg, "%")} (n=
                          {b.averages.viewedPercent.n})
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {formatNullableMetric(b.averages.avgPercentageViewed.avg, "%")} (n=
                          {b.averages.avgPercentageViewed.n})
                        </td>
                        <td className="py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              b.isSufficientSample
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            {b.isSufficientSample ? "n >= 2" : "Small Sample"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Side-by-side Episode Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Side-by-Side Episode Metrics</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-2 pr-3">Episode</th>
                    <th className="py-2 pr-3">Views</th>
                    <th className="py-2 pr-3">Viewed %</th>
                    <th className="py-2 pr-3">Avg % Viewed</th>
                    <th className="py-2 pr-3">Retention Curve</th>
                    <th className="py-2 pr-3">Likes</th>
                    <th className="py-2 pr-3">Hook / Thumbnail</th>
                    <th className="py-2">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(comparison.episodes || []).map((ep: any) => (
                    <tr key={ep.projectId}>
                      <td className="py-2 pr-3 font-semibold text-slate-900">
                        <Link href={`/projects/${ep.projectId}/analytics`} className="hover:text-blue-600">
                          {ep.episodeNumber != null ? `Ep ${ep.episodeNumber}: ` : ""}
                          {ep.title}
                        </Link>
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {formatNullableMetric(ep.analytics?.metrics?.views)}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {formatNullableMetric(ep.analytics?.metrics?.viewedPercent, "%")}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {formatNullableMetric(ep.analytics?.metrics?.avgPercentageViewed, "%")}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-700">
                        {summarizeRetention(ep.analytics?.metrics?.audienceRetention)}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {formatNullableMetric(ep.analytics?.metrics?.likes)}
                      </td>
                      <td className="py-2 pr-3 text-[11px] text-slate-600">
                        {ep.dimensions.openingHookType} · {ep.dimensions.thumbnailConcept}
                      </td>
                      <td className="py-2 text-[11px] font-mono text-slate-600">
                        {ep.dimensions.durationBucket}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
