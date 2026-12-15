"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/nav/AppShell";
import { ProjectWorkflowNav } from "@/components/nav/ProjectWorkflowNav";
import { Button } from "@/components/ui/button";
import { Badge, artifactStatusBadge } from "@/components/ui/badge";
import {
  ChevronRight, Sparkles, Upload, Check, Image as ImageIcon, Video,
  AlertCircle, Mic, MessageSquare, Volume2, Copy, CheckCheck, Download,
  ExternalLink, FileCode, User, ChevronDown, ChevronUp, X, Edit2, Save, RefreshCw,
  ShieldCheck, Zap, CheckCircle2, Wrench,
} from "lucide-react";
import {
  compileCinematicPrompt,
  HIGH_VISIBILITY_WORKSTATION_ENV,
  resolveBrightCulinaryEnvironment,
} from "@/lib/story/prompt-compiler";
import { detectPhysicalEntities } from "@/lib/story/world-engine";
import { generateSocialLaunchKit } from "@/lib/story/launch-kit";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { formatChannelPromptRules } from "@/lib/series/channel-presets";

interface ShotMedia {
  id: string; kind: string; versionNumber: number; filename: string;
  storagePath: string; mimeType: string; approvalStatus: string;
  width?: number; height?: number; durationSeconds?: number; provenance: string;
  modelId?: string; providerId?: string;
}
interface Shot {
  id: string; shotNumber: number; actionDescription: string; shotSize?: string;
  cameraAngle?: string; cameraMovement?: string; lighting?: string; mood?: string;
  imagePrompt?: string; videoPrompt?: string; approvalStatus: string;
  selectedStillId?: string | null;
  selectedVideoId?: string | null;
  targetDurationSeconds: number; mediaVersions: ShotMedia[];
  voiceover?: string; dialogue?: string; audioPrompt?: string;
  externalTracking?: {
    still: any;
    video: any;
  } | null;
  productionStatus?: {
    status: string;
    hasStill: boolean;
    hasVideo: boolean;
    latestImageJob?: { id: string; status: string; errorCode?: string | null; errorMessage?: string | null; attemptCount?: number } | null;
    latestVideoJob?: { id: string; status: string; errorCode?: string | null; errorMessage?: string | null; attemptCount?: number } | null;
  };
  assetRefs?: Array<{
    assetId: string;
    role: string;
    asset: { id: string; name: string; assetType: string };
  }>;
  clipPlanTrace?: {
    groupedStepIds: string[];
    continuityAnchors: string[];
    groupingReason: string;
  } | null;
}
interface Scene { id: string; sceneNumber: number; heading: string; location?: string | null; shots: Shot[]; }

function mediaUrl(p: string, versionId?: string) {
  const base = `/api/media/file?path=${encodeURIComponent(p)}`;
  return versionId ? `${base}&v=${versionId}` : base;
}

export default function StoryboardPage() {
  const routeParams = useParams();
  const projectId = (routeParams?.projectId as string) || "";
  const [scenes, setScenes]               = useState<Scene[]>([]);
  const [generating, setGenerating]       = useState(false);
  const [genImages, setGenImages]         = useState(false);
  const [singleGenImageShotId, setSingleGenImageShotId] = useState<string | null>(null);
  const [genVideos, setGenVideos]         = useState(false);
  const [activeJobId, setActiveJobId]     = useState<string | null>(null);
  const [imageJobIds, setImageJobIds]     = useState<string[]>([]);
  const [videoJobIds, setVideoJobIds]     = useState<string[]>([]);
  const [error, setError]                 = useState<string | null>(null);
  const [selected, setSelected]           = useState<Shot | null>(null);
  const [bibleAssets, setBibleAssets]     = useState<any[]>([]);
  const [projectData, setProjectData]     = useState<any>(null);
  const [isCharModalOpen, setIsCharModalOpen] = useState(false);
  const [editingCharId, setEditingCharId] = useState<string | null>(null);
  const [charEditPrompt, setCharEditPrompt] = useState("");
  const [charEditVoice, setCharEditVoice] = useState("");
  const [charEditWardrobe, setCharEditWardrobe] = useState("");
  const [savingChar, setSavingChar]       = useState(false);
  const [showCharDetails, setShowCharDetails] = useState(false);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
  const [importing, setImporting]         = useState<string | null>(null);
  const [chainingEndFrame, setChainingEndFrame] = useState<string | null>(null);
  const [renderingSketch, setRenderingSketch] = useState<string | null>(null);
  const [sketchStyle, setSketchStyle]     = useState<"plotter" | "hand" | "clean">("plotter");
  const [sketchDuration, setSketchDuration] = useState<number>(50);
  const [sketchAudio, setSketchAudio]     = useState<boolean>(true);
  const [imgProgress, setImgProgress]     = useState<{ done: number; total: number } | null>(null);
  const [vidProgress, setVidProgress]     = useState<{ done: number; total: number } | null>(null);
  const [promptTab, setPromptTab]         = useState<"flux" | "video" | "flow" | "kling" | "chatgpt" | "gemini" | "script" | "json">("flux");
  const [activeMediaView, setActiveMediaView] = useState<"video" | "still">("video");
  const [copied, setCopied]               = useState<string | null>(null);
  const [isDragging, setIsDragging]       = useState(false);
  const [genPortraitCharId, setGenPortraitCharId] = useState<string | null>(null);
  const [selectedHook, setSelectedHook]   = useState<"optionA" | "optionB" | null>("optionA");
  const [hookFormatTab, setHookFormatTab] = useState<"flux" | "video" | "flow" | "kling">("video");
  const [externalToolInput, setExternalToolInput] = useState<string>("Google Flow");
  const [revisionKindInput, setRevisionKindInput] = useState<"STILL" | "VIDEO">("VIDEO");
  const [revisionReasonInput, setRevisionReasonInput] = useState<string>("");
  const [trackerBusy, setTrackerBusy] = useState<boolean>(false);
  const [paidConfirmModal, setPaidConfirmModal] = useState<{
    singleShotId?: string;
    costEstimate: {
      providerId: string;
      providerLabel: string;
      modelId: string;
      count: number;
      consumesPaidCredits: boolean;
      estimatedCostNote: string;
      limitationNote?: string;
    };
  } | null>(null);

  async function generateModalCharacterPortrait(assetId: string) {
    setGenPortraitCharId(assetId);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets/${assetId}/generate-image`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.error?.message || "Failed to generate character portrait");
      } else {
        await load();
      }
    } catch (e: any) {
      alert(e.message || "Failed to generate character portrait");
    } finally {
      setGenPortraitCharId(null);
    }
  }

  // Shot Script Editing State
  const [isEditingShotScript, setIsEditingShotScript] = useState(false);
  const [editShotAction, setEditShotAction] = useState("");
  const [retryingShotId, setRetryingShotId] = useState<string | null>(null);

  async function retryShotJob(shotId: string, kind: "IMAGE" | "VIDEO" | "BOTH") {
    setRetryingShotId(shotId);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/shots/${shotId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", kind }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d?.error?.message || "Failed to retry clip generation");
      } else {
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to retry clip generation");
    } finally {
      setRetryingShotId(null);
    }
  }
  const [editShotDialogue, setEditShotDialogue] = useState("");
  const [editShotVoiceover, setEditShotVoiceover] = useState("");
  const [editShotAudioPrompt, setEditShotAudioPrompt] = useState("");
  const [editShotCameraMotion, setEditShotCameraMotion] = useState("");
  const [savingShotScript, setSavingShotScript] = useState(false);
  const [isAutoEnhancing, setIsAutoEnhancing] = useState(false);
  const [enhanceSuccess, setEnhanceSuccess] = useState(false);
  const [creditSaverMode, setCreditSaverMode] = useState<boolean>(true);

  // Prompt Doctor (Issue Diagnostic & Repair) State
  const [isPromptDoctorOpen, setIsPromptDoctorOpen] = useState(false);
  const [doctorIssue, setDoctorIssue] = useState("");
  const [doctorTargetTab, setDoctorTargetTab] = useState<"flux" | "video" | "flow">("video");
  const [doctorDiagnosing, setDoctorDiagnosing] = useState(false);
  const [doctorResult, setDoctorResult] = useState<{
    diagnosis: string;
    correction: string;
    addedNegative: string;
    fixedPrompt: string;
  } | null>(null);
  const [doctorSuccess, setDoctorSuccess] = useState(false);
  const [doctorCopied, setDoctorCopied] = useState(false);

  useEffect(() => {
    if (selected) {
      const hasVid = selected.mediaVersions.some(m => m.kind === "VIDEO_CLIP");
      setActiveMediaView(hasVid ? "video" : "still");
    }
  }, [selected?.id]);

  async function load() {
    const [shotsRes, bibleRes] = await Promise.all([
      fetch(`/api/projects/${projectId}/shots`),
      fetch(`/api/projects/${projectId}/bible`).catch(() => null),
    ]);
    const d = await shotsRes.json();
    setScenes(d.data?.scenes ?? []);
    if (d.data?.project) {
      setProjectData(d.data.project);
    }
    if (bibleRes && bibleRes.ok) {
      const bd = await bibleRes.json();
      setBibleAssets(bd.data?.assets ?? []);
    }
    // Refresh selected shot (or auto-open first shot cleanly on non-culinary projects)
    const loadedShots = (d.data?.scenes ?? []).flatMap((s: Scene) => s.shots);
    if (selected) {
      const fresh = loadedShots.find((sh: Shot) => sh.id === selected.id);
      if (fresh) setSelected(fresh);
    } else if (loadedShots[0]) {
      const p = d.data?.project;
      const isCul =
        (p?.visualStyle || "").toUpperCase().includes("CULINARY") ||
        (p?.genre || "").toLowerCase().includes("culinary") ||
        (p?.genre || "").toLowerCase().includes("asmr");
      if (!isCul) {
        setSelectedHook(null);
        setSelected(loadedShots[0]);
      }
    }
  }

  useEffect(() => { load(); }, [projectId]);

  useEffect(() => {
    const onProjectUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (!detail?.projectId || detail.projectId === projectId) {
        load();
      }
    };
    window.addEventListener("frameforge:project-updated", onProjectUpdated);
    return () => window.removeEventListener("frameforge:project-updated", onProjectUpdated);
  }, [projectId]);

  // Poll shot-plan job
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

  // Poll image generation jobs
  useEffect(() => {
    if (imageJobIds.length === 0) return;
    const t = setInterval(async () => {
      const results = await Promise.all(
        imageJobIds.map(id => fetch(`/api/jobs/${id}`).then(r => r.json()).catch(() => ({}))),
      );
      const statuses = results.map(d => d.data?.job?.status as string);
      const done = statuses.filter(s => s === "SUCCEEDED" || s === "FAILED").length;
      setImgProgress({ done, total: imageJobIds.length });
      if (done === imageJobIds.length) {
        clearInterval(t);
        setImageJobIds([]);
        setImgProgress(null);
        setGenImages(false);
        setSingleGenImageShotId(null);
        setActiveMediaView("still");
        load();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [imageJobIds]);

  // Poll video generation jobs
  useEffect(() => {
    if (videoJobIds.length === 0) return;
    const t = setInterval(async () => {
      const results = await Promise.all(
        videoJobIds.map(id => fetch(`/api/jobs/${id}`).then(r => r.json()).catch(() => ({}))),
      );
      const statuses = results.map(d => d.data?.job?.status as string);
      const done = statuses.filter(s => s === "SUCCEEDED" || s === "FAILED").length;
      setVidProgress({ done, total: videoJobIds.length });
      if (done === videoJobIds.length) {
        clearInterval(t);
        setVideoJobIds([]);
        setVidProgress(null);
        setGenVideos(false);
        load();
      }
    }, 5000);
    return () => clearInterval(t);
  }, [videoJobIds]);

  async function generateShotPlan(useMock = false) {
    setGenerating(true); setError(null);
    const r = await fetch(`/api/projects/${projectId}/shots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ useMock }),
    });
    const d = await r.json();
    setGenerating(false);
    if (r.ok) setActiveJobId(d.data.jobId);
    else setError(d.error?.message ?? "Failed");
  }

  function playSpeechBrowser(text: string) {
    if (!text || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = 0.95;
    window.speechSynthesis.speak(utt);
  }

  async function generateImages() {
    setGenImages(true); setError(null);
    const r = await fetch(`/api/projects/${projectId}/shots/generate-images`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: true }),
    });
    const d = await r.json();
    if (r.ok) {
      if (d.data.queued === 0) { setGenImages(false); setError(d.data.message); return; }
      setImageJobIds(d.data.jobIds ?? []);
      setImgProgress({ done: 0, total: d.data.queued });
    } else {
      setGenImages(false);
      setError(d.error?.message ?? "Failed to start image generation");
    }
  }

  async function generateSingleShotImage(shotId: string) {
    setSingleGenImageShotId(shotId);
    setError(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/shots/generate-images`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true, shotId }),
      });
      const d = await r.json();
      if (r.ok) {
        if (d.data?.queued === 0) {
          setSingleGenImageShotId(null);
          setError(d.data?.message || "Failed to generate image");
          return;
        }
        if (d.data?.jobIds?.length > 0) {
          setImageJobIds(prev => [...prev, ...d.data.jobIds]);
        }
      } else {
        setSingleGenImageShotId(null);
        setError(d.error?.message ?? "Failed to start image generation");
      }
    } catch (e) {
      setSingleGenImageShotId(null);
      setError(e instanceof Error ? e.message : "Failed to start image generation");
    }
  }

  function downloadImage(storagePath: string, shotNum: number) {
    const url = mediaUrl(storagePath);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Shot-${shotNum}-still.jpg`;
    a.target = "_blank";
    a.click();
  }

  async function generateVideos(singleShotId?: string, confirmPaidGeneration = false) {
    setGenVideos(true); setError(null);
    const r = await fetch(`/api/projects/${projectId}/shots/generate-videos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        force: true,
        shotId: singleShotId,
        useLocalMotion: true,
        confirmPaidGeneration,
      }),
    });
    const d = await r.json();
    if (r.status === 409 && d.error?.details?.paidConfirmationRequired && d.error?.details?.costEstimate) {
      setGenVideos(false);
      setPaidConfirmModal({
        singleShotId,
        costEstimate: d.error.details.costEstimate,
      });
      return;
    }
    if (r.ok) {
      if (d.data.queued === 0) { setGenVideos(false); setError(d.data.message); return; }
      setVideoJobIds(d.data.jobIds ?? []);
      setVidProgress({ done: 0, total: d.data.queued });
    } else {
      setGenVideos(false);
      setError(d.error?.message ?? "Failed to start video generation");
    }
  }

  async function importMedia(shotId: string, file: File) {
    setImporting(shotId);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    if (externalToolInput.trim()) {
      form.append("externalTool", externalToolInput.trim());
    }
    const r = await fetch(`/api/projects/${projectId}/shots/${shotId}/import`, { method: "POST", body: form });
    const d = await r.json();
    setImporting(null);
    if (r.ok) {
      load();
    } else {
      setError(d.error?.message ?? "Import failed");
    }
  }

  async function chainPrevEndFrame(shotId: string, sourceShotId?: string) {
    setChainingEndFrame(shotId);
    setError(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/shots/${shotId}/extract-end-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sourceShotId ? { sourceShotId } : {}),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setActiveMediaView("still");
        await load();
      } else {
        setError(d.error?.message ?? "Failed to extract previous clip final frame");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to extract previous clip final frame");
    } finally {
      setChainingEndFrame(null);
    }
  }

  async function renderSketchVideo(shotId: string, file?: File) {
    setRenderingSketch(shotId);
    setError(null);
    try {
      const r = file
        ? await fetch(`/api/projects/${projectId}/shots/${shotId}/render-sketch`, {
            method: "POST",
            body: (() => {
              const form = new FormData();
              form.append("file", file);
              form.append("style", sketchStyle);
              form.append("durationSeconds", String(sketchDuration));
              form.append("includeAudio", sketchAudio ? "1" : "0");
              return form;
            })(),
          })
        : await fetch(`/api/projects/${projectId}/shots/${shotId}/render-sketch`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              style: sketchStyle,
              durationSeconds: sketchDuration,
              includeAudio: sketchAudio,
            }),
          });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setActiveMediaView("video");
        await load();
      } else {
        setError(d.error?.message ?? "Progressive sketch render failed");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Progressive sketch render failed");
    } finally {
      setRenderingSketch(null);
    }
  }

  async function trackShotAction(
    payload: Record<string, unknown>,
    options?: { silentOnNetworkError?: boolean },
  ) {
    setTrackerBusy(true);
    if (!options?.silentOnNetworkError) {
      setError(null);
    }
    try {
      const r = await fetch(`/api/projects/${projectId}/production-tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (!options?.silentOnNetworkError) {
          setError(d.error?.message ?? "Production tracking update failed");
        }
        return false;
      }
      await load();
      return true;
    } catch (err) {
      if (!options?.silentOnNetworkError) {
        setError(
          err instanceof Error
            ? `Unable to reach production tracker (${err.message}). Make sure the app server is running.`
            : "Production tracking request failed",
        );
      }
      return false;
    } finally {
      setTrackerBusy(false);
    }
  }

  // Clipboard paste listener: if user copies image from ChatGPT/Gemini and presses Ctrl+V, auto-upload to selected shot
  useEffect(() => {
    if (!selected) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/") || items[i].type.startsWith("video/")) {
          const file = items[i].getAsFile();
          if (file) {
            importMedia(selected.id, file);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [selected?.id]);

  function copyPrompt(text: string, tab: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(tab);
    setTimeout(() => setCopied(null), 2000);
    if (selected && ["flux", "video", "flow", "kling", "chatgpt", "gemini"].includes(tab)) {
      const inferredTool =
        tab === "kling"
          ? "Kling"
          : tab === "chatgpt"
            ? "ChatGPT"
            : tab === "gemini"
              ? "Gemini"
              : tab === "flow"
                ? "Google Flow"
                : externalToolInput.trim() || "Google Flow";
      void trackShotAction(
        {
          action: "MARK_HANDOFF",
          targetType: tab === "flux" ? "SHOT_STILL" : "SHOT_VIDEO",
          targetId: selected.id,
          externalTool: inferredTool,
        },
        { silentOnNetworkError: true },
      );
    }
  }

  async function saveEditedCharacter(assetId: string) {
    setSavingChar(true);
    const existing = bibleAssets.find(a => a.id === assetId);
    let attr: any = {};
    try { attr = JSON.parse(existing?.attributes || "{}"); } catch {}
    
    attr.googleFlowCharacterPrompt = charEditPrompt;
    attr.voiceProfile = charEditVoice;
    attr.wardrobe = charEditWardrobe;

    await fetch(`/api/projects/${projectId}/assets/${assetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attributes: JSON.stringify(attr),
      }),
    });
    setSavingChar(false);
    setEditingCharId(null);
    load();
  }

  function startEditingCharacter(ca: any) {
    setEditingCharId(ca.id);
    let attr: any = {};
    try { attr = JSON.parse(ca.attributes || "{}"); } catch {}
    setCharEditPrompt(attr.googleFlowCharacterPrompt || ca.description || "");
    setCharEditVoice(attr.voiceProfile || "");
    setCharEditWardrobe(attr.wardrobe || "");
  }

  function exportAllPromptsJson() {
    const data = {
      projectId,
      exportedAt: new Date().toISOString(),
      project: {
        title: projectData?.title,
        aspectRatio: projectData?.aspectRatio,
        storyLanguage: projectData?.storyLanguage,
        visualStyle: projectData?.visualStyle,
      },
      character_reference: characterAssets.length > 0 ? Object.fromEntries(
        characterAssets.map(ca => {
          let attr: any = {};
          try { attr = JSON.parse(ca.attributes || "{}"); } catch {}
          return [
            ca.name,
            {
              name: ca.name,
              tag: `[@${ca.name.replace(/[^a-zA-Z0-9]/g, "")}]`,
              appearance: ca.description,
              wardrobe: attr.wardrobe || "Traditional South Indian attire",
              personality: attr.personality || "Grounded",
              full_anchor: `${ca.name}: ${ca.description}. Wardrobe: ${attr.wardrobe || "traditional"}. Demeanor: ${attr.personality || "authentic"}.`,
            }
          ];
        })
      ) : {},
      scenes: scenes.map(sc => ({
        sceneNumber: sc.sceneNumber,
        heading: sc.heading,
        shots: sc.shots.map(sh => ({
          shotNumber: sh.shotNumber,
          shotSize: sh.shotSize,
          durationSeconds: sh.targetDurationSeconds,
          actionDescription: sh.actionDescription,
          imagePrompt: sh.imagePrompt,
          videoPrompt: sh.videoPrompt,
          dialogue: sh.dialogue,
          voiceover: sh.voiceover,
          audioPrompt: sh.audioPrompt,
        })),
      })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `film-prompts-${projectId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function approveShot(shotId: string, mediaId?: string, kind?: "STORYBOARD_STILL" | "VIDEO_CLIP") {
    setError(null);
    const r = await fetch(`/api/projects/${projectId}/shots/${shotId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(mediaId ? { mediaId } : {}), ...(kind ? { kind } : {}) }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(d.error?.message ?? "Failed to approve shot");
      return;
    }
    await load();
  }

  async function setShotDuration(shotId: string, durationSeconds: number) {
    if (!selected) return;
    setSelected({ ...selected, targetDurationSeconds: durationSeconds });
    setScenes(prev => prev.map(sc => ({
      ...sc,
      shots: sc.shots.map(sh => sh.id === shotId ? { ...sh, targetDurationSeconds: durationSeconds } : sh)
    })));
    try {
      await fetch(`/api/projects/${projectId}/shots/${shotId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetDurationSeconds: durationSeconds }),
      });
    } catch {}
  }

  function startEditingShotScript() {
    if (!selected) return;
    setEditShotAction(selected.actionDescription || "");
    setEditShotDialogue(selected.dialogue || "");
    setEditShotVoiceover(selected.voiceover || "");
    setEditShotAudioPrompt(selected.audioPrompt || "");
    setEditShotCameraMotion(selected.cameraMovement || "");
    setIsEditingShotScript(true);
  }

  async function saveShotScript() {
    if (!selected) return;
    setSavingShotScript(true);
    try {
      await fetch(`/api/projects/${projectId}/shots/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionDescription: editShotAction.trim(),
          cameraMovement: editShotCameraMotion.trim(),
          dialogue: editShotDialogue.trim(),
          voiceover: editShotVoiceover.trim(),
          audioPrompt: editShotAudioPrompt.trim(),
        }),
      });

      setSelected({
        ...selected,
        actionDescription: editShotAction.trim(),
        cameraMovement: editShotCameraMotion.trim(),
        dialogue: editShotDialogue.trim(),
        voiceover: editShotDialogue.trim().length > 0 ? "" : editShotVoiceover.trim(),
        audioPrompt: editShotAudioPrompt.trim(),
      });

      setIsEditingShotScript(false);
      await load();
    } catch (e) {
      console.error("Failed to save shot script", e);
    } finally {
      setSavingShotScript(false);
    }
  }

  async function handleAutoEnhance() {
    if (!selected) return;
    setIsAutoEnhancing(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/shots/audit-prompt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shotId: selected.id,
          actionDescription: selected.actionDescription,
          cameraMovement: selected.cameraMovement,
          dialogue: selected.dialogue,
          voiceover: selected.voiceover,
          audioPrompt: selected.audioPrompt,
          shotSize: selected.shotSize,
          lighting: selected.lighting,
          characterName: hasCharacter ? charName : undefined,
          wardrobeLock: hasCharacter ? wardrobeLock : undefined,
          applyFix: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      const payload = json.data ?? json;
      if (res.ok && payload?.ok) {
        setEnhanceSuccess(true);
        setTimeout(() => setEnhanceSuccess(false), 3000);
        await load();
      } else if (!res.ok) {
        setError(json.error?.message || "Failed to auto-enhance prompt");
      }
    } catch (e) {
      console.error("Auto-enhance failed", e);
    } finally {
      setIsAutoEnhancing(false);
    }
  }

  async function runPromptDoctor(customIssue?: string) {
    if (!selected) return;
    const issueToFix = (customIssue || doctorIssue || "").trim();
    if (!issueToFix) {
      alert("Please select a quick issue chip or describe what went wrong.");
      return;
    }

    setDoctorDiagnosing(true);
    setDoctorResult(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/shots/${selected.id}/fix-issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issue: issueToFix,
          targetTab: doctorTargetTab,
          apply: true,
        }),
      });
      const json = await res.json();
      const payload = json.data || json;
      if (res.ok && (payload.ok || payload.fixedPrompt)) {
        setDoctorResult({
          diagnosis: payload.diagnosis,
          correction: payload.correction,
          addedNegative: payload.addedNegative,
          fixedPrompt: payload.fixedPrompt,
        });
        setDoctorSuccess(true);
        setTimeout(() => setDoctorSuccess(false), 3000);
        await load();
        if (payload.fixedPrompt) {
          const isFlux = doctorTargetTab === "flux";
          setSelected(prev => prev ? {
            ...prev,
            videoPrompt: isFlux ? prev.videoPrompt : payload.fixedPrompt,
            imagePrompt: isFlux ? payload.fixedPrompt : (payload.bundle?.fluxStillPrompt || prev.imagePrompt),
            actionDescription: payload.fortifiedAction || payload.bundle?.actionDescription || prev.actionDescription,
          } : null);

          setScenes(prev => prev.map(sc => ({
            ...sc,
            shots: sc.shots.map(sh => sh.id === selected.id ? {
              ...sh,
              videoPrompt: isFlux ? sh.videoPrompt : payload.fixedPrompt,
              imagePrompt: isFlux ? payload.fixedPrompt : (payload.bundle?.fluxStillPrompt || sh.imagePrompt),
              actionDescription: payload.fortifiedAction || payload.bundle?.actionDescription || sh.actionDescription,
            } : sh),
          })));
        }
      } else {
        alert(json.error?.message || payload.error?.message || "Failed to fix prompt issue");
      }
    } catch (e: any) {
      alert(e.message || "Failed to fix prompt issue");
    } finally {
      setDoctorDiagnosing(false);
    }
  }

  const allShots = scenes.flatMap(s => s.shots);
  const launchKit = projectData
    ? generateSocialLaunchKit({
        ...projectData,
        productionAssets: projectData.productionAssets?.length ? projectData.productionAssets : bibleAssets,
        scenes,
      })
    : null;
  const hookPrompts = launchKit?.hookPrompts;
  const approvedCount     = allShots.filter(s => s.approvalStatus === "APPROVED").length;
  const hasImages         = allShots.some(s => s.mediaVersions.some(m => m.kind === "STORYBOARD_STILL"));
  const hasVideos         = allShots.some(s => s.mediaVersions.some(m => m.kind === "VIDEO_CLIP"));
  const selectedImage =
    (selected?.selectedStillId
      ? selected.mediaVersions.find((m) => m.id === selected.selectedStillId)
      : undefined) || selected?.mediaVersions.find((m) => m.kind === "STORYBOARD_STILL");
  const selectedVideo =
    (selected?.selectedVideoId
      ? selected.mediaVersions.find((m) => m.id === selected.selectedVideoId)
      : undefined) || selected?.mediaVersions.find((m) => m.kind === "VIDEO_CLIP");
  const selectedScene     = scenes.find(sc => sc.shots.some(sh => sh.id === selected?.id));
  const selectedShotIndex = selected ? allShots.findIndex(s => s.id === selected.id) : -1;
  const prevShotInOrder   = selectedShotIndex > 0 ? allShots[selectedShotIndex - 1] : null;
  const prevShotVideo     = prevShotInOrder
    ? ((prevShotInOrder.selectedVideoId
        ? prevShotInOrder.mediaVersions.find((m) => m.id === prevShotInOrder.selectedVideoId)
        : undefined) || prevShotInOrder.mediaVersions.find((m) => m.kind === "VIDEO_CLIP"))
    : undefined;
  const isCurrentShotChained = selectedImage?.modelId === "chained-end-frame";

  // Derive primary character for the selected shot
  const characterAssets = bibleAssets.filter(a => a.assetType === "CHARACTER");

  const rawShotChar = (selected as any)?.characterName ||
    ((selected as any)?.characterTag ? (selected as any).characterTag.replace(/^@/, "") : "");
  const shotCharName = rawShotChar && rawShotChar.toLowerCase() !== "character" ? rawShotChar.trim() : "";

  // Auto-detect which character is mentioned or speaking first in this specific shot
  const dialogueLead = (selected?.dialogue || "").split(/[:\u201C"]/)[0] || "";
  const speakerMatchedChar = characterAssets
    .map((ca) => {
      const escaped = ca.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const m = new RegExp(`\\b${escaped}\\b`, "i").exec(dialogueLead);
      return m ? { ca, index: m.index } : null;
    })
    .filter((x): x is { ca: typeof characterAssets[number]; index: number } => Boolean(x))
    .sort((a, b) => a.index - b.index)[0]?.ca;

  // Never scan videoPrompt boilerplate (which includes Channel Rulebook story notes like "woman travelling at night")!
  const actionAndDialogueText = `${selected?.actionDescription || ""} ${selected?.dialogue || ""}`.trim();
  const textToSearch = actionAndDialogueText || (selected?.videoPrompt || "").replace(/Channel Rulebook[\s\S]*$/i, "");

  const earliestActionChar = characterAssets
    .map((ca) => {
      const bTag = `[@${ca.name.replace(/[^a-zA-Z0-9]/g, "")}]`;
      const regex = new RegExp(`\\b${ca.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const tagIdx = textToSearch.indexOf(bTag);
      const atIdx = textToSearch.indexOf(`@${ca.name}`);
      const m = regex.exec(textToSearch);
      const bestIdx = Math.min(
        tagIdx >= 0 ? tagIdx : 99999,
        atIdx >= 0 ? atIdx : 99999,
        m ? m.index : 99999,
      );
      return bestIdx < 99999 ? { ca, index: bestIdx } : null;
    })
    .filter((x): x is { ca: typeof characterAssets[number]; index: number } => Boolean(x))
    .sort((a, b) => a.index - b.index)[0]?.ca;

  const shotLinkedChar = (selected as any)?.assetRefs
    ?.map((r: any) => r?.asset)
    .find((a: any) => a?.assetType === "CHARACTER");

  const matchedChar = speakerMatchedChar || earliestActionChar || shotLinkedChar;

  const autoCharAsset = matchedChar || characterAssets.find(a =>
    (shotCharName && a.name.toLowerCase() === shotCharName.toLowerCase())
  ) || (characterAssets.length === 1 && !shotCharName && !/wildlife|elephant|animal|forest|monument|statue|museum/i.test(textToSearch) ? characterAssets[0] : undefined);

  const shotText = actionAndDialogueText || textToSearch;

  const activeCharAsset = autoCharAsset;

  const hasCharacter = Boolean(activeCharAsset || shotCharName);
  const charName = hasCharacter ? (activeCharAsset?.name || shotCharName) : "";
  const charTag = charName ? `@${charName.replace(/[^a-zA-Z0-9]/g, "")}` : "";

  let charPrompt = "";
  let charVoiceProfile = "";
  let charAnchor = (selected as any)?.characterAnchor || "";
  let charAttrs: any = {};

  if (activeCharAsset) {
    try {
      charAttrs = JSON.parse(activeCharAsset.attributes || "{}");
      charPrompt = charAttrs.googleFlowCharacterPrompt || "";
      charVoiceProfile = charAttrs.voiceProfile || "";
      if (!charAnchor) charAnchor = charAttrs.consistencyAnchor || "";
    } catch {}
  }

  const wardrobeLock =
    charAttrs.wardrobeLock || charAttrs.wardrobe
      ? String(charAttrs.wardrobeLock || charAttrs.wardrobe).replace(/\.+$/, "")
      : "";

  // Construct prompt strictly from the character's genuine identity — NEVER use generic male farmer fallback!
  if (hasCharacter && !charPrompt) {
    const desc = activeCharAsset?.description || "expressive authentic character in natural cinematic lighting";
    const wardrobe = charAttrs.wardrobe || "traditional regional clothing";
    const demeanor = charAttrs.personality || "calm, grounded demeanor";
    const ageText = charAttrs.age ? `${charAttrs.age}-year-old ` : "";
    const isVintageProject = projectData?.visualStyle === "VINTAGE_FILM" || (projectData?.sourceIdea || "").toLowerCase().includes("1900") || (projectData?.sourceIdea || "").toLowerCase().includes("vintage") || (projectData?.sourceIdea || "").toLowerCase().includes("old years");
    const styleEnding = isVintageProject
      ? "Authentic 1900s vintage 35mm archival photographic portrait, natural sepia and earth tones, period-accurate hand-spun khadi garments, soft vintage depth of field."
      : "Photorealistic cinematic portrait, soft natural daylight, neutral background.";
    charPrompt = `Full portrait of ${charName}, a ${ageText}${desc}, wearing ${wardrobe}. Demeanor: ${demeanor}. ${styleEnding}`;
  }

  if (!charVoiceProfile) {
    const ageStr = String(charAttrs.age || "");
    const ageNum = parseInt(ageStr, 10);
    const textToScan = `${charName} ${charAttrs.role || ""} ${ageStr} ${activeCharAsset?.description || ""}`.toLowerCase();
    const isChild = !!charAttrs.age && ((!isNaN(ageNum) && ageNum < 16) || ageStr.includes("child") || ageStr.includes("10") || textToScan.includes("granddaughter") || textToScan.includes("girl") || textToScan.includes("daughter"));
    const isFemale = textToScan.includes("girl") || textToScan.includes("woman") || textToScan.includes("female") || textToScan.includes("daughter") || textToScan.includes("granddaughter") || textToScan.includes("mother") || textToScan.includes("yazhini") || textToScan.includes("selvi");
    const isElder = textToScan.includes("elder") || textToScan.includes("aging") || textToScan.includes("70") || textToScan.includes("grandfather") || textToScan.includes("ayyanar") || textToScan.includes("old");

    const isTamilProject = (projectData?.sourceIdea || "").toLowerCase().includes("tamil") || (projectData?.title || "").toLowerCase().includes("tamil") || (projectData?.visualStyle || "").toLowerCase().includes("tamil");
    const langPrefix = isTamilProject ? "Tamil " : "";
    const accentDesc = isTamilProject ? ", authentic rural South Indian Tamil accent" : ", clear expressive vocal tone";

    if (projectData?.dialogueMode === "NO_DIALOGUE") {
      charVoiceProfile = "No Dialogue / Pure ASMR sound design - Foley, physical textures, and mechanical interaction clicks.";
    } else if (isChild && isFemale) {
      charVoiceProfile = `${langPrefix}Female Child (age ${charAttrs.age || "10"})${accentDesc}, bright, energetic, and curious cadence.`;
    } else if (isChild && !isFemale) {
      charVoiceProfile = `${langPrefix}Male Child (age ${charAttrs.age || "10"})${accentDesc}, natural energetic youthful tone.`;
    } else if (isElder && !isFemale) {
      charVoiceProfile = `Elderly ${langPrefix}Male (age ${charAttrs.age || "70s"})${accentDesc}, deep weathered baritone, calm, spiritual tone.`;
    } else if (isFemale) {
      charVoiceProfile = `${langPrefix}Female (age ${charAttrs.age || "30s"})${accentDesc}, warm, expressive, and grounded tone.`;
    } else {
      charVoiceProfile = `${langPrefix}Male (age ${charAttrs.age || "40s"})${accentDesc}, warm grounded tone, natural cadence.`;
    }
  }

  if (!charAnchor) {
    charAnchor = `${charName}: ${activeCharAsset?.description || "authentic character"}. Wardrobe: ${charAttrs.wardrobe || "traditional"}.`;
  }

  // Format orientation based on project settings
  const orientationLabel = projectData?.aspectRatio === "PORTRAIT_9_16"
    ? "9:16 Vertical / Portrait (1080x1920) - Mobile Fullscreen"
    : projectData?.aspectRatio === "SQUARE_1_1"
    ? "1:1 Square (1080x1080)"
    : "16:9 Landscape (1920x1080) - Cinematic Film";

  // Quantize duration to Google Flow / Omni 1.1 Flash supported durations: minimum 8s (8s or 10s)
  const allowedDurations = [8, 10];
  const rawDuration = selected?.targetDurationSeconds || 8;
  const normalizedDuration = rawDuration >= 9 ? 10 : 8;
  const targetDurationLabel = `${normalizedDuration} seconds`;

  // Bracketed character tag placeholder: [@Ayyanar] or [@Yazhini]
  const bracketedCharTag = `[@${charName.replace(/[^a-zA-Z0-9]/g, "")}]`;

  // Convert character name in action to bracketed tag [@CharacterName]
  let rawAction = selected?.actionDescription || "";
  if (!rawAction.trim() && selected?.videoPrompt) {
    const match = selected.videoPrompt.match(/^([^.]+?\.)/);
    rawAction = match ? match[1] : selected.videoPrompt.slice(0, 120);
  }

  let taggedAction = rawAction.trim();

  // Replace character names with bracketed tags
  characterAssets.forEach(ca => {
    const bTag = `[@${ca.name.replace(/[^a-zA-Z0-9]/g, "")}]`;
    if (!taggedAction.includes(bTag)) {
      const charRegex = new RegExp(`\\b${ca.name}\\b`, "g");
      taggedAction = taggedAction.replace(charRegex, bTag);
    }
  });

  // If no bracketed tag exists anywhere in the action, add the primary character tag only if this shot actually features a character
  if (hasCharacter && bracketedCharTag && !taggedAction.includes("[@")) {
    taggedAction = `${bracketedCharTag} ${taggedAction}`;
  }

  // Strict Wardrobe Lock in Action Line:
  // Explicitly weaves the character's approved wardrobe directly next to their tag
  // e.g. [@Karthi] (wearing faded cotton half-shorts and shirt, barefoot)
  if (hasCharacter && wardrobeLock && bracketedCharTag && taggedAction.includes(bracketedCharTag)) {
    const hasWardrobeDetails = /wearing|dressed in|shorts|saree|dhoti|veshti|pants/i.test(taggedAction);
    if (!hasWardrobeDetails) {
      taggedAction = taggedAction.replace(bracketedCharTag, `${bracketedCharTag} (wearing ${wardrobeLock})`);
    }
  }

  // Convert dialogue cleanly while keeping existing "Speaker (to Recipient):" / "Only Garudan...:" formatting intact
  let formattedDialogue = selected?.dialogue || "";
  if (formattedDialogue) {
    const alreadyIdentifiesKnownSpeaker =
      /^\s*(?:Only\b|[^:\n]{2,90}\s*(?:\([^)]+\))?\s*:)/i.test(formattedDialogue.trim()) ||
      characterAssets.some((ca) =>
        new RegExp(`\\b${ca.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(formattedDialogue),
      );
    if (hasCharacter && bracketedCharTag && !alreadyIdentifiesKnownSpeaker && !formattedDialogue.includes("[@") && !formattedDialogue.includes("@")) {
      formattedDialogue = `${bracketedCharTag} speaks: ${formattedDialogue}`;
    }
  }

  // Camera Motion: Extract clean motion without duplicating the entire videoPrompt
  const isCulinaryProject = (projectData?.visualStyle || "").toUpperCase().includes("CULINARY") || (projectData?.genre || "").toLowerCase().includes("culinary") || (projectData?.genre || "").toLowerCase().includes("asmr") || (projectData?.sourceIdea || "").toLowerCase().includes("cook");
  let cameraMotion = isCulinaryProject
    ? "High-speed precision robotic motion control arm (Bolt rig / motorized linear slider), perfectly linear push-in glide, zero handheld camera shake"
    : "Subtle cinematic handheld camera motion at 24fps with natural organic float";
  if (selected?.cameraMovement && selected.cameraMovement !== "Static" && !selected.cameraMovement.includes("[PRODUCTION SPECS]")) {
    cameraMotion = selected.cameraMovement;
  } else if (selected?.videoPrompt) {
    const camMatch = selected.videoPrompt.match(/(?:Camera|Camera Movement & Dynamics):\s*([^.\n]+(?:\.[^.\n]+)?)/i);
    if (camMatch) {
      cameraMotion = camMatch[1].trim();
    }
  }

  // Audio Mutual Exclusivity: Character Dialogue takes precedence.
  // If character speaks, do NOT show Voice-Over (Narrator)!
  const hasDialogue = Boolean(formattedDialogue && formattedDialogue.trim().length > 0);
  const audioScriptLines: string[] = [];
  if (hasDialogue) {
    audioScriptLines.push(`- Spoken Dialogue: ${formattedDialogue} (with natural ${projectData?.storyLanguage || "native"} lip-synchronization)`);
  } else if (selected?.voiceover && selected.voiceover.trim().length > 0) {
    audioScriptLines.push(`- Voice-Over (Narrator): "${selected.voiceover}"`);
  } else {
    audioScriptLines.push(`- Atmosphere: Pure visual action & ambient Foley (No spoken dialogue or voice-over)`);
  }
  if (selected?.audioPrompt) {
    audioScriptLines.push(`- Audio Atmosphere & Foley: ${selected.audioPrompt}`);
  }

  // Resolve authentic location description from Production Bible
  const locationAssets = bibleAssets.filter(a => a.assetType === "LOCATION");
  const matchedLocation = locationAssets.find(l => {
    const locLower = l.name.toLowerCase();
    const txtLower = shotText.toLowerCase();
    return txtLower.includes(locLower);
  }) || locationAssets[0];

  const defaultLocationByStyle = (() => {
    const style = (projectData?.visualStyle || "").toUpperCase();
    if (style === "GHIBLI_ANIME") return "Lush green countryside meadow, rolling hills, blooming wildflowers under sunny blue sky";
    if (style === "CARTOON_2D" || style === "ANIMATION_3D") return "Bright cheerful animated storybook landscape";
    if (style === "CULINARY_MACRO_ASMR") return `${HIGH_VISIBILITY_WORKSTATION_ENV}, seasoned cast iron cookware`;
    if (style === "VINTAGE_FILM") return "Authentic 1900s historical village setting, dusty rustic pathway";
    if (style === "DOCUMENTARY") return "Authentic natural documentary environment";
    return "Authentic cinematic story environment";
  })();

  const rawSceneLoc = selectedScene?.location?.trim() || "";
  const isGenericStationLoc =
    rawSceneLoc.length > 0 &&
    rawSceneLoc !== "Location" &&
    rawSceneLoc !== "Main Story World" &&
    rawSceneLoc.length < 45 &&
    !/\b(stadium|turf|pitch|market|bazaar|quarry|field|street)\b/i.test(rawSceneLoc);

  const rawLocationEnv = matchedLocation?.description
    ? matchedLocation.description.replace(/\.+$/, "")
    : isCulinaryProject && projectData?.studioEnvironment?.trim() && isGenericStationLoc
      ? `${rawSceneLoc} inside ${projectData.studioEnvironment.trim()}`
      : rawSceneLoc && rawSceneLoc !== "Location" && rawSceneLoc !== "Main Story World"
        ? rawSceneLoc
        : projectData?.studioEnvironment || defaultLocationByStyle;

  const locationEnvironment = isCulinaryProject
    ? resolveBrightCulinaryEnvironment(rawLocationEnv)
    : rawLocationEnv;

  const isPortrait = projectData?.aspectRatio === "PORTRAIT_9_16";
  const arParam = isPortrait ? "9:16" : projectData?.aspectRatio === "SQUARE_1_1" ? "1:1" : "16:9";
  const shotFraming = selected?.shotSize
    ? (selected.shotSize.toLowerCase().endsWith("shot") ? selected.shotSize : `${selected.shotSize} Shot`)
    : "Medium Shot";

  const actionCleaned = (selected?.actionDescription || selected?.videoPrompt || "")
    .replace(/\[@([A-Za-z0-9_-]+)\]/g, "$1")
    .replace(/@([A-Za-z0-9_-]+)/g, "$1")
    .replace(/\((?:wearing|dressed in)[^)]*\)\s*/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  const naturalCameraMotion = cameraMotion
    .replace(/\[@([A-Za-z0-9_-]+)\]/g, "$1")
    .replace(/@([A-Za-z0-9_-]+)/g, "$1")
    .trim();

  const naturalDialogue = formattedDialogue
    ? formattedDialogue.replace(/\[@([A-Za-z0-9_-]+)\]/g, "$1").replace(/@([A-Za-z0-9_-]+)/g, "$1").trim()
    : "";

  const projectHeroObject =
    projectData?.title || projectData?.sourceIdea
      ? detectPhysicalEntities(projectData?.title || "", projectData?.sourceIdea).inedibleHeroObject
      : undefined;

  const resolvedStoryboardProfile = projectData
    ? resolveProjectCreativeProfile(projectData, projectData.series)
    : null;
  const storyboardChannelName = projectData?.series?.title || undefined;
  const storyboardChannelRules = resolvedStoryboardProfile
    ? formatChannelPromptRules(resolvedStoryboardProfile.profile, storyboardChannelName)
    : undefined;

  const linkedPropBibleLines = isCulinaryProject && selected?.assetRefs?.length
    ? selected.assetRefs
        .map((ref) => bibleAssets.find((a) => a.id === ref.assetId && a.assetType === "PROP"))
        .filter((a): a is any => Boolean(a && a.description))
        .map((a) => `${a.name}: ${a.description}`)
        .join(" | ")
    : "";

  // Universal Prompt Compiler: Enforces Universal Physics & Kinematics across all engines
  const compiledBundle = selected ? compileCinematicPrompt({
    actionDescription: selected.actionDescription || selected.videoPrompt || "",
    shotSize: selected.shotSize,
    cameraMovement: cameraMotion,
    lighting: selected.lighting,
    dialogue: formattedDialogue,
    voiceover: selected.voiceover,
    audioPrompt: selected.audioPrompt,
    characterName: hasCharacter ? charName : undefined,
    characterDescription: hasCharacter ? activeCharAsset?.description : undefined,
    wardrobeLock: hasCharacter ? wardrobeLock : undefined,
    locationDescription: locationEnvironment,
    assetBibleBlock: linkedPropBibleLines || undefined,
    heroObject: resolvedStoryboardProfile?.module.id === "inedible-kitchen" ? projectHeroObject : undefined,
    aspectRatio: projectData?.aspectRatio,
    storyLanguage: projectData?.storyLanguage,
    targetDurationSeconds: selected.targetDurationSeconds,
    sceneNumber: selectedScene?.sceneNumber,
    isFrameChained: isCurrentShotChained,
    creditSaverMode,
    visualStyle: projectData?.visualStyle,
    sourceIdea: projectData?.sourceIdea,
    genre: projectData?.genre,
    tone: projectData?.tone,
    channelName: storyboardChannelName,
    channelRules: storyboardChannelRules,
  }) : null;

  const googleFlowPrompt = compiledBundle?.googleFlowPrompt || "";
  const klingPrompt = compiledBundle?.klingPrompt || "";
  const fluxStillPrompt = compiledBundle?.fluxStillPrompt || "";
  const chatgptPrompt = compiledBundle?.chatgptPrompt || "";
  const geminiPrompt = compiledBundle?.geminiPrompt || "";
  const videoMotionPrompt = compiledBundle?.videoMotionPrompt || "";
  const scriptPrompt = compiledBundle?.scriptPrompt || "";
  const detectedEntities = compiledBundle?.entities;
  const creditCostEstimate = compiledBundle?.creditCostEstimate || "10 credits (Standard Mode)";

  // Character references for external AI tools (Runway, Kling API, ComfyUI, etc.)
  const characterReferenceForOtherTools = characterAssets.length > 0 ? Object.fromEntries(
    characterAssets.map(ca => {
      let attr: any = {};
      try { attr = JSON.parse(ca.attributes || "{}"); } catch {}
      return [
        ca.name,
        `${ca.name}: ${ca.description}. Wardrobe: ${attr.wardrobe || "traditional attire"}. Demeanor: ${attr.personality || "authentic"}.`
      ];
    })
  ) : undefined;

  // Raw JSON Prompt - Configured with complete character references for external AI tools & automation pipelines
  const rawJsonPrompt = selected ? JSON.stringify({
    scene: `Scene ${selectedScene?.sceneNumber || 1} - Shot ${selected.shotNumber}: ${selectedScene?.heading || "Shot"}`,
    duration_seconds: normalizedDuration,
    aspect_ratio: arParam,
    style: "Photorealistic cinematic rural atmosphere",
    active_character: hasCharacter ? charName : null,
    character_tags: hasCharacter && bracketedCharTag ? [bracketedCharTag] : [],
    // Provided for other AI tools (external APIs, ComfyUI, Runway, Kling, Sora) that need full character visual definitions
    character_reference: hasCharacter ? characterReferenceForOtherTools : {},
    visual_action: actionCleaned,
    camera: {
      shot: shotFraming,
      movement: naturalCameraMotion,
      lens: "35mm anamorphic prime",
      fps: 24
    },
    lighting: selected.lighting || "Natural daylight, soft golden illumination, documentary realism",
    environment: locationEnvironment,
    audio: {
      dialogue: hasDialogue ? {
        speaker: bracketedCharTag,
        language: projectData?.storyLanguage || "Tamil",
        text: naturalDialogue,
        delivery: `Natural conversational inflection, authentic rural ${projectData?.storyLanguage || "native"} dialect`
      } : null,
      voiceover: (!hasDialogue && selected.voiceover) ? selected.voiceover : null,
      ambience: selected.audioPrompt || "Gentle rural atmosphere and environmental Foley",
    },
    constraints: [
      hasCharacter ? "Only the active speaker moves lips" : null,
      hasCharacter && hasDialogue ? `Accurate natural ${projectData?.storyLanguage || "native"} lip synchronization` : null,
      hasCharacter && wardrobeLock ? `Maintain exact character face, hair, and wardrobe consistency: ${wardrobeLock}` : null,
      hasCharacter ? "No full pants or trousers when shorts are specified" : null,
      "Strict natural forward anatomical alignment: chest, torso, and face face forward in the direction of movement without backward-twisting neck or contorted body",
      "No extra background crowd or distorted hands",
      "No generated subtitles or title text",
      "24fps cinematic motion blur"
    ].filter(Boolean)
  }, null, 2) : "";

  const engineLaunchers: Record<string, { label: string; url: string; color: string }> = {
    flux: { label: "Open Google Flow (Images) ↗", url: "https://aitestkitchen.withgoogle.com/tools/video-fx", color: "bg-blue-950/70 text-blue-300 border-blue-700 hover:bg-blue-900/50" },
    video: { label: "Open Google Flow (Veo I2V) ↗", url: "https://aitestkitchen.withgoogle.com/tools/video-fx", color: "bg-blue-950/70 text-blue-300 border-blue-700 hover:bg-blue-900/50" },
    flow: { label: "Open Google Flow Direct ↗", url: "https://aitestkitchen.withgoogle.com/tools/video-fx", color: "bg-purple-950/70 text-purple-300 border-purple-700 hover:bg-purple-900/50" },
    kling: { label: "Open Kling (10 Cr / video) ↗", url: "https://klingai.com", color: "bg-purple-950/70 text-purple-300 border-purple-800 hover:bg-purple-900/50" },
    chatgpt: { label: "Open ChatGPT ↗", url: "https://chatgpt.com", color: "bg-emerald-950/70 text-emerald-300 border-emerald-800 hover:bg-emerald-900/50" },
    gemini: { label: "Open Gemini ↗", url: "https://gemini.google.com/app", color: "bg-sky-950/70 text-sky-300 border-sky-800 hover:bg-sky-900/50" },
  };
  const activeLauncher = engineLaunchers[promptTab];

  const activePromptText =
    promptTab === "flow" ? googleFlowPrompt :
    promptTab === "video" ? videoMotionPrompt :
    promptTab === "flux" ? fluxStillPrompt :
    promptTab === "kling" ? klingPrompt :
    promptTab === "script" ? scriptPrompt :
    promptTab === "chatgpt" ? chatgptPrompt :
    promptTab === "gemini" ? geminiPrompt :
    rawJsonPrompt;

  return (
    <AppShell>
      <div className="flex flex-col h-screen overflow-hidden">
        {/* Global Film Production 5-Step Workflow Nav */}
        <ProjectWorkflowNav
          projectId={projectId}
          activeStep="storyboard"
          projectTitle={projectData?.title}
          visualStyle={projectData?.visualStyle}
          rightAction={
            <Button
              size="sm"
              variant="secondary"
              onClick={exportAllPromptsJson}
              className="text-xs h-7 px-2.5 bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white"
            >
              <FileCode className="h-3.5 w-3.5 mr-1" />
              <span>Export Prompts (JSON)</span>
            </Button>
          }
        />

        <div className="flex flex-1 overflow-hidden">
          {/* Left: scene/shot list */}
          <div className="w-72 shrink-0 border-r border-slate-200 bg-white overflow-y-auto py-4 px-2 shadow-xs">

          {/* Action bar */}
          <div className="px-3 mb-4 space-y-2">
            {scenes.length === 0 && !activeJobId && (
              <>
                <p className="text-sm text-slate-600">Generate your shot plan from the screenplay.</p>
                {error && <p className="text-rose-600 text-xs font-medium">{error}</p>}
                <Button size="sm" loading={generating} onClick={() => generateShotPlan(false)} className="w-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-xs">
                  <Sparkles className="h-3.5 w-3.5 mr-1" /> Plan shots with AI
                </Button>
                <Button size="sm" variant="ghost" onClick={() => generateShotPlan(true)} className="w-full text-slate-600">
                  Test mock
                </Button>
              </>
            )}

            {activeJobId && (
              <div className="flex items-center gap-2 text-sm text-blue-700 font-medium">
                <span className="h-3 w-3 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
                Planning shots…
              </div>
            )}

            {scenes.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-500">{approvedCount}/{allShots.length} shots approved</p>

                {/* Image generation */}
                {imgProgress ? (
                  <div className="text-xs text-amber-800 flex items-center gap-2 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
                    Generating images… {imgProgress.done}/{imgProgress.total}
                  </div>
                ) : (
                  <Button size="sm" variant="secondary" loading={genImages} onClick={generateImages} className="w-full text-xs bg-white border-slate-200 hover:bg-slate-50 text-slate-700 shadow-2xs font-semibold">
                    <ImageIcon className="h-3 w-3 mr-1" />
                    {hasImages ? "Regenerate images" : "Generate storyboard images"}
                  </Button>
                )}

                {/* Video generation */}
                {vidProgress ? (
                  <div className="text-xs text-purple-800 flex items-center gap-2 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-purple-500 border-t-transparent animate-spin" />
                    Animating videos… {vidProgress.done}/{vidProgress.total}
                  </div>
                ) : (
                  <Button size="sm" variant="secondary" loading={genVideos} onClick={() => generateVideos()} className="w-full text-xs font-bold bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 shadow-2xs">
                    <Video className="h-3.5 w-3.5 mr-1 text-purple-600" />
                    🎬 Animate All Scenes to Video
                  </Button>
                )}

                {/* Export All Prompts JSON */}
                <button
                  type="button"
                  onClick={exportAllPromptsJson}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition shadow-2xs"
                  title="Download all shot prompts in one JSON file to run in ChatGPT/Gemini"
                >
                  <Download className="h-3 w-3 text-amber-600" />
                  Export All Prompts (JSON)
                </button>

                {error && (
                  <div className="flex items-start gap-1.5 text-rose-600 text-xs font-medium">
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Shot list */}
          {scenes.map(sc => (
            <div key={sc.id} className="mb-3.5">
              <div className="px-3 pt-1 pb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 shadow-2xs" />
                <span className="text-amber-950 font-black">Scene {sc.sceneNumber}</span>
                <span className="text-slate-400 font-normal truncate">· {sc.heading}</span>
              </div>
              <div className="space-y-1">
                {sc.shots.map(sh => {
                  const img =
                    (sh.selectedStillId
                      ? sh.mediaVersions.find(m => m.id === sh.selectedStillId)
                      : undefined) || sh.mediaVersions.find(m => m.kind === "STORYBOARD_STILL");
                  const vid =
                    (sh.selectedVideoId
                      ? sh.mediaVersions.find(m => m.id === sh.selectedVideoId)
                      : undefined) || sh.mediaVersions.find(m => m.kind === "VIDEO_CLIP");
                  const isSelected = selected?.id === sh.id;
                  const sceneShotTag = `S${sc.sceneNumber}${sc.shots.length > 1 ? `.${sh.shotNumber}` : ""}`;
                  return (
                    <button
                      key={sh.id}
                      onClick={() => {
                        setSelectedHook(null);
                        setSelected(sh);
                      }}
                      className={`group w-full text-left px-3 py-2 rounded-xl text-sm flex items-center gap-2.5 transition-all ${
                        isSelected
                          ? "bg-amber-50 border-2 border-amber-500 text-slate-950 font-bold shadow-md ring-2 ring-amber-400/20 translate-x-0.5"
                          : "bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 border border-slate-200/80 shadow-2xs"
                      }`}
                    >
                      {/* Thumbnail */}
                      <span className={`h-8 w-12 rounded-lg overflow-hidden shrink-0 flex items-center justify-center relative shadow-2xs transition-colors ${
                        isSelected ? "bg-amber-100 border border-amber-300" : "bg-slate-100 border border-slate-200"
                      }`}>
                        {singleGenImageShotId === sh.id ? (
                          <span className="h-3 w-3 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
                        ) : img ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={mediaUrl(img.storagePath)} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <ImageIcon className={`h-3 w-3 ${isSelected ? "text-amber-600" : "text-slate-400"}`} />
                        )}
                      </span>
                      <span className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-mono font-extrabold tracking-tight shrink-0 transition-colors ${
                            isSelected
                              ? "bg-amber-500 text-slate-950 shadow-xs"
                              : "bg-slate-200 text-slate-800 group-hover:bg-amber-200 group-hover:text-amber-950"
                          }`}>
                            {sceneShotTag}
                          </span>
                          {sh.shotSize && (
                            <span className="text-[10px] font-semibold text-slate-400 truncate">
                              {sh.shotSize}
                            </span>
                          )}
                        </div>
                        <span className={`block truncate text-xs ${isSelected ? "text-slate-950 font-semibold" : "text-slate-700 font-medium"}`}>
                          {sh.actionDescription}
                        </span>
                      </span>
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        <div className="flex items-center gap-0.5">
                          {img && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shadow-xs ring-1 ring-white" title="Image ready" />}
                          {vid && <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shadow-xs ring-1 ring-white" title="Video ready" />}
                        </div>
                        {sh.productionStatus && sh.productionStatus.status !== "IDLE" && (
                          <span
                            className={`text-[9px] font-mono px-1 py-0.2 rounded ${
                              sh.productionStatus.status.includes("FAILED")
                                ? "bg-rose-100 text-rose-700"
                                : sh.productionStatus.status.includes("RETRY")
                                ? "bg-amber-100 text-amber-800"
                                : sh.productionStatus.status === "READY"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {sh.productionStatus.status.replace(/_/g, " ")}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* 3-Second Viral Opening Hooks (Culinary ASMR ONLY — never leak onto TVKadviser or Cinema Sketch) */}
          {isCulinaryProject && hookPrompts && (
            <div className="mt-4 p-2.5 rounded-xl border border-amber-300 bg-gradient-to-b from-amber-500/10 via-amber-50 to-orange-50/50 shadow-2xs">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-amber-200">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                  <span className="text-xs font-black text-rose-950 uppercase tracking-wider">
                    Opening Hook (0:00 - 0:03)
                  </span>
                </div>
                <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200">
                  From Scenes
                </span>
              </div>
              <p className="text-[11px] text-amber-950 font-medium leading-tight mb-2">
                Planned <strong>LAST</strong> from your scenes above — choose a 3-second hook matching your actual dish &amp; cookware.
              </p>

              <div className="space-y-1.5">
                {/* Hook Option 1 */}
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    setSelectedHook("optionA");
                  }}
                  className={`w-full text-left p-2 rounded-lg text-xs transition border flex items-center justify-between ${
                    selectedHook === "optionA" && !selected
                      ? "bg-amber-500 text-slate-950 font-bold border-amber-500 shadow-xs"
                      : "bg-white border-amber-200 text-slate-800 hover:bg-amber-100/60"
                  }`}
                >
                  <span className="truncate flex items-center gap-1.5">
                    <span>⚡</span>
                    <span className="font-bold">Hook 1: Cleaver Slam</span>
                  </span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">0:00 - 0:03</span>
                </button>

                {/* Hook Option 2 */}
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    setSelectedHook("optionB");
                  }}
                  className={`w-full text-left p-2 rounded-lg text-xs transition border flex items-center justify-between ${
                    selectedHook === "optionB" && !selected
                      ? "bg-rose-500 text-white font-bold border-rose-500 shadow-xs"
                      : "bg-white border-rose-200 text-slate-800 hover:bg-rose-50"
                  }`}
                >
                  <span className="truncate flex items-center gap-1.5">
                    <span>🔥</span>
                    <span className="font-bold">
                      Hook 2:{" "}
                      {hookPrompts.optionB_sizzleDrop.title
                        .replace(/^[^\w\s]*\s*Hook Option 2:\s*/i, "")
                        .replace(/\s*\(0:00.*$/, "") || "Signature Vessel Climax"}
                    </span>
                  </span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">0:00 - 0:03</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: shot studio canvas */}
        <div className="flex-1 overflow-y-auto px-6 py-6 lg:px-8 bg-slate-50/40">
          {!selected ? (
            isCulinaryProject && selectedHook && hookPrompts ? (
              <div className="max-w-5xl mx-auto space-y-6">
                {/* Hook Studio Header */}
                <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-500/10 via-amber-50 to-orange-50 p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-md bg-rose-600 text-white font-mono font-black text-xs uppercase tracking-wider shadow-xs">
                        🎣 0:00 - 0:03 Opening Hook (Derived From Scenes)
                      </span>
                      <span className="text-xs font-bold text-amber-950 bg-amber-200/80 px-2 py-0.5 rounded-full border border-amber-300">
                        Law of 3-Second Retention
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-600">
                      Planned LAST from Scenes 1–{scenes.length || 8}; edit first in timeline
                    </span>
                  </div>
                  <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                    {selectedHook === "optionA"
                      ? hookPrompts.optionA_cleaverSlam.title
                      : hookPrompts.optionB_sizzleDrop.title}
                  </h2>
                  <p className="text-xs text-slate-700 leading-relaxed mt-1">
                    {selectedHook === "optionA"
                      ? hookPrompts.optionA_cleaverSlam.description
                      : hookPrompts.optionB_sizzleDrop.description}
                  </p>

                  {/* 3-Second Rhythm Infographic */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-4 pt-3 border-t border-amber-200/70 text-xs">
                    <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200">
                      <div className="font-extrabold text-amber-900 text-[11px] uppercase tracking-wide">
                        Beat 1 (0.0s - 0.8s)
                      </div>
                      <div className="font-bold text-slate-900 text-xs mt-0.5">Macro Slam &amp; Transient</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                        Immediate acoustic *THUD/CLANG* with zero silence. Gadget fills 80% screen.
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200">
                      <div className="font-extrabold text-amber-900 text-[11px] uppercase tracking-wide">
                        Beat 2 (0.8s - 1.8s)
                      </div>
                      <div className="font-bold text-slate-900 text-xs mt-0.5">Tool Assault &amp; Sparks</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                        High-speed cleaver hack or aggressive unlatch with flying sparks/rattle.
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200">
                      <div className="font-extrabold text-amber-900 text-[11px] uppercase tracking-wide">
                        Beat 3 (1.8s - 3.0s)
                      </div>
                      <div className="font-bold text-slate-900 text-xs mt-0.5">Climax Spectacle &amp; Pull</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                        Signature cookware sizzle/steam reveal or glossy dish pull matching your scene climax.
                      </div>
                    </div>
                  </div>
                </div>

                {/* Option Selector Toggle */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedHook("optionA")}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition border flex items-center justify-center gap-2 ${
                      selectedHook === "optionA"
                        ? "bg-amber-500 text-slate-950 border-amber-500 shadow-xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <span>⚡</span>
                    <span>Hook Option 1: Cleaver Slam + Flash</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedHook("optionB")}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition border flex items-center justify-center gap-2 ${
                      selectedHook === "optionB"
                        ? "bg-rose-500 text-white border-rose-500 shadow-xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <span>🔥</span>
                    <span>
                      Hook Option 2:{" "}
                      {hookPrompts.optionB_sizzleDrop.title
                        .replace(/^[^\w\s]*\s*Hook Option 2:\s*/i, "")
                        .replace(/\s*\(0:00.*$/, "") || "Signature Vessel Climax"}
                    </span>
                  </button>
                </div>

                {/* Prompt Card */}
                {(() => {
                  const currentHook =
                    selectedHook === "optionA"
                      ? hookPrompts.optionA_cleaverSlam
                      : hookPrompts.optionB_sizzleDrop;
                  const activeHookText =
                    hookFormatTab === "flux"
                      ? currentHook.fluxStillPrompt
                      : hookFormatTab === "video"
                      ? currentHook.videoMotionPrompt
                      : hookFormatTab === "flow"
                      ? currentHook.googleFlowPrompt
                      : currentHook.klingPrompt;
                  const activeHookLabel =
                    hookFormatTab === "flux"
                      ? "1. Google Flow Image (Still Frame)"
                      : hookFormatTab === "video"
                      ? "2. Google Flow Video (I2V Motion)"
                      : hookFormatTab === "flow"
                      ? "3. Google Flow Direct (Veo)"
                      : "Kling AI";
                  return (
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-mono">
                          <button
                            type="button"
                            onClick={() => setHookFormatTab("flux")}
                            className={`px-3 py-1.5 rounded-lg font-bold transition ${
                              hookFormatTab === "flux" ? "bg-amber-500 text-slate-950 shadow-xs" : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            🖼️ 1. Google Flow Image
                          </button>
                          <button
                            type="button"
                            onClick={() => setHookFormatTab("video")}
                            className={`px-3 py-1.5 rounded-lg font-bold transition ${
                              hookFormatTab === "video" ? "bg-blue-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            🎬 2. Google Flow Video (I2V)
                          </button>
                          <button
                            type="button"
                            onClick={() => setHookFormatTab("flow")}
                            className={`px-3 py-1.5 rounded-lg font-bold transition ${
                              hookFormatTab === "flow" ? "bg-purple-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            ⚡ 3. Google Flow Direct
                          </button>
                          <button
                            type="button"
                            onClick={() => setHookFormatTab("kling")}
                            className={`px-3 py-1.5 rounded-lg font-bold transition ${
                              hookFormatTab === "kling" ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            ⚡ Kling AI
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => copyPrompt(activeHookText, `hook-${selectedHook}-${hookFormatTab}`)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-xs transition"
                        >
                          {copied === `hook-${selectedHook}-${hookFormatTab}` ? (
                            <>
                              <Check className="h-4 w-4 text-emerald-950" />
                              <span>Copied to Clipboard!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" />
                              <span>Copy {hookFormatTab === "flux" ? "Image" : hookFormatTab === "video" ? "I2V Motion" : hookFormatTab === "flow" ? "Direct" : "Kling"} Prompt</span>
                            </>
                          )}
                        </button>
                      </div>

                      {hookFormatTab === "video" && (
                        <div className="flex items-center justify-between gap-2 p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                            <span className="text-[11px] font-medium leading-tight">
                              <strong>Pre-Hook I2V Workflow:</strong> First generate your still using <strong>1. Google Flow Image</strong>, upload it as <strong>Start Frame</strong> in Google Flow / Kling / Runway, then paste this <strong>I2V Motion Prompt</strong>!
                            </span>
                          </div>
                          <a
                            href="https://aitestkitchen.withgoogle.com/tools/video-fx"
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold shadow-xs transition"
                          >
                            <span>Open Google Flow ↗</span>
                          </a>
                        </div>
                      )}

                      <div>
                        <div className="flex items-center justify-between text-xs font-mono font-bold text-slate-700 uppercase mb-2">
                          <span>Ready-to-Run Prompt ({activeHookLabel}):</span>
                          <span className="text-amber-700 font-extrabold">
                            {projectData?.aspectRatio === "PORTRAIT_9_16"
                              ? "9:16 Vertical"
                              : projectData?.aspectRatio === "SQUARE_1_1"
                              ? "1:1 Square"
                              : "16:9 Widescreen"}{" "}
                            · 2X High Velocity Tempo
                          </span>
                        </div>
                        <textarea
                          readOnly
                          rows={10}
                          value={activeHookText}
                          className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-amber-200 font-mono leading-relaxed select-all focus:outline-none shadow-inner"
                        />
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2.5">
                        <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="text-slate-900">How to use this in your video:</strong> Use <strong>1. Google Flow Image</strong> + <strong>2. Google Flow Video (I2V)</strong> (or <strong>3. Google Flow Direct</strong> / Kling) to generate the 3-second MP4 clip, and place it at 0:00 - 0:03 before Scene 1 on your timeline!
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 py-24">
                <ImageIcon className="h-12 w-12 text-slate-300 mb-3" />
                <p className="text-sm font-semibold text-slate-600">Select a shot from the left sidebar to open the studio.</p>
              </div>
            )
          ) : (
            <div className="max-w-7xl mx-auto space-y-6">
              {/* Header Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="text-xs text-slate-500 flex items-center gap-2 font-medium mb-1">
                    <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 font-mono font-extrabold text-xs shadow-xs">
                      S{selectedScene?.sceneNumber ?? 1}
                    </span>
                    <span className="text-amber-950 font-extrabold uppercase tracking-wide">Scene {selectedScene?.sceneNumber ?? 1}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-700 font-bold truncate max-w-md">{selectedScene?.heading || "EXT. SCENE"}</span>
                  </div>
                  <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2 mt-0.5">
                    <span>Scene {selectedScene?.sceneNumber ?? 1}</span>
                    <span className="text-slate-300 font-light">/</span>
                    <span className="text-amber-600 font-extrabold">Shot {selected.shotNumber}</span>
                    {selected.shotSize && (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300 shadow-2xs">
                        {selected.shotSize}
                      </span>
                    )}
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs shadow-2xs ml-1">
                      <button
                        type="button"
                        onClick={() => setShotDuration(selected.id, 8)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition ${
                          normalizedDuration === 8
                            ? "bg-amber-500 text-slate-950 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                        title="Set shot duration to 8 seconds (Google Flow standard)"
                      >
                        ⏱️ 8s
                      </button>
                      <button
                        type="button"
                        onClick={() => setShotDuration(selected.id, 10)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition ${
                          normalizedDuration === 10
                            ? "bg-amber-500 text-slate-950 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                        title="Set shot duration to 10 seconds (Climax / Extended action)"
                      >
                        ⏱️ 10s
                      </button>
                    </div>
                  </h2>
                </div>

                <div className="flex items-center gap-2.5">
                  {selected.productionStatus && selected.productionStatus.status !== "IDLE" && (
                    <span className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700">
                      {selected.productionStatus.status.replace(/_/g, " ")}
                    </span>
                  )}
                  <Badge status={artifactStatusBadge(selected.approvalStatus)} label={selected.approvalStatus} />
                  {selected.approvalStatus !== "APPROVED" ? (
                    <Button
                      size="sm"
                      onClick={() => void approveShot(selected.id, selectedVideo?.id, "VIDEO_CLIP")}
                      className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs"
                    >
                      <Check className="h-3.5 w-3.5 mr-1" /> Approve Shot
                    </Button>
                  ) : (
                    <span className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full font-bold flex items-center gap-1 shadow-2xs">
                      <Check className="h-3 w-3" /> Approved for Edit
                    </span>
                  )}
                </div>
              </div>

              {/* Derived Failure Alert + Linked Assets + ClipPlan Grouping Telemetry */}
              {(selected.productionStatus?.latestImageJob?.status === "FAILED" ||
                selected.productionStatus?.latestVideoJob?.status === "FAILED" ||
                (selected.assetRefs && selected.assetRefs.length > 0) ||
                selected.clipPlanTrace) && (
                <div className="space-y-2">
                  {(selected.productionStatus?.latestImageJob?.status === "FAILED" ||
                    selected.productionStatus?.latestVideoJob?.status === "FAILED") && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800">
                      <div>
                        <strong>Clip Generation Issue:</strong>{" "}
                        {selected.productionStatus?.latestVideoJob?.status === "FAILED"
                          ? selected.productionStatus.latestVideoJob.errorMessage || "Video generation failed"
                          : selected.productionStatus?.latestImageJob?.errorMessage || "Image generation failed"}
                      </div>
                      <Button
                        size="sm"
                        loading={retryingShotId === selected.id}
                        onClick={() =>
                          retryShotJob(
                            selected.id,
                            selected.productionStatus?.latestVideoJob?.status === "FAILED" ? "VIDEO" : "IMAGE",
                          )
                        }
                        className="h-7 text-xs bg-rose-600 hover:bg-rose-700 text-white font-bold"
                      >
                        <RefreshCw className="h-3 w-3 mr-1" /> Retry Failed Clip
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {selected.clipPlanTrace && (
                      <span
                        className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-medium"
                        title={selected.clipPlanTrace.groupingReason}
                      >
                        Clip Steps: {selected.clipPlanTrace.groupedStepIds.join(" + ")}
                      </span>
                    )}
                    {selected.assetRefs?.map((ref) => (
                      <span
                        key={ref.assetId}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-medium"
                      >
                        {ref.role}: {ref.asset.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* 2-Column Responsive Studio Grid */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                
                {/* Left Column: Visual Stage (7 cols, sticky on desktop) */}
                <div className="xl:col-span-7 space-y-4 xl:sticky xl:top-4 self-start">
                  {/* Cinema Viewport (16:9 Aspect Ratio) */}
                  <div
                    onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={e => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file && selected) importMedia(selected.id, file);
                    }}
                    className={`relative aspect-video w-full rounded-xl overflow-hidden bg-zinc-950 border transition-all ${
                      isDragging
                        ? "border-amber-400 shadow-[0_0_30px_rgba(245,158,11,0.25)]"
                        : "border-zinc-800 hover:border-zinc-700 shadow-xl"
                    }`}
                  >
                    {/* Video View */}
                    {selectedVideo && (activeMediaView === "video" || !selectedImage) ? (
                      <div className="relative w-full h-full flex items-center justify-center bg-black">
                        <video
                          key={selectedVideo.id}
                          src={mediaUrl(selectedVideo.storagePath, selectedVideo.id)}
                          controls
                          playsInline
                          preload="auto"
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute top-3 right-3 flex items-center gap-1.5 pointer-events-none">
                          <span className="text-[11px] bg-black/85 backdrop-blur text-amber-300 border border-amber-500/40 px-2.5 py-0.5 rounded-full font-medium shadow flex items-center gap-1">
                            <Volume2 className="h-3 w-3 text-amber-400" /> Audio Multiplexed
                          </span>
                        </div>
                      </div>
                    ) : selectedImage ? (
                      /* Still Image View */
                      <div className="relative w-full h-full flex items-center justify-center bg-black">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={mediaUrl(selectedImage.storagePath)}
                          alt={`Shot ${selected.shotNumber}`}
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute top-3 right-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => downloadImage(selectedImage.storagePath, selected.shotNumber)}
                            className="text-[11px] bg-black/85 hover:bg-black text-amber-300 border border-amber-500/50 px-2.5 py-1 rounded-full font-semibold shadow flex items-center gap-1.5 transition"
                            title="Download still image for Kling / Luma Image-to-Video"
                          >
                            <Download className="h-3 w-3 text-amber-400" /> Download for I2V
                          </button>
                          <span className="text-[11px] bg-black/85 backdrop-blur text-zinc-300 border border-zinc-700 px-2.5 py-0.5 rounded-full font-medium shadow flex items-center gap-1">
                            <ImageIcon className="h-3 w-3 text-amber-400" /> Storyboard Still
                          </span>
                        </div>
                      </div>
                    ) : (
                      /* Placeholder Drop Canvas */
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-zinc-900/40 via-zinc-950 to-zinc-950 space-y-3">
                        <div className="h-12 w-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shadow">
                          <Sparkles className="h-6 w-6" />
                        </div>
                        <div className="space-y-1 max-w-md">
                          <h4 className="text-sm font-bold text-zinc-100">Ready for Visual Still</h4>
                          <p className="text-xs text-zinc-400 leading-relaxed">
                            Generate an AI still image for Image-to-Video models (Kling, Luma, Wan 2.1) or in-app animation.
                          </p>
                        </div>
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => generateSingleShotImage(selected.id)}
                            disabled={singleGenImageShotId === selected.id}
                            className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black rounded-lg text-xs font-bold transition shadow-lg disabled:opacity-50"
                          >
                            <Sparkles className={`h-4 w-4 ${singleGenImageShotId === selected.id ? "animate-spin" : ""}`} />
                            {singleGenImageShotId === selected.id
                              ? "Generating 1080p Still with FLUX.1…"
                              : "🎨 Generate AI Image (100% Free FLUX.1)"}
                          </button>
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          Optional · Or drag &amp; drop an image / press <kbd className="px-1.5 py-0.5 bg-zinc-800 border border-zinc-700 rounded text-[10px] font-mono text-amber-300">Ctrl+V</kbd> to paste
                        </p>
                      </div>
                    )}

                    {/* Drag-over active glow */}
                    {isDragging && (
                      <div className="absolute inset-0 bg-amber-950/85 backdrop-blur-sm flex flex-col items-center justify-center text-amber-300 z-20 pointer-events-none">
                        <Upload className="h-10 w-10 animate-bounce mb-2" />
                        <p className="text-sm font-bold">Release to import into Shot {selected.shotNumber}</p>
                      </div>
                    )}
                  </div>

                  {/* Prominent Media Control & Import Station */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5 shadow-xs">
                    {/* Status & Media Switcher */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Active Media</span>
                        {selectedVideo && selectedImage ? (
                          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => setActiveMediaView("video")}
                              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition ${
                                activeMediaView === "video"
                                  ? "bg-white text-slate-900 shadow-2xs"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              <Video className="h-3 w-3 text-purple-600" /> Video Clip
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveMediaView("still")}
                              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition ${
                                activeMediaView === "still"
                                  ? "bg-white text-slate-900 shadow-2xs"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              <ImageIcon className="h-3 w-3 text-amber-600" /> Still Image
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500 font-medium">
                            {selectedVideo ? "🎬 Video Clip Ready" : selectedImage ? (isCurrentShotChained ? "🔗 Chained Final-Frame Still Ready" : "📷 Still Image Ready") : "Awaiting Generation"}
                          </span>
                        )}
                        {isCurrentShotChained && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            🔗 Start Frame Chained
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1.5">
                        <span>Clipboard paste:</span>
                        <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-300 rounded text-[11px] font-mono text-slate-700 font-bold">Ctrl+V</kbd>
                      </div>
                    </div>

                    {/* Generous Interactive Drop & Upload Area */}
                    <div
                      onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={e => {
                        e.preventDefault();
                        setIsDragging(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file && selected) importMedia(selected.id, file);
                      }}
                      className={`rounded-xl border-2 border-dashed p-4 text-center transition-all ${
                        isDragging
                          ? "border-amber-400 bg-amber-50"
                          : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/60"
                      }`}
                    >
                      <div className="flex flex-col items-center justify-center gap-2">
                        <p className="text-xs text-slate-700 font-semibold">
                          Drag and drop your AI generated media here, or use the buttons below
                        </p>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          Silent video clips from Kling, Luma or Google Flow are automatically dubbed with your screenplay audio on import.
                        </p>

                        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                          {/* On-Demand Single Shot Generate/Regenerate Image button */}
                          <button
                            type="button"
                            onClick={() => generateSingleShotImage(selected.id)}
                            disabled={singleGenImageShotId === selected.id}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-50 ${
                              selectedImage
                                ? "bg-slate-100 hover:bg-slate-200 text-amber-900 border border-amber-300"
                                : "bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold"
                            }`}
                            title={selectedImage ? "Regenerate this still image with a new seed" : "Generate a 1080p still image for this scene using free FLUX.1"}
                          >
                            {selectedImage ? (
                              <RefreshCw className={`h-3.5 w-3.5 text-amber-600 ${singleGenImageShotId === selected.id ? "animate-spin" : ""}`} />
                            ) : (
                              <Sparkles className={`h-3.5 w-3.5 ${singleGenImageShotId === selected.id ? "animate-spin" : ""}`} />
                            )}
                            {singleGenImageShotId === selected.id
                              ? "Generating Still…"
                              : selectedImage
                              ? "🔄 Regenerate Still (FLUX.1)"
                              : "🎨 Generate AI Still (Free FLUX.1)"}
                          </button>

                          {prevShotInOrder && prevShotVideo && (
                            <button
                              type="button"
                              onClick={() => chainPrevEndFrame(selected.id, prevShotInOrder.id)}
                              disabled={chainingEndFrame === selected.id}
                              className="inline-flex items-center gap-2 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition shadow-2xs disabled:opacity-50"
                              title="Capture the final frame of the preceding video clip via FFmpeg and lock it as this scene's exact Start Frame"
                            >
                              <Video className="h-3.5 w-3.5 text-indigo-600" />
                              {chainingEndFrame === selected.id ? "Extracting Frame…" : "🎞️ Use Prev Clip Final Frame"}
                            </button>
                          )}

                          {selectedImage && (
                            <button
                              type="button"
                              onClick={() => downloadImage(selectedImage.storagePath, selected.shotNumber)}
                              className="inline-flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition shadow-2xs"
                              title="Download still image to upload to Kling, Luma Dream Machine, or Google Flow for Image-to-Video"
                            >
                              <Download className="h-3.5 w-3.5 text-amber-600" />
                              Download Still (for I2V)
                            </button>
                          )}

                          {selectedImage && (
                            <button
                              type="button"
                              onClick={() => generateVideos(selected.id)}
                              disabled={genVideos}
                              className="inline-flex items-center gap-2 px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-50"
                              title="Turn this still image into a cinematic video clip with voiceover & motion in this app"
                            >
                              <Video className="h-3.5 w-3.5 text-purple-200" />
                              {genVideos ? "Animating Video…" : "🎬 Animate to Video"}
                            </button>
                          )}

                          <label className="cursor-pointer">
                            <input
                              type="file"
                              accept="video/*"
                              className="hidden"
                              onChange={e => { const f = e.target.files?.[0]; if (f && selected) importMedia(selected.id, f); }}
                            />
                            <span className={`inline-flex items-center gap-2 px-3 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-xl text-xs border border-purple-200 font-bold transition shadow-2xs ${importing === selected.id ? "opacity-50 pointer-events-none" : ""}`}>
                              <Video className="h-3.5 w-3.5 text-purple-600" />
                              {importing === selected.id ? "Importing…" : "Import MP4"}
                            </span>
                          </label>

                          <label className="cursor-pointer">
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={e => { const f = e.target.files?.[0]; if (f && selected) importMedia(selected.id, f); }}
                            />
                            <span className={`inline-flex items-center gap-2 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs border border-slate-300 font-bold transition shadow-2xs ${importing === selected.id ? "opacity-50 pointer-events-none" : ""}`}>
                              <ImageIcon className="h-3.5 w-3.5 text-slate-600" />
                              {importing === selected.id ? "Importing…" : "Import Image"}
                            </span>
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Built-In 1080x1920 Progressive Sketch & Virtual Pen-Plotter Renderer */}
                    <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 space-y-2.5 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-extrabold text-rose-950 flex items-center gap-1.5">
                            ✏️ Built-In Progressive Sketch &amp; Plotter Video Renderer (9:16 1080×1920)
                          </p>
                          <p className="text-[11px] text-rose-800/80">
                            Converts ANY artwork or photo into Outlines → Pencil Shading → Full Color MP4 automatically (no external subscription).
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <select
                            value={sketchStyle}
                            onChange={e => setSketchStyle(e.target.value as "plotter" | "hand" | "clean")}
                            className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-slate-800 font-semibold"
                            aria-label="Drawing tool style"
                          >
                            <option value="plotter">🟠 Virtual Orange Plotter</option>
                            <option value="hand">✏️ Artist Pencil</option>
                            <option value="clean">✨ Clean Strokes Only</option>
                          </select>
                          <select
                            value={sketchDuration}
                            onChange={e => setSketchDuration(Number(e.target.value))}
                            className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-slate-800 font-semibold"
                            aria-label="Render duration"
                          >
                            <option value={45}>45s (Fast Shorts)</option>
                            <option value={50}>50s (Standard Shorts)</option>
                            <option value={55}>55s (Detailed Reveal)</option>
                          </select>
                          <label className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-slate-700 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sketchAudio}
                              onChange={e => setSketchAudio(e.target.checked)}
                            />
                            🎧 Sketch ASMR Audio
                          </label>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="cursor-pointer">
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={renderingSketch === selected.id}
                            onChange={e => {
                              const f = e.target.files?.[0];
                              if (f && selected) void renderSketchVideo(selected.id, f);
                            }}
                          />
                          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs ${renderingSketch === selected.id ? "opacity-50 pointer-events-none" : ""}`}>
                            <Upload className="h-3.5 w-3.5" />
                            {renderingSketch === selected.id ? "Rendering 1080×1920 Sketch MP4…" : "Upload Any Image & Render 1080×1920 MP4"}
                          </span>
                        </label>
                        {selectedImage && (
                          <button
                            type="button"
                            disabled={renderingSketch === selected.id}
                            onClick={() => void renderSketchVideo(selected.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-900 border border-rose-300 text-xs font-bold transition disabled:opacity-50"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-rose-600" />
                            {renderingSketch === selected.id ? "Rendering…" : "Render From Current Still"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Phase 6: External Production Tracking, Revisions & Media Versions */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                          <Wrench className="h-3.5 w-3.5 text-amber-600" />
                          External Production &amp; Version History
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Still and video prompt handoffs, external generation confirmations, revisions, and selected versions stay independent.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-slate-500 font-semibold">Tool:</span>
                        <input
                          type="text"
                          list="phase6-external-tools"
                          value={externalToolInput}
                          onChange={(e) => setExternalToolInput(e.target.value)}
                          placeholder="External tool name..."
                          className="w-36 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 font-medium"
                        />
                        <datalist id="phase6-external-tools">
                          <option value="Google Flow" />
                          <option value="Veo" />
                          <option value="Kling" />
                          <option value="Runway" />
                          <option value="Luma" />
                          <option value="FLUX.1" />
                          <option value="Midjourney" />
                        </datalist>
                      </div>
                    </div>

                    {/* Independent Still & Video Tracking Strips */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(["STILL", "VIDEO"] as const).map((kindKey) => {
                        const isStill = kindKey === "STILL";
                        const track = isStill
                          ? selected.externalTracking?.still
                          : selected.externalTracking?.video;
                        const effectiveStage = track?.effectiveStage || "NOT_STARTED";
                        const targetType = isStill ? "SHOT_STILL" : "SHOT_VIDEO";
                        const openRevs = (track?.revisions || []).filter((r: any) => r.status === "OPEN");

                        return (
                          <div key={kindKey} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-800">
                                {isStill ? "📷 Still Image" : "🎬 Video Clip"}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  effectiveStage === "APPROVED"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : effectiveStage === "NEEDS_REVISION"
                                      ? "bg-rose-50 text-rose-700 border-rose-200"
                                      : effectiveStage === "SELECTED"
                                        ? "bg-blue-50 text-blue-700 border-blue-200"
                                        : effectiveStage === "IMPORTED"
                                          ? "bg-purple-50 text-purple-700 border-purple-200"
                                          : effectiveStage === "GENERATING_EXTERNAL"
                                            ? "bg-amber-50 text-amber-800 border-amber-200"
                                            : "bg-white text-slate-600 border-slate-200"
                                }`}
                              >
                                {effectiveStage.replace(/_/g, " ")}
                              </span>
                            </div>

                            <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                              {track?.externalTool && (
                                <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">
                                  {track.externalTool}
                                </span>
                              )}
                              {track?.isPromptStale && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold">
                                  Prompt updated since handoff
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={trackerBusy}
                                onClick={() =>
                                  void trackShotAction({
                                    action: "CONFIRM_EXTERNAL_GENERATION",
                                    targetType,
                                    targetId: selected.id,
                                    externalTool: externalToolInput.trim() || "Google Flow",
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-[10px] font-semibold text-slate-700 transition disabled:opacity-50"
                              >
                                Confirm Generating Externally
                              </button>
                            </div>

                            {openRevs.length > 0 && (
                              <div className="space-y-1 pt-1 border-t border-slate-200">
                                {openRevs.map((rev: any) => (
                                  <div
                                    key={rev.id}
                                    className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900"
                                  >
                                    <span className="truncate">
                                      <strong>R{rev.round}:</strong> {rev.reason}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={trackerBusy}
                                      onClick={() =>
                                        void trackShotAction({
                                          action: "RESOLVE_REVISION",
                                          targetKind: kindKey,
                                          targetId: selected.id,
                                          revisionId: rev.id,
                                          resolvedMediaId: isStill ? selectedImage?.id : selectedVideo?.id,
                                        })
                                      }
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold shrink-0"
                                    >
                                      Resolve
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Request Revision Inline Controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={revisionKindInput}
                        onChange={(e) => setRevisionKindInput(e.target.value as "STILL" | "VIDEO")}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800 font-semibold"
                      >
                        <option value="VIDEO">Video Revision</option>
                        <option value="STILL">Still Revision</option>
                      </select>
                      <input
                        type="text"
                        value={revisionReasonInput}
                        onChange={(e) => setRevisionReasonInput(e.target.value)}
                        placeholder="Request revision reason (e.g. fix hand motion at 0:03)..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={trackerBusy || !revisionReasonInput.trim()}
                        onClick={async () => {
                          const ok = await trackShotAction({
                            action: "REQUEST_REVISION",
                            targetKind: revisionKindInput,
                            targetId: selected.id,
                            reason: revisionReasonInput.trim(),
                            mediaId:
                              revisionKindInput === "STILL"
                                ? selectedImage?.id
                                : selectedVideo?.id,
                          });
                          if (ok) setRevisionReasonInput("");
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        Request Revision
                      </button>
                    </div>

                    {/* Media Versions List (honors selectedStillId / selectedVideoId) */}
                    {selected.mediaVersions.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-100">
                        <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
                          Media Versions ({selected.mediaVersions.length})
                        </span>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {selected.mediaVersions.map((ver) => {
                            const isStill = ver.kind === "STORYBOARD_STILL";
                            const isSelectedVer = isStill
                              ? selected.selectedStillId === ver.id
                              : selected.selectedVideoId === ver.id;
                            return (
                              <div
                                key={ver.id}
                                className={`flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border text-xs ${
                                  isSelectedVer
                                    ? "bg-amber-50/70 border-amber-300"
                                    : "bg-slate-50 border-slate-200"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] font-bold">
                                    v{ver.versionNumber} · {isStill ? "STILL" : "VIDEO"}
                                  </span>
                                  <span className="text-[11px] text-slate-700 truncate max-w-[180px]">
                                    {ver.filename}
                                  </span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 font-mono">
                                    {ver.provenance}
                                  </span>
                                  {ver.providerId && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                                      {ver.providerId.replace(/^external:/, "")}
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                      ver.approvalStatus === "APPROVED"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : ver.approvalStatus === "NEEDS_REVISION"
                                          ? "bg-rose-100 text-rose-800"
                                          : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {ver.approvalStatus}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!isSelectedVer ? (
                                    <button
                                      type="button"
                                      disabled={trackerBusy}
                                      onClick={() =>
                                        void trackShotAction({
                                          action: "SELECT_MEDIA",
                                          targetType: isStill ? "SHOT_STILL" : "SHOT_VIDEO",
                                          targetId: selected.id,
                                          mediaId: ver.id,
                                        })
                                      }
                                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-bold text-slate-800"
                                    >
                                      Select Version
                                    </button>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-lg bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                                      Active Selected
                                    </span>
                                  )}
                                  {ver.approvalStatus !== "APPROVED" && (
                                    <button
                                      type="button"
                                      disabled={trackerBusy}
                                      onClick={() =>
                                        void approveShot(
                                          selected.id,
                                          ver.id,
                                          isStill ? "STORYBOARD_STILL" : "VIDEO_CLIP",
                                        )
                                      }
                                      className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                                    >
                                      Approve
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: AI Studio & Screenplay (5 cols) */}
                <div className="xl:col-span-5 space-y-4">
                  {/* Unified AI Studio Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                    {/* 1. Header Bar: Title + Essential Actions */}
                    <div className="flex items-center justify-between px-4 py-3 bg-slate-50/90 border-b border-slate-200">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-amber-600" />
                        <h3 className="text-xs font-extrabold text-slate-900 tracking-wide uppercase">
                          Prompt Studio
                        </h3>
                        <span className="text-[11px] font-mono font-extrabold px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 shadow-xs">
                          S{selectedScene?.sceneNumber ?? 1} · Shot {selected.shotNumber}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditingShotScript()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300 rounded-lg text-xs font-bold shadow-2xs transition"
                          title="Edit this shot's visual action and speaking Tamil/English dialogue"
                        >
                          <MessageSquare className="h-3 w-3 text-sky-600" />
                          <span>Edit Dialogue</span>
                        </button>
                        {characterAssets.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCharId(null);
                              setIsCharModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold shadow-2xs transition"
                            title="Open Character Library & Consistency Prompts"
                          >
                            <User className="h-3 w-3 text-blue-600" />
                            <span>Characters ({characterAssets.length})</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => copyPrompt(activePromptText, promptTab)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold rounded-lg text-xs shadow-xs transition whitespace-nowrap"
                        >
                          {copied === promptTab ? (
                            <>
                              <CheckCheck className="h-3.5 w-3.5" />
                              <span>Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Prompt</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* 2. Primary 3-Stage Pipeline Switcher (Prominent & Clean) */}
                    <div className="p-4 pb-0 space-y-2.5">
                      <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setPromptTab("flux")}
                          className={`py-2 px-2 text-xs rounded-lg font-bold transition flex items-center justify-center gap-1.5 shadow-2xs ${
                            promptTab === "flux"
                              ? "bg-amber-500 text-slate-950 shadow-xs border border-amber-600 font-extrabold"
                              : "text-slate-700 hover:text-slate-950 hover:bg-slate-200/80 font-semibold"
                          }`}
                        >
                          <span>🖼️ 1. Google Flow Image</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPromptTab("video")}
                          className={`py-2 px-2 text-xs rounded-lg font-bold transition flex items-center justify-center gap-1.5 shadow-2xs ${
                            promptTab === "video"
                              ? "bg-blue-600 text-white shadow-xs border border-blue-700 font-extrabold"
                              : "text-slate-700 hover:text-slate-950 hover:bg-slate-200/80 font-semibold"
                          }`}
                        >
                          <span>🎬 2. Google Flow Video (I2V)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPromptTab("flow")}
                          className={`py-2 px-2 text-xs rounded-lg font-bold transition flex items-center justify-center gap-1.5 shadow-2xs ${
                            promptTab === "flow"
                              ? "bg-purple-600 text-white shadow-xs border border-purple-700 font-extrabold"
                              : "text-slate-700 hover:text-slate-950 hover:bg-slate-200/80 font-semibold"
                          }`}
                        >
                          <span>⚡ 3. Google Flow Direct</span>
                        </button>
                      </div>

                      {/* Secondary Format Selectors (Subtle, single line) */}
                      <div className="flex items-center justify-between text-[11px] px-1 text-slate-500">
                        <span className="font-semibold text-slate-400">Other formats:</span>
                        <div className="flex items-center gap-1">
                          {[
                            { id: "kling", label: "Kling" },
                            { id: "chatgpt", label: "ChatGPT" },
                            { id: "gemini", label: "Gemini" },
                            { id: "script", label: "Script" },
                            { id: "json", label: "JSON" },
                          ].map(tab => (
                            <button
                              key={tab.id}
                              onClick={() => setPromptTab(tab.id as any)}
                              className={`px-2 py-0.5 rounded-md font-medium transition ${
                                promptTab === tab.id
                                  ? "bg-slate-900 text-white font-bold"
                                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* 3. Workflow Guidance Badge (Compact & Meaningful) */}
                    <div className="px-4 pt-3">
                      {promptTab === "flux" && (
                        <div className="flex items-center justify-between gap-2 p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                            <span className="text-[11px] font-medium leading-tight">
                              <strong>Google Flow Image Prompt (Start Frame):</strong> Tagged with character model <code>{bracketedCharTag || "[@Character]"}</code> for Google Flow Image.
                            </span>
                          </div>
                          <a
                            href="https://aitestkitchen.withgoogle.com/tools/video-fx"
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-bold shadow-xs transition"
                          >
                            <span>Open Google Flow ↗</span>
                          </a>
                        </div>
                      )}

                      {promptTab === "video" && (
                        <div className="flex items-center justify-between gap-2 p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                            <span className="text-[11px] font-medium leading-tight">
                              <strong>Google Flow Video Motion (Veo I2V):</strong> Upload your still as <strong>Start Frame</strong> in Google Flow, then paste this prompt to animate!
                            </span>
                          </div>
                          <a
                            href="https://aitestkitchen.withgoogle.com/tools/video-fx"
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold shadow-xs transition"
                          >
                            <span>Open Google Flow ↗</span>
                          </a>
                        </div>
                      )}

                      {promptTab === "flow" && (
                        <div className="flex items-center justify-between gap-2 p-2.5 bg-purple-50/70 border border-purple-200 rounded-xl text-xs text-purple-900">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
                            <span className="text-[11px] font-medium leading-tight">
                              <strong>Google Flow Direct Video (Text-to-Video):</strong> Full master prompt with tagged character <code>{bracketedCharTag || "[@Character]"}</code> and cinematic specs.
                            </span>
                          </div>
                          <a
                            href="https://aitestkitchen.withgoogle.com/tools/video-fx"
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[11px] font-bold shadow-xs transition"
                          >
                            <span>Open Google Flow ↗</span>
                          </a>
                        </div>
                      )}
                    </div>

                    {/* 4. Prompt Text Box Canvas (Immediate & Centered) */}
                    <div className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                          <span>
                            {promptTab === "flux"
                              ? "Google Flow Image Prompt (Start Frame)"
                              : promptTab === "video"
                              ? "Google Flow Video Motion Prompt (Image-to-Video)"
                              : promptTab === "flow"
                              ? "Google Flow Direct Prompt (Text-to-Video)"
                              : `${promptTab.toUpperCase()} Output`}
                          </span>
                        </span>

                        {/* Character Mention Pills */}
                        {characterAssets.length > 0 && (
                          <div className="flex items-center gap-1 text-[10px]">
                            <span className="text-slate-400 font-medium">Mentions:</span>
                            {characterAssets.map(ca => {
                              const bTag = `[@${ca.name.replace(/[^a-zA-Z0-9]/g, "")}]`;
                              const isMentioned = activePromptText.includes(bTag) || activePromptText.includes(ca.name);
                              return (
                                <button
                                  key={ca.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCharacterId(ca.id);
                                    setIsCharModalOpen(true);
                                  }}
                                  className={`px-1.5 py-0.5 rounded font-mono font-bold transition ${
                                    isMentioned
                                      ? "bg-blue-100 text-blue-800 border border-blue-200"
                                      : "bg-slate-100 text-slate-500 border border-slate-200"
                                  }`}
                                  title={`View ${ca.name}`}
                                >
                                  {bTag}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50 shadow-inner">
                        <div className="px-3 py-1.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            {promptTab === "flux" ? "Start Frame Prompt" : promptTab === "flow" ? "Image-to-Video Motion Prompt" : "Prompt Output"}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setDoctorTargetTab(promptTab === "flux" ? "flux" : promptTab === "flow" ? "flow" : "video");
                                setDoctorResult(null);
                                setIsPromptDoctorOpen(true);
                              }}
                              className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-md text-[10px] font-bold shadow-xs flex items-center gap-1 transition"
                              title="Diagnose & Repair Hallucinations / Station Jumps"
                            >
                              <Wrench className="h-3 w-3" />
                              <span>Fix Issue (Doctor)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => copyPrompt(activePromptText, promptTab)}
                              className="px-2 py-1 bg-white hover:bg-slate-50 border border-slate-200 rounded-md text-[10px] font-bold text-slate-700 transition shadow-xs flex items-center gap-1"
                            >
                              {copied === promptTab ? <CheckCheck className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              <span>{copied === promptTab ? "Copied" : "Copy"}</span>
                            </button>
                          </div>
                        </div>
                        <pre className="whitespace-pre-wrap font-mono text-xs text-slate-800 p-3.5 h-44 overflow-y-auto leading-relaxed focus:outline-none">
                          {activePromptText}
                        </pre>
                      </div>
                    </div>

                    {/* 5. Physics Health & Optimizer Footer Strip */}
                    <div className="px-4 py-2.5 bg-slate-50/60 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-emerald-800 text-[11px] font-bold">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Physics Verified</span>
                        {detectedEntities?.hasVehicleOrMount && (
                          <span className="text-[10px] font-mono bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded border border-amber-200">
                            Front-Harness
                          </span>
                        )}
                        {detectedEntities?.hasLocomotion && (
                          <span className="text-[10px] font-mono bg-blue-100 text-blue-900 px-1.5 py-0.2 rounded border border-blue-200">
                            Skeletal Aligned
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDoctorTargetTab(promptTab === "flux" ? "flux" : promptTab === "flow" ? "flow" : "video");
                            setDoctorResult(null);
                            setIsPromptDoctorOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-md transition shadow-2xs"
                          title="Diagnose & Repair Hallucinations / Station Jumps"
                        >
                          <Wrench className="h-2.5 w-2.5 text-amber-700" />
                          <span>🩺 Prompt Doctor</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCreditSaverMode(!creditSaverMode)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition shadow-2xs ${
                            creditSaverMode
                              ? "bg-emerald-600 text-white border-emerald-700"
                              : "bg-purple-600 text-white border-purple-700"
                          }`}
                          title="Toggle Kling credit profile"
                        >
                          {creditSaverMode ? "🟢 10 Cr (Saver)" : "🟣 25+ Cr (Pro)"}
                        </button>

                        <button
                          type="button"
                          onClick={handleAutoEnhance}
                          disabled={isAutoEnhancing}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-white text-emerald-800 hover:bg-emerald-50 border border-emerald-300 rounded-md transition shadow-2xs disabled:opacity-50"
                          title="Auto-enhance physics"
                        >
                          {isAutoEnhancing ? (
                            <RefreshCw className="h-2.5 w-2.5 animate-spin text-emerald-600" />
                          ) : enhanceSuccess ? (
                            <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" />
                          ) : (
                            <Zap className="h-2.5 w-2.5 text-emerald-600" />
                          )}
                          <span>{isAutoEnhancing ? "Auditing…" : enhanceSuccess ? "Fortified!" : "⚡ Auto-Enhance"}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 6. Screenplay & Audio Card (Clean, Compact & Structured) */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                          Screenplay &amp; Audio
                        </span>
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-900 border border-amber-300">
                          S{selectedScene?.sceneNumber ?? 1} · Shot {selected.shotNumber}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/projects/${projectId}/story`}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 transition font-medium"
                        >
                          <span>Full Script</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => startEditingShotScript()}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold transition shadow-2xs"
                        >
                          <Edit2 className="h-2.5 w-2.5 text-amber-600" />
                          <span>Edit</span>
                        </button>
                      </div>
                    </div>

                    {/* Visual Action */}
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Visual Action</span>
                      <p className="text-slate-800 text-xs leading-relaxed mt-0.5 font-medium">{selected.actionDescription}</p>
                    </div>

                    {/* Dialogue or Voiceover */}
                    {selected.dialogue ? (
                      <div className="rounded-xl bg-sky-50/50 border border-sky-200 p-3 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-sky-800 uppercase tracking-wider flex items-center gap-1">
                            <MessageSquare className="h-3 w-3 text-sky-600" /> Character Dialogue
                          </span>
                          <button
                            type="button"
                            onClick={() => playSpeechBrowser(selected.dialogue ?? "")}
                            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-white hover:bg-sky-50 text-sky-700 border border-sky-300 font-bold transition shadow-2xs"
                          >
                            <Volume2 className="h-2.5 w-2.5" /> Speak
                          </button>
                        </div>
                        <p className="text-slate-900 text-xs font-mono leading-relaxed bg-white p-2 rounded-lg border border-sky-200 shadow-2xs">
                          {selected.dialogue}
                        </p>
                      </div>
                    ) : selected.voiceover ? (
                      <div className="rounded-xl bg-amber-50/50 border border-amber-200 p-3 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1">
                            <Mic className="h-3 w-3 text-amber-600" /> Voice-Over (Narrator)
                          </span>
                          <button
                            type="button"
                            onClick={() => playSpeechBrowser(selected.voiceover ?? "")}
                            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold transition shadow-2xs"
                          >
                            <Volume2 className="h-2.5 w-2.5" /> Speak Aloud
                          </button>
                        </div>
                        <p className="text-slate-800 text-xs italic font-serif leading-relaxed border-l-2 border-amber-400 pl-2">
                          “{selected.voiceover}”
                        </p>
                      </div>
                    ) : null}

                    {/* Atmosphere */}
                    {selected.audioPrompt && (
                      <div className="text-[11px] text-slate-500 flex items-start gap-1.5 pt-0.5">
                        <span className="font-bold text-emerald-700 uppercase text-[10px] tracking-wider shrink-0 mt-0.5">Atmosphere:</span>
                        <span className="italic">{selected.audioPrompt}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Edit Shot Script Modal */}
      {isEditingShotScript && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
              <div className="flex items-center gap-2">
                <Edit2 className="h-4 w-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Edit Script Beat · Shot {selected.shotNumber} (Scene {selectedScene?.sceneNumber ?? 1})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingShotScript(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Visual Action (English)</label>
                <textarea
                  rows={3}
                  value={editShotAction}
                  onChange={e => setEditShotAction(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 focus:border-amber-500 focus:outline-none leading-relaxed font-sans shadow-xs"
                  placeholder="Describe visual action..."
                />
              </div>

              <div>
                <label className="block font-bold text-sky-800 mb-1">
                  Spoken Character Dialogue ({projectData?.storyLanguage || "Tamil"})
                </label>
                <textarea
                  rows={2}
                  value={editShotDialogue}
                  onChange={e => setEditShotDialogue(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-sky-50/50 border border-sky-300 text-slate-900 focus:border-sky-500 focus:outline-none leading-relaxed font-mono shadow-xs"
                  placeholder='e.g. [@Amma] speaks: "கார்த்தி! ஏன் இப்படி அலறிட்டே ஓடி வர்ற?!"'
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  When dialogue is specified, narrator voiceover is automatically suppressed.
                </p>
              </div>

              <div>
                <label className="block font-bold text-amber-800 mb-1">
                  Voice-Over (Narrator) ({projectData?.storyLanguage || "Tamil"})
                </label>
                <textarea
                  rows={2}
                  value={editShotVoiceover}
                  onChange={e => setEditShotVoiceover(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-amber-50/50 border border-amber-300 text-slate-900 focus:border-amber-500 focus:outline-none leading-relaxed font-serif italic shadow-xs"
                  placeholder='Narrator voiceover beat (used only when no character is speaking dialogue)'
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Camera Movement</label>
                  <input
                    type="text"
                    value={editShotCameraMotion}
                    onChange={e => setEditShotCameraMotion(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 focus:border-amber-500 focus:outline-none font-mono shadow-xs"
                    placeholder="e.g. Dynamic low-angle tracking shot..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sound Atmosphere &amp; Foley</label>
                  <input
                    type="text"
                    value={editShotAudioPrompt}
                    onChange={e => setEditShotAudioPrompt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 focus:border-amber-500 focus:outline-none font-mono shadow-xs"
                    placeholder="e.g. Rustling leaves, panting..."
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-3 border-t border-slate-200 bg-slate-50/80">
              <Button variant="ghost" size="sm" onClick={() => setIsEditingShotScript(false)} className="text-slate-600 hover:text-slate-900">
                Cancel
              </Button>
              <Button
                size="sm"
                loading={savingShotScript}
                onClick={saveShotScript}
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-xs"
              >
                <Save className="h-3.5 w-3.5 mr-1" /> Save Shot Script
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Prompt Doctor & Hallucination Repair Modal */}
      {isPromptDoctorOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-2xl max-h-[92vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-100 border border-amber-200 text-amber-700">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Prompt Doctor · Diagnose &amp; Repair Hallucination
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Shot {selected.shotNumber} (Scene {selectedScene?.sceneNumber ?? 1}) · Instantly diagnose visual anomalies and lock physical constraints
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsPromptDoctorOpen(false);
                  setDoctorResult(null);
                }}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {/* Quick Issue Chips */}
              <div>
                <label className="block font-bold text-slate-700 mb-2">
                  Select Observed Issue (or type below):
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      label: "🌿 Workstation Jump: Dropped herbs/curry leaves into hot pan",
                      issue: "Chef was cutting meat on cutting board, but teleported to stove or dropped curry leaves / herbs into a frying pan",
                    },
                    {
                      label: "🥩 Object Morphing: Ingredients warped or dissolved",
                      issue: "Food, meat, or vegetables morphed, warped, or dissolved shape unnaturally during motion",
                    },
                    {
                      label: "✋ Anatomy Defect: Extra hand, phantom arm, floating knife",
                      issue: "Extra hand, phantom arm, detached knife blade, or distorted fingers appeared",
                    },
                    {
                      label: "🎥 Camera Drift: Shaky, jittery, or erratic motion",
                      issue: "Camera moved too fast, jittery, shaky cam, or sudden unexpected zoom",
                    },
                    {
                      label: "👤 Identity Drift: Face or clothing changed mid-video",
                      issue: "Character face, skin, or clothes morphed and lost consistency from the start frame",
                    },
                  ].map((chip, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setDoctorIssue(chip.issue);
                        runPromptDoctor(chip.issue);
                      }}
                      className="text-left p-2.5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/60 bg-white transition shadow-2xs group"
                    >
                      <span className="font-semibold text-slate-800 text-[11px] group-hover:text-amber-950 block">
                        {chip.label}
                      </span>
                      <span className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">
                        {chip.issue}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Issue Description */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Describe the Issue in Detail:
                </label>
                <textarea
                  rows={2}
                  value={doctorIssue}
                  onChange={e => setDoctorIssue(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 focus:border-amber-500 focus:outline-none leading-relaxed font-sans shadow-xs text-xs"
                  placeholder="e.g. In second 2 the chef left the cutting board and threw curry leaves into hot oil in a frying pan..."
                />
              </div>

              {/* Target Prompt Selection */}
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">
                  Target Prompt to Fortify:
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: "flux", label: "🖼️ Stage 1: Google Flow Image Prompt" },
                    { id: "video", label: "🎬 Stage 2: Google Flow Video (I2V Motion)" },
                    { id: "flow", label: "⚡ Stage 3: Google Flow Direct Video (Veo)" },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDoctorTargetTab(tab.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                        doctorTargetTab === tab.id
                          ? "bg-amber-500 text-slate-950 border-amber-600 shadow-2xs font-bold"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Button */}
              <div className="pt-1">
                <Button
                  size="sm"
                  loading={doctorDiagnosing}
                  onClick={() => runPromptDoctor()}
                  className="w-full py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold shadow-sm text-xs rounded-xl"
                >
                  <Zap className="h-3.5 w-3.5 mr-1" /> Diagnose &amp; Fortify Prompt with AI
                </Button>
              </div>

              {/* Result Box */}
              {doctorResult && (
                <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/70 space-y-3 animate-in fade-in duration-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Diagnosis &amp; Repair Complete!
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      Saved in Database
                    </span>
                  </div>

                  <div className="text-xs space-y-1.5 text-slate-800">
                    <div>
                      <span className="font-bold text-emerald-950 uppercase text-[10px] tracking-wider block">
                        Root Cause:
                      </span>
                      <p className="font-medium text-slate-900">{doctorResult.diagnosis}</p>
                    </div>

                    <div>
                      <span className="font-bold text-emerald-950 uppercase text-[10px] tracking-wider block">
                        Prescribed Physical Invariant:
                      </span>
                      <p className="font-medium text-slate-900">{doctorResult.correction}</p>
                    </div>

                    {doctorResult.addedNegative && (
                      <div>
                        <span className="font-bold text-rose-900 uppercase text-[10px] tracking-wider block">
                          Targeted Negative Filters Added:
                        </span>
                        <p className="font-mono text-[11px] text-rose-800 bg-white/80 p-1.5 rounded-lg border border-rose-200">
                          {doctorResult.addedNegative}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Fortified Prompt Preview */}
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700">Updated Fortified Prompt:</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(doctorResult.fixedPrompt);
                          setDoctorCopied(true);
                          setTimeout(() => setDoctorCopied(false), 2000);
                        }}
                        className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-bold text-slate-700 transition flex items-center gap-1 shadow-2xs"
                      >
                        {doctorCopied ? <CheckCheck className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        <span>{doctorCopied ? "Copied" : "Copy Prompt"}</span>
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-800 bg-white border border-slate-200 rounded-xl p-3 max-h-36 overflow-y-auto leading-relaxed shadow-inner">
                      {doctorResult.fixedPrompt}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-3 border-t border-slate-200 bg-slate-50/80">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsPromptDoctorOpen(false);
                  setDoctorResult(null);
                }}
                className="text-slate-600 hover:text-slate-900"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Google Flow Character Setup & Consistency Modal */}
      {isCharModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-3xl max-h-[90vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-100 border border-blue-200 text-blue-700">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    Character Consistency Library
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-200 font-semibold font-mono">
                      {characterAssets.length} {characterAssets.length === 1 ? "Character" : "Characters"}
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Google Flow &ldquo;Characters&rdquo; Setup Prompts &amp; Voice Profiles
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsCharModalOpen(false);
                  setEditingCharId(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Explainer Banner */}
            <div className="px-6 py-3 bg-blue-50/60 border-b border-blue-100 text-xs text-blue-900 leading-relaxed flex items-start gap-2.5">
              <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>How to use in Google Flow:</strong> In Google Flow&apos;s left sidebar under <strong>&ldquo;Characters&rdquo;</strong>, create each character once using their prompt &amp; voice directive below. Once created, your scene prompts reference them as <span className="font-mono bg-blue-100 px-1 py-0.5 rounded text-blue-800 font-bold">[@CharacterName]</span> to lock their facial appearance, wardrobe, and voice throughout the entire film!
              </div>
            </div>

            {/* Character Cards List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {characterAssets.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  No character assets found. Extract or create characters in the Production Bible.
                </div>
              ) : (
                characterAssets.map(ca => {
                  let attr: any = {};
                  try { attr = JSON.parse(ca.attributes || "{}"); } catch {}
                  const cTag = `[@${ca.name.replace(/[^a-zA-Z0-9]/g, "")}]`;
                  const isEditing = editingCharId === ca.id;
                  
                  // Inferred values if empty
                  const flowPrompt = attr.googleFlowCharacterPrompt || ca.description || "";
                  const voice = attr.voiceProfile || "";
                  const wardrobe = attr.wardrobe || "";

                  return (
                    <div
                      key={ca.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 space-y-4 hover:border-slate-300 transition shadow-2xs"
                    >
                      {/* Character Title Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">
                            {cTag}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900">{ca.name}</h3>
                          {attr.age && (
                            <span className="text-xs text-slate-500 font-medium">({attr.age} years old)</span>
                          )}
                          {attr.role && (
                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 font-semibold">
                              {attr.role}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {!isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => copyPrompt(flowPrompt, `charPrompt-${ca.id}`)}
                                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold transition shadow-2xs"
                                title="Copy 8K description prompt for Google Flow Characters menu"
                              >
                                {copied === `charPrompt-${ca.id}` ? (
                                  <>
                                    <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                                    <span>Copied!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    <span>Copy Character Prompt</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => copyPrompt(voice, `charVoice-${ca.id}`)}
                                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 font-bold transition shadow-2xs"
                                title="Copy voice settings directive for Google Flow"
                              >
                                {copied === `charVoice-${ca.id}` ? (
                                  <>
                                    <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                                    <span>Copied!</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="h-3.5 w-3.5" />
                                    <span>Copy Voice Directive</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => startEditingCharacter(ca)}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold transition shadow-2xs"
                                title="Edit this character prompt and voice profile"
                              >
                                <Edit2 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                            </>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingChar}
                                onClick={() => saveEditedCharacter(ca.id)}
                                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition shadow-xs"
                              >
                                <Save className="h-3.5 w-3.5" />
                                <span>{savingChar ? "Saving…" : "Save Changes"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCharId(null)}
                                className="text-xs px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Card Content: View vs Edit */}
                      {!isEditing ? (
                        <div className="space-y-3">
                          {/* Visual Portrait Strip */}
                          {(() => {
                            const canonicalMedia = ca.mediaAssets?.find((m: any) => m.isCanonical) || ca.mediaAssets?.[0];
                            const isGeneratingPortrait = genPortraitCharId === ca.id;

                            return (
                              <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-amber-50/60 border border-amber-200">
                                {canonicalMedia ? (
                                  <img
                                    src={`/api/media/file?path=${encodeURIComponent(canonicalMedia.storagePath)}&v=${canonicalMedia.id}`}
                                    alt={ca.name}
                                    className="w-16 h-16 rounded-xl object-cover border border-amber-300 shadow-sm"
                                  />
                                ) : (
                                  <div className="w-16 h-16 rounded-xl border border-dashed border-amber-300 bg-white flex flex-col items-center justify-center text-amber-500">
                                    <User className="h-6 w-6" />
                                  </div>
                                )}
                                <div className="flex-1 min-w-[200px]">
                                  <p className="text-xs font-bold text-slate-800">
                                    {canonicalMedia ? "Locked Character Portrait Reference" : "No Character Portrait Yet"}
                                  </p>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    {canonicalMedia ? "Consistent master face, wardrobe & lighting" : "Generate 1080p face & wardrobe reference with FLUX.1"}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => generateModalCharacterPortrait(ca.id)}
                                  disabled={isGeneratingPortrait}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 transition shadow-2xs disabled:opacity-50"
                                >
                                  {isGeneratingPortrait ? (
                                    <>
                                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                      <span>Generating…</span>
                                    </>
                                  ) : canonicalMedia ? (
                                    <>
                                      <RefreshCw className="h-3.5 w-3.5" />
                                      <span>Regenerate (FLUX.1)</span>
                                    </>
                                  ) : (
                                    <>
                                      <Sparkles className="h-3.5 w-3.5" />
                                      <span>Generate Portrait (Free FLUX.1)</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })()}

                          <div>
                            <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">
                              Character Creation Prompt (for Google Flow &ldquo;Characters&rdquo; Menu)
                            </span>
                            <pre className="text-xs text-slate-900 bg-white p-3.5 rounded-xl border border-blue-200 font-mono whitespace-pre-wrap leading-relaxed mt-1 shadow-2xs">
                              {flowPrompt}
                            </pre>
                          </div>

                          <div>
                            <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">
                              Voice Directive (for Google Flow Character Voice Selection)
                            </span>
                            <p className="text-xs text-purple-900 bg-white p-3 rounded-xl border border-purple-200 font-mono leading-relaxed mt-1 shadow-2xs">
                              {voice}
                            </p>
                          </div>

                          {wardrobe && (
                            <div className="text-xs text-slate-600 flex items-center gap-2">
                              <span className="text-[10px] uppercase font-bold text-slate-400">Wardrobe:</span>
                              <span className="font-medium text-slate-800">{wardrobe}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3 pt-2">
                          <div>
                            <label className="block text-xs font-bold text-blue-700 mb-1">
                              Character Creation Prompt (8K photorealistic portrait prompt for Google Flow):
                            </label>
                            <textarea
                              rows={4}
                              value={charEditPrompt}
                              onChange={e => setCharEditPrompt(e.target.value)}
                              className="w-full text-xs font-mono bg-blue-50/40 text-slate-900 border border-blue-300 rounded-xl p-3 focus:border-blue-500 focus:outline-none leading-relaxed"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-purple-700 mb-1">
                              Voice Profile Directive (Accent, tone, pitch, intonation):
                            </label>
                            <textarea
                              rows={2}
                              value={charEditVoice}
                              onChange={e => setCharEditVoice(e.target.value)}
                              className="w-full text-xs font-mono bg-purple-50/40 text-slate-900 border border-purple-300 rounded-xl p-3 focus:border-purple-500 focus:outline-none leading-relaxed"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Wardrobe &amp; Physical Features:
                            </label>
                            <input
                              type="text"
                              value={charEditWardrobe}
                              onChange={e => setCharEditWardrobe(e.target.value)}
                              className="w-full text-xs bg-slate-50 text-slate-900 border border-slate-300 rounded-xl px-3 py-2 focus:border-amber-500 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Changes saved here update the database and all scene prompts automatically.
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsCharModalOpen(false);
                  setEditingCharId(null);
                }}
                className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition shadow-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Paid Video Generation Confirmation Modal */}
      {paidConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Confirm Paid Video Generation</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review provider, model, and credit consumption before submitting jobs.
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                {paidConfirmModal.costEstimate.consumesPaidCredits ? "Paid Credits" : "Free Tier"}
              </span>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1.5">
              <p><strong>Provider:</strong> {paidConfirmModal.costEstimate.providerLabel}</p>
              <p><strong>Model:</strong> <code className="font-mono text-slate-900">{paidConfirmModal.costEstimate.modelId}</code></p>
              <p><strong>Requested Clips:</strong> {paidConfirmModal.costEstimate.count}</p>
              <p><strong>Estimated Cost:</strong> {paidConfirmModal.costEstimate.estimatedCostNote}</p>
              {paidConfirmModal.costEstimate.limitationNote && (
                <p className="text-[11px] text-slate-500 pt-1">{paidConfirmModal.costEstimate.limitationNote}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPaidConfirmModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const shotArg = paidConfirmModal.singleShotId;
                  setPaidConfirmModal(null);
                  void generateVideos(shotArg, true);
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-xs"
              >
                Confirm &amp; Generate ({paidConfirmModal.costEstimate.count})
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
