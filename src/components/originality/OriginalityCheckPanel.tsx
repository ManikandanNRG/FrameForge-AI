"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

export interface OriginalityOverlapRefView {
  projectId: string;
  episodeNumber: number | null;
  title: string;
  matchedTerms: string[];
  evidence: string;
}

export interface OriginalityCheckItemView {
  checkKey: string;
  label: string;
  status: "DISTINCTIVE" | "POTENTIAL_OVERLAP" | "NEEDS_REVIEW" | "INSUFFICIENT_DATA";
  summary: string;
  overlapsWith: OriginalityOverlapRefView[];
  recommendations: string[];
}

export interface OriginalityReportView {
  projectId: string;
  workflowModule: string;
  comparisonScope: "SERIES" | "OWNER_WORKFLOW";
  comparedEpisodeCount: number;
  totalEligibleInScope?: number;
  excludedEpisodeCount?: number;
  isCoverageTruncated?: boolean;
  comparisonLimit?: number;
  coverageStatus?: "NO_HISTORY" | "SPARSE_DATA" | "COMPLETE" | "TRUNCATED";
  overallStatus:
    | "DISTINCTIVE"
    | "PARTIAL_COVERAGE"
    | "POTENTIAL_OVERLAP"
    | "NEEDS_REVIEW"
    | "INSUFFICIENT_DATA";
  evaluatedAt: string;
  checks: OriginalityCheckItemView[];
  warnings: string[];
  recommendations: string[];
  truthfulnessDisclaimer: string;
}

function statusPillStyle(status: OriginalityReportView["overallStatus"]) {
  switch (status) {
    case "DISTINCTIVE":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "PARTIAL_COVERAGE":
      return "bg-indigo-50 text-indigo-800 border-indigo-200";
    case "POTENTIAL_OVERLAP":
      return "bg-rose-50 text-rose-800 border-rose-200";
    case "NEEDS_REVIEW":
      return "bg-amber-50 text-amber-800 border-amber-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

function statusLabel(status: OriginalityReportView["overallStatus"]) {
  switch (status) {
    case "DISTINCTIVE":
      return "Distinctive (Fresh)";
    case "PARTIAL_COVERAGE":
      return "Partial Check (Capped)";
    case "POTENTIAL_OVERLAP":
      return "Possible Overlap";
    case "NEEDS_REVIEW":
      return "Review Recommended";
    case "INSUFFICIENT_DATA":
      return "Needs More Info";
    default:
      return String(status).replace(/_/g, " ");
  }
}

function StatusIcon({ status }: { status: OriginalityReportView["overallStatus"] }) {
  if (status === "DISTINCTIVE") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
  if (status === "POTENTIAL_OVERLAP") return <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />;
  if (status === "NEEDS_REVIEW" || status === "PARTIAL_COVERAGE") {
    return <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />;
  }
  return <HelpCircle className="h-3.5 w-3.5 text-slate-500" />;
}

export function OriginalityCheckPanel({
  projectId,
  compact = false,
}: {
  projectId: string;
  compact?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedReport, setSavedReport] = useState<OriginalityReportView | null>(null);
  const [liveReport, setLiveReport] = useState<OriginalityReportView | null>(null);
  const [versionNumber, setVersionNumber] = useState<number>(0);
  const [expanded, setExpanded] = useState<boolean>(!compact);

  async function loadOriginality() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/originality`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrorMsg(d.error?.message || "Failed to evaluate originality");
        return;
      }
      const payload = d.data || d;
      setSavedReport(payload.savedReport ?? null);
      setLiveReport(payload.liveEvaluation ?? null);
      setVersionNumber(payload.versionNumber ?? 0);
    } catch {
      setErrorMsg("Unable to load originality check");
    } finally {
      setLoading(false);
    }
  }

  async function runAndSaveCheck() {
    setSaving(true);
    setErrorMsg(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/originality`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersionNumber: versionNumber }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrorMsg(d.error?.message || "Failed to save originality audit");
        return;
      }
      const payload = d.data || d;
      setSavedReport(payload.report ?? null);
      setLiveReport(payload.report ?? null);
      setVersionNumber(payload.versionNumber ?? versionNumber + 1);
      setExpanded(true);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    void loadOriginality();
  }, [projectId]);

  const active = liveReport || savedReport;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              <span>Episode Originality Check</span>
            </h3>
            {active && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusPillStyle(
                  active.overallStatus,
                )}`}
              >
                <StatusIcon status={active.overallStatus} />
                <span>{statusLabel(active.overallStatus)}</span>
              </span>
            )}
            {active && (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-600">
                {active.comparisonScope === "SERIES" ? "Series" : "Workflow"} ·{" "}
                {active.totalEligibleInScope !== undefined &&
                active.totalEligibleInScope > active.comparedEpisodeCount
                  ? `${active.comparedEpisodeCount}/${active.totalEligibleInScope} compared (${active.excludedEpisodeCount} excluded)`
                  : `${active.comparedEpisodeCount} prior episode(s) compared`}
              </span>
            )}
            {versionNumber > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-mono text-blue-700">
                Saved v{versionNumber}
              </span>
            )}
          </div>
          {active && (
            <p className="text-[11px] text-slate-500 leading-snug">
              {active.truthfulnessDisclaimer}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {compact && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
            >
              {expanded ? "Hide Details" : "Inspect Checks"}
            </button>
          )}
          <button
            type="button"
            disabled={loading || saving}
            onClick={() => void runAndSaveCheck()}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold disabled:opacity-50 transition"
          >
            <RefreshCw className={`h-3 w-3 ${saving ? "animate-spin" : ""}`} />
            <span>{saving ? "Checking..." : "Run & Save Audit"}</span>
          </button>
        </div>
      </div>

      {loading && (
        <p className="text-xs text-slate-500">Checking creative differentiation across prior episodes...</p>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {!loading && active && active.isCoverageTruncated && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
          Comparison set capped at the {active.comparisonLimit ?? active.comparedEpisodeCount} most recent episodes ({active.excludedEpisodeCount} older item(s) excluded from {active.totalEligibleInScope} eligible). Review historical overlap manually before treating as fully distinctive.
        </div>
      )}

      {!loading && active && expanded && (
        <div className="space-y-2.5 pt-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {active.checks.map((chk) => (
              <div
                key={chk.checkKey}
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">{chk.label}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusPillStyle(
                      chk.status,
                    )}`}
                  >
                    {statusLabel(chk.status)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">{chk.summary}</p>
                {chk.overlapsWith.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-slate-200">
                    {chk.overlapsWith.map((ref) => (
                      <div
                        key={ref.projectId}
                        className="text-[10px] p-1.5 rounded bg-rose-50/70 border border-rose-200 text-rose-900"
                      >
                        <strong>
                          {ref.episodeNumber != null ? `Ep ${ref.episodeNumber} · ` : ""}
                          {ref.title}:
                        </strong>{" "}
                        {ref.evidence}
                      </div>
                    ))}
                  </div>
                )}
                {chk.recommendations.length > 0 && chk.status !== "DISTINCTIVE" && (
                  <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                    Tip: {chk.recommendations[0]}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
