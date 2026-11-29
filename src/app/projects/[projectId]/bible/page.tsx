"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/nav/AppShell";
import { ProjectWorkflowNav } from "@/components/nav/ProjectWorkflowNav";
import { Button } from "@/components/ui/button";
import { Badge, artifactStatusBadge } from "@/components/ui/badge";
import { ChevronRight, Sparkles, User, MapPin, Package, Copy, CheckCheck, ExternalLink, Mic, Volume2, Edit2, Save, X, ArrowRight, RefreshCw, Download, Image as ImageIcon, Shirt, Car, Palette, Upload } from "lucide-react";

interface AssetMediaItem {
  id: string;
  storagePath: string;
  filename: string;
  isCanonical: boolean;
  mimeType: string;
  source?: string;
  providerId?: string | null;
  prompt?: string;
}

interface Asset {
  id: string;
  assetType: string;
  name: string;
  description: string;
  approvalStatus: string;
  attributes: string;
  canonicalMediaId?: string | null;
  mediaAssets?: AssetMediaItem[];
  assetTracking?: any;
}

const TYPE_ICON: Record<string, React.ReactNode> = {
  CHARACTER:       <User className="h-3.5 w-3.5" />,
  LOCATION:        <MapPin className="h-3.5 w-3.5" />,
  PROP:            <Package className="h-3.5 w-3.5" />,
  COSTUME:         <Shirt className="h-3.5 w-3.5" />,
  VEHICLE:         <Car className="h-3.5 w-3.5" />,
  STYLE_REFERENCE: <Palette className="h-3.5 w-3.5" />,
};

const TYPE_LABEL: Record<string, string> = {
  CHARACTER: "CHARACTERS",
  LOCATION: "LOCATIONS",
  PROP: "PROPS",
  COSTUME: "COSTUMES",
  VEHICLE: "VEHICLES",
  STYLE_REFERENCE: "STYLE REFERENCES",
};

export default function BiblePage() {
  const routeParams = useParams();
  const projectId = (routeParams?.projectId as string) || "";
  const [project, setProject]         = useState<any>(null);
  const [assets, setAssets]           = useState<Asset[]>([]);
  const [generating, setGenerating]   = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [error, setError]             = useState<string | null>(null);
  const [selected, setSelected]       = useState<Asset | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isEditing, setIsEditing]           = useState(false);
  const [editName, setEditName]             = useState("");
  const [editDesc, setEditDesc]             = useState("");
  const [editFlowPrompt, setEditFlowPrompt] = useState("");
  const [editVoice, setEditVoice]           = useState("");
  const [editWardrobe, setEditWardrobe]     = useState("");
  const [editPersonality, setEditPersonality] = useState("");
  const [editAnchor, setEditAnchor]         = useState("");
  const [savingAsset, setSavingAsset]       = useState(false);
  const [generatingPortraitAssetId, setGeneratingPortraitAssetId] = useState<string | null>(null);
  const [importingAssetId, setImportingAssetId] = useState<string | null>(null);
  const [assetToolInput, setAssetToolInput] = useState("Google Flow");
  const [assetRevisionReason, setAssetRevisionReason] = useState("");
  const [assetTrackerBusy, setAssetTrackerBusy] = useState(false);

  async function generateCharacterPortrait(assetId: string) {
    setGeneratingPortraitAssetId(assetId);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets/${assetId}/generate-image`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json();
      if (!res.ok) {
        alert(d.error?.message || "Failed to generate character portrait");
      } else {
        await load();
      }
    } catch (e: any) {
      alert(e.message || "Failed to generate character portrait");
    } finally {
      setGeneratingPortraitAssetId(null);
    }
  }

  function downloadPortrait(storagePath: string, charName: string) {
    const link = document.createElement("a");
    link.href = `/api/media/file?path=${encodeURIComponent(storagePath)}`;
    link.download = `character_${charName.toLowerCase().replace(/[^a-z0-9]/g, "_")}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function startEditing(a: Asset) {
    setIsEditing(true);
    setEditName(a.name);
    setEditDesc(a.description);
    let attr: any = {};
    try { attr = JSON.parse(a.attributes || "{}"); } catch {}
    setEditFlowPrompt(attr.googleFlowCharacterPrompt || a.description || "");
    setEditVoice(attr.voiceProfile || "");
    setEditWardrobe(attr.wardrobe || "");
    setEditPersonality(attr.personality || "");
    setEditAnchor(attr.consistencyAnchor || "");
  }

  async function saveAsset() {
    if (!selected) return;
    setSavingAsset(true);
    let attr: any = {};
    try { attr = JSON.parse(selected.attributes || "{}"); } catch {}
    
    attr.googleFlowCharacterPrompt = editFlowPrompt;
    attr.voiceProfile = editVoice;
    attr.wardrobe = editWardrobe;
    attr.personality = editPersonality;
    attr.consistencyAnchor = editAnchor;

    const res = await fetch(`/api/projects/${projectId}/assets/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName,
        description: editDesc,
        attributes: JSON.stringify(attr),
      }),
    });
    const d = await res.json();
    setSavingAsset(false);
    setIsEditing(false);
    if (d.data?.asset) {
      setSelected(d.data.asset);
    }
    load();
  }

  function copyText(text: string, field: string) {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
    if (selected && field === "charPrompt") {
      void trackAssetAction({
        action: "MARK_HANDOFF",
        targetType: "ASSET",
        targetId: selected.id,
        externalTool: assetToolInput.trim() || "Google Flow",
      });
    }
  }

  async function trackAssetAction(payload: Record<string, unknown>) {
    setAssetTrackerBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Asset tracking update failed");
        return false;
      }
      await load();
      return true;
    } finally {
      setAssetTrackerBusy(false);
    }
  }

  async function importAssetImage(assetId: string, file: File) {
    setImportingAssetId(assetId);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      if (assetToolInput.trim()) form.append("externalTool", assetToolInput.trim());
      const res = await fetch(`/api/projects/${projectId}/assets/${assetId}/import`, {
        method: "POST",
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Asset import failed");
      } else {
        await load();
      }
    } finally {
      setImportingAssetId(null);
    }
  }

  async function load() {
    const [bRes, pRes] = await Promise.all([
      fetch(`/api/projects/${projectId}/bible`).then(r => r.json()),
      fetch(`/api/projects/${projectId}`).then(r => r.json()).catch(() => null),
    ]);
    const loadedAssets = bRes.data?.assets ?? [];
    setAssets(loadedAssets);
    if (selected) {
      const fresh = loadedAssets.find((a: Asset) => a.id === selected.id);
      if (fresh) setSelected(fresh);
    }
    if (pRes?.data?.project) setProject(pRes.data.project);
  }

  useEffect(() => { load(); }, [projectId]);

  useEffect(() => {
    if (!activeJobId) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/jobs/${activeJobId}`);
      const d = await r.json();
      const s = d.data?.job?.status;
      if (s === "SUCCEEDED") { clearInterval(t); setActiveJobId(null); load(); }
      if (s === "FAILED")    { clearInterval(t); setActiveJobId(null); setError(d.data?.job?.errorMessage ?? "Failed"); }
    }, 2000);
    return () => clearInterval(t);
  }, [activeJobId]);

  async function generate(useMock = false) {
    setGenerating(true); setError(null);
    const r = await fetch(`/api/projects/${projectId}/bible`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ useMock }),
    });
    const d = await r.json();
    setGenerating(false);
    if (r.ok) setActiveJobId(d.data.jobId);
    else setError(d.error?.message ?? "Failed");
  }

  async function approve(assetId: string) {
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/assets/${assetId}/approve`, { method: "POST" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error?.message ?? "Cannot approve asset");
      return;
    }
    await load();
  }

  const grouped = ["CHARACTER", "LOCATION", "PROP", "COSTUME", "VEHICLE", "STYLE_REFERENCE"].reduce((acc, t) => {
    acc[t] = assets.filter(a => a.assetType === t);
    return acc;
  }, {} as Record<string, Asset[]>);

  return (
    <AppShell>
      <div className="flex flex-col h-screen overflow-hidden">
        {/* Global Film Production 5-Step Workflow Nav */}
        <ProjectWorkflowNav
          projectId={projectId}
          activeStep="assets"
          projectTitle={project?.title}
          visualStyle={project?.visualStyle}
        />

        <div className="flex flex-1 overflow-hidden">
          {/* Left panel */}
          <div className="w-64 shrink-0 border-r border-slate-200 bg-white overflow-y-auto py-6 px-3 shadow-xs">
          <div className="px-3 mb-4 text-xs text-slate-500 flex gap-1 items-center font-medium">
            <Link href={`/projects/${projectId}`} className="hover:text-slate-800">Project</Link>
            <ChevronRight className="h-2.5 w-2.5" />
            <span className="text-slate-900 font-bold">Production Bible</span>
          </div>

          {assets.length === 0 && !activeJobId && (
            <div className="px-3 space-y-3">
              <p className="text-sm text-slate-600">Extract characters, locations, and props from your approved screenplay.</p>
              {error && <p className="text-rose-600 text-xs font-medium">{error}</p>}
              <Button size="sm" loading={generating} onClick={() => generate(false)} className="w-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-xs">
                <Sparkles className="h-3.5 w-3.5 mr-1" /> Extract Bible
              </Button>
              <Button size="sm" variant="ghost" onClick={() => generate(true)} className="w-full text-slate-600">Test mock</Button>
            </div>
          )}

          {activeJobId && (
            <div className="px-3 flex items-center gap-2 text-sm text-blue-700 font-medium">
              <span className="h-3 w-3 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
              Extracting…
            </div>
          )}

          {assets.length > 0 && (
            <>
              {Object.entries(grouped).map(([type, list]) => list.length > 0 && (
                <div key={type} className="mb-4">
                  <p className="px-3 text-xs font-bold text-slate-400 mb-1.5 uppercase tracking-wider">{TYPE_LABEL[type] || `${type}S`}</p>
                  {list.map(a => (
                    <button key={a.id} onClick={() => setSelected(a)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-sm flex items-center gap-2 transition-all ${
                        selected?.id === a.id
                          ? "bg-slate-100 text-slate-900 font-semibold border border-slate-200/80 shadow-2xs"
                          : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      }`}>
                      {TYPE_ICON[type]}
                      <span className="flex-1 truncate">{a.name}</span>
                      <Badge status={artifactStatusBadge(a.approvalStatus)} label="" />
                    </button>
                  ))}
                </div>
              ))}
              <div className="px-3 mt-4">
                <Button size="sm" variant="ghost" loading={generating} onClick={() => generate(false)} className="w-full text-slate-600 hover:text-slate-900">
                  Re-extract
                </Button>
              </div>
            </>
          )}
        </div>

        {/* Right: detail */}
        <div className="flex-1 overflow-y-auto px-8 py-6 bg-slate-50/40">
          {!selected ? (
            <div className="text-slate-400 text-sm mt-10">Select an asset from the list to view details.</div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold text-slate-900">{isEditing ? "Edit Asset" : selected.name}</h2>
                  <span className="text-xs bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full text-slate-700 font-semibold">{selected.assetType}</span>
                  {!isEditing && <Badge status={artifactStatusBadge(selected.approvalStatus)} label={selected.approvalStatus} />}
                </div>

                <div className="flex items-center gap-2">
                  {!isEditing ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => startEditing(selected)}
                        className="gap-1.5 text-xs border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs"
                      >
                        <Edit2 className="h-3.5 w-3.5 text-slate-500" />
                        <span>Edit Asset</span>
                      </Button>

                      {selected.approvalStatus !== "APPROVED" && (
                        <Button size="sm" onClick={() => void approve(selected.id)} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                          Approve
                        </Button>
                      )}

                      <Link href={`/projects/${projectId}/storyboard`}>
                        <Button size="sm" variant="secondary" className="gap-1.5 text-xs bg-white border-slate-200 shadow-2xs text-slate-800 font-semibold">
                          <span>View in Storyboard</span>
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      </Link>
                    </>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        disabled={savingAsset}
                        onClick={saveAsset}
                        className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{savingAsset ? "Saving…" : "Save Changes"}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setIsEditing(false)}
                        className="text-xs text-slate-500 hover:text-slate-800"
                      >
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {isEditing ? (
                <div className="space-y-4 max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 mb-6 shadow-xs">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Asset Name</label>
                    <input
                      type="text"
                      value={editName}
                      onChange={e => setEditName(e.target.value)}
                      className="w-full text-sm bg-slate-50 text-slate-900 border border-slate-300 rounded-xl px-3 py-2 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Description / Core Bio</label>
                    <textarea
                      rows={3}
                      value={editDesc}
                      onChange={e => setEditDesc(e.target.value)}
                      className="w-full text-xs bg-slate-50 text-slate-900 border border-slate-300 rounded-xl p-3 focus:border-amber-500 focus:outline-none leading-relaxed"
                    />
                  </div>

                  {selected.assetType === "CHARACTER" && (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-blue-700 mb-1">
                          Google Flow Character Creation Prompt (Paste into Google Flow &ldquo;Characters&rdquo; Menu)
                        </label>
                        <textarea
                          rows={4}
                          value={editFlowPrompt}
                          onChange={e => setEditFlowPrompt(e.target.value)}
                          className="w-full text-xs font-mono bg-blue-50/40 text-slate-900 border border-blue-300 rounded-xl p-3 focus:border-blue-500 focus:outline-none leading-relaxed"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-purple-700 mb-1">
                          Voice Settings Directive (Accent, tone, cadence for Character Voice Settings)
                        </label>
                        <textarea
                          rows={2}
                          value={editVoice}
                          onChange={e => setEditVoice(e.target.value)}
                          className="w-full text-xs font-mono bg-purple-50/40 text-slate-900 border border-purple-300 rounded-xl p-3 focus:border-purple-500 focus:outline-none leading-relaxed"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Locked Wardrobe</label>
                          <input
                            type="text"
                            value={editWardrobe}
                            onChange={e => setEditWardrobe(e.target.value)}
                            className="w-full text-xs bg-slate-50 text-slate-900 border border-slate-300 rounded-xl px-3 py-2 focus:border-amber-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Personality / Demeanor</label>
                          <input
                            type="text"
                            value={editPersonality}
                            onChange={e => setEditPersonality(e.target.value)}
                            className="w-full text-xs bg-slate-50 text-slate-900 border border-slate-300 rounded-xl px-3 py-2 focus:border-amber-500 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-amber-800 mb-1">Master AI Consistency Anchor</label>
                        <textarea
                          rows={2}
                          value={editAnchor}
                          onChange={e => setEditAnchor(e.target.value)}
                          className="w-full text-xs font-mono bg-amber-50/40 text-slate-900 border border-amber-300 rounded-xl p-3 focus:border-amber-500 focus:outline-none leading-relaxed"
                        />
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <>
                  <p className="text-slate-700 text-sm leading-relaxed mb-5 font-medium">{selected.description}</p>
              
              {(() => {
                const attrs = JSON.parse(selected.attributes || "{}");
                const charTag = attrs.characterTag || `@${selected.name.replace(/[^a-zA-Z0-9]/g, "")}`;
                const flowPrompt = attrs.googleFlowCharacterPrompt || `${selected.name}, ${selected.description}, wearing ${attrs.wardrobe || "traditional attire"}. 8k, photorealistic cinematic portrait, soft daylight, neutral background.`;
                const voiceProfile = attrs.voiceProfile || "Authentic regional native accent, natural vocal inflection and grounded tone.";

                return (
                  <div className="space-y-4">
                    {/* Canonical Visual Reference Station (Supported for Characters, Locations, Props, Costumes, Vehicles & Style References) */}
                    {(() => {
                      const canonicalMedia =
                        (selected.canonicalMediaId
                          ? selected.mediaAssets?.find(m => m.id === selected.canonicalMediaId)
                          : undefined) ||
                        selected.mediaAssets?.find(m => m.isCanonical) ||
                        selected.mediaAssets?.[0];
                      const isGeneratingPortrait = generatingPortraitAssetId === selected.id;
                      const isChar = selected.assetType === "CHARACTER";
                      const stationLabel = isChar ? "Stage 1: Character Casting" : `${selected.assetType} Reference`;
                      const assetVisualTitle = isChar
                        ? `Master Visual Portrait (${charTag})`
                        : `Canonical Visual Reference (${selected.name})`;

                      return (
                        <div className="rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50/70 to-orange-50/40 p-5 space-y-4 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-amber-200">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-200 text-amber-900 border border-amber-300">
                                {stationLabel}
                              </span>
                              <span className="text-xs font-bold text-slate-900">
                                {assetVisualTitle}
                              </span>
                            </div>
                            <span className="text-[11px] font-semibold text-amber-800 bg-amber-100/80 px-2.5 py-0.5 rounded-full border border-amber-200">
                              FLUX.1 Default · Continuity Lock
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                            {/* Reference Visual Frame */}
                            <div className="md:col-span-4 flex flex-col items-center">
                              {canonicalMedia ? (
                                <div className="relative group w-44 h-44 rounded-2xl overflow-hidden border-2 border-amber-300 shadow-md bg-slate-900">
                                  <img
                                    src={`/api/media/file?path=${encodeURIComponent(canonicalMedia.storagePath)}&v=${canonicalMedia.id}`}
                                    alt={selected.name}
                                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2.5 justify-between">
                                    <span className="text-[10px] text-white font-medium truncate">{selected.name}</span>
                                    <button
                                      type="button"
                                      onClick={() => downloadPortrait(canonicalMedia.storagePath, selected.name)}
                                      className="p-1 bg-white/90 hover:bg-white text-slate-900 rounded-md shadow"
                                      title="Download reference visual"
                                    >
                                      <Download className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="w-44 h-44 rounded-2xl border-2 border-dashed border-amber-300/80 bg-white/70 flex flex-col items-center justify-center p-3 text-center shadow-inner">
                                  <ImageIcon className="h-10 w-10 text-amber-400 mb-1" />
                                  <span className="text-xs font-bold text-slate-700">No Reference Yet</span>
                                  <span className="text-[10px] text-slate-500 mt-0.5">Generate locked visual reference</span>
                                </div>
                              )}
                            </div>

                            {/* Actions & Explainer */}
                            <div className="md:col-span-8 space-y-3">
                              <p className="text-xs text-slate-700 leading-relaxed">
                                {isChar
                                  ? "Generate your Character Visual Portrait first to lock facial traits, hair, and costume across every scene and shot."
                                  : "Generate a Canonical Visual Reference for this prop, location, costume, vehicle, or style guide so every downstream shot preserves consistent geometry and look."}
                              </p>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => generateCharacterPortrait(selected.id)}
                                  disabled={isGeneratingPortrait}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 transition shadow-xs disabled:opacity-50"
                                >
                                  {isGeneratingPortrait ? (
                                    <>
                                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                      <span>Generating Visual…</span>
                                    </>
                                  ) : canonicalMedia ? (
                                    <>
                                      <RefreshCw className="h-3.5 w-3.5" />
                                      <span>Regenerate Reference (FLUX.1)</span>
                                    </>
                                  ) : (
                                    <>
                                      <Sparkles className="h-3.5 w-3.5" />
                                      <span>{isChar ? "Generate Character Portrait" : "Generate Reference Image"}</span>
                                    </>
                                  )}
                                </button>

                                {canonicalMedia && (
                                  <button
                                    type="button"
                                    onClick={() => downloadPortrait(canonicalMedia.storagePath, selected.name)}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 transition shadow-2xs"
                                  >
                                    <Download className="h-3.5 w-3.5 text-amber-600" />
                                    <span>Download Reference</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => window.open("https://aitestkitchen.withgoogle.com/tools/video-fx", "_blank")}
                                  className="inline-flex items-center gap-1 text-xs font-bold px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition shadow-xs"
                                >
                                  <span>Open Google Flow ↗</span>
                                  <ExternalLink className="h-3 w-3" />
                                </button>

                                <label className="cursor-pointer">
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) void importAssetImage(selected.id, f);
                                    }}
                                  />
                                  <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-xl transition shadow-2xs">
                                    <Upload className="h-3.5 w-3.5" />
                                    <span>{importingAssetId === selected.id ? "Importing..." : "Import External Image"}</span>
                                  </span>
                                </label>
                              </div>

                              {/* Asset External Tracking, Revisions & Versions */}
                              <div className="pt-2 border-t border-amber-200/70 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-slate-700">External Status:</span>
                                    <span className="px-2 py-0.5 rounded-full bg-white border border-amber-300 font-bold text-[10px] text-slate-800">
                                      {(selected.assetTracking?.effectiveStage || "NOT_STARTED").replace(/_/g, " ")}
                                    </span>
                                    {selected.assetTracking?.isPromptStale && (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 font-semibold text-[10px]">
                                        Prompt updated since handoff
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={assetToolInput}
                                      onChange={(e) => setAssetToolInput(e.target.value)}
                                      placeholder="External tool..."
                                      className="w-28 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px]"
                                    />
                                    <button
                                      type="button"
                                      disabled={assetTrackerBusy}
                                      onClick={() =>
                                        void trackAssetAction({
                                          action: "CONFIRM_EXTERNAL_GENERATION",
                                          targetType: "ASSET",
                                          targetId: selected.id,
                                          externalTool: assetToolInput.trim() || "Google Flow",
                                        })
                                      }
                                      className="px-2 py-0.5 rounded bg-white hover:bg-amber-100 border border-amber-300 text-[10px] font-semibold text-slate-800"
                                    >
                                      Confirm Generating
                                    </button>
                                  </div>
                                </div>

                                {(selected.assetTracking?.revisions || [])
                                  .filter((r: any) => r.status === "OPEN")
                                  .map((rev: any) => (
                                    <div
                                      key={rev.id}
                                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900"
                                    >
                                      <span>
                                        <strong>Revision R{rev.round}:</strong> {rev.reason}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={assetTrackerBusy}
                                        onClick={() =>
                                          void trackAssetAction({
                                            action: "RESOLVE_REVISION",
                                            targetKind: "ASSET",
                                            targetId: selected.id,
                                            revisionId: rev.id,
                                            resolvedMediaId: canonicalMedia?.id,
                                          })
                                        }
                                        className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold text-[10px]"
                                      >
                                        Resolve
                                      </button>
                                    </div>
                                  ))}

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={assetRevisionReason}
                                    onChange={(e) => setAssetRevisionReason(e.target.value)}
                                    placeholder="Asset revision note..."
                                    className="flex-1 min-w-[180px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px]"
                                  />
                                  <button
                                    type="button"
                                    disabled={assetTrackerBusy || !assetRevisionReason.trim()}
                                    onClick={async () => {
                                      const ok = await trackAssetAction({
                                        action: "REQUEST_REVISION",
                                        targetKind: "ASSET",
                                        targetId: selected.id,
                                        reason: assetRevisionReason.trim(),
                                        mediaId: canonicalMedia?.id,
                                      });
                                      if (ok) setAssetRevisionReason("");
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold disabled:opacity-50"
                                  >
                                    Request Revision
                                  </button>
                                </div>

                                {selected.mediaAssets && selected.mediaAssets.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {selected.mediaAssets.map((m, idx) => {
                                      const isSelectedCanonical = selected.canonicalMediaId
                                        ? selected.canonicalMediaId === m.id
                                        : m.isCanonical;
                                      return (
                                        <button
                                          key={m.id}
                                          type="button"
                                          disabled={assetTrackerBusy}
                                          onClick={() =>
                                            void trackAssetAction({
                                              action: "SELECT_MEDIA",
                                              targetType: "ASSET",
                                              targetId: selected.id,
                                              mediaId: m.id,
                                            })
                                          }
                                          className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border transition ${
                                            isSelectedCanonical
                                              ? "bg-amber-500 text-slate-950 border-amber-600 font-bold"
                                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                                          }`}
                                        >
                                          #{selected.mediaAssets!.length - idx} {m.source === "MANUAL_IMPORT" ? "External" : "AI"}
                                          {isSelectedCanonical ? " ★" : ""}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Google Flow "Characters" Setup Guide (Crucial for VideoFX / Veo consistency) */}
                    {selected.assetType === "CHARACTER" && (
                      <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-5 space-y-3.5 shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-blue-200">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700 border border-blue-300">
                              Character Image Prompt
                            </span>
                            <span className="text-xs font-bold text-slate-900">
                              For Google Flow / Midjourney / FLUX / Kling
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(flowPrompt, "charPrompt")}
                            className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 font-bold transition shadow-2xs"
                          >
                            {copiedField === "charPrompt" ? <CheckCheck className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            <span>{copiedField === "charPrompt" ? "Copied Prompt!" : "Copy Character Image Prompt"}</span>
                          </button>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed">
                          In Google Flow, navigate to the left sidebar under <strong className="text-blue-800">&ldquo;Characters&rdquo;</strong>. Name this character <strong className="text-amber-800">{selected.name}</strong>, paste this image prompt (or upload the generated portrait above), and set their voice. Once saved, every scene video prompt tags <strong className="text-blue-800">{charTag}</strong> to lock their face and voice!
                        </p>

                        <div className="space-y-1.5 pt-1">
                          <pre className="text-xs text-slate-900 bg-white p-3.5 rounded-xl border border-blue-200 font-mono whitespace-pre-wrap leading-relaxed shadow-2xs">
                            {flowPrompt}
                          </pre>
                        </div>

                        {/* Voice Directive */}
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-purple-800 uppercase tracking-wider flex items-center gap-1">
                              <Mic className="h-3 w-3 text-purple-600" /> Voice Settings Directive (Set in Character Voice Menu)
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(voiceProfile, "voiceProfile")}
                              className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-lg bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 font-bold transition shadow-2xs"
                            >
                              {copiedField === "voiceProfile" ? <CheckCheck className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              <span>{copiedField === "voiceProfile" ? "Copied Voice!" : "Copy Voice Settings"}</span>
                            </button>
                          </div>
                          <p className="text-xs text-purple-900 bg-white p-3 rounded-xl border border-purple-200 font-mono leading-relaxed shadow-2xs">
                            {voiceProfile}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Master Character Consistency Anchor */}
                    {attrs.consistencyAnchor && (
                      <div className="rounded-2xl border border-amber-300 bg-amber-50/40 p-5 space-y-2 shadow-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                            <Sparkles className="h-3.5 w-3.5 text-amber-600" /> Master AI Video Consistency Anchor
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(attrs.consistencyAnchor, "anchor")}
                            className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold transition shadow-2xs"
                          >
                            {copiedField === "anchor" ? <CheckCheck className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            <span>{copiedField === "anchor" ? "Copied Anchor!" : "Copy Anchor"}</span>
                          </button>
                        </div>
                        <p className="text-xs text-slate-900 leading-relaxed font-mono bg-white p-3.5 rounded-xl border border-amber-200 shadow-2xs">
                          {attrs.consistencyAnchor}
                        </p>
                      </div>
                    )}

                    {/* Wardrobe & Attributes Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      {attrs.wardrobe && (
                        <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-2xs">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Locked Wardrobe</span>
                          <p className="text-xs text-slate-800 font-medium mt-1">{attrs.wardrobe}</p>
                        </div>
                      )}
                      {attrs.personality && (
                        <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-2xs">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Personality &amp; Posture</span>
                          <p className="text-xs text-slate-800 font-medium mt-1">{attrs.personality}</p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
    </AppShell>
  );
}
