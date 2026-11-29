"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Cpu,
  Edit3,
  Film,
  Layers,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  ConfidenceSource,
  CulinaryIngredient,
  CulinaryRole,
  DiscoveredComponent,
  TransformationDesign,
  TransformationValidationReport,
} from "@/lib/workflows/inedible/transformation-graph";

export interface TransformationStatePayload {
  artifactId: string | null;
  approvalStatus: "DRAFT" | "APPROVED" | "NONE";
  currentVersionId: string | null;
  latestVersion: {
    id: string;
    versionNumber: number;
    source: string;
    createdAt: string;
    approvedAt: string | null;
    approvedByUserId: string | null;
    changeSummary: string | null;
  } | null;
  design: TransformationDesign | null;
  validation: TransformationValidationReport | null;
  isLatestVersionApproved: boolean;
  versions: Array<{
    id: string;
    versionNumber: number;
    source: string;
    createdAt: string;
    approvedAt: string | null;
    approvedByUserId: string | null;
    changeSummary: string | null;
  }>;
}

interface TransformationDesignerProps {
  projectId: string;
  projectTitle: string;
  sourceIdea: string;
  state: TransformationStatePayload | null;
  onStateUpdated: (nextState: TransformationStatePayload) => void;
}

const CULINARY_ROLE_OPTIONS: CulinaryRole[] = [
  "BASE",
  "PROTEIN_ANALOGUE",
  "NOODLE_RIBBON",
  "SPICE_DUST",
  "GLAZE_SAUCE",
  "GARNISH",
  "VESSEL_ELEMENT",
];

const CULINARY_ROLE_LABELS: Record<CulinaryRole, string> = {
  BASE: "Main Dish Base",
  PROTEIN_ANALOGUE: "Centerpiece / Protein-Style",
  NOODLE_RIBBON: "Noodles / Strips / Ribbons",
  SPICE_DUST: "Powder / Crumbs / Spice",
  GLAZE_SAUCE: "Sauce / Glaze / Broth",
  GARNISH: "Garnish / Topping",
  VESSEL_ELEMENT: "Serving Shell / Bowl",
};

const STAGE_TYPE_LABELS: Record<string, string> = {
  OBJECT_REVEAL: "1. Opening Reveal",
  EXTRACT: "2. Take Apart",
  TRANSFORM_PREP: "3. Prep & Shape",
  COOK_SPECTACLE: "4. Cooking Action",
  ASSEMBLE_PLATE: "5. Plating",
  FINAL_REVEAL: "6. Final Reveal",
};

function confidenceBadge(confidence: ConfidenceSource | undefined) {
  if (confidence === "REGISTRY_KNOWN") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        Known Object
      </span>
    );
  }
  if (confidence === "UNKNOWN_NEEDS_INPUT") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
        Needs Your Input
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
      AI Draft
    </span>
  );
}

export function TransformationDesigner({
  projectId,
  projectTitle,
  sourceIdea,
  state,
  onStateUpdated,
}: TransformationDesignerProps) {
  const [draft, setDraft] = useState<TransformationDesign | null>(state?.design ?? null);
  const [isDirty, setIsDirty] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [approving, setApproving] = useState(false);
  const [autoApproveAfterDiscover, setAutoApproveAfterDiscover] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(state?.design ? JSON.parse(JSON.stringify(state.design)) : null);
    setIsDirty(false);
  }, [state?.latestVersion?.id, state?.design]);

  const validation = state?.validation ?? null;
  const isApproved = Boolean(state?.isLatestVersionApproved && !isDirty);

  async function handleDiscover(useAI: boolean) {
    setDiscovering(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/transformation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "discover",
          title: projectTitle,
          sourceIdea,
          useAI,
          autoApprove: autoApproveAfterDiscover,
          changeSummary: useAI
            ? "AI-assisted Object-to-Dish transformation discovery"
            : "Deterministic Object-to-Dish transformation discovery",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message || "Failed to discover transformation design.");
      }
      if (json.data?.state) {
        onStateUpdated(json.data.state);
      }
      if (json.data?.autoApproveNotice) {
        setNoticeMsg(`Draft saved. Auto-approve stopped for review: ${json.data.autoApproveNotice}`);
      } else if (json.data?.state?.isLatestVersionApproved) {
        setNoticeMsg(
          `Version v${json.data.state.latestVersion?.versionNumber} discovered, validated, and approved.`,
        );
      } else {
        setNoticeMsg(
          json.data?.usedAI
            ? "Draft discovered with AI. Please review components, dish design, and approve."
            : "Deterministic draft generated. Review any marked fields before approving.",
        );
      }
      setIsDirty(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run discovery.");
    } finally {
      setDiscovering(false);
    }
  }

  async function handleSaveDraft() {
    if (!draft) return;
    setSavingDraft(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const cleanedDraft: TransformationDesign = {
        ...draft,
        heroObject: {
          ...draft.heroObject,
          confidence:
            draft.heroObject.originContext.includes("UNKNOWN_NEEDS_INPUT")
              ? "UNKNOWN_NEEDS_INPUT"
              : draft.heroObject.confidence === "UNKNOWN_NEEDS_INPUT"
              ? "INFERRED"
              : draft.heroObject.confidence,
        },
        components: draft.components.map((c) => ({
          ...c,
          confidence:
            c.shape.includes("UNKNOWN_NEEDS_INPUT") ||
            c.texture.includes("UNKNOWN_NEEDS_INPUT") ||
            c.material.includes("UNKNOWN_NEEDS_INPUT")
              ? "UNKNOWN_NEEDS_INPUT"
              : c.confidence === "UNKNOWN_NEEDS_INPUT"
              ? "INFERRED"
              : c.confidence,
        })),
        dish: {
          ...draft.dish,
          confidence:
            draft.dish.confidence === "UNKNOWN_NEEDS_INPUT" && draft.dish.dishName.trim()
              ? "INFERRED"
              : draft.dish.confidence,
        },
      };

      const res = await fetch(`/api/projects/${projectId}/transformation`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          design: cleanedDraft,
          changeSummary: changeSummary.trim() || "Creator edited Object-to-Dish Transformation Design",
          recomputeScenePlan: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message || "Failed to save transformation edits.");
      }
      if (json.data?.state) {
        onStateUpdated(json.data.state);
      }
      setChangeSummary("");
      setIsDirty(false);
      setNoticeMsg(
        `Saved as Draft Version v${json.data?.state?.latestVersion?.versionNumber ?? "?"}. Review and click Approve to authorize screenplay generation.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save draft.");
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleApproveVersion() {
    if (!state?.latestVersion || isDirty) return;
    setApproving(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/transformation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          expectedVersionId: state.latestVersion.id,
          expectedVersionNumber: state.latestVersion.versionNumber,
          changeSummary: `Creator approved version v${state.latestVersion.versionNumber}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message || "Failed to approve transformation version.");
      }
      if (json.data?.state) {
        onStateUpdated(json.data.state);
      }
      setNoticeMsg(
        `Transformation Design Version v${state.latestVersion.versionNumber} is APPROVED. Screenplay & Story Options are now unlocked.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to approve version.");
    } finally {
      setApproving(false);
    }
  }

  function updateDraft(updater: (prev: TransformationDesign) => TransformationDesign) {
    setDraft((prev) => {
      if (!prev) return prev;
      return updater(prev);
    });
    setIsDirty(true);
  }

  function addComponent() {
    updateDraft((prev) => {
      const nextIdx = prev.components.length + 1;
      const newComp: DiscoveredComponent = {
        id: `comp_custom_${Date.now().toString(36)}_${nextIdx}`,
        name: "New Physical Component",
        shape: "Custom geometry",
        texture: "Authentic object surface",
        material: "Non-edible hardware material",
        color: "Natural finish",
        mechanicalProperty: "Rigid separable element",
        isSelected: true,
        extractionMethod: "Extract with artisan prep tools on workstation",
        extractionTools: ["precision extraction tools"],
        confidence: "INFERRED",
      };
      return { ...prev, components: [...prev.components, newComp] };
    });
  }

  function addIngredient() {
    updateDraft((prev) => {
      const selectedIds = prev.components.filter((c) => c.isSelected).map((c) => c.id);
      const newIng: CulinaryIngredient = {
        id: `ing_custom_${Date.now().toString(36)}`,
        name: "Fictional Culinary Element",
        culinaryRole: "GARNISH",
        sourceComponentIds: selectedIds.length > 0 ? [selectedIds[0]] : [],
        isAdditionalExternalIngredient: selectedIds.length === 0,
        creativeJustification:
          selectedIds.length === 0 ? "Visual finishing garnish for conceptual plating" : undefined,
        externalIngredientApproved: false,
        visualStateAfterTransform: "Crisp glazed conceptual element retaining original object texture",
        confidence: "INFERRED",
      };
      return { ...prev, ingredients: [...prev.ingredients, newIng] };
    });
  }

  function toggleIngredientSourceComponent(ingIdx: number, compId: string) {
    updateDraft((prev) => {
      const nextIngredients = prev.ingredients.map((ing, idx) => {
        if (idx !== ingIdx) return ing;
        const exists = ing.sourceComponentIds.includes(compId);
        const nextSources = exists
          ? ing.sourceComponentIds.filter((id) => id !== compId)
          : [...ing.sourceComponentIds, compId];
        return { ...ing, sourceComponentIds: nextSources };
      });
      return { ...prev, ingredients: nextIngredients };
    });
  }

  return (
    <div className="space-y-6">
      {/* Top Control & Approval Header */}
      <section className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-slate-950">
                Inedible Kitchen · Creative Blueprint
              </span>
              {isApproved ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  APPROVED · v{state?.latestVersion?.versionNumber}
                </span>
              ) : state?.latestVersion ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                  <Edit3 className="h-3.5 w-3.5" />
                  {isDirty
                    ? `UNSAVED EDITS (based on v${state.latestVersion.versionNumber})`
                    : `DRAFT · v${state.latestVersion.versionNumber} (Approval Required)`}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                  NOT DISCOVERED YET
                </span>
              )}
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Object-to-Dish Transformation Design
            </h2>
            <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">
              Every fictional dish element must trace back to selected physical components of{" "}
              <span className="font-semibold text-slate-900">
                {draft?.heroObject.name || projectTitle}
              </span>{" "}
              (or an explicitly justified external garnish). Screenplay and story generation stay
              locked until the latest saved version is approved.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={discovering}
              onClick={() => handleDiscover(false)}
              className="h-8 text-xs bg-white border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <Cpu className="h-3.5 w-3.5 mr-1.5" />
              Deterministic Draft
            </Button>
            <Button
              size="sm"
              loading={discovering}
              onClick={() => handleDiscover(true)}
              className="h-8 text-xs bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold"
            >
              <Sparkles className="h-3.5 w-3.5 mr-1.5" />
              {draft ? "Regenerate with AI" : "Discover Transformation"}
            </Button>
          </div>
        </div>

        {/* Explicit Auto-Approve Control + Safety Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-amber-200/70">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoApproveAfterDiscover}
              onChange={(e) => setAutoApproveAfterDiscover(e.target.checked)}
              className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            <span>
              <strong>Explicit Auto-Approve</strong> after discovery (runs full validation; stops in
              Draft if any fields need manual input)
            </span>
          </label>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 bg-white px-3 py-1.5 rounded-lg border border-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>
              {draft?.safetyPolicy.safetyStatement ||
                "CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT INGEST OR ATTEMPT AT HOME."}
            </span>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}
        {noticeMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{noticeMsg}</span>
          </div>
        )}
        {validation && (!validation.isValid || validation.hasUnknownFields) && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              <span>Validation Checks Requiring Attention Before Approval:</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5">
              {validation.errors.map((err, i) => (
                <li key={`err-${i}`} className="text-rose-800 font-medium">
                  {err.message}
                </li>
              ))}
              {validation.warnings.map((warn, i) => (
                <li key={`warn-${i}`} className="text-amber-800">
                  {warn.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {!draft ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
          <ChefHat className="h-9 w-9 mx-auto text-amber-500" />
          <h3 className="text-sm font-bold text-slate-900">No Transformation Design Created Yet</h3>
          <p className="text-xs text-slate-600 max-w-lg mx-auto">
            Click <strong>Discover Transformation</strong> above to inspect your hero physical object,
            select its sub-components, map them to fictional culinary equivalents, and review the
            step-to-scene clip plan before screenplay generation.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Original Physical Object & Proposed Dish Identity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">1. Original Physical Object</h3>
                {confidenceBadge(draft.heroObject.confidence)}
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Hero Object Name
                  </label>
                  <input
                    type="text"
                    value={draft.heroObject.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        heroObject: { ...p.heroObject, name: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Origin Workshop / Habitat Context
                  </label>
                  <input
                    type="text"
                    value={draft.heroObject.originContext}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        heroObject: { ...p.heroObject, originContext: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  2. Proposed Fictional Dish &amp; Final Visual Concept
                </h3>
                {confidenceBadge(draft.dish.confidence)}
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Dish Title
                  </label>
                  <input
                    type="text"
                    value={draft.dish.dishName}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        dish: { ...p.dish, dishName: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 font-semibold focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Final Plated Visual Appearance &amp; Concept
                  </label>
                  <textarea
                    rows={2}
                    value={draft.dish.finalVisualAppearance}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        dish: { ...p.dish, finalVisualAppearance: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  <strong className="text-slate-700">Locked Plating &amp; Vessel:</strong>{" "}
                  {draft.dish.servingPlatter} · {draft.dish.equipmentKit.mainCookingVessel}
                </p>
              </div>
            </section>
          </div>

          {/* 2. Selected Components */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  3. Object Parts Used in Video ({draft.components.filter((c) => c.isSelected).length}{" "}
                  selected of {draft.components.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Choose which real object parts appear in the story. Edit any missing or unconfirmed fields directly.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={addComponent}
                className="h-7 text-xs bg-slate-100 hover:bg-slate-200 text-slate-800"
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {draft.components.map((comp, idx) => (
                <div
                  key={comp.id}
                  className={`p-3.5 rounded-xl border space-y-2 transition ${
                    comp.isSelected
                      ? "border-slate-300 bg-slate-50/70"
                      : "border-slate-200 bg-slate-50/30 opacity-60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={comp.isSelected}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            components: p.components.map((c, i) =>
                              i === idx ? { ...c, isSelected: e.target.checked } : c,
                            ),
                          }))
                        }
                        className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                      />
                      <span>Select in Story</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      {confidenceBadge(comp.confidence)}
                      {draft.components.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => ({
                              ...p,
                              components: p.components.filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-rose-600"
                          title="Remove component"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={comp.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        components: p.components.map((c, i) =>
                          i === idx ? { ...c, name: e.target.value } : c,
                        ),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={comp.material}
                      placeholder="Material (e.g. anodized aluminum)"
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          components: p.components.map((c, i) =>
                            i === idx ? { ...c, material: e.target.value } : c,
                          ),
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-800 focus:border-amber-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={comp.extractionMethod}
                      placeholder="Extraction / Prep Method"
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          components: p.components.map((c, i) =>
                            i === idx ? { ...c, extractionMethod: e.target.value } : c,
                          ),
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-800 focus:border-amber-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={comp.shape}
                      placeholder="Shape / Dimensions"
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          components: p.components.map((c, i) =>
                            i === idx ? { ...c, shape: e.target.value } : c,
                          ),
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-800 focus:border-amber-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={comp.texture}
                      placeholder="Surface Texture"
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          components: p.components.map((c, i) =>
                            i === idx ? { ...c, texture: e.target.value } : c,
                          ),
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-800 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Culinary Equivalents (1->many & many->1 Traceability) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  4. How Each Object Part Becomes Food
                </h3>
                <p className="text-[11px] text-slate-500">
                  Each fictional food element below links back to real parts of{" "}
                  <strong>{draft.heroObject.name}</strong>.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={addIngredient}
                className="h-7 text-xs bg-slate-100 hover:bg-slate-200 text-slate-800"
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Culinary Equivalent
              </Button>
            </div>

            <div className="space-y-3">
              {draft.ingredients.map((ing, idx) => (
                <div
                  key={ing.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex-1 min-w-[220px] grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={ing.name}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            ingredients: p.ingredients.map((row, i) =>
                              i === idx ? { ...row, name: e.target.value } : row,
                            ),
                          }))
                        }
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                      />
                      <select
                        value={ing.culinaryRole}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            ingredients: p.ingredients.map((row, i) =>
                              i === idx
                                ? { ...row, culinaryRole: e.target.value as CulinaryRole }
                                : row,
                            ),
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-mono text-slate-800 focus:border-amber-500 focus:outline-none"
                      >
                        {CULINARY_ROLE_OPTIONS.map((role) => (
                          <option key={role} value={role}>
                            {CULINARY_ROLE_LABELS[role] ?? role}
                          </option>
                        ))}
                      </select>
                    </div>
                    {draft.ingredients.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            ingredients: p.ingredients.filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1 text-slate-400 hover:text-rose-600"
                        title="Remove culinary equivalent"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Source Components Multi-Select */}
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 block">
                      Derived from Source Components:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {draft.components
                        .filter((c) => c.isSelected)
                        .map((comp) => {
                          const checked = ing.sourceComponentIds.includes(comp.id);
                          return (
                            <button
                              key={comp.id}
                              type="button"
                              onClick={() => toggleIngredientSourceComponent(idx, comp.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                                checked
                                  ? "bg-amber-500 text-slate-950 border-amber-600 font-bold"
                                  : "bg-white text-slate-600 border-slate-300 hover:bg-slate-100"
                              }`}
                            >
                              {checked ? "✓ " : ""}
                              {comp.name}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {/* Optional External Ingredient Justification */}
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-600">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ing.isAdditionalExternalIngredient}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            ingredients: p.ingredients.map((row, i) =>
                              i === idx
                                ? { ...row, isAdditionalExternalIngredient: e.target.checked }
                                : row,
                            ),
                          }))
                        }
                        className="rounded border-slate-300 text-amber-600"
                      />
                      <span>Additional External Garnish</span>
                    </label>
                    {ing.isAdditionalExternalIngredient && (
                      <>
                        <input
                          type="text"
                          placeholder="Creative justification..."
                          value={ing.creativeJustification || ""}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              ingredients: p.ingredients.map((row, i) =>
                                i === idx ? { ...row, creativeJustification: e.target.value } : row,
                              ),
                            }))
                          }
                          className="flex-1 min-w-[200px] px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-800"
                        />
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-emerald-700">
                          <input
                            type="checkbox"
                            checked={ing.externalIngredientApproved}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                ingredients: p.ingredients.map((row, i) =>
                                  i === idx
                                    ? { ...row, externalIngredientApproved: e.target.checked }
                                    : row,
                                ),
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span>Approve External</span>
                        </label>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 4. Transformation Steps & Step -> Scene -> Clip Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  5. Step-by-Step Cooking Plan ({draft.steps.length})
                </h3>
              </div>
              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {draft.steps.map((step) => (
                  <div
                    key={step.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {step.order}. {step.title}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-medium">
                        {STAGE_TYPE_LABELS[step.stageType] ?? step.stageType} · {step.station}
                      </span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{step.method}</p>
                    <p className="text-[11px] text-amber-800 font-mono">Foley: {step.foleyCue}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  6. Planned Scenes &amp; Clip Grouping ({draft.scenePlan.length} Scenes ·{" "}
                  {draft.scenePlan.reduce((sum, s) => sum + s.clipUnits.length, 0)} Clips)
                </h3>
              </div>
              <p className="text-[11px] text-slate-500">
                Compatible same-station actions are grouped into fewer generation clips while
                incompatible stations stay cleanly separated.
              </p>
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {draft.scenePlan.map((sc) => (
                  <div
                    key={sc.sceneNumber}
                    className="p-3 rounded-xl border border-indigo-100 bg-indigo-50/40 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        Scene {sc.sceneNumber} · {sc.station}
                      </span>
                      <span className="text-[10px] font-mono text-indigo-700 font-semibold">
                        ~{sc.estimatedDurationSeconds}s · {sc.clipUnits.length} clip
                        {sc.clipUnits.length > 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {sc.clipUnits.map((clip) => (
                        <div
                          key={clip.clipOrder}
                          className="p-2 rounded-lg bg-white border border-indigo-100 text-[11px]"
                        >
                          <div className="font-semibold text-slate-800">
                            Clip #{clip.clipOrder} (~{clip.estimatedDurationSeconds}s):{" "}
                            {clip.primaryPhysicalAction}
                          </div>
                          <div className="text-slate-500 mt-0.5">{clip.groupingReason}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Sticky Bottom Action Bar */}
          <div className="sticky bottom-3 z-10 rounded-2xl border border-slate-300 bg-white/95 backdrop-blur-xs p-4 shadow-lg flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 min-w-[220px]">
              <input
                type="text"
                placeholder="Optional revision note (e.g., Adjusted dish & selected hardware components)..."
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isDirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft(state?.design ? JSON.parse(JSON.stringify(state.design)) : null);
                    setIsDirty(false);
                  }}
                  className="text-xs text-slate-600"
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1" /> Reset Edits
                </Button>
              )}

              <Button
                size="sm"
                loading={savingDraft}
                disabled={!isDirty}
                onClick={handleSaveDraft}
                className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4"
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                Save Draft Version
              </Button>

              <Button
                size="sm"
                loading={approving}
                disabled={
                  !state?.latestVersion ||
                  isDirty ||
                  Boolean(validation && (!validation.isValid || validation.hasUnknownFields)) ||
                  isApproved
                }
                onClick={handleApproveVersion}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                {isApproved
                  ? `Version v${state?.latestVersion?.versionNumber} Approved`
                  : `Approve Version v${state?.latestVersion?.versionNumber ?? ""}`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
