"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertTriangle,
  Film,
  Layers,
  Users,
  RotateCcw,
  ArrowRight,
  Clock,
} from "lucide-react";

export function ExternalProductionSummaryCard({ projectId }: { projectId: string }) {
  const [summary, setSummary] = useState<any>(null);
  const [tracker, setTracker] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reopenMode, setReopenMode] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadSummary() {
    try {
      const res = await fetch(`/api/projects/${projectId}/production-tracking`);
      const json = await res.json();
      const data = json.data || json;
      if (data?.summary) setSummary(data.summary);
      if (data?.tracker) setTracker(data.tracker);
    } catch {
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (projectId) void loadSummary();
  }, [projectId]);

  async function handleCompleteProduction() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "COMPLETE_PRODUCTION",
          expectedVersionNumber: summary?.trackerVersion,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || "Failed to mark production complete");
        return;
      }
      const data = json.data || json;
      if (data?.summary) setSummary(data.summary);
      if (data?.tracker) setTracker(data.tracker);
    } finally {
      setBusy(false);
    }
  }

  async function handleReopenProduction() {
    if (!reopenReason.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REOPEN_PRODUCTION",
          expectedVersionNumber: summary?.trackerVersion,
          reason: reopenReason.trim(),
          resumeStage: "EDITING",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || "Failed to reopen production");
        return;
      }
      const data = json.data || json;
      if (data?.summary) setSummary(data.summary);
      if (data?.tracker) setTracker(data.tracker);
      setReopenMode(false);
      setReopenReason("");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !summary) return null;

  const history = tracker?.completion?.history || [];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              External &amp; Hybrid Production Tracker
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                summary.isCompleted
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {summary.isCompleted ? "COMPLETED" : `${summary.completionPercent}% PROGRESS`}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Track prompt handoffs, external generations, active clip revisions, external edits, and final completion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary.nextRecommendedAction && (
            <Link
              href={summary.nextRecommendedAction.href}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition"
            >
              <span>Next: {summary.nextRecommendedAction.label}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}

          {!summary.isCompleted ? (
            <button
              type="button"
              onClick={handleCompleteProduction}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{busy ? "Saving..." : "Mark Production Complete"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setReopenMode(!reopenMode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reopen for Revisions</span>
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            summary.isCompleted ? "bg-emerald-500" : "bg-amber-500"
          }`}
          style={{ width: `${summary.completionPercent}%` }}
        />
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {reopenMode && (
        <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="Reason for reopening (e.g. Color grade revision v2)..."
            className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs text-slate-900"
          />
          <button
            type="button"
            onClick={handleReopenProduction}
            disabled={busy || !reopenReason.trim()}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold disabled:opacity-50"
          >
            Confirm Reopen
          </button>
        </div>
      )}

      {/* Stage Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Bible Assets</span>
            <Users className="h-3.5 w-3.5 text-blue-600" />
          </div>
          <p className="font-bold text-slate-900">
            {summary.assetsTotal === 0
              ? "None Required"
              : `${summary.assetsApproved}/${summary.assetsTotal} Approved`}
          </p>
          <p className="text-[10px] text-slate-500">
            {summary.assetsImported} imported · {summary.assetsSelected} selected
          </p>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Shot Clips</span>
            <Layers className="h-3.5 w-3.5 text-amber-600" />
          </div>
          <p className="font-bold text-slate-900">
            {summary.shotsTotal === 0
              ? "Not Planned"
              : `${summary.shotsWithVideo}/${summary.shotsTotal} Imported`}
          </p>
          <p className="text-[10px] text-slate-500">
            {summary.shotsApproved} approved · {summary.shotsInExternalGen} generating · {summary.shotsPromptCopied} handed off
          </p>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Editing &amp; Master</span>
            <Film className="h-3.5 w-3.5 text-cyan-600" />
          </div>
          <p className="font-bold text-slate-900">
            {summary.hasFinalMaster
              ? summary.hasExternalMaster
                ? "External Master Ready"
                : "In-App Export Ready"
              : summary.editStage.replace(/_/g, " ")}
          </p>
          <p className="text-[10px] text-slate-500 truncate">
            {summary.editExternalTool || (summary.editMode === "IN_APP_NLE" ? "FrameForge NLE" : summary.editMode)}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Revisions &amp; Drift</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 ${
                summary.openRevisionsCount > 0 || summary.shotsStalePrompt > 0
                  ? "text-amber-600"
                  : "text-emerald-600"
              }`}
            />
          </div>
          <p className="font-bold text-slate-900">
            {summary.openRevisionsCount} Open Revision(s)
          </p>
          <p className="text-[10px] text-slate-500">
            {summary.shotsStalePrompt + summary.assetsStalePrompt} stale prompt(s)
          </p>
        </div>
      </div>

      {history.length > 0 && (
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <Clock className="h-3 w-3 text-slate-400" />
          <span className="font-semibold text-slate-600">Completion History:</span>
          {history.slice(-3).map((entry: any) => (
            <span
              key={entry.id}
              className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-mono text-[10px]"
            >
              {entry.status} ({entry.completionMode})
              {entry.reopenReason ? ` · Reopened: ${entry.reopenReason}` : ""}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
