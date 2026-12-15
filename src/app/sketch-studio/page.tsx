"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/nav/AppShell";
import {
  PenTool,
  Upload,
  Sparkles,
  Copy,
  Check,
  Download,
  Video,
  RefreshCw,
  Trash2,
  Music,
  Image as ImageIcon,
} from "lucide-react";

interface SketchMedia {
  id: string;
  kind: string;
  filename: string;
  storagePath: string;
  durationSeconds?: number | null;
  modelId?: string | null;
}

interface SketchProject {
  id: string;
  title: string;
  sourceIdea?: string | null;
  targetRuntime: number;
  createdAt: string;
  scenes: Array<{
    id: string;
    shots: Array<{
      id: string;
      selectedStillId?: string | null;
      selectedVideoId?: string | null;
      imagePrompt?: string | null;
      mediaVersions: SketchMedia[];
    }>;
  }>;
}

interface PromptPack {
  imagePrompt: string;
  youtubeTitle: string;
  youtubeDescription: string;
  tags: string;
}

function fileUrl(p: string, cacheBust?: string) {
  const base = `/api/media/file?path=${encodeURIComponent(p)}`;
  return cacheBust ? `${base}&v=${encodeURIComponent(cacheBust)}` : base;
}

export default function SketchStudioPage() {
  const [projects, setProjects] = useState<SketchProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Instant Art Prompt + YouTube Metadata generator state
  const [songOrMovie, setSongOrMovie] = useState("");
  const [characterFocus, setCharacterFocus] = useState("");
  const [panelLayout, setPanelLayout] = useState<"3panel" | "portrait">("3panel");
  const [promptPack, setPromptPack] = useState<PromptPack | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Progressive Sketch / Plotter Video Render state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [style, setStyle] = useState<"plotter" | "hand" | "clean">("plotter");
  const [durationSeconds, setDurationSeconds] = useState<number>(50);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);
  const [rendering, setRendering] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Active loaded video/project
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<SketchMedia | null>(null);
  const [activeStill, setActiveStill] = useState<SketchMedia | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function loadProjects() {
    setLoading(true);
    try {
      const r = await fetch("/api/sketch-studio");
      const d = await r.json();
      if (r.ok) {
        const list: SketchProject[] = d.data?.projects ?? [];
        setProjects(list);
        if (!activeProjectId && list[0]) {
          selectProject(list[0]);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProjects();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  function selectProject(p: SketchProject) {
    setActiveProjectId(p.id);
    if (!songOrMovie) setSongOrMovie(p.title);
    const shot = p.scenes?.[0]?.shots?.[0];
    const media = shot?.mediaVersions ?? [];
    const vid =
      (shot?.selectedVideoId ? media.find((m) => m.id === shot.selectedVideoId) : undefined) ||
      media.find((m) => m.kind === "VIDEO_CLIP") ||
      null;
    const still =
      (shot?.selectedStillId ? media.find((m) => m.id === shot.selectedStillId) : undefined) ||
      media.find((m) => m.kind === "STORYBOARD_STILL") ||
      null;
    setActiveVideo(vid);
    setActiveStill(still);
    if (still && !selectedFile) {
      setPreviewSrc(fileUrl(still.storagePath, still.id));
    }
  }

  async function generatePromptPack() {
    setError(null);
    const r = await fetch("/api/sketch-studio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ songOrMovie, characterFocus, panelLayout }),
    });
    const d = await r.json();
    if (r.ok && d.data?.promptPack) {
      setPromptPack(d.data.promptPack);
    } else {
      setError(d.error?.message || "Could not generate sketch prompt");
    }
  }

  function handleFileChange(file: File | null) {
    setSelectedFile(file);
    if (file) {
      setActiveProjectId(null); // New upload starts a clean Sketch Studio entry
      setPreviewSrc(URL.createObjectURL(file));
    }
  }

  async function renderSketchVideo(reuseProjectId?: string) {
    if (!selectedFile && !reuseProjectId) {
      setError("Upload an artwork or photo first.");
      return;
    }
    setRendering(true);
    setError(null);
    setElapsedSec(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setElapsedSec((s) => s + 1), 1000);

    try {
      const form = new FormData();
      if (selectedFile) form.append("file", selectedFile);
      if (reuseProjectId) form.append("projectId", reuseProjectId);
      form.append("title", songOrMovie.trim() || selectedFile?.name.replace(/\.[^.]+$/, "") || "Cinema Scene Sketch");
      form.append("songOrMovie", songOrMovie.trim() || "Tamil Cinema Sketch");
      form.append("characterFocus", characterFocus.trim());
      form.append("panelLayout", panelLayout);
      form.append("style", style);
      form.append("durationSeconds", String(durationSeconds));
      form.append("includeAudio", includeAudio ? "1" : "0");

      const r = await fetch("/api/sketch-studio", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok) {
        throw new Error(d.error?.message || "Failed to render progressive sketch video");
      }
      if (d.data?.promptPack) setPromptPack(d.data.promptPack);
      if (d.data?.media) setActiveVideo(d.data.media);
      if (d.data?.stillMedia) {
        setActiveStill(d.data.stillMedia);
        setPreviewSrc(fileUrl(d.data.stillMedia.storagePath, d.data.stillMedia.id));
      }
      if (d.data?.projectId) setActiveProjectId(d.data.projectId);
      setSelectedFile(null);
      await loadProjects();
    } catch (err: any) {
      setError(err?.message || "Sketch render failed");
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRendering(false);
    }
  }

  async function deleteProject(id: string) {
    if (!confirm("Delete this Cinema Scene Sketch entry?")) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" });
    if (activeProjectId === id) {
      setActiveProjectId(null);
      setActiveVideo(null);
      setActiveStill(null);
      setPreviewSrc(null);
    }
    await loadProjects();
  }

  function copyText(text: string, key: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
        {/* Clean Channel Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 shadow-xs">
              <PenTool className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  Cinema Scene Sketch Studio
                </h1>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                  cinemascenescetch · 9:16 Shorts
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Dedicated 1-screen channel workflow — zero 7-scene screenplay bloat, zero Inedible Kitchen hooks. Upload ANY image → get crisp 1080×1920 progressive drawing MP4.
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Prompt Helper + 1-Click Upload & Render */}
          <div className="lg:col-span-7 space-y-5">
            {/* Step 1: Instant Art Prompt & Shorts Pack */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-rose-600" />
                  1. Cinema Scene Sketch Prompt &amp; Shorts Title (Optional · Instant)
                </h2>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPanelLayout("3panel")}
                    className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                      panelLayout === "3panel"
                        ? "bg-rose-600 text-white border-rose-600"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                    }`}
                  >
                    3-Panel Cinema
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelLayout("portrait")}
                    className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                      panelLayout === "portrait"
                        ? "bg-rose-600 text-white border-rose-600"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                    }`}
                  >
                    Hero Portrait
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tamil Song / Film Moment
                  </label>
                  <input
                    value={songOrMovie}
                    onChange={(e) => setSongOrMovie(e.target.value)}
                    placeholder="e.g. Ennai Kanavillaye Netrodu — Kadhal Desam"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-rose-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Visual Scene Focus (Optional)
                  </label>
                  <input
                    value={characterFocus}
                    onChange={(e) => setCharacterFocus(e.target.value)}
                    placeholder="e.g. rain train window longing closeup"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-rose-400 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => void generatePromptPack()}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-bold text-white transition"
              >
                <Sparkles className="h-3.5 w-3.5 text-rose-400" />
                Generate Instant ChatGPT / Gemini Sketch Prompt + YouTube Pack
              </button>

              {promptPack && (
                <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-rose-900">
                      ChatGPT / Gemini 9:16 Sketch Illustration Prompt
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(promptPack.imagePrompt, "artPrompt")}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:text-rose-900"
                    >
                      {copiedKey === "artPrompt" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === "artPrompt" ? "Copied" : "Copy Prompt"}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-700 leading-relaxed bg-white p-2.5 rounded-lg border border-slate-200">
                    {promptPack.imagePrompt}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-600 truncate max-w-md">
                      <strong>Title:</strong> {promptPack.youtubeTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          `${promptPack.youtubeTitle}\n\n${promptPack.youtubeDescription}\n\nTags: ${promptPack.tags}`,
                          "ytPack",
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedKey === "ytPack" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      Copy YouTube Title + Tags
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Upload Any Image & Render 1080x1920 Sketch Video */}
            <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Video className="h-4 w-4 text-rose-600" />
                  2. Upload Any Image → Render 1080×1920 Progressive Drawing MP4
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Automatically traces contours stroke-by-stroke → pencil shading → full color reveal (zero face distortion, zero screen-recording).
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Drawing Tool</label>
                  <select
                    value={style}
                    onChange={(e) => setStyle(e.target.value as "plotter" | "hand" | "clean")}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800"
                  >
                    <option value="plotter">🟠 Virtual Orange Plotter</option>
                    <option value="hand">✏️ Artist Pencil</option>
                    <option value="clean">✨ Clean Strokes Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Shorts Duration</label>
                  <select
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800"
                  >
                    <option value={45}>45s (Snappy Shorts)</option>
                    <option value={50}>50s (Standard Shorts)</option>
                    <option value={55}>55s (Detailed Reveal)</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="w-full inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAudio}
                      onChange={(e) => setIncludeAudio(e.target.checked)}
                    />
                    <Music className="h-3.5 w-3.5 text-rose-600" />
                    Sketch ASMR Audio
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="cursor-pointer">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                  />
                  <span className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-800 transition">
                    <ImageIcon className="h-4 w-4 text-rose-600" />
                    {selectedFile ? selectedFile.name : "Choose Artwork Image (JPG/PNG/WEBP)"}
                  </span>
                </label>

                <button
                  type="button"
                  disabled={rendering || (!selectedFile && !activeStill)}
                  onClick={() => void renderSketchVideo(selectedFile ? undefined : activeProjectId || undefined)}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50"
                >
                  {rendering ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Rendering 1080×1920 MP4… ({elapsedSec}s)
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      {selectedFile ? "Render 1080×1920 Sketch Video" : "Re-Render Current Image"}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live 9:16 Video Preview & Sketch Archive */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">9:16 Output Preview</h2>
                {activeVideo && (
                  <a
                    href={fileUrl(activeVideo.storagePath, activeVideo.id)}
                    download={activeVideo.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download 1080×1920 MP4
                  </a>
                )}
              </div>

              <div className="mx-auto w-full max-w-[280px] aspect-[9/16] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
                {activeVideo ? (
                  <video
                    key={activeVideo.id}
                    src={fileUrl(activeVideo.storagePath, activeVideo.id)}
                    controls
                    playsInline
                    className="w-full h-full object-contain bg-black"
                  />
                ) : previewSrc ? (
                  <img
                    src={previewSrc}
                    alt="Uploaded sketch source preview"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                    <PenTool className="h-8 w-8 mx-auto text-slate-300" />
                    <p>Upload any image and click Render to preview your 9:16 Cinema Sketch video here.</p>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-500 text-center">
                Tip: Upload the exported MP4 to YouTube Shorts and attach the official licensed Tamil track from YouTube&apos;s Shorts Audio Library.
              </p>
            </div>

            {/* Archive List */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Cinema Scene Sketch Library ({projects.length})
              </h3>
              {loading ? (
                <p className="text-xs text-slate-400">Loading…</p>
              ) : projects.length === 0 ? (
                <p className="text-xs text-slate-400">No sketch videos rendered yet.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {projects.map((p) => {
                    const shot = p.scenes?.[0]?.shots?.[0];
                    const hasVid = shot?.mediaVersions?.some((m) => m.kind === "VIDEO_CLIP");
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs transition ${
                          activeProjectId === p.id
                            ? "border-rose-300 bg-rose-50/50"
                            : "border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectProject(p)}
                          className="text-left flex-1 min-w-0"
                        >
                          <p className="font-bold text-slate-900 truncate">{p.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {hasVid ? "✅ 1080×1920 Sketch Ready" : "⏳ Awaiting image upload"} · {p.targetRuntime}s
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteProject(p.id)}
                          title="Delete sketch project"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
