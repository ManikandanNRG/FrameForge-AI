"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/nav/AppShell";
import { Button } from "@/components/ui/button";
import { Sparkles, Tv, ShieldCheck, Layers } from "lucide-react";

const GENRES = [
  "Rural Village Drama / Realistic",
  "Civic & Public Grievance Cinema",
  "Tamil Cinema Multi-Panel Sketch & Plotter Art",
  "Sports / Motivational Drama",
  "Culinary & Cooking ASMR",
  "Friendship / Buddy Comedy",
  "Emotional Family Drama",
  "Action & Adventure / Thriller",
  "Suspense & Mystery",
  "Romance & Feel-Good Drama",
  "Sci-Fi / Futuristic",
  "Historical / Period / Cultural",
  "Horror & Supernatural",
  "Children & Animation",
  "Documentary Realism",
];

const TONES = [
  "Satisfying, Crisp & Hypnotic",
  "Authoritative, Realistic & Socially Impactful",
  "Joyful, Playful, Rhythmic & Wholesome",
  "Playful, Authentic & Energetic",
  "Grounded, Heartfelt & Emotional",
  "Suspenseful, Tense & Thrilling",
  "Inspiring & Motivational",
  "Comedic & Lighthearted",
  "Dark, Gritty & Intense",
  "Poetic & Nostalgic",
  "Epic & Grand",
];

const AUDIENCES = [
  "Universal / Family Audience",
  "Kids, Families & Tamil Music Viewers",
  "Citizens & Government Civic Reviewers",
  "Youth & Young Adults (18–35)",
  "Kids & Children (All Ages)",
  "Rural & Regional Cinema Community",
  "Social Media & Short-form Viewers (Reels / Shorts)",
  "Mature & Thoughtful Cinema Lovers",
];

const RUNTIME_PRESETS = [
  { seconds: 20, label: "20s — Viral Rapid ASMR (Bayashi 2X Pacing · 4-5 High-Density Scenes) [60M+ Views Standard]" },
  { seconds: 30, label: "30s — Viral Reel / Quick Short (~4-5 shots)" },
  { seconds: 45, label: "45s — Teaser / Short Scene (~6-7 shots)" },
  { seconds: 60, label: "60s (1 min) — Standard Short Film (~8-10 shots) [Recommended]" },
  { seconds: 90, label: "90s (1.5 min) — Extended Story Scene (~12-14 shots)" },
  { seconds: 120, label: "120s (2 min) — Mini Cinema Drama (~16-20 shots)" },
  { seconds: 180, label: "180s (3 min) — Cinematic Narrative Film" },
  { seconds: 300, label: "300s (5 min) — Full Narrative Short" },
];

const VISUAL_STYLES = [
  ["GHIBLI_ANIME",             "Studio Ghibli & Whimsical Animation (Lush Scenery)"],
  ["CARTOON_2D",               "2D Kids Cartoon / Hand-Drawn Sketch Animation"],
  ["ANIMATION_3D",             "3D Kids Animation (Pixar / Disney Style)"],
  ["ANIME",                    "Anime (Japanese Cinematic)"],
  ["PHOTOREALISTIC_CINEMATIC", "Photorealistic Cinematic"],
  ["CULINARY_MACRO_ASMR",      "Culinary ASMR & Cooking (Macro Food Realism)"],
  ["DOCUMENTARY",              "Documentary Realism"],
  ["LIVE_ACTION_AD",           "Live-action Commercial"],
  ["STOP_MOTION",              "Stop-motion"],
  ["VINTAGE_FILM",             "Vintage Film / Retro"],
  ["COMIC_BOOK",               "Comic-book / Graphic Novel"],
  ["WATERCOLOR",               "Watercolor Illustration"],
  ["FANTASY_CONCEPT_ART",      "Fantasy Concept Art"],
  ["CUSTOM",                   "Custom style"],
];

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

export default function NewProjectPage() {
  const router = useRouter();
  const [channels, setChannels] = useState<ChannelSeries[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState<string>("");
  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [autoRunPipeline, setAutoRunPipeline] = useState(true);
  const [pipelineProgress, setPipelineProgress] = useState<string | null>(null);
  const [analyzingIdea, setAnalyzingIdea] = useState(false);
  const [autoDetectedBadge, setAutoDetectedBadge] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [createdProjectId, setCreatedProjectId] = useState<string | null>(null);
  const [form, setForm]       = useState({
    title:             "",
    sourceIdea:        "",
    description:       "",
    genre:             "",
    tone:              "",
    visualStyle:       "PHOTOREALISTIC_CINEMATIC",
    dialogueMode:      "DIALOGUE",
    targetRuntime:     60,
    audience:          "",
    storyLanguage:     "English",
    aspectRatio:       "LANDSCAPE_16_9",
    workflowModule:    "",
    studioEnvironment: "",
  });

  function set(k: string, v: string | number) {
    setForm(f => ({ ...f, [k]: v }));
  }

  function applyChannelPreset(channel: ChannelSeries | null) {
    if (!channel) {
      setSelectedChannelId("");
      setForm(f => ({
        ...f,
        workflowModule: "",
        studioEnvironment: "",
      }));
      return;
    }

    setSelectedChannelId(channel.id);
    let parsedProfile: any = null;
    try {
      if (channel.creativeProfileJson) parsedProfile = JSON.parse(channel.creativeProfileJson);
    } catch {}

    setForm(prev => ({
      ...prev,
      workflowModule: channel.workflowModule || "general-cinema",
      visualStyle: channel.visualStyle || prev.visualStyle,
      genre: channel.genre || prev.genre,
      tone: channel.tone || prev.tone,
      dialogueMode: channel.dialogueMode || prev.dialogueMode,
      targetRuntime: channel.targetRuntime || prev.targetRuntime,
      aspectRatio: channel.aspectRatio || prev.aspectRatio,
      storyLanguage: channel.storyLanguage || prev.storyLanguage,
      audience: parsedProfile?.targetAudience || prev.audience,
      studioEnvironment: channel.defaultStudioEnvironment || "",
    }));
  }

  useEffect(() => {
    const queryChannelId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("channelId")
        : null;

    fetch("/api/series")
      .then(r => r.json())
      .then(d => {
        const list: ChannelSeries[] = d.data?.series ?? [];
        setChannels(list);
        if (queryChannelId) {
          const match = list.find(c => c.id === queryChannelId);
          if (match) applyChannelPreset(match);
        }
      })
      .catch(() => {});
  }, []);

  const activeChannel = channels.find(c => c.id === selectedChannelId) || null;
  let activeChannelRules: { storytellingApproach?: string; cinematography?: string; continuity?: string[] } = {};
  if (activeChannel?.creativeProfileJson) {
    try {
      const parsed = JSON.parse(activeChannel.creativeProfileJson);
      activeChannelRules = {
        storytellingApproach: parsed.storytellingApproach,
        cinematography: parsed.cinematography,
        continuity: parsed.characterIdentity?.continuityNotes,
      };
    } catch {}
  }

  async function autoDetectSettings() {
    if (!form.sourceIdea.trim()) {
      setError("Please type a film idea first so AI can analyze it.");
      return;
    }
    setAnalyzingIdea(true);
    setError(null);
    setAutoDetectedBadge(null);

    try {
      const res = await fetch("/api/projects/analyze-idea", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea: form.sourceIdea }),
      });
      const d = await res.json();
      if (d.data?.analysis) {
        const a = d.data.analysis;
        const autoRuntime = a.targetRuntimeSeconds || 60;
        const wf = d.data.recommendedWorkflowModule || "";
        if (activeChannel) {
          // Preserve selected channel's locked rulebook! Only fill empty title / audience.
          setForm(prev => ({
            ...prev,
            title: prev.title ? prev.title : a.suggestedTitle,
            audience: prev.audience || a.targetAudience || "",
          }));
          setAutoDetectedBadge(
            `✓ Locked to channel "${activeChannel.title}" rules · Suggested title filled cleanly`,
          );
        } else {
          setForm(prev => ({
            ...prev,
            title: prev.title ? prev.title : a.suggestedTitle,
            genre: a.genre || prev.genre,
            tone: a.tone || prev.tone,
            targetRuntime: autoRuntime,
            audience: a.targetAudience || prev.audience,
            visualStyle: a.visualStyle || prev.visualStyle,
            dialogueMode: a.dialogueMode || prev.dialogueMode,
            storyLanguage: a.storyLanguage || prev.storyLanguage,
            aspectRatio: a.aspectRatio || prev.aspectRatio,
            workflowModule: wf || prev.workflowModule,
          }));
          setAutoDetectedBadge(
            `✓ Auto-detected: ${wf || "general-cinema"} · ${a.genre} · ${a.dialogueMode} · ${autoRuntime}s · ${a.storyLanguage}`,
          );
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to analyze idea");
    } finally {
      setAnalyzingIdea(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setError(null);
    setPipelineProgress(null);

    try {
      let newProjectId = createdProjectId;
      if (!newProjectId) {
        const payload: Record<string, unknown> = {
          ...form,
          title: form.title.trim() || form.sourceIdea.trim().slice(0, 48) || "Untitled Film",
          seriesId: selectedChannelId || null,
        };
        if (!payload.workflowModule) delete payload.workflowModule;
        if (!payload.studioEnvironment) delete payload.studioEnvironment;

        const r = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.message ?? "Failed to create project");

        newProjectId = d.data.project.id;
        setCreatedProjectId(newProjectId);
      }

      if (autoRunPipeline) {
        setPipelineProgress("⚡ AI Director Studio: Generating screenplay, characters, and storyboard prompts…");
        const pipeRes = await fetch(`/api/projects/${newProjectId}/pipeline/one-click`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoGenerateVideos: false }),
        });
        const pipeData = await pipeRes.json().catch(() => ({}));
        if (pipeRes.ok) {
          router.push(`/projects/${newProjectId}/storyboard`);
          return;
        }
        if (pipeRes.status === 409) {
          router.push(`/projects/${newProjectId}/story?clarify=1`);
          return;
        }
        const rawMsg: string = pipeData?.error?.message || "";
        const isProviderError =
          rawMsg.includes("GEMINI_GENERATION_FAILED") ||
          rawMsg.includes("OPENROUTER_GENERATION_FAILED") ||
          rawMsg.includes("AI generation error") ||
          rawMsg.includes("429") ||
          rawMsg.includes("aborted") ||
          rawMsg.includes("timed out") ||
          rawMsg.includes("quota");
        if (isProviderError) {
          router.push(`/projects/${newProjectId}/story?pipelineWarning=provider`);
          return;
        }
        throw new Error(
          rawMsg ||
            "Project created, but 1-Click pipeline failed (check Settings → Providers). Opening your project studio.",
        );
      }

      router.push(`/projects/${newProjectId}`);
    } catch (err: any) {
      setError(err.message || "Failed to create project");
      setSaving(false);
      setPipelineProgress(null);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl px-8 py-10">
        <h1 className="text-2xl font-bold text-slate-900 mb-1 tracking-tight">New project</h1>
        <p className="text-slate-500 text-sm mb-8">
          Select your YouTube Channel first so its niche rules, style, language, and prompt directives load automatically.
        </p>

        <form onSubmit={submit} className="space-y-6">
          {/* 1. YouTube Channel Selector */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tv className="h-4 w-4 text-amber-600" />
                <label className="text-sm font-bold text-slate-900">1. YouTube Channel *</label>
              </div>
              <span className="text-[11px] text-slate-500">Auto-loads channel rules &amp; style</span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {channels.map(ch => {
                const isSelected = selectedChannelId === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => applyChannelPreset(ch)}
                    className={`text-left p-3.5 rounded-xl border transition ${
                      isSelected
                        ? "border-amber-500 bg-amber-50/70 ring-1 ring-amber-400"
                        : "border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-slate-900">{ch.title}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                        {ch.aspectRatio === "PORTRAIT_9_16" ? "9:16" : ch.aspectRatio === "LANDSCAPE_16_9" ? "16:9" : "1:1"} · {ch.storyLanguage}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                      {ch.description || `${ch.genre || "Cinema"} (${ch.visualStyle})`}
                    </p>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => applyChannelPreset(null)}
                className={`text-left p-3.5 rounded-xl border transition ${
                  selectedChannelId === ""
                    ? "border-slate-700 bg-slate-100 ring-1 ring-slate-400"
                    : "border-dashed border-slate-300 bg-white hover:border-slate-400"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-slate-500" />
                  <span className="font-bold text-sm text-slate-800">Standalone Project</span>
                </div>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  One-off film without linking to a recurring YouTube channel.
                </p>
              </button>
            </div>

            {activeChannel && (
              <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 p-3.5 text-xs text-emerald-950 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>
                    Channel Rules Locked: {activeChannel.title} ({activeChannel.visualStyle} · {activeChannel.dialogueMode} · {activeChannel.storyLanguage})
                  </span>
                </div>
                {activeChannelRules.storytellingApproach && (
                  <p className="text-emerald-900/90 leading-relaxed">
                    <strong>Story Rule:</strong> {activeChannelRules.storytellingApproach}
                  </p>
                )}
                {activeChannelRules.cinematography && (
                  <p className="text-emerald-900/90 leading-relaxed">
                    <strong>Prompt &amp; Camera Rule:</strong> {activeChannelRules.cinematography}
                  </p>
                )}
                {activeChannel.slug === "cinemascenescetch" && (
                  <div className="mt-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-rose-950 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] leading-snug">
                      <strong>Single-Image Sketch Workflow:</strong> Skip multi-scene screenplay delays — upload one image and render a 9:16 progressive sketch or plotter video in seconds.
                    </span>
                    <Link
                      href="/sketch-studio"
                      className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700 transition-colors shrink-0"
                    >
                      Open Dedicated Cinema Sketch Studio →
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Title */}
          <Field label="2. Project / Episode title *">
            <input required value={form.title} onChange={e => set("title", e.target.value)}
              placeholder={
                activeChannel?.slug === "tvkadviser"
                  ? "e.g. Streetlight Grievance — Municipal Ward 12"
                  : activeChannel?.slug === "cinemascenescetch"
                    ? "e.g. '96 Kadhale Kadhale — 3-Panel Train Nostalgia Sketch"
                    : "e.g. Pudukkottai Chronicles"
              }
              className={inputCls} />
          </Field>

          {/* Idea */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-semibold text-slate-800">3. Video idea / Concept *</label>
              <button
                type="button"
                disabled={analyzingIdea}
                onClick={autoDetectSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-semibold transition shadow-xs"
                title="AI reads your idea and fills missing fields while respecting your selected channel rules"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                <span>{analyzingIdea ? "Analyzing with AI…" : "✨ Auto-detect Settings from Idea"}</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-2">
              {activeChannel
                ? `Describe your episode or song concept for "${activeChannel.title}". All channel rules stay locked automatically.`
                : "Describe your film in one sentence or paragraph. Select a channel above or customize manually below."}
            </p>
            <textarea
              required
              rows={4}
              value={form.sourceIdea}
              onChange={e => set("sourceIdea", e.target.value)}
              placeholder={
                activeChannel?.slug === "tvkadviser"
                  ? "e.g. Night public grievance short film showing unlit railway crossing hazards and proposing solar smart streetlamps to Pudukkottai Municipality..."
                  : activeChannel?.slug === "cinemascenescetch"
                    ? "e.g. Vertical 3-panel pencil & colored-pencil sketch of Ram & Janu meeting in the '96 train corridor, revealed stroke-by-stroke from blank sheet to finished art..."
                    : "e.g. One small boy running in the agriculture sugarcane land and suddenly sees an elephant eating sugarcane leaves..."
              }
              className={inputCls}
            />

            {autoDetectedBadge && (
              <div className="mt-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 p-3 rounded-xl flex items-center justify-between font-medium">
                <span>{autoDetectedBadge}</span>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <button
              type="button"
              onClick={() => setShowAdvanced(v => !v)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-700 hover:text-slate-950"
            >
              <span>
                Creative Profile &amp; Channel Defaults
                {activeChannel ? ` · Inherited from ${activeChannel.title}` : form.workflowModule ? ` · ${form.workflowModule}` : " · Auto-selected by AI"}
              </span>
              <span className="text-amber-700 font-semibold">
                {showAdvanced ? "Hide options ▲" : "Review / Edit details ▼"}
              </span>
            </button>

            {showAdvanced && (
              <div className="space-y-4 mt-4 pt-4 border-t border-slate-100">
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Workflow Profile">
                    <select value={form.workflowModule} onChange={e => set("workflowModule", e.target.value)} className={inputCls}>
                      <option value="">Auto-detect from idea (Recommended)</option>
                      <option value="ghibli-storytelling">Ghibli Storytelling</option>
                      <option value="historical-documentary">Historical Documentary</option>
                      <option value="wildlife-documentary">Wildlife Documentary</option>
                      <option value="general-cinema">General Cinema</option>
                      <option value="inedible-kitchen">The Inedible Kitchen</option>
                      <option value="custom">Custom Workflow</option>
                    </select>
                  </Field>

                  <Field label="Dialogue / Audio Mode">
                    <select value={form.dialogueMode} onChange={e => set("dialogueMode", e.target.value)} className={inputCls}>
                      <option value="DIALOGUE">Character Dialogue</option>
                      <option value="VOICEOVER">Narrator Voiceover</option>
                      <option value="HYBRID">Hybrid (Songs / Dialogue + Voiceover)</option>
                      <option value="PURE_ASMR_FOLEY">Pure ASMR / Foley (No speech)</option>
                      <option value="NO_DIALOGUE">Silent Visual (Foley / Ambience only)</option>
                    </select>
                  </Field>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Genre">
                    <select value={form.genre} onChange={e => set("genre", e.target.value)} className={inputCls}>
                      <option value="">Select a genre…</option>
                      {GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                      {form.genre && !GENRES.includes(form.genre) && (
                        <option value={form.genre}>{form.genre}</option>
                      )}
                    </select>
                  </Field>

                  <Field label="Tone">
                    <select value={form.tone} onChange={e => set("tone", e.target.value)} className={inputCls}>
                      <option value="">Select a tone…</option>
                      {TONES.map(t => <option key={t} value={t}>{t}</option>)}
                      {form.tone && !TONES.includes(form.tone) && (
                        <option value={form.tone}>{form.tone}</option>
                      )}
                    </select>
                  </Field>
                </div>

                <Field label="Visual style">
                  <select value={form.visualStyle} onChange={e => set("visualStyle", e.target.value)} className={inputCls}>
                    {VISUAL_STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>

                <Field label="Default Studio / World Environment">
                  <input
                    value={form.studioEnvironment}
                    onChange={e => set("studioEnvironment", e.target.value)}
                    placeholder="Auto-filled from selected channel..."
                    className={inputCls}
                  />
                </Field>

                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Film length / Target runtime">
                    <div className="flex gap-2">
                      <select
                        value={RUNTIME_PRESETS.some(p => p.seconds === form.targetRuntime) ? form.targetRuntime : "custom"}
                        onChange={e => {
                          const val = e.target.value;
                          if (val !== "custom") {
                            set("targetRuntime", parseInt(val, 10));
                          }
                        }}
                        className={`${inputCls} flex-1`}
                      >
                        {RUNTIME_PRESETS.map(p => (
                          <option key={p.seconds} value={p.seconds}>{p.label}</option>
                        ))}
                        <option value="custom">Custom duration (seconds)…</option>
                      </select>
                      {(!RUNTIME_PRESETS.some(p => p.seconds === form.targetRuntime)) && (
                        <div className="flex items-center gap-1.5 w-32 shrink-0">
                          <input
                            type="number"
                            min={10}
                            max={3600}
                            value={form.targetRuntime}
                            onChange={e => set("targetRuntime", Math.max(10, parseInt(e.target.value, 10) || 60))}
                            className={`${inputCls} text-center`}
                          />
                          <span className="text-xs text-zinc-400 font-mono">sec</span>
                        </div>
                      )}
                    </div>
                  </Field>

                  <Field label="Aspect ratio / Orientation">
                    <select value={form.aspectRatio} onChange={e => set("aspectRatio", e.target.value)} className={inputCls}>
                      <option value="LANDSCAPE_16_9">16:9 Landscape (1920x1080) — YouTube, Film</option>
                      <option value="PORTRAIT_9_16">9:16 Vertical / Portrait (1080x1920) — Reels, Shorts</option>
                      <option value="SQUARE_1_1">1:1 Square (1080x1080) — Instagram Feed</option>
                    </select>
                  </Field>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Target audience">
                    <select value={form.audience} onChange={e => set("audience", e.target.value)} className={inputCls}>
                      <option value="">Select target audience…</option>
                      {AUDIENCES.map(a => <option key={a} value={a}>{a}</option>)}
                      {form.audience && !AUDIENCES.includes(form.audience) && (
                        <option value={form.audience}>{form.audience}</option>
                      )}
                    </select>
                  </Field>

                  <Field label="Story language">
                    <select value={form.storyLanguage} onChange={e => set("storyLanguage", e.target.value)} className={inputCls}>
                      <option value="English">English</option>
                      <option value="Tamil">Tamil (தமிழ்)</option>
                      <option value="Hindi">Hindi (हिंदी)</option>
                      <option value="Telugu">Telugu (తెలుగు)</option>
                      <option value="Malayalam">Malayalam (മലയാളം)</option>
                      <option value="Kannada">Kannada (ಕನ್ನಡ)</option>
                      <option value="Spanish">Spanish (Español)</option>
                      <option value="French">French (Français)</option>
                      <option value="German">German (Deutsch)</option>
                      <option value="Japanese">Japanese (日本語)</option>
                    </select>
                  </Field>
                </div>
              </div>
            )}
          </div>

          {/* 1-Click Pipeline Toggle */}
          <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-5 space-y-2 shadow-xs">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRunPipeline}
                onChange={e => setAutoRunPipeline(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 bg-white text-amber-500 focus:ring-amber-500"
              />
              <div>
                <span className="text-sm font-bold text-amber-950 flex items-center gap-1.5">
                  ⚡ 1-Click Studio: Generate Full Film Package Immediately
                </span>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Automatically writes the screenplay following your selected channel&apos;s rules, extracts characters &amp; scene prompts with <span className="font-mono text-amber-800 font-semibold">[@Character]</span> tags, and opens the Storyboard ready to generate!
                </p>
              </div>
            </label>
          </div>

          {error && <p className="text-rose-600 text-sm font-medium">{error}</p>}

          {pipelineProgress && (
            <div className="flex items-center gap-2.5 text-xs text-amber-900 bg-amber-100 border border-amber-300 p-3.5 rounded-xl font-medium animate-pulse">
              <span className="h-3.5 w-3.5 rounded-full border-2 border-amber-600 border-t-transparent animate-spin shrink-0" />
              <span>{pipelineProgress}</span>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <Button type="submit" loading={saving} className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-xs">
              {autoRunPipeline ? "⚡ Create & Generate 1-Click Film" : "Create project"}
            </Button>
            <Button type="button" variant="ghost" disabled={saving} onClick={() => router.push("/projects")} className="text-slate-600 hover:text-slate-900">
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}

const inputCls = "w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none shadow-xs transition";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-semibold text-slate-800 mb-1">{label}</label>
      {hint && <p className="text-xs text-slate-500 mb-1.5 leading-relaxed">{hint}</p>}
      {children}
    </div>
  );
}
