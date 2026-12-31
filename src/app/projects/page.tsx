"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/nav/AppShell";
import { Button } from "@/components/ui/button";
import { Film, Plus, ArrowRight, Trash2, Tv, Settings2, ShieldCheck, X } from "lucide-react";

interface ChannelSeries {
  id: string;
  title: string;
  slug: string;
  description?: string | null;
  workflowModule?: string | null;
  visualStyle: string;
  genre?: string | null;
  tone?: string | null;
  dialogueMode: string;
  aspectRatio: string;
  targetRuntime: number;
  storyLanguage: string;
  defaultStudioEnvironment?: string | null;
  creativeProfileJson?: string | null;
}

interface Project {
  id: string;
  title: string;
  description?: string;
  seriesId?: string | null;
  series?: {
    id: string;
    title: string;
    slug: string;
    workflowModule?: string | null;
    visualStyle?: string;
  } | null;
  currentStage: string;
  status: string;
  updatedAt: string;
  productionSummary?: {
    completionPercent: number;
    isCompleted: boolean;
    shotsTotal: number;
    shotsApproved: number;
    openRevisionsCount: number;
  } | null;
}

const stageLabel: Record<string, string> = {
  BRIEF: "Brief", STORY: "Story ✓", BIBLE: "Production Bible",
  STORYBOARD: "Storyboard", GENERATION: "Generating", EDITING: "Editing",
  EXPORT: "Export", COMPLETE: "Complete ✓",
};

function channelBadgeStyle(slug?: string | null): string {
  if (slug === "inedible-tech-asmr") return "bg-amber-50 text-amber-800 border-amber-200";
  if (slug === "tvkadviser") return "bg-blue-50 text-blue-800 border-blue-200";
  if (slug === "cinemascenescetch") return "bg-rose-50 text-rose-800 border-rose-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [channels, setChannels] = useState<ChannelSeries[]>([]);
  const [activeChannelFilter, setActiveChannelFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Create / Edit Channel Modal State
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [savingChannel, setSavingChannel] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [channelForm, setChannelForm] = useState({
    title: "",
    slug: "",
    description: "",
    workflowModule: "general-cinema",
    visualStyle: "PHOTOREALISTIC_CINEMATIC",
    genre: "Narrative Cinema",
    tone: "Authoritative & Realistic",
    dialogueMode: "DIALOGUE",
    aspectRatio: "PORTRAIT_9_16",
    targetRuntime: 60,
    storyLanguage: "Tamil",
    defaultStudioEnvironment: "",
    storytellingRule: "",
    cinematographyRule: "",
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [projRes, chRes] = await Promise.all([
        fetch("/api/projects"),
        fetch("/api/series"),
      ]);
      const [projData, chData] = await Promise.all([projRes.json(), chRes.json()]);
      setProjects(projData.data?.projects ?? []);
      setChannels(chData.data?.series ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openNewChannelModal() {
    setEditingChannelId(null);
    setChannelError(null);
    setChannelForm({
      title: "",
      slug: "",
      description: "",
      workflowModule: "general-cinema",
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      genre: "Narrative Cinema",
      tone: "Authoritative & Realistic",
      dialogueMode: "DIALOGUE",
      aspectRatio: "PORTRAIT_9_16",
      targetRuntime: 60,
      storyLanguage: "Tamil",
      defaultStudioEnvironment: "",
      storytellingRule: "",
      cinematographyRule: "",
    });
    setChannelModalOpen(true);
  }

  function openEditChannelModal(ch: ChannelSeries) {
    let parsed: any = {};
    try {
      if (ch.creativeProfileJson) parsed = JSON.parse(ch.creativeProfileJson);
    } catch {}
    setEditingChannelId(ch.id);
    setChannelError(null);
    setChannelForm({
      title: ch.title,
      slug: ch.slug,
      description: ch.description || "",
      workflowModule: ch.workflowModule || "general-cinema",
      visualStyle: ch.visualStyle || "PHOTOREALISTIC_CINEMATIC",
      genre: ch.genre || "",
      tone: ch.tone || "",
      dialogueMode: ch.dialogueMode || "DIALOGUE",
      aspectRatio: ch.aspectRatio || "PORTRAIT_9_16",
      targetRuntime: ch.targetRuntime || 60,
      storyLanguage: ch.storyLanguage || "Tamil",
      defaultStudioEnvironment: ch.defaultStudioEnvironment || "",
      storytellingRule: parsed.storytellingApproach || "",
      cinematographyRule: parsed.cinematography || "",
    });
    setChannelModalOpen(true);
  }

  async function handleSaveChannel(e: React.FormEvent) {
    e.preventDefault();
    setSavingChannel(true);
    setChannelError(null);
    try {
      const slugVal =
        channelForm.slug.trim() ||
        channelForm.title
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") ||
        `channel-${Date.now()}`;

      const creativeProfile: Record<string, unknown> = {
        workflowModuleId: channelForm.workflowModule || "general-cinema",
        visualStyle: channelForm.visualStyle,
        ...(channelForm.genre ? { genre: channelForm.genre } : {}),
        ...(channelForm.storytellingRule ? { storytellingApproach: channelForm.storytellingRule } : {}),
        ...(channelForm.cinematographyRule ? { cinematography: channelForm.cinematographyRule } : {}),
      };

      const url = editingChannelId ? `/api/series/${editingChannelId}` : "/api/series";
      const method = editingChannelId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: channelForm.title.trim(),
          ...(editingChannelId ? {} : { slug: slugVal }),
          description: channelForm.description.trim() || undefined,
          workflowModule: channelForm.workflowModule,
          visualStyle: channelForm.visualStyle,
          genre: channelForm.genre.trim() || undefined,
          tone: channelForm.tone.trim() || undefined,
          dialogueMode: channelForm.dialogueMode,
          aspectRatio: channelForm.aspectRatio,
          targetRuntime: Number(channelForm.targetRuntime) || 60,
          storyLanguage: channelForm.storyLanguage,
          defaultStudioEnvironment: channelForm.defaultStudioEnvironment.trim() || undefined,
          creativeProfile,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error?.message || "Failed to save channel");
      setChannelModalOpen(false);
      await loadAll();
      if (d.data?.series?.id) {
        setActiveChannelFilter(d.data.series.id);
      }
    } catch (err: any) {
      setChannelError(err.message || "Failed to save channel");
    } finally {
      setSavingChannel(false);
    }
  }

  async function handleRename(e: React.MouseEvent, proj: Project) {
    e.preventDefault();
    e.stopPropagation();
    const nextTitle = window.prompt("Rename project:", proj.title)?.trim();
    if (!nextTitle || nextTitle === proj.title) return;
    try {
      const res = await fetch(`/api/projects/${proj.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: nextTitle }),
      });
      if (res.ok) {
        setProjects((prev) => prev.map((item) => (item.id === proj.id ? { ...item, title: nextTitle } : item)));
      }
    } catch {}
  }

  function getProjectHref(p: Project): string {
    const slug = (p.series?.slug || p.series?.title || "").toLowerCase();
    if (slug === "cinemascenescetch") {
      const isFlip = /\(flipbook\)|^flipbook\b/i.test(`${p.title || ""} ${p.description || ""}`);
      return `/sketch-studio?projectId=${encodeURIComponent(p.id)}&tab=${isFlip ? "flipbook" : "drawing"}`;
    }
    return `/projects/${p.id}`;
  }

  async function handleDelete(e: React.MouseEvent, proj: Project) {
    e.preventDefault();
    e.stopPropagation();
    if (!window.confirm(`Delete "${proj.title}"? This removes the project and its scenes from the database.`)) {
      return;
    }
    setDeletingId(proj.id);
    try {
      const res = await fetch(`/api/projects/${proj.id}`, { method: "DELETE" });
      if (res.ok) {
        setProjects((prev) => prev.filter((item) => item.id !== proj.id));
      }
    } finally {
      setDeletingId(null);
    }
  }

  const activeChannelObj =
    activeChannelFilter !== "ALL" && activeChannelFilter !== "STANDALONE"
      ? channels.find((c) => c.id === activeChannelFilter) || null
      : null;

  const filteredProjects = projects.filter((p) => {
    if (activeChannelFilter === "ALL") return true;
    if (activeChannelFilter === "STANDALONE") return !p.seriesId;
    return p.seriesId === activeChannelFilter;
  });

  const standaloneCount = projects.filter((p) => !p.seriesId).length;
  const newProjectHref = activeChannelObj
    ? `/projects/new?channelId=${activeChannelObj.id}`
    : "/projects/new";

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto px-8 py-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">YouTube Channels &amp; Projects</h1>
            <p className="text-slate-500 text-sm mt-1">
              Each channel keeps its own isolated rules, style, language, and AI prompt templates.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              onClick={openNewChannelModal}
              className="border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold"
            >
              <Tv className="h-4 w-4 mr-1.5 text-amber-600" /> New Channel
            </Button>
            <Link href={newProjectHref}>
              <Button className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-xs">
                <Plus className="h-4 w-4 mr-1.5" />
                {activeChannelObj ? `New video in ${activeChannelObj.title}` : "New project"}
              </Button>
            </Link>
          </div>
        </div>

        {/* Channel Switcher Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveChannelFilter("ALL")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
              activeChannelFilter === "ALL"
                ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
            }`}
          >
            All Channels ({projects.length})
          </button>

          {channels.map((ch) => {
            const count = projects.filter((p) => p.seriesId === ch.id).length;
            const isActive = activeChannelFilter === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveChannelFilter(ch.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 ${
                  isActive
                    ? "bg-amber-500 text-slate-950 border-amber-600 shadow-xs"
                    : "bg-white text-slate-700 border-slate-200 hover:border-amber-300"
                }`}
              >
                <Tv className="h-3.5 w-3.5 shrink-0" />
                <span>{ch.title}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isActive ? "bg-slate-950/15" : "bg-slate-100 text-slate-600"}`}>
                  {count}
                </span>
              </button>
            );
          })}

          {standaloneCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveChannelFilter("STANDALONE")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                activeChannelFilter === "STANDALONE"
                  ? "bg-slate-800 text-white border-slate-800 shadow-xs"
                  : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
              }`}
            >
              Standalone ({standaloneCount})
            </button>
          )}
        </div>

        {/* Selected Channel Rulebook Banner */}
        {activeChannelObj && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span className="font-bold text-slate-900 text-sm">{activeChannelObj.title} Rulebook</span>
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${channelBadgeStyle(activeChannelObj.slug)}`}>
                  {activeChannelObj.visualStyle} · {activeChannelObj.dialogueMode} · {activeChannelObj.storyLanguage} · {activeChannelObj.aspectRatio === "PORTRAIT_9_16" ? "9:16" : activeChannelObj.aspectRatio === "LANDSCAPE_16_9" ? "16:9" : "1:1"}
                </span>
              </div>
              {activeChannelObj.description && (
                <p className="text-xs text-slate-600">{activeChannelObj.description}</p>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => openEditChannelModal(activeChannelObj)}
              className="border-slate-300 text-slate-700 text-xs font-semibold"
            >
              <Settings2 className="h-3.5 w-3.5 mr-1.5" /> Edit Channel Rules
            </Button>
          </div>
        )}

        {loading && (
          <div className="py-20 text-center">
            <p className="text-slate-500 text-sm">Loading productions…</p>
          </div>
        )}

        {!loading && filteredProjects.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-12 text-center shadow-xs">
            <Film className="h-10 w-10 text-slate-400 mx-auto mb-3" />
            <p className="text-slate-800 font-semibold text-base">
              {activeChannelObj ? `No videos in "${activeChannelObj.title}" yet` : "No projects yet"}
            </p>
            <p className="text-slate-500 text-sm mt-1 mb-5">
              {activeChannelObj
                ? `Start a new video inside "${activeChannelObj.title}" — its rules and style will apply automatically.`
                : "Select a YouTube channel or describe your film idea to start."}
            </p>
            <Link href={newProjectHref}>
              <Button className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold">
                <Plus className="h-4 w-4 mr-1.5" />
                {activeChannelObj ? `Create video in ${activeChannelObj.title}` : "Create first project"}
              </Button>
            </Link>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProjects.map((p) => (
            <Link key={p.id} href={getProjectHref(p)} className="group block">
              <div className="h-full rounded-2xl border border-slate-200 bg-white p-5 hover:border-amber-400 hover:shadow-md transition shadow-xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${channelBadgeStyle(p.series?.slug)}`}>
                      {p.series?.title || "Standalone"}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleRename(e, p)}
                        title="Rename project"
                        className="p-1 rounded-lg text-slate-300 hover:text-amber-600 hover:bg-amber-50 transition text-[11px]"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, p)}
                        disabled={deletingId === p.id}
                        title="Delete project"
                        className="p-1 rounded-lg text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </div>
                  <h2 className="font-bold text-slate-900 group-hover:text-amber-600 transition-colors line-clamp-2 mb-1.5">
                    {p.title}
                  </h2>
                  {p.description && (
                    <p className="text-slate-500 text-xs line-clamp-2 mb-4 leading-relaxed">
                      {p.description}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-slate-100 gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 font-medium text-slate-700">
                      {stageLabel[p.currentStage] ?? p.currentStage}
                    </span>
                    {p.productionSummary && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold border ${
                          p.productionSummary.isCompleted
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : p.productionSummary.openRevisionsCount > 0
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-slate-50 text-slate-600 border-slate-200"
                        }`}
                      >
                        {p.productionSummary.completionPercent}%
                        {p.productionSummary.shotsTotal > 0
                          ? ` · ${p.productionSummary.shotsApproved}/${p.productionSummary.shotsTotal} clips`
                          : ""}
                        {p.productionSummary.openRevisionsCount > 0
                          ? ` · ${p.productionSummary.openRevisionsCount} rev`
                          : ""}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {new Date(p.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Create / Edit Channel Modal */}
      {channelModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingChannelId ? `Edit Channel Rules: ${channelForm.title}` : "Create New YouTube Channel"}
              </h2>
              <button
                type="button"
                onClick={() => setChannelModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveChannel} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Channel Name *</label>
                  <input
                    required
                    value={channelForm.title}
                    onChange={(e) => setChannelForm({ ...channelForm, title: e.target.value })}
                    placeholder="e.g. cinemascenescetch"
                    className={modalInputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Niche Workflow Rulebook</label>
                  <select
                    value={channelForm.workflowModule}
                    onChange={(e) => setChannelForm({ ...channelForm, workflowModule: e.target.value })}
                    className={modalInputCls}
                  >
                    <option value="general-cinema">General Cinema / Civic / Music Sketch</option>
                    <option value="inedible-kitchen">The Inedible Kitchen (ASMR Cooking)</option>
                    <option value="ghibli-storytelling">Ghibli Storytelling</option>
                    <option value="historical-documentary">Historical Documentary</option>
                    <option value="wildlife-documentary">Wildlife Documentary</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Channel Description</label>
                <input
                  value={channelForm.description}
                  onChange={(e) => setChannelForm({ ...channelForm, description: e.target.value })}
                  placeholder="What kind of videos this channel publishes..."
                  className={modalInputCls}
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Default Visual Style</label>
                  <select
                    value={channelForm.visualStyle}
                    onChange={(e) => setChannelForm({ ...channelForm, visualStyle: e.target.value })}
                    className={modalInputCls}
                  >
                    <option value="PHOTOREALISTIC_CINEMATIC">Photorealistic Cinematic</option>
                    <option value="CARTOON_2D">2D Cartoon / Hand-Drawn Sketch Animation</option>
                    <option value="CULINARY_MACRO_ASMR">Culinary ASMR &amp; Cooking</option>
                    <option value="GHIBLI_ANIME">Studio Ghibli Anime</option>
                    <option value="ANIMATION_3D">3D Kids Animation</option>
                    <option value="DOCUMENTARY">Documentary Realism</option>
                    <option value="VINTAGE_FILM">Vintage Historical Film</option>
                    <option value="WATERCOLOR">Watercolor Illustration</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Default Audio Mode</label>
                  <select
                    value={channelForm.dialogueMode}
                    onChange={(e) => setChannelForm({ ...channelForm, dialogueMode: e.target.value })}
                    className={modalInputCls}
                  >
                    <option value="DIALOGUE">Character Dialogue</option>
                    <option value="HYBRID">Hybrid (Tamil Songs / Dialogue + Voiceover)</option>
                    <option value="PURE_ASMR_FOLEY">Pure ASMR / Foley (No speech)</option>
                    <option value="VOICEOVER">Narrator Voiceover</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Language</label>
                  <select
                    value={channelForm.storyLanguage}
                    onChange={(e) => setChannelForm({ ...channelForm, storyLanguage: e.target.value })}
                    className={modalInputCls}
                  >
                    <option value="Tamil">Tamil</option>
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                    <option value="Telugu">Telugu</option>
                    <option value="Malayalam">Malayalam</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Aspect Ratio</label>
                  <select
                    value={channelForm.aspectRatio}
                    onChange={(e) => setChannelForm({ ...channelForm, aspectRatio: e.target.value })}
                    className={modalInputCls}
                  >
                    <option value="PORTRAIT_9_16">9:16 Vertical Shorts</option>
                    <option value="LANDSCAPE_16_9">16:9 YouTube Widescreen</option>
                    <option value="SQUARE_1_1">1:1 Square</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Genre</label>
                  <input
                    value={channelForm.genre}
                    onChange={(e) => setChannelForm({ ...channelForm, genre: e.target.value })}
                    className={modalInputCls}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Channel Story &amp; Scene Rules</label>
                <textarea
                  rows={2}
                  value={channelForm.storytellingRule}
                  onChange={(e) => setChannelForm({ ...channelForm, storytellingRule: e.target.value })}
                  placeholder="How stories & scenes must be structured for this channel..."
                  className={modalInputCls}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Channel Prompt &amp; Camera Rules</label>
                <textarea
                  rows={2}
                  value={channelForm.cinematographyRule}
                  onChange={(e) => setChannelForm({ ...channelForm, cinematographyRule: e.target.value })}
                  placeholder="Visual framing, character style, lighting, and strict negative rules..."
                  className={modalInputCls}
                />
              </div>

              {channelError && <p className="text-xs text-rose-600 font-medium">{channelError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setChannelModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={savingChannel} className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold">
                  {editingChannelId ? "Save Channel Rules" : "Create Channel"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

const modalInputCls =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none";
