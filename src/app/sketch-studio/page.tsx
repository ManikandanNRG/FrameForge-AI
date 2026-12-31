"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
  Eye,
  Minus,
  Plus,
  Scissors,
  Film,
  Layers,
  BookOpen,
  AlertTriangle,
  CheckCircle2,
  X,
} from "lucide-react";

interface FlipbookJobState {
  id: string;
  status: string;
  progressPercent: number;
  progress: {
    percent: number;
    stage: string;
    stageLabel: string;
    detail: string;
    currentStep: number;
    totalSteps: number;
    shotIndex?: number;
    totalShots?: number;
  } | null;
  title: string;
  flipStyle: string;
  artStyle: string;
  flipFps: number;
  isolationBackend: string;
  result: {
    projectId: string;
    shotId: string;
    media: SketchMedia;
    durationSeconds: number;
    sourceVideoPath: string | null;
  } | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

const FLIPBOOK_STORAGE_KEY = "sketch_studio_flipbook_job_id";

interface SketchMedia {
  id: string;
  kind: string;
  filename: string;
  storagePath: string;
  width?: number | null;
  height?: number | null;
  durationSeconds?: number | null;
  modelId?: string | null;
}

interface SketchProject {
  id: string;
  title: string;
  sourceIdea?: string | null;
  aspectRatio?: string | null;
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

interface ThumbnailPromptItem {
  id: "eyes_wip" | "diagonal_split" | "color_spotlight" | "hero_color_bloom";
  label: string;
  hookAngle: string;
  prompt: string;
}

interface PromptPack {
  imagePrompt: string;
  thumbnailPrompts?: ThumbnailPromptItem[];
  youtubeTitle: string;
  youtubeDescription: string;
  tags: string;
}

type PointerVariant =
  | "plotter"
  | "feather_pen"
  | "peacock_feather"
  | "hand_light"
  | "hand_tan"
  | "hand_dark"
  | "clean";
type AspectRatioOption = "9:16" | "16:9" | "1:1";
type SurfaceOption = "paper" | "whiteboard" | "chalkboard";
type DrawModeOption = "lines_color" | "lines_only" | "pencil_color";
type DrawSequenceOption = "full_bw_then_color" | "vignette_by_vignette";
type ColorOrderOption = "subject_first" | "background_first" | "sweep";
type PenHoldOption = "light" | "medium" | "strong";
type FitModeOption = "contain" | "cover";
type AudioStyleOption = "plotter" | "marker" | "chalk" | "mute" | "custom_audio";
type OpeningHookOption = "none" | "reverse_erase" | "robotic_angles" | "confetti_crunch" | "compare_wipe";

const TEMPLATES: Array<{
  id: string;
  title: string;
  subtitle: string;
  aspect: AspectRatioOption;
  surface: SurfaceOption;
  pointer: PointerVariant;
  drawMode: DrawModeOption;
  colorOrder: ColorOrderOption;
  penHold: PenHoldOption;
  durationSeconds: number;
  audioStyle: AudioStyleOption;
}> = [
  {
    id: "cinema_shorts",
    title: "Cinema Shorts (Plotter)",
    subtitle: "9:16 · 50s · Ivory · Plotter",
    aspect: "9:16",
    surface: "paper",
    pointer: "plotter",
    drawMode: "lines_color",
    colorOrder: "subject_first",
    penHold: "medium",
    durationSeconds: 50,
    audioStyle: "plotter",
  },
  {
    id: "artist_hand",
    title: "Artist Hand Drawing",
    subtitle: "9:16 · 55s · Hand + Pen · Strong",
    aspect: "9:16",
    surface: "paper",
    pointer: "hand_tan",
    drawMode: "lines_color",
    colorOrder: "subject_first",
    penHold: "strong",
    durationSeconds: 55,
    audioStyle: "marker",
  },
  {
    id: "chalkboard",
    title: "Chalkboard Lesson",
    subtitle: "16:9 · 30s · Dark Slate · Chalk",
    aspect: "16:9",
    surface: "chalkboard",
    pointer: "hand_light",
    drawMode: "lines_color",
    colorOrder: "subject_first",
    penHold: "strong",
    durationSeconds: 30,
    audioStyle: "chalk",
  },
  {
    id: "logo_sting",
    title: "Lines Only / Logo Sting",
    subtitle: "1:1 · 15s · Ink Lines Only",
    aspect: "1:1",
    surface: "whiteboard",
    pointer: "clean",
    drawMode: "lines_only",
    colorOrder: "sweep",
    penHold: "light",
    durationSeconds: 15,
    audioStyle: "marker",
  },
];

const POINTER_OPTIONS: Array<{ id: PointerVariant; label: string; badge: string }> = [
  { id: "plotter", label: "Pen Plotter", badge: "🟠" },
  { id: "feather_pen", label: "Feather Pen", badge: "🪶" },
  { id: "peacock_feather", label: "Peacock Feather", badge: "🦚" },
  { id: "hand_light", label: "Light Hand", badge: "🤚🏻" },
  { id: "hand_tan", label: "Studio Hand", badge: "🤚🏽" },
  { id: "hand_dark", label: "Dark Hand", badge: "🤚🏿" },
  { id: "clean", label: "No Hand", badge: "🚫" },
];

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
  const [panelLayout, setPanelLayout] = useState<"single_scene" | "portrait" | "3panel">("single_scene");
  const [artStyle, setArtStyle] = useState<"color_pencil" | "graphite" | "anime_ink" | "photo_to_sketch">("color_pencil");
  const [promptPack, setPromptPack] = useState<PromptPack | null>(null);
  const [activeThumbPromptTab, setActiveThumbPromptTab] = useState<"eyes_wip" | "diagonal_split" | "color_spotlight" | "hero_color_bloom">("eyes_wip");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // SpeedPaint & WhiteboardAnimation Controls
  const [activeStudioTab, setActiveStudioTab] = useState<"drawing" | "flipbook" | "doodle">("drawing");
  const [activeTemplate, setActiveTemplate] = useState<string>("cinema_shorts");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceImagePathInput, setSourceImagePathInput] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [traceSheetPath, setTraceSheetPath] = useState<string | null>(null);
  const [thumbStyle, setThumbStyle] = useState<"eyes_wip" | "diagonal_split" | "color_spotlight" | "hero_color_bloom">("eyes_wip");
  const [generatedThumb, setGeneratedThumb] = useState<{ path: string; filename: string } | null>(null);
  const [thumbLoading, setThumbLoading] = useState(false);
  const [pointer, setPointer] = useState<PointerVariant>("plotter");
  const [aspect, setAspect] = useState<AspectRatioOption>("9:16");
  const [fitMode, setFitMode] = useState<FitModeOption>("contain");
  const [surface, setSurface] = useState<SurfaceOption>("paper");
  const [drawMode, setDrawMode] = useState<DrawModeOption>("pencil_color");
  const [pencilFocusPoints, setPencilFocusPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [pencilProgress, setPencilProgress] = useState<{
    percent: number;
    stage: string;
    label: string;
    detail?: string;
  } | null>(null);
  const pencilProgTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [drawSequence, setDrawSequence] = useState<DrawSequenceOption>("full_bw_then_color");
  const [colorOrder, setColorOrder] = useState<ColorOrderOption>("subject_first");
  const [penHold, setPenHold] = useState<PenHoldOption>("medium");
  const [linesRatio, setLinesRatio] = useState<number>(0.6);
  const [durationSeconds, setDurationSeconds] = useState<number>(50);
  const [audioStyle, setAudioStyle] = useState<AudioStyleOption>("plotter");
  const [customAudioFile, setCustomAudioFile] = useState<File | null>(null);
  const [customAudioPathInput, setCustomAudioPathInput] = useState<string | null>(null);
  const [customAudioLabel, setCustomAudioLabel] = useState<string | null>(null);
  const [openingHook, setOpeningHook] = useState<OpeningHookOption>("none");

  // Song Video -> Keyframe Extractor & 4-Frame Doodle Collage Builder
  const [showVideoBuilder, setShowVideoBuilder] = useState(true);
  const [extractingVideo, setExtractingVideo] = useState(false);
  const [extractedVideo, setExtractedVideo] = useState<{
    sourceVideoPath?: string;
    durationSeconds: number;
    width: number;
    height: number;
    audioPath: string | null;
    frames: Array<{ index: number; timestampSec: number; path: string; filename: string }>;
  } | null>(null);

  // Feature 1: Flipbook & Desk-Card Stop-Motion Studio state
  const [showFlipbookStudio, setShowFlipbookStudio] = useState(true);
  const [flipSourceType, setFlipSourceType] = useState<"video" | "grid">("video");
  const [flipVideoFile, setFlipVideoFile] = useState<File | null>(null);
  const [flipGridFile, setFlipGridFile] = useState<File | null>(null);
  const [flipGridCols, setFlipGridCols] = useState<number>(3);
  const [flipGridRows, setFlipGridRows] = useState<number>(2);
  const [flipStartSec, setFlipStartSec] = useState<number>(0);
  const [flipEndSec, setFlipEndSec] = useState<number>(8);
  const [flipFps, setFlipFps] = useState<number>(5);
  const [flipStyle, setFlipStyle] = useState<"desk_cards" | "thumb_flip" | "cutout_puppets" | "solo_stickman">("desk_cards");
  const [flipStudioBg, setFlipStudioBg] = useState<"warm_spotlight" | "indigo_studio">("warm_spotlight");
  const [flipArtStyle, setFlipArtStyle] = useState<
    | "flat_comic"
    | "pencil_ink"
    | "color_pencil"
    | "oil_paint"
    | "oil_paint_warm"
    | "oil_paint_gfpgan"
    | "paper_sketch_blank"
    | "stickman"
  >("flat_comic");
  const [stickmanType, setStickmanType] = useState<
    "classic_hollow" | "cap_mascot" | "hiphop_thin" | "sketch_mannequin" | "solid_line"
  >("classic_hollow");
  const [stickmanShowFace, setStickmanShowFace] = useState<boolean>(true);
  const [flipAudioSyncMode, setFlipAudioSyncMode] = useState<"sync_to_dance" | "from_start" | "loop_full">("from_start");
  const [flipAudioOffsetSec, setFlipAudioOffsetSec] = useState<number>(0);
  const [flipProbing, setFlipProbing] = useState<boolean>(false);
  const [flipExtractingTrimAudio, setFlipExtractingTrimAudio] = useState<boolean>(false);
  const [flipProbedVideo, setFlipProbedVideo] = useState<{
    sourceVideoPath: string;
    filename: string;
    durationSeconds: number;
    width: number;
    height: number;
    hasAudio: boolean;
    audioPath: string | null;
    audioFilename: string | null;
    audioDurationSeconds: number | null;
  } | null>(null);
  const [rightPreviewTab, setRightPreviewTab] = useState<"output" | "source">("output");
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const [flipAiLoading, setFlipAiLoading] = useState<boolean>(false);
  const [flipAiPack, setFlipAiPack] = useState<{
    source: "ai" | "local_fallback";
    providerId: string;
    modelId: string;
    notice: string | null;
    pack: {
      titles: string[];
      description: string;
      hashtags: string;
      openingHookCaption: string;
      thumbnailPrompts: string[];
    };
  } | null>(null);
  const [flipThumbStyle, setFlipThumbStyle] = useState<
    "eyes_wip" | "diagonal_split" | "color_spotlight" | "hero_color_bloom"
  >("diagonal_split");
  const [flipThumbLoading, setFlipThumbLoading] = useState<boolean>(false);
  const [flipIsolateSubject, setFlipIsolateSubject] = useState<boolean>(true);
  const [flipFaceStyle, setFlipFaceStyle] = useState<"drawn" | "ghibli_painted" | "minimal_clean">("drawn");
  const [flipCostumePalette, setFlipCostumePalette] = useState<
    "original" | "emerald_gold" | "crimson_rose" | "royal_violet" | "warm_saffron" | "peacock_teal"
  >("original");
  const [flipIncludeIntro, setFlipIncludeIntro] = useState<boolean>(true);
  const [flipCoverPhotoHook, setFlipCoverPhotoHook] = useState<boolean>(true);
  const [flipPadShape, setFlipPadShape] = useState<"wide_horizontal" | "tall_portrait">("wide_horizontal");
  const [flipPageLyrics, setFlipPageLyrics] = useState<string>("");
  const [flipCropBottomPercent, setFlipCropBottomPercent] = useState<number>(10);
  const [flipPoseVideoFile, setFlipPoseVideoFile] = useState<File | null>(null);
  const [evaluatingPoseGrid, setEvaluatingPoseGrid] = useState<boolean>(false);
  const [poseGridAnalysis, setPoseGridAnalysis] = useState<{
    sourceVideoPath: string;
    referenceSheetPath: string;
    audioPath: string | null;
    cols: number;
    rows: number;
    usedAiVision: boolean;
    subjectSummary: string;
    outfitDetails: string;
    poses: Array<{ index: number; timestampSec: number; motionDescription: string }>;
    chatGptPrompt: string;
  } | null>(null);
  const [flipPosePromptSubject, setFlipPosePromptSubject] = useState<string>(
    ""
  );
  const [flipAudioMode, setFlipAudioMode] = useState<
    "song_and_flip" | "song_only" | "paper_asmr" | "custom_audio" | "mute"
  >("song_and_flip");
  const [flipIsolationBackend, setFlipIsolationBackend] = useState<"legacy" | "sam2">("sam2");
  const [detectingShots, setDetectingShots] = useState<boolean>(false);
  const [detectedShotsResult, setDetectedShotsResult] = useState<{
    sourceVideoPath: string;
    frameCount: number;
    width: number;
    height: number;
    shots: Array<{
      shotIndex: number;
      startFrame: number;
      endFrame: number;
      frameCount: number;
      startSec: number;
      endSec: number;
      previewImagePath: string;
      width: number;
      height: number;
    }>;
  } | null>(null);
  const [sam2ClicksByShot, setSam2ClicksByShot] = useState<
    Record<number, { xNorm: number; yNorm: number; skip?: boolean }>
  >({});
  const [flipPreviewPath, setFlipPreviewPath] = useState<string | null>(null);
  const [flipPreviewVersion, setFlipPreviewVersion] = useState<number>(0);
  const [flipPreviewLabel, setFlipPreviewLabel] = useState<string>("");
  const [flipPreviewing, setFlipPreviewing] = useState<boolean>(false);
  const [flipRendering, setFlipRendering] = useState<boolean>(false);
  const [flipJob, setFlipJob] = useState<FlipbookJobState | null>(null);
  const [flipCancelling, setFlipCancelling] = useState<boolean>(false);
  const [flipElapsedSec, setFlipElapsedSec] = useState<number>(0);
  const [flipAlert, setFlipAlert] = useState<{
    type: "success" | "error" | "info";
    title: string;
    message: string;
  } | null>(null);
  const announcedFlipJobRef = useRef<string | null>(null);
  const [selectedFramePaths, setSelectedFramePaths] = useState<string[]>([]);
  const [collageStylize, setCollageStylize] = useState<"oil_paint" | "doodle_ink" | "clean_photo">("oil_paint");
  const [cropBottomPercent, setCropBottomPercent] = useState<number>(11);
  const [buildingCollage, setBuildingCollage] = useState(false);
  const [collageResult, setCollageResult] = useState<{
    collagePath: string;
    referenceSheetPath: string;
    audioPath: string | null;
    oilPaintPrompt: string;
    doodlePrompt: string;
  } | null>(null);

  const [previewing, setPreviewing] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Active loaded video/project
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<SketchMedia | null>(null);
  const [activeStill, setActiveStill] = useState<SketchMedia | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function stripFlipbookSuffix(title: string): string {
    return title.replace(/(\s*\(Flipbook\))+$/gi, "").trim();
  }

  function cleanFilenameTitle(filename: string): string {
    return filename
      .replace(/\.[^.]+$/, "")
      .replace(/#[^\s]+/g, "")
      .replace(/[^\p{L}\p{N}\s\-_'&]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 68);
  }

  async function loadProjects() {
    setLoading(true);
    try {
      const r = await fetch("/api/sketch-studio");
      const d = await r.json();
      if (r.ok) {
        const list: SketchProject[] = d.data?.projects ?? [];
        setProjects(list);
        const params =
          typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const reqProjId = params?.get("projectId")?.trim() || "";
        const reqTab = params?.get("tab")?.trim() || "";
        if (reqTab === "flipbook" || reqTab === "doodle" || reqTab === "drawing") {
          setActiveStudioTab(reqTab);
        }
        if (reqProjId) {
          const found = list.find((p) => p.id === reqProjId);
          if (found) {
            selectProject(found, true);
            if (!reqTab && /\(flipbook\)/i.test(found.title)) {
              setActiveStudioTab("flipbook");
            }
            return;
          }
        }
        if (!activeProjectId && list[0]) {
          // Show latest render preview without overwriting the new-project name field!
          selectProject(list[0], false);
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
    void restoreFlipbookJobOnMount();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  function isFlipJobActive(status: string | undefined | null): boolean {
    return (
      status === "QUEUED" ||
      status === "SUBMITTING" ||
      status === "SUBMITTED" ||
      status === "RUNNING" ||
      status === "CANCEL_REQUESTED"
    );
  }

  function notifyFlipbookOutcome(title: string, body: string) {
    if (typeof document !== "undefined") {
      const origTitle = document.title;
      document.title = `${title} — Sketch Studio`;
      setTimeout(() => {
        if (document.title.includes(title)) document.title = origTitle;
      }, 12000);
    }
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(title, { body });
      } catch {}
    }
  }

  async function applyFlipbookJobSnapshot(job: FlipbookJobState) {
    setFlipJob(job);
    const active = isFlipJobActive(job.status);
    setFlipRendering(active);

    if (active) {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(FLIPBOOK_STORAGE_KEY, job.id);
      }
      return;
    }

    if (typeof window !== "undefined") {
      const savedId = window.localStorage.getItem(FLIPBOOK_STORAGE_KEY);
      if (savedId === job.id) {
        window.localStorage.removeItem(FLIPBOOK_STORAGE_KEY);
      }
    }

    const alertKey = `${job.id}:${job.status}`;
    if (announcedFlipJobRef.current === alertKey) return;
    announcedFlipJobRef.current = alertKey;

    if (job.status === "SUCCEEDED") {
      if (job.result?.media) {
        setActiveVideo(job.result.media);
        setRightPreviewTab("output");
      }
      if (job.result?.projectId) setActiveProjectId(job.result.projectId);
      await loadProjects();
      const msg = `"${job.title}" (${job.artStyle.replace(/_/g, " ")}, ${job.flipFps} fps) is ready (${job.result?.durationSeconds ?? 0}s).`;
      setFlipAlert({ type: "success", title: "Flipbook Render Complete!", message: msg });
      notifyFlipbookOutcome("Flipbook Ready!", msg);
    } else if (job.status === "FAILED") {
      const msg = job.errorMessage || "Flipbook rendering failed.";
      setFlipAlert({ type: "error", title: "Flipbook Render Failed", message: msg });
      notifyFlipbookOutcome("Flipbook Failed", msg);
    } else if (job.status === "CANCELLED") {
      setFlipAlert({
        type: "info",
        title: "Flipbook Render Cancelled",
        message: "The render was stopped cleanly.",
      });
    }
  }

  async function pollFlipbookJobOnce(jobId: string) {
    try {
      const r = await fetch(`/api/sketch-studio/flipbook?jobId=${encodeURIComponent(jobId)}`);
      if (!r.ok) return;
      const d = await r.json();
      if (d.data?.job) {
        await applyFlipbookJobSnapshot(d.data.job as FlipbookJobState);
      }
    } catch {
      // Transient network errors during tab switch are safe to retry on next poll
    }
  }

  async function restoreFlipbookJobOnMount() {
    try {
      const savedId =
        typeof window !== "undefined" ? window.localStorage.getItem(FLIPBOOK_STORAGE_KEY) : null;
      if (savedId) {
        const rSaved = await fetch(`/api/sketch-studio/flipbook?jobId=${encodeURIComponent(savedId)}`);
        if (rSaved.ok) {
          const dSaved = await rSaved.json();
          if (dSaved.data?.job) {
            setShowFlipbookStudio(true);
            setActiveStudioTab("flipbook");
            await applyFlipbookJobSnapshot(dSaved.data.job as FlipbookJobState);
            return;
          }
        }
        if (typeof window !== "undefined") window.localStorage.removeItem(FLIPBOOK_STORAGE_KEY);
      }
      const rList = await fetch("/api/sketch-studio/flipbook");
      if (!rList.ok) return;
      const dList = await rList.json();
      if (dList.data?.activeJob) {
        setShowFlipbookStudio(true);
        setActiveStudioTab("flipbook");
        await applyFlipbookJobSnapshot(dList.data.activeJob as FlipbookJobState);
      }
    } catch {
      // Non-fatal
    }
  }

  useEffect(() => {
    if (!flipJob || !isFlipJobActive(flipJob.status)) return;
    const jobId = flipJob.id;
    const pollId = setInterval(() => {
      void pollFlipbookJobOnce(jobId);
    }, 1500);
    const onVisChange = () => {
      if (document.visibilityState === "visible") {
        void pollFlipbookJobOnce(jobId);
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      clearInterval(pollId);
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, [flipJob?.id, flipJob?.status]);

  useEffect(() => {
    if (!flipJob || !isFlipJobActive(flipJob.status)) {
      setFlipElapsedSec(0);
      return;
    }
    const baseMs = Date.parse(flipJob.startedAt || flipJob.createdAt) || Date.now();
    const tick = () => setFlipElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [flipJob?.id, flipJob?.status, flipJob?.startedAt, flipJob?.createdAt]);

  async function cancelFlipbookRender() {
    if (!flipJob || flipCancelling) return;
    setFlipCancelling(true);
    try {
      const r = await fetch(`/api/sketch-studio/flipbook?jobId=${encodeURIComponent(flipJob.id)}`, {
        method: "DELETE",
      });
      const d = await r.json();
      if (r.ok && d.data?.job) {
        await applyFlipbookJobSnapshot(d.data.job as FlipbookJobState);
      }
    } catch (err: any) {
      setFlipAlert({
        type: "error",
        title: "Cancel Failed",
        message: err?.message || "Could not cancel flipbook render.",
      });
    } finally {
      setFlipCancelling(false);
    }
  }

  function applyTemplate(tplId: string) {
    const tpl = TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setActiveTemplate(tpl.id);
    setAspect(tpl.aspect);
    setSurface(tpl.surface);
    setPointer(tpl.pointer);
    setDrawMode(tpl.drawMode);
    setColorOrder(tpl.colorOrder);
    setPenHold(tpl.penHold);
    setDurationSeconds(tpl.durationSeconds);
    setAudioStyle(tpl.audioStyle);
  }

  function selectProject(p: SketchProject, populateName = true) {
    setActiveProjectId(p.id);
    setTraceSheetPath(null);
    if (populateName) {
      setSongOrMovie(stripFlipbookSuffix(p.title));
    }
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
      body: JSON.stringify({ songOrMovie, characterFocus, panelLayout, artStyle, aspect, surface, pointer }),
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
    setSourceImagePathInput(null);
    setTraceSheetPath(null);
    setGeneratedThumb(null);
    if (file) {
      setActiveProjectId(null);
      setActiveVideo(null);
      setActiveStill(null);
      setPreviewSrc(URL.createObjectURL(file));
    }
  }

  function startNewClip() {
    setActiveProjectId(null);
    setActiveVideo(null);
    setActiveStill(null);
    setSelectedFile(null);
    setSourceImagePathInput(null);
    setPreviewSrc(null);
    setTraceSheetPath(null);
    setGeneratedThumb(null);
    setSongOrMovie("");
    setCharacterFocus("");
    setPromptPack(null);
    setError(null);
  }

  async function extractSongVideoFrames(videoFile: File | null) {
    if (!videoFile) return;
    setExtractingVideo(true);
    setError(null);
    setCollageResult(null);
    setSelectedFramePaths([]);
    try {
      const form = new FormData();
      form.append("video", videoFile);
      form.append("frameCount", "16");
      const r = await fetch("/api/sketch-studio/extract-video", {
        method: "POST",
        body: form,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Failed to extract frames from video");
      const payload = d.data;
      setExtractedVideo(payload);
      if (payload?.audioPath) {
        setCustomAudioFile(null);
        setCustomAudioPathInput(payload.audioPath);
        setCustomAudioLabel(`Extracted Song MP3 (${payload.durationSeconds}s)`);
        setAudioStyle("custom_audio");
      }
      // Pre-select 4 evenly spaced moments cleanly
      if (Array.isArray(payload?.frames) && payload.frames.length >= 4) {
        const len = payload.frames.length;
        setSelectedFramePaths([
          payload.frames[1].path,
          payload.frames[Math.floor(len * 0.38)].path,
          payload.frames[Math.floor(len * 0.68)].path,
          payload.frames[len - 2].path,
        ]);
      }
      if (!songOrMovie) {
        setSongOrMovie(videoFile.name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim().slice(0, 80));
      }
    } catch (err: any) {
      setError(err?.message || "Video frame extraction failed");
    } finally {
      setExtractingVideo(false);
    }
  }

  function togglePickFrame(framePath: string) {
    setSelectedFramePaths((prev) => {
      if (prev.includes(framePath)) {
        return prev.filter((p) => p !== framePath);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), framePath];
      }
      return [...prev, framePath];
    });
  }

  async function buildStoryCollage() {
    if (selectedFramePaths.length < 2) {
      setError("Select 3 or 4 story frames first.");
      return;
    }
    setBuildingCollage(true);
    setError(null);
    try {
      const r = await fetch("/api/sketch-studio/build-collage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          framePaths: selectedFramePaths,
          stylizeMode: collageStylize,
          aspect,
          cropBottomPercent,
          songOrMovie: songOrMovie.trim(),
          audioPath: extractedVideo?.audioPath ?? null,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Failed to build collage");
      setCollageResult(d.data);
    } catch (err: any) {
      setError(err?.message || "Collage generation failed");
    } finally {
      setBuildingCollage(false);
    }
  }

  function useCollageInRenderer(collagePath: string) {
    setActiveProjectId(null);
    setActiveVideo(null);
    setActiveStill(null);
    setSelectedFile(null);
    setSourceImagePathInput(collagePath);
    setPreviewSrc(fileUrl(collagePath, `collage-${Date.now()}`));
    setDrawSequence("vignette_by_vignette");
    setOpeningHook("reverse_erase");
    if (extractedVideo?.durationSeconds && extractedVideo.durationSeconds >= 11 && extractedVideo.durationSeconds <= 65) {
      // Reserve 3s for reverse_erase hook so Total Video matches extracted song duration
      setDurationSeconds(Math.max(8, Math.round(extractedVideo.durationSeconds) - 3));
    }
    if (extractedVideo?.audioPath) {
      setCustomAudioFile(null);
      setCustomAudioPathInput(extractedVideo.audioPath);
      setCustomAudioLabel(`Extracted Song MP3 (${extractedVideo.durationSeconds}s)`);
      setAudioStyle("custom_audio");
    }
    setTraceSheetPath(null);
    setGeneratedThumb(null);
    setActiveStudioTab("drawing");
    setError(null);
  }

  function handlePointerSelect(nextPointer: PointerVariant) {
    setPointer(nextPointer);
    if (audioStyle !== "custom_audio" && audioStyle !== "mute") {
      if (surface === "chalkboard") {
        setAudioStyle("chalk");
      } else {
        setAudioStyle(nextPointer === "plotter" ? "plotter" : "marker");
      }
    }
  }

  function handleSurfaceSelect(nextSurface: SurfaceOption) {
    setSurface(nextSurface);
    if (audioStyle !== "custom_audio" && audioStyle !== "mute") {
      if (nextSurface === "chalkboard") {
        setAudioStyle("chalk");
      } else {
        setAudioStyle(pointer === "plotter" ? "plotter" : "marker");
      }
    }
  }

  function handleCustomAudioUpload(file: File | null) {
    if (!file) return;
    setCustomAudioFile(file);
    setCustomAudioPathInput(null);
    setCustomAudioLabel(file.name);
    setAudioStyle("custom_audio");
  }

  async function evaluateVideoForPoseGrid(overrideCols?: number, overrideRows?: number) {
    const reusePath =
      (!flipPoseVideoFile ? extractedVideo?.sourceVideoPath || poseGridAnalysis?.sourceVideoPath : undefined);
    const activeVidFile = flipPoseVideoFile || flipVideoFile;
    if (!activeVidFile && !reusePath) {
      setError("Upload your dance/action video clip inside Step A (or Step 0) first.");
      return;
    }

    const useCols = overrideCols ?? flipGridCols;
    const useRows = overrideRows ?? flipGridRows;
    setEvaluatingPoseGrid(true);
    setError(null);

    try {
      const form = new FormData();
      if (activeVidFile) form.append("video", activeVidFile);
      else if (reusePath) form.append("existingVideoPath", reusePath);
      form.append("startSec", String(flipStartSec));
      form.append("endSec", String(flipEndSec));
      form.append("cols", String(useCols));
      form.append("rows", String(useRows));
      form.append("cropBottomPercent", String(flipCropBottomPercent));
      form.append("artStyle", flipArtStyle);
      if (songOrMovie.trim()) form.append("songOrMovie", songOrMovie.trim());

      const r = await fetch("/api/sketch-studio/analyze-pose-grid", {
        method: "POST",
        body: form,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Failed to evaluate video frames");

      setPoseGridAnalysis(d.data);
      if (d.data?.subjectSummary) {
        setFlipPosePromptSubject(`${d.data.subjectSummary}. ${d.data.outfitDetails || ""}`.trim());
      }
      if (d.data?.audioPath && !customAudioFile) {
        setCustomAudioPathInput(d.data.audioPath);
        setCustomAudioLabel(`Pose-Clip Song MP3 (${flipStartSec}s–${flipEndSec}s)`);
      }
    } catch (err: any) {
      setError(err?.message || "Pose evaluation failed");
    } finally {
      setEvaluatingPoseGrid(false);
    }
  }

  function resetDetectedShots() {
    setDetectedShotsResult(null);
    setSam2ClicksByShot({});
  }

  async function detectFlipbookShotsUi() {
    const reuseVideoPath =
      detectedShotsResult?.sourceVideoPath || extractedVideo?.sourceVideoPath;
    if (!flipVideoFile && !reuseVideoPath) {
      setError("Upload a short dance/action MP4 clip (or extract a video in Step 0 first).");
      return;
    }
    setDetectingShots(true);
    setError(null);
    try {
      const form = new FormData();
      if (flipVideoFile) form.append("video", flipVideoFile);
      else if (reuseVideoPath) form.append("existingVideoPath", reuseVideoPath);
      form.append("startSec", String(flipStartSec));
      form.append("endSec", String(flipEndSec));
      form.append("flipFps", String(flipFps));
      form.append("cropBottomPercent", String(flipCropBottomPercent));

      const r = await fetch("/api/sketch-studio/detect-shots", {
        method: "POST",
        body: form,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Could not detect camera shots.");
      setDetectedShotsResult(d.data);
      setSam2ClicksByShot({});
    } catch (err: any) {
      setError(err?.message || "Shot detection error");
    } finally {
      setDetectingShots(false);
    }
  }

  async function probeFlipbookVideo(file: File | null, trimAudioOnly = false) {
    const existingPath = !file ? (flipProbedVideo?.sourceVideoPath || detectedShotsResult?.sourceVideoPath) : undefined;
    if (!file && !existingPath) return;
    if (trimAudioOnly) setFlipExtractingTrimAudio(true);
    else setFlipProbing(true);
    setError(null);
    try {
      const form = new FormData();
      if (file) form.append("video", file);
      else if (existingPath) form.append("existingVideoPath", existingPath);
      if (trimAudioOnly) {
        form.append("trimAudio", "1");
        form.append("startSec", String(flipStartSec));
        form.append("endSec", String(flipEndSec));
      }
      const r = await fetch("/api/sketch-studio/flipbook/probe-video", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Failed to probe video metadata");
      const info = d.data as {
        sourceVideoPath: string;
        filename: string;
        durationSeconds: number;
        width: number;
        height: number;
        hasAudio: boolean;
        audioPath: string | null;
        audioFilename: string | null;
        audioDurationSeconds: number | null;
      };
      setFlipProbedVideo(info);
      if (!trimAudioOnly) {
        setFlipStartSec(0);
        setFlipEndSec(Math.max(2, Math.round(info.durationSeconds * 10) / 10));
        setRightPreviewTab("source");
        if (!songOrMovie.trim()) {
          const suggested = cleanFilenameTitle(file?.name || info.filename);
          if (suggested) setSongOrMovie(suggested);
        }
      }
    } catch (err: any) {
      setError(err?.message || "Could not read video duration & audio.");
    } finally {
      setFlipProbing(false);
      setFlipExtractingTrimAudio(false);
    }
  }

  async function generateFlipbookAiPack() {
    setFlipAiLoading(true);
    setError(null);
    try {
      const estIntro =
        flipIncludeIntro && flipStyle !== "solo_stickman"
          ? flipStyle === "desk_cards"
            ? 4.3
            : flipStyle === "cutout_puppets"
            ? 6.0
            : 1.85
          : 0;
      const r = await fetch("/api/sketch-studio/flipbook/ai-pack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title:
            songOrMovie.trim() ||
            flipProbedVideo?.filename.replace(/\.[^.]+$/, "") ||
            flipVideoFile?.name.replace(/\.[^.]+$/, "") ||
            "Dance Flipbook",
          flipStyle,
          artStyle: flipStyle === "solo_stickman" ? "stickman" : flipArtStyle,
          stickmanType,
          durationSec: Math.max(2, flipEndSec - flipStartSec) + estIntro + 1.0,
          lyricHint: flipPageLyrics.split("\n")[0] || "",
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "AI Pack generation failed");
      setFlipAiPack(d.data);
    } catch (err: any) {
      setError(err?.message || "AI Pack error");
    } finally {
      setFlipAiLoading(false);
    }
  }

  async function generateFlipbookThumbnail() {
    const reusePath = flipProbedVideo?.sourceVideoPath || detectedShotsResult?.sourceVideoPath || extractedVideo?.sourceVideoPath;
    const fallbackStillPath = sourceImagePathInput || activeStill?.storagePath || null;
    if (!flipVideoFile && !reusePath && !fallbackStillPath && !activeVideo?.storagePath) {
      setError("Upload a video clip (or select a sketch image) first to generate a thumbnail.");
      return;
    }
    setFlipThumbLoading(true);
    setError(null);
    try {
      const form = new FormData();
      if (reusePath) form.append("existingVideoPath", reusePath);
      else if (flipVideoFile) form.append("video", flipVideoFile);
      else if (fallbackStillPath) form.append("sourceImagePath", fallbackStillPath);
      if (activeVideo?.storagePath) form.append("renderedVideoPath", activeVideo.storagePath);
      form.append("pointer", pointer === "clean" || pointer === "plotter" ? "hand_tan" : pointer);
      form.append("startSec", String(flipStartSec));
      form.append("endSec", String(flipEndSec));
      form.append("aspect", aspect);
      form.append("thumbStyle", flipThumbStyle);
      form.append("flipStyle", flipStyle);
      form.append("artStyle", flipStyle === "solo_stickman" ? "stickman" : flipArtStyle);
      form.append("stickmanType", stickmanType);
      form.append("stickmanShowFace", stickmanShowFace ? "1" : "0");
      const r = await fetch("/api/sketch-studio/flipbook/thumbnail", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Thumbnail generation failed");
      if (d.data?.thumbnailPath) {
        setGeneratedThumb({
          path: d.data.thumbnailPath,
          filename: d.data.thumbnailFilename || "flipbook-thumbnail.png",
        });
        setRightPreviewTab("output");
      }
    } catch (err: any) {
      setError(err?.message || "Thumbnail generation failed");
    } finally {
      setFlipThumbLoading(false);
    }
  }

  async function runFlipbook(previewOnly: boolean) {
    const reuseVideoPath =
      flipSourceType === "video"
        ? (flipProbedVideo?.sourceVideoPath || detectedShotsResult?.sourceVideoPath || (!flipVideoFile ? extractedVideo?.sourceVideoPath : undefined))
        : undefined;

    if (flipSourceType === "video" && !flipVideoFile && !reuseVideoPath) {
      setError("Upload a short dance/action MP4 clip (or extract a video in Step 0 first).");
      return;
    }
    if (flipSourceType === "grid" && !flipGridFile) {
      setError("Upload a multi-pose action grid image first.");
      return;
    }

    const isStickmanNow = flipStyle === "solo_stickman" || flipArtStyle === "stickman";
    const useSam2Now =
      !isStickmanNow &&
      flipSourceType === "video" &&
      (flipIsolateSubject || flipStyle === "cutout_puppets") &&
      flipIsolationBackend === "sam2" &&
      !previewOnly;

    if (useSam2Now) {
      if (!detectedShotsResult || detectedShotsResult.shots.length === 0) {
        setError('Click "Detect Shots" first and click the lead dancer in each shot.');
        return;
      }
      const missingShot = detectedShotsResult.shots.find((s) => {
        const c = sam2ClicksByShot[s.shotIndex];
        return !c || (!c.skip && (typeof c.xNorm !== "number" || typeof c.yNorm !== "number"));
      });
      if (missingShot) {
        setError(
          `Please click on the lead dancer in Shot #${missingShot.shotIndex + 1} (or mark Skip Shot).`
        );
        return;
      }
    }

    if (previewOnly) setFlipPreviewing(true);
    else {
      setFlipRendering(true);
      setFlipAlert(null);
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
        void Notification.requestPermission().catch(() => {});
      }
    }
    setError(null);

    try {
      const form = new FormData();
      form.append("sourceType", flipSourceType);
      if (flipSourceType === "video") {
        if (reuseVideoPath) {
          form.append("existingVideoPath", reuseVideoPath);
        } else if (flipVideoFile) {
          form.append("video", flipVideoFile);
        }
      } else if (flipGridFile) {
        form.append("gridImage", flipGridFile);
        form.append("gridCols", String(flipGridCols));
        form.append("gridRows", String(flipGridRows));
      }
      form.append(
        "title",
        stripFlipbookSuffix(songOrMovie.trim()) ||
          cleanFilenameTitle(flipVideoFile?.name || flipProbedVideo?.filename || "") ||
          "Cinema Flipbook"
      );
      form.append("flipStyle", flipStyle);
      form.append("studioBg", flipStudioBg);
      form.append("artStyle", isStickmanNow ? "stickman" : flipArtStyle);
      form.append("stickmanType", stickmanType);
      form.append("stickmanShowFace", stickmanShowFace ? "1" : "0");
      form.append("aspect", aspect);
      form.append("startSec", String(flipStartSec));
      form.append("endSec", String(flipEndSec));
      form.append("flipFps", String(flipFps));
      form.append("isolateSubject", flipIsolateSubject ? "1" : "0");
      form.append("faceStyle", flipFaceStyle);
      form.append("anonymizeFace", flipFaceStyle !== "drawn" ? "1" : "0");
      form.append("costumePalette", flipCostumePalette);
      form.append("includeIntro", flipIncludeIntro ? "1" : "0");
      form.append("coverPhotoHook", flipCoverPhotoHook ? "1" : "0");
      form.append("padShape", flipPadShape);
      if (flipPageLyrics.trim()) form.append("pageLyrics", flipPageLyrics.trim());
      form.append("cropBottomPercent", String(flipSourceType === "grid" ? 0 : flipCropBottomPercent));
      form.append("audioMode", flipAudioMode);
      form.append("audioSyncMode", flipAudioSyncMode);
      form.append("audioOffsetSec", String(flipAudioOffsetSec));
      form.append("isolationBackend", useSam2Now ? "sam2" : "legacy");
      if (useSam2Now && detectedShotsResult) {
        const clicksList = detectedShotsResult.shots.map((s) => {
          const c = sam2ClicksByShot[s.shotIndex];
          return {
            shotIndex: s.shotIndex,
            xNorm: c?.xNorm ?? 0.5,
            yNorm: c?.yNorm ?? 0.45,
            skip: Boolean(c?.skip),
          };
        });
        form.append("sam2Clicks", JSON.stringify(clicksList));
      }
      if (
        flipAudioMode === "custom_audio" ||
        flipAudioMode === "song_and_flip" ||
        flipAudioMode === "song_only"
      ) {
        if (customAudioFile) form.append("customAudioFile", customAudioFile);
        else if (customAudioPathInput) form.append("customAudioPath", customAudioPathInput);
      }
      if (previewOnly) form.append("previewOnly", "1");

      const r = await fetch("/api/sketch-studio/flipbook", {
        method: "POST",
        body: form,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Flipbook rendering failed");

      if (previewOnly) {
        if (d.data?.previewPath) {
          setFlipPreviewPath(d.data.previewPath);
          setFlipPreviewVersion(Date.now());
          setFlipPreviewLabel(
            `${
              flipStyle === "desk_cards"
                ? "Desk Cards"
                : flipStyle === "cutout_puppets"
                ? "Paper-Cutout Puppets"
                : flipStyle === "solo_stickman"
                ? "Solo 2D Stickman"
                : "Thumb Pad"
            } · ${
              isStickmanNow
                ? `Stickman (${stickmanType.replace(/_/g, " ")}${stickmanShowFace ? ", face on" : ""})`
                : flipArtStyle === "flat_comic"
                ? "Bold Cartoon / Doodle"
                : flipArtStyle === "color_pencil"
                ? "Colored Pencil"
                : flipArtStyle === "oil_paint"
                ? "Oil Paint"
                : flipArtStyle === "oil_paint_warm"
                ? "Oil Paint (Warm Face Polish)"
                : flipArtStyle === "oil_paint_gfpgan"
                ? "Oil Paint + GFPGAN v1.4 Face Restore"
                : flipArtStyle === "paper_sketch_blank"
                ? "5-Color Paper Sketch (Blank Face)"
                : "B&W Pencil Ink"
            }`
          );
        }
      } else if (d.data?.queued && d.data?.job) {
        const queuedJob = d.data.job as FlipbookJobState;
        announcedFlipJobRef.current = null;
        if (typeof window !== "undefined") {
          window.localStorage.setItem(FLIPBOOK_STORAGE_KEY, queuedJob.id);
        }
        setFlipJob(queuedJob);
      } else {
        if (d.data?.media) setActiveVideo(d.data.media);
        if (d.data?.projectId) setActiveProjectId(d.data.projectId);
        await loadProjects();
        setFlipRendering(false);
      }
    } catch (err: any) {
      const msg = err?.message || "Flipbook error";
      setError(msg);
      if (!previewOnly) {
        setFlipAlert({ type: "error", title: "Flipbook Render Failed", message: msg });
        setFlipRendering(false);
      }
    } finally {
      setFlipPreviewing(false);
    }
  }

  function buildFormData(mode: "preview" | "thumbnail" | "video", reuseProjectId?: string, progressId?: string) {
    const form = new FormData();
    if (selectedFile) form.append("file", selectedFile);
    if (!selectedFile && sourceImagePathInput) form.append("sourceImagePath", sourceImagePathInput);
    if (reuseProjectId) form.append("projectId", reuseProjectId);
    form.append("title", songOrMovie.trim() || selectedFile?.name.replace(/\.[^.]+$/, "") || "Cinema Scene Sketch");
    form.append("songOrMovie", songOrMovie.trim() || "Tamil Cinema Sketch");
    form.append("characterFocus", characterFocus.trim());
    form.append("panelLayout", panelLayout);
    form.append("artStyle", artStyle);
    form.append("pointer", pointer);
    form.append("aspect", drawMode === "pencil_color" ? "9:16" : aspect);
    form.append("fitMode", fitMode);
    form.append("surface", surface);
    form.append("drawMode", drawMode);
    form.append("drawSequence", drawSequence);
    form.append("colorOrder", colorOrder);
    form.append("penHold", penHold);
    form.append("linesRatio", String(linesRatio));
    form.append("durationSeconds", String(durationSeconds));
    form.append("audioStyle", audioStyle);
    if (drawMode === "pencil_color" && mode === "video") {
      if (pencilFocusPoints.length > 0) {
        form.append("focusPoints", JSON.stringify(pencilFocusPoints));
      }
      if (progressId) {
        form.append("progressId", progressId);
      }
    }
    if (audioStyle === "custom_audio" && mode === "video") {
      if (customAudioFile) {
        form.append("customAudioFile", customAudioFile);
      } else if (customAudioPathInput) {
        form.append("customAudioPath", customAudioPathInput);
      }
    }
    form.append("openingHook", mode === "video" ? openingHook : "none");
    if (mode === "preview") form.append("previewOnly", "1");
    if (mode === "thumbnail") {
      form.append("thumbnailOnly", "1");
      form.append("thumbStyle", thumbStyle);
    }
    return form;
  }

  async function runTracePreview() {
    const reuseId = selectedFile || sourceImagePathInput ? undefined : activeProjectId || undefined;
    if (!selectedFile && !sourceImagePathInput && !reuseId) {
      setError("Upload an artwork or photo first.");
      return;
    }
    setPreviewing(true);
    setError(null);
    try {
      const r = await fetch("/api/sketch-studio", {
        method: "POST",
        body: buildFormData("preview", reuseId),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Trace preview failed");
      if (d.data?.previewPath) setTraceSheetPath(d.data.previewPath);
      if (d.data?.projectId) setActiveProjectId(d.data.projectId);
      if (d.data?.stillMedia) {
        setActiveStill(d.data.stillMedia);
        setPreviewSrc(fileUrl(d.data.stillMedia.storagePath, d.data.stillMedia.id));
      }
      if (d.data?.promptPack) setPromptPack(d.data.promptPack);
      setSelectedFile(null);
      setSourceImagePathInput(null);
      await loadProjects();
    } catch (err: any) {
      setError(err?.message || "Trace preview failed");
    } finally {
      setPreviewing(false);
    }
  }

  async function renderSketchVideo() {
    const reuseId = selectedFile || sourceImagePathInput ? undefined : activeProjectId || undefined;
    if (!selectedFile && !sourceImagePathInput && !reuseId) {
      setError("Upload an artwork or photo first.");
      return;
    }
    setRendering(true);
    setError(null);
    setElapsedSec(0);
    setPencilProgress(
      drawMode === "pencil_color"
        ? { percent: 2, stage: "preparing", label: "Preparing Artwork", detail: "Starting Pencil then Colour..." }
        : null
    );
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    const progressId =
      drawMode === "pencil_color"
        ? `pc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
        : undefined;
    if (pencilProgTimerRef.current) {
      clearInterval(pencilProgTimerRef.current);
      pencilProgTimerRef.current = null;
    }
    if (progressId) {
      pencilProgTimerRef.current = setInterval(async () => {
        try {
          const pr = await fetch(`/api/sketch-studio?progressId=${encodeURIComponent(progressId)}`);
          if (!pr.ok) return;
          const pd = await pr.json();
          if (pd?.data?.progress) setPencilProgress(pd.data.progress);
        } catch {}
      }, 1500);
    }

    try {
      const r = await fetch("/api/sketch-studio", {
        method: "POST",
        body: buildFormData("video", reuseId, progressId),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Failed to render progressive sketch video");

      if (d.data?.promptPack) setPromptPack(d.data.promptPack);
      if (d.data?.media) setActiveVideo(d.data.media);
      if (d.data?.stillMedia) {
        setActiveStill(d.data.stillMedia);
        setPreviewSrc(fileUrl(d.data.stillMedia.storagePath, d.data.stillMedia.id));
      }
      if (d.data?.projectId) setActiveProjectId(d.data.projectId);
      setSelectedFile(null);
      setSourceImagePathInput(null);
      await loadProjects();
    } catch (err: any) {
      setError(err?.message || "Sketch render failed");
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (pencilProgTimerRef.current) {
        clearInterval(pencilProgTimerRef.current);
        pencilProgTimerRef.current = null;
      }
      setPencilProgress(null);
      setRendering(false);
    }
  }

  async function generateWipThumbnail() {
    const reuseId = selectedFile || sourceImagePathInput ? undefined : activeProjectId || undefined;
    if (!selectedFile && !sourceImagePathInput && !reuseId) {
      setError("Upload an artwork or photo first.");
      return;
    }
    setThumbLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/sketch-studio", {
        method: "POST",
        body: buildFormData("thumbnail", reuseId),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || "Thumbnail generation failed");
      if (d.data?.thumbnailPath) {
        setGeneratedThumb({
          path: d.data.thumbnailPath,
          filename: d.data.thumbnailFilename || "sketch-thumbnail.png",
        });
      }
      if (d.data?.projectId) setActiveProjectId(d.data.projectId);
      if (d.data?.stillMedia) {
        setActiveStill(d.data.stillMedia);
        setPreviewSrc(fileUrl(d.data.stillMedia.storagePath, d.data.stillMedia.id));
      }
      setSelectedFile(null);
      setSourceImagePathInput(null);
      await loadProjects();
    } catch (err: any) {
      setError(err?.message || "Thumbnail generation failed");
    } finally {
      setThumbLoading(false);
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
      setTraceSheetPath(null);
    }
    await loadProjects();
  }

  function copyText(text: string, key: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  // Timeline split calculations for the interactive Lines | Colour bar
  const hookExtraSec =
    openingHook === "reverse_erase" || openingHook === "confetti_crunch" || openingHook === "compare_wipe"
      ? 3
      : 0;
  const totalOutputSec = durationSeconds + hookExtraSec;
  const activeDrawSec = Math.round(durationSeconds * 0.88);
  const linesSec = drawMode === "lines_only" ? activeDrawSec : Math.round(activeDrawSec * linesRatio);
  const colourSec = drawMode === "lines_only" ? 0 : Math.max(1, activeDrawSec - linesSec);

  const previewAspectClass =
    aspect === "16:9"
      ? "aspect-video max-w-full"
      : aspect === "1:1"
      ? "aspect-square max-w-[300px]"
      : "aspect-[9/16] max-w-[260px]";

  const exportResLabel =
    aspect === "16:9" ? "1920×1080" : aspect === "1:1" ? "1080×1080" : "1080×1920";

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl px-6 py-7 space-y-6">
        {/* Clean Channel Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 shadow-xs">
              <PenTool className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  Cinema Scene Sketch Studio
                </h1>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                  cinemascenescetch · Zero Watermark · Full 1080p
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                SpeedPaint + Whiteboard controls built locally — Subject-First Colour Order, Hand Skins, Pen Hold, Chalkboard &amp; Virtual Plotter.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeProjectId && (
              <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-1.5 rounded-xl">
                Viewing saved clip
              </span>
            )}
            <button
              type="button"
              onClick={startNewClip}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition"
            >
              <Plus className="h-4 w-4" />
              New Video Clip
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        {/* Clean Top Navigation Tabs: 1. Drawing Sketch · 2. Flipbook & Stickman · 3. Doodle Collage */}
        <div className="grid gap-2.5 sm:grid-cols-3 rounded-2xl border border-slate-200 bg-slate-100/80 p-1.5">
          {(
            [
              {
                id: "drawing" as const,
                badge: "1",
                title: "Drawing Sketch",
                subtitle: "Image prompts, speed-paint & Pencil-then-Colour",
                activeCls: "bg-white border-rose-300 text-rose-800 shadow-xs ring-1 ring-rose-500/20",
                badgeCls: "bg-rose-600 text-white",
              },
              {
                id: "flipbook" as const,
                badge: "2",
                title: "Flipbook & Stickman",
                subtitle: "Desk cards, thumb pad, cutouts & 5 stickman styles",
                activeCls: "bg-white border-amber-300 text-amber-900 shadow-xs ring-1 ring-amber-500/20",
                badgeCls: "bg-amber-600 text-white",
              },
              {
                id: "doodle" as const,
                badge: "3",
                title: "Doodle Collage",
                subtitle: "Song MP4 → 4-frame oil-paint / doodle sheet",
                activeCls: "bg-white border-indigo-300 text-indigo-900 shadow-xs ring-1 ring-indigo-500/20",
                badgeCls: "bg-indigo-600 text-white",
              },
            ]
          ).map((tab) => {
            const isActive = activeStudioTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveStudioTab(tab.id);
                  if (tab.id === "flipbook") setShowFlipbookStudio(true);
                  if (tab.id === "doodle") setShowVideoBuilder(true);
                }}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  isActive
                    ? tab.activeCls
                    : "border-transparent text-slate-600 hover:bg-white/70 hover:text-slate-900"
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                    isActive ? tab.badgeCls : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {tab.badge}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold truncate">{tab.title}</span>
                  <span className="block text-[10px] text-slate-500 truncate">{tab.subtitle}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Quick-Start Templates (Drawing Sketch tab only) */}
        {activeStudioTab === "drawing" && (
        <div className="space-y-2">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Start From A Preset Template
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl.id)}
                className={`text-left rounded-xl border p-3 transition ${
                  activeTemplate === tpl.id
                    ? "border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/30 shadow-xs"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <p className="text-xs font-bold text-slate-900">{tpl.title}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{tpl.subtitle}</p>
              </button>
            ))}
          </div>
        </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Active Studio Tab Workspace */}
          <div className="lg:col-span-7 space-y-5">
            {/* Tab 3: Song Video -> Keyframe Picker + 4-Frame Oil-Paint / Doodle Collage Builder */}
            {activeStudioTab === "doodle" && (
            <div className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Film className="h-4 w-4 text-indigo-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    0. Song Video → 4-Frame Doodle / Oil-Paint Collage Builder
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVideoBuilder((v) => !v)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 transition"
                >
                  {showVideoBuilder ? "Hide Builder" : "Open MP4 Frame Extractor"}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Upload a WhatsApp / Reels song MP4 → auto-extract 16 frames &amp; song audio → pick 3–4 story moments → build an overlapping oil-paint poster or clean 2×2 ChatGPT reference sheet.
              </p>

              {showVideoBuilder && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-[11px] font-bold text-slate-700 shrink-0">
                      Project Name:
                    </label>
                    <input
                      type="text"
                      value={songOrMovie}
                      onChange={(e) => setSongOrMovie(e.target.value)}
                      placeholder="e.g. Pavazha Malli Collage (saved in cinemascenescetch)"
                      className="flex-1 min-w-[200px] rounded-xl border border-indigo-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 p-3">
                    <label className="cursor-pointer flex items-center gap-2.5 flex-1 min-w-[200px]">
                      <input
                        type="file"
                        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                        className="hidden"
                        onChange={(e) => void extractSongVideoFrames(e.target.files?.[0] || null)}
                      />
                      <div className="h-9 w-9 rounded-lg bg-white border border-indigo-200 flex items-center justify-center shrink-0">
                        {extractingVideo ? (
                          <RefreshCw className="h-4 w-4 text-indigo-600 animate-spin" />
                        ) : (
                          <Upload className="h-4 w-4 text-indigo-600" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {extractingVideo
                            ? "Extracting 16 keyframes + MP3 audio..."
                            : "Click to Upload Song Video Clip (MP4 / MOV / WEBM)"}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {extractedVideo
                            ? `Loaded: ${extractedVideo.durationSeconds}s · ${extractedVideo.width}×${extractedVideo.height} · ${extractedVideo.frames.length} frames extracted`
                            : "Automatically extracts timeline frames + saves clean MP3 song audio"}
                        </p>
                      </div>
                    </label>

                    {extractedVideo?.audioPath && (
                      <div className="flex flex-wrap items-center gap-2">
                        <audio
                          controls
                          src={fileUrl(extractedVideo.audioPath, `aud-${extractedVideo.durationSeconds}`)}
                          className="h-8 w-40"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setCustomAudioFile(null);
                            setCustomAudioPathInput(extractedVideo.audioPath);
                            setCustomAudioLabel(`Extracted Song MP3 (${extractedVideo.durationSeconds}s)`);
                            setAudioStyle("custom_audio");
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                            audioStyle === "custom_audio" && customAudioPathInput === extractedVideo.audioPath
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-50"
                          }`}
                        >
                          <Music className="h-3 w-3" />
                          {audioStyle === "custom_audio" && customAudioPathInput === extractedVideo.audioPath
                            ? "Using in Sound Style ✓"
                            : "Use MP3 in Video"}
                        </button>
                        <a
                          href={fileUrl(extractedVideo.audioPath, `aud-dl-${extractedVideo.durationSeconds}`)}
                          download="extracted-song-audio.mp3"
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
                        >
                          <Download className="h-3 w-3" />
                          MP3
                        </a>
                      </div>
                    )}
                  </div>

                  {extractedVideo && extractedVideo.frames.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-700">
                          Click 3 or 4 best story frames in sequence ({selectedFramePaths.length}/4 selected):
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedFramePaths([])}
                          className="text-slate-500 hover:text-slate-800 underline"
                        >
                          Clear selection
                        </button>
                      </div>

                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 max-h-60 overflow-y-auto p-1 rounded-xl border border-slate-200 bg-slate-50">
                        {extractedVideo.frames.map((fr) => {
                          const orderIdx = selectedFramePaths.indexOf(fr.path);
                          const isSelected = orderIdx !== -1;
                          return (
                            <button
                              key={fr.filename}
                              type="button"
                              onClick={() => togglePickFrame(fr.path)}
                              className={`relative aspect-[9/16] rounded-lg overflow-hidden border-2 transition ${
                                isSelected
                                  ? "border-indigo-600 ring-2 ring-indigo-500/30"
                                  : "border-transparent hover:border-slate-300"
                              }`}
                            >
                              <img
                                src={fileUrl(fr.path, fr.filename)}
                                alt={`Frame ${fr.index}`}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-0.5 left-0.5 rounded bg-black/75 px-1 py-0.5 text-[9px] font-mono text-white">
                                {fr.timestampSec}s
                              </span>
                              {isSelected && (
                                <span className="absolute top-0.5 right-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold w-5 h-5 flex items-center justify-center shadow">
                                  #{orderIdx + 1}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* Collage Options + Build Button */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <label className="font-bold text-slate-700">Style:</label>
                          <select
                            value={collageStylize}
                            onChange={(e) => setCollageStylize(e.target.value as "oil_paint" | "doodle_ink" | "clean_photo")}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
                          >
                            <option value="oil_paint">🎨 Oil-Paint Poster</option>
                            <option value="doodle_ink">✏️ Sticker Doodle Ink</option>
                            <option value="clean_photo">📸 Clean Upscaled</option>
                          </select>

                          <label className="font-bold text-slate-700 ml-1">
                            Trim Bottom Watermark ({cropBottomPercent}%):
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={22}
                            value={cropBottomPercent}
                            onChange={(e) => setCropBottomPercent(Number(e.target.value))}
                            className="w-20 accent-indigo-600"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={buildingCollage || selectedFramePaths.length < 2}
                          onClick={() => void buildStoryCollage()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-1.5 text-xs font-extrabold text-white transition disabled:opacity-50"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          {buildingCollage ? "Building Collage..." : `Build ${selectedFramePaths.length}-Frame Collage + AI Sheet`}
                        </button>
                      </div>

                      {collageResult && (
                        <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
                          <div className="space-y-2">
                            <p className="text-[11px] font-extrabold text-indigo-950">
                              Option A: Instant In-App Collage ({aspect})
                            </p>
                            <img
                              src={fileUrl(collageResult.collagePath, collageResult.collagePath)}
                              alt="Generated diagonal brush collage"
                              className="w-full max-h-64 object-contain rounded-lg border border-slate-200 bg-white"
                            />
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => useCollageInRenderer(collageResult.collagePath)}
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1.5 text-[11px] font-extrabold text-white transition"
                              >
                                <PenTool className="h-3 w-3" />
                                Load Into Studio (Scene-by-Scene) →
                              </button>
                              <a
                                href={fileUrl(collageResult.collagePath, "collage-dl")}
                                download="cinema-collage.png"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3 w-3" />
                              </a>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <p className="text-[11px] font-extrabold text-slate-900">
                              Option B: Blurry MP4? Send Clean 2×2 Sheet to ChatGPT / Gemini
                            </p>
                            <img
                              src={fileUrl(collageResult.referenceSheetPath, collageResult.referenceSheetPath)}
                              alt="Numbered 2x2 AI reference sheet"
                              className="w-full max-h-64 object-contain rounded-lg border border-slate-200 bg-white"
                            />
                            <div className="flex flex-wrap gap-1.5">
                              <a
                                href={fileUrl(collageResult.referenceSheetPath, "sheet-dl")}
                                download="4-frame-ai-reference-sheet.png"
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-white"
                              >
                                <Download className="h-3 w-3" />
                                Download Sheet
                              </a>
                              <button
                                type="button"
                                onClick={() => void copyText(collageResult.oilPaintPrompt, "oil_prompt")}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                              >
                                {copiedKey === "oil_prompt" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                Copy Oil-Paint Prompt
                              </button>
                              <button
                                type="button"
                                onClick={() => void copyText(collageResult.doodlePrompt, "doodle_prompt")}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                              >
                                {copiedKey === "doodle_prompt" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                Copy Doodle Prompt
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            )}

            {/* Tab 2: Flipbook, Desk-Card & 2D Stickman Studio */}
            {activeStudioTab === "flipbook" && (
            <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-amber-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Flipbook &amp; Desk-Card Animator (Dance / Walk on Paper)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFlipbookStudio((v) => !v)}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 transition"
                >
                  {showFlipbookStudio ? "Hide Flipbook" : "Open Flipbook Animator"}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Convert a dance / action clip (Chammak Challo Desk-Cards or Handheld Flipbook Pad) OR a ChatGPT multi-pose sheet into animated hand-drawn paper pages with MediaPipe subject isolation.
              </p>

              {showFlipbookStudio && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  {/* Dedicated Project Name (saves cleanly under cinemascenescetch channel) */}
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2">
                    <label className="text-[11px] font-extrabold text-amber-950 shrink-0">
                      Project Name:
                    </label>
                    <input
                      type="text"
                      value={songOrMovie}
                      onChange={(e) => setSongOrMovie(e.target.value)}
                      placeholder="e.g. Ala Bolelo Dance (auto-filled on video upload)"
                      className="flex-1 min-w-[200px] rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
                    />
                    <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-full px-2 py-0.5 shrink-0">
                      cinemascenescetch
                    </span>
                  </div>
                  {/* Source Type Tabs */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFlipSourceType("video");
                        setFlipIsolateSubject(true);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                        flipSourceType === "video"
                          ? "bg-amber-600 text-white border-amber-600"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      🎬 From Video Clip (Auto Cards)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFlipSourceType("grid");
                        setFlipIsolateSubject(false);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                        flipSourceType === "grid"
                          ? "bg-amber-600 text-white border-amber-600"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      🧩 From Multi-Pose Action Grid (3×2 / 4×2)
                    </button>
                  </div>

                  {flipSourceType === "video" ? (
                    <div className="space-y-2.5 rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3">
                      <label className="cursor-pointer flex items-center gap-2.5">
                        <input
                          type="file"
                          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            setFlipVideoFile(f);
                            setFlipPreviewPath(null);
                            setFlipProbedVideo(null);
                            resetDetectedShots();
                            if (f) void probeFlipbookVideo(f, false);
                          }}
                        />
                        <div className="h-9 w-9 rounded-lg bg-white border border-amber-200 flex items-center justify-center shrink-0">
                          {flipProbing ? (
                            <RefreshCw className="h-4 w-4 text-amber-600 animate-spin" />
                          ) : (
                            <Upload className="h-4 w-4 text-amber-600" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {flipProbing
                              ? "Reading video duration & extracting audio MP3…"
                              : flipVideoFile
                              ? `Selected Video: ${flipVideoFile.name}`
                              : flipProbedVideo
                              ? `Loaded: ${flipProbedVideo.filename}`
                              : extractedVideo?.sourceVideoPath
                              ? "Ready: Using Step 0 Video (or click to pick another MP4)"
                              : "Click to Upload Dance / Action Clip (MP4 / MOV / WEBM)"}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {flipProbedVideo
                              ? `Detected ${flipProbedVideo.durationSeconds.toFixed(1)}s · ${flipProbedVideo.width}×${flipProbedVideo.height} · ${
                                  flipProbedVideo.hasAudio ? "Audio extracted below" : "No audio track"
                                } · Preview on right →`
                              : "Auto-fills Start/End duration, extracts MP3 audio, and opens Source Video preview on the right."}
                          </p>
                        </div>
                      </label>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                            Trim Start (sec)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            value={flipStartSec}
                            onChange={(e) => {
                              setFlipStartSec(Math.max(0, Number(e.target.value) || 0));
                              resetDetectedShots();
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                            Trim End (sec)
                          </label>
                          <input
                            type="number"
                            min={2}
                            step={0.1}
                            value={flipEndSec}
                            onChange={(e) => {
                              setFlipEndSec(Math.max(flipStartSec + 1, Number(e.target.value) || 8));
                              resetDetectedShots();
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <label className="block text-[10px] font-bold text-slate-700">
                              Flip Speed ({flipFps} fps)
                            </label>
                            <div className="flex items-center gap-1">
                              {[5, 10].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => {
                                    setFlipFps(preset);
                                    resetDetectedShots();
                                  }}
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition ${
                                    flipFps === preset
                                      ? "bg-amber-600 text-white"
                                      : "bg-amber-100 text-amber-800 hover:bg-amber-200"
                                  }`}
                                >
                                  {preset} fps
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={14}
                            value={flipFps}
                            onChange={(e) => {
                              setFlipFps(Number(e.target.value));
                              resetDetectedShots();
                            }}
                            className="w-full accent-amber-600 mt-1"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                            Trim Watermark ({flipCropBottomPercent}%)
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={22}
                            value={flipCropBottomPercent}
                            onChange={(e) => {
                              setFlipCropBottomPercent(Number(e.target.value));
                              resetDetectedShots();
                            }}
                            className="w-full accent-amber-600 mt-1.5"
                          />
                        </div>
                      </div>

                      {/* Live Output Timing Breakdown */}
                      {(() => {
                        const sliceDur = Math.max(1, flipEndSec - flipStartSec);
                        const introDur =
                          flipIncludeIntro && flipStyle !== "solo_stickman"
                            ? flipStyle === "desk_cards"
                              ? 4.3
                              : flipStyle === "cutout_puppets"
                              ? 6.0
                              : 1.85
                            : 0;
                        const holdDur = 1.0;
                        const totalOut = sliceDur + introDur + holdDur;
                        const srcAudDur = flipProbedVideo?.audioDurationSeconds;
                        const audioShorter =
                          flipAudioMode !== "mute" &&
                          flipAudioMode !== "paper_asmr" &&
                          typeof srcAudDur === "number" &&
                          srcAudDur + 0.2 < totalOut;
                        return (
                          <div className="rounded-lg border border-amber-200 bg-white px-2.5 py-2 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                              <span className="font-bold text-slate-700">
                                ⏱ Clip: <span className="text-slate-900">{sliceDur.toFixed(1)}s</span>
                                {" + "}Hook: <span className="text-amber-800">{introDur.toFixed(2)}s</span>
                                {" + "}Hold: <span className="text-slate-900">{holdDur.toFixed(1)}s</span>
                              </span>
                              <span className="font-extrabold text-amber-950 bg-amber-100 px-2 py-0.5 rounded-full">
                                Total MP4: {totalOut.toFixed(1)}s
                              </span>
                            </div>
                            {audioShorter && (
                              <p className="text-[9.5px] font-medium text-sky-800 bg-sky-50 border border-sky-200 rounded px-2 py-1">
                                ℹ Info (not an error): Source song is {srcAudDur?.toFixed(1)}s, while the output MP4 is {totalOut.toFixed(1)}s (includes {introDur.toFixed(1)}s Opening Hook + {holdDur.toFixed(1)}s Hold). Pick &ldquo;Sync song to Card #1&rdquo; to match beats, or adjust speed/audio in Video Editor.
                              </p>
                            )}
                          </div>
                        );
                      })()}

                      {/* Separate Extracted MP3 Audio Player & Download */}
                      {flipProbedVideo?.audioPath && (
                        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-2.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-extrabold text-indigo-950 flex items-center gap-1.5">
                              <Music className="h-3.5 w-3.5 text-indigo-600" />
                              Extracted Audio ({flipProbedVideo.audioDurationSeconds?.toFixed(1) ?? "?"}s)
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={flipExtractingTrimAudio}
                                onClick={() => void probeFlipbookVideo(null, true)}
                                className="rounded-md border border-indigo-200 bg-white hover:bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800 disabled:opacity-50"
                              >
                                {flipExtractingTrimAudio ? "Trimming…" : "Re-Extract Trimmed MP3"}
                              </button>
                              <a
                                href={fileUrl(flipProbedVideo.audioPath, `${flipProbedVideo.audioPath}-${flipProbedVideo.audioDurationSeconds}`)}
                                download={flipProbedVideo.audioFilename || "song_audio.mp3"}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-700 px-2 py-0.5 text-[10px] font-bold text-white"
                              >
                                <Download className="h-3 w-3" />
                                Download MP3
                              </a>
                            </div>
                          </div>
                          <audio
                            controls
                            src={fileUrl(flipProbedVideo.audioPath, `${flipProbedVideo.audioPath}-${flipProbedVideo.audioDurationSeconds}`)}
                            className="w-full h-8"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3">
                      {/* Step A: Upload / Evaluate Dance Video Frame-by-Frame -> Numbered Reference Sheet + AI Prompt */}
                      {(() => {
                        const totalPoses = flipGridCols * flipGridRows;
                        const activeVidName =
                          flipPoseVideoFile?.name ||
                          flipVideoFile?.name ||
                          (extractedVideo?.sourceVideoPath ? "Using Step 0 Song Video" : null);
                        const styleDesc =
                          flipArtStyle === "pencil_ink"
                            ? "clean crisp black fine-liner ink line-art with light pencil cross-hatching on PURE SOLID WHITE paper (#FFFFFF), NO heavy shadows"
                            : flipArtStyle === "color_pencil"
                            ? "hand-drawn colored-pencil sketch illustration with warm diagonal pencil strokes and crisp dark graphite outlines on PURE SOLID WHITE paper (#FFFFFF)"
                            : flipArtStyle === "oil_paint"
                            ? "luminous hand-painted oil-paint & brush illustration with rich costume colors, clean fine ink outlines on PURE SOLID WHITE paper (#FFFFFF)"
                            : flipArtStyle === "oil_paint_warm"
                            ? "luminous warm-toned hand-painted oil-paint portrait illustration with radiant natural skin tones, soft fine ink outlines on PURE SOLID WHITE paper (#FFFFFF)"
                            : flipArtStyle === "oil_paint_gfpgan"
                            ? "crisp high-detail luminous oil-paint portrait illustration with sharp restored facial features and rich costume colors on PURE SOLID WHITE paper (#FFFFFF)"
                            : flipArtStyle === "paper_sketch_blank"
                            ? "minimal 5-color hand-drawn alcohol-marker paper sketch with flat colors, solid black hair, clean blank peach face (no eyes/nose/mouth), uniform face/hand skin tone, and bold smooth black fineliner outlines on PURE SOLID WHITE paper (#FFFFFF)"
                            : "Chammak Challo viral flipbook style: bold crisp black ink outlines with vibrant flat cel-marker colors (no muddy film shadows, PURE SOLID WHITE #FFFFFF background)";
                        const fallbackPrompt = [
                          poseGridAnalysis
                            ? `Using the attached numbered #1 to #${totalPoses} reference video frames in exact order, recreate ONLY those exact poses as ONE clean ${flipGridCols} columns × ${flipGridRows} rows (${totalPoses}-frame) full-body flipbook sprite sheet on a PURE SOLID WHITE background (#FFFFFF).`
                            : `Create a clean ${flipGridCols} columns × ${flipGridRows} rows (${totalPoses} sequential poses) full-body animation flipbook sprite grid on a PURE SOLID WHITE background (#FFFFFF).`,
                          `Character & Outfit: ${
                            flipPosePromptSubject.trim() ||
                            songOrMovie.trim() ||
                            "Match exact actor face, hairstyle & outfit from your reference frames"
                          }. Keep the EXACT same face, hair, outfit & full head-to-toe body with generous white space in every cell.`,
                          ...(poseGridAnalysis?.poses?.length
                            ? poseGridAnalysis.poses.map(
                                (p) => `  - Cell #${p.index} (${p.timestampSec.toFixed(1)}s): ${p.motionDescription}`
                              )
                            : [
                                `Show ${totalPoses} smooth step-by-step consecutive dance/walking motion poses flowing left-to-right from top row (#1) to bottom-right (#${totalPoses}).`,
                              ]),
                          `Art Style: ${styleDesc}. STRICTLY NO grid borders, NO numbers, NO captions, NO watermarks.`,
                        ].join("\n");
                        const finalPrompt =
                          poseGridAnalysis &&
                          poseGridAnalysis.cols === flipGridCols &&
                          poseGridAnalysis.rows === flipGridRows &&
                          !flipPosePromptSubject.trim()
                            ? poseGridAnalysis.chatGptPrompt
                            : fallbackPrompt;

                        return (
                          <div className="rounded-xl border border-amber-200 bg-white p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-extrabold text-amber-950 flex items-center gap-1.5">
                                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                                Step A: Evaluate Video Frame-by-Frame → Build {flipGridCols}×{flipGridRows} ChatGPT Sheet &amp; Prompt
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFlipGridCols(3);
                                    setFlipGridRows(2);
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                    flipGridCols === 3 && flipGridRows === 2
                                      ? "bg-amber-600 text-white border-amber-600"
                                      : "bg-slate-50 text-slate-600 border-slate-200"
                                  }`}
                                >
                                  3×2 (6 poses)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFlipGridCols(4);
                                    setFlipGridRows(2);
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                    flipGridCols === 4 && flipGridRows === 2
                                      ? "bg-amber-600 text-white border-amber-600"
                                      : "bg-slate-50 text-slate-600 border-slate-200"
                                  }`}
                                >
                                  4×2 (8 poses)
                                </button>
                              </div>
                            </div>

                            {/* Video Upload + Time Range + Evaluate Button */}
                            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                              <label className="cursor-pointer flex items-center gap-2 flex-1 min-w-[180px]">
                                <input
                                  type="file"
                                  accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] || null;
                                    setFlipPoseVideoFile(f);
                                    setPoseGridAnalysis(null);
                                  }}
                                />
                                <div className="h-8 w-8 rounded-md bg-white border border-amber-200 flex items-center justify-center shrink-0">
                                  <Film className="h-4 w-4 text-amber-600" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-[11px] font-bold text-slate-900 truncate">
                                    {activeVidName
                                      ? `Video: ${activeVidName}`
                                      : "Click to Upload Dance / Action Video (MP4)"}
                                  </p>
                                  <p className="text-[9px] text-slate-500">
                                    Extracts {totalPoses} real sequential frames between Start–End sec
                                  </p>
                                </div>
                              </label>

                              <div className="flex items-center gap-1.5">
                                <div className="w-16">
                                  <label className="block text-[9px] font-bold text-slate-600">Start (s)</label>
                                  <input
                                    type="number"
                                    min={0}
                                    step={0.5}
                                    value={flipStartSec}
                                    onChange={(e) => setFlipStartSec(Math.max(0, Number(e.target.value) || 0))}
                                    className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-900"
                                  />
                                </div>
                                <div className="w-16">
                                  <label className="block text-[9px] font-bold text-slate-600">End (s)</label>
                                  <input
                                    type="number"
                                    min={2}
                                    step={0.5}
                                    value={flipEndSec}
                                    onChange={(e) =>
                                      setFlipEndSec(Math.max(flipStartSec + 1.5, Number(e.target.value) || 8))
                                    }
                                    className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-900"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={evaluatingPoseGrid}
                                  onClick={() => void evaluateVideoForPoseGrid()}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1.5 text-[10px] font-extrabold text-white transition disabled:opacity-50 mt-2.5"
                                >
                                  {evaluatingPoseGrid ? (
                                    <RefreshCw className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-3 w-3" />
                                  )}
                                  {evaluatingPoseGrid
                                    ? `Evaluating ${totalPoses} Frames...`
                                    : `Evaluate ${totalPoses} Video Frames`}
                                </button>
                              </div>
                            </div>

                            {/* Evaluated Numbered Video Reference Sheet Preview + Pose Notes */}
                            {poseGridAnalysis && (
                              <div className="grid gap-2.5 sm:grid-cols-2 rounded-lg border border-emerald-200 bg-emerald-50/40 p-2">
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-extrabold text-emerald-900">
                                      1. Video Reference Sheet ({poseGridAnalysis.cols}×{poseGridAnalysis.rows})
                                    </span>
                                    <a
                                      href={fileUrl(poseGridAnalysis.referenceSheetPath, "pose-ref-dl")}
                                      download={`video-pose-reference-${poseGridAnalysis.cols}x${poseGridAnalysis.rows}.png`}
                                      className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-0.5 text-[9px] font-bold text-white hover:bg-slate-800"
                                    >
                                      <Download className="h-2.5 w-2.5" />
                                      Download Sheet PNG
                                    </a>
                                  </div>
                                  <img
                                    src={fileUrl(poseGridAnalysis.referenceSheetPath, poseGridAnalysis.referenceSheetPath)}
                                    alt="Evaluated video poses reference sheet"
                                    className="w-full max-h-44 object-contain rounded border border-emerald-200 bg-white"
                                  />
                                </div>

                                <div className="space-y-1 text-[10px]">
                                  <p className="font-extrabold text-emerald-900">
                                    {poseGridAnalysis.usedAiVision
                                      ? "✓ AI Evaluated Frame-by-Frame:"
                                      : `✓ Extracted ${poseGridAnalysis.poses.length} Timed Poses:`}
                                  </p>
                                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                                    {poseGridAnalysis.poses.map((p) => (
                                      <div
                                        key={p.index}
                                        className="rounded border border-emerald-200/80 bg-white px-2 py-1 text-[9px] text-slate-700 leading-snug"
                                      >
                                        <span className="font-extrabold text-emerald-800">
                                          #{p.index} ({p.timestampSec.toFixed(1)}s):
                                        </span>{" "}
                                        {p.motionDescription}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Editable Character & Motion Override + Copy Prompt Button */}
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={flipPosePromptSubject}
                                onChange={(e) => setFlipPosePromptSubject(e.target.value)}
                                placeholder="Auto-filled after Evaluate Video Frames (or type actor + outfit + dance step manually)"
                                className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-900 focus:border-amber-400 focus:bg-white focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => copyText(finalPrompt, "flip_grid_prompt")}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[10px] font-bold text-white transition shrink-0"
                              >
                                {copiedKey === "flip_grid_prompt" ? (
                                  <Check className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {copiedKey === "flip_grid_prompt"
                                  ? "Copied Grid Prompt!"
                                  : `Copy ${flipGridCols}×${flipGridRows} ChatGPT Prompt`}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-500 leading-relaxed">
                              <b>How to use:</b> ① Click <b>Evaluate Video Frames</b> &amp; download the Reference Sheet PNG → ② Upload that PNG into ChatGPT + paste Prompt → ③ Download ChatGPT&apos;s white-paper drawing &amp; upload below in Step B!
                            </p>
                          </div>
                        );
                      })()}

                      <label className="cursor-pointer flex items-center gap-2.5 pt-1">
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            setFlipGridFile(f);
                            setFlipPreviewPath(null);
                          }}
                        />
                        <div className="h-9 w-9 rounded-lg bg-white border border-amber-200 flex items-center justify-center shrink-0">
                          <ImageIcon className="h-4 w-4 text-amber-600" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {flipGridFile
                              ? `Step B Loaded: ${flipGridFile.name}`
                              : `Step B: Upload Your ${flipGridCols}×${flipGridRows} ChatGPT Pose Sheet Here`}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Slices all {flipGridCols * flipGridRows} drawings onto separate numbered paper cards &amp; flips them like animation!
                          </p>
                        </div>
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                        <div className="rounded-lg bg-white/80 border border-amber-200/70 p-2">
                          <label className="block text-[10px] font-extrabold text-slate-800">
                            Frames Across (Columns)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={6}
                            value={flipGridCols}
                            onChange={(e) => setFlipGridCols(Math.max(2, Math.min(6, Number(e.target.value) || 3)))}
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900 mt-1"
                          />
                          <p className="text-[9px] text-slate-500 mt-1">
                            How many drawings sit side-by-side left-to-right in 1 row (e.g. 3).
                          </p>
                        </div>
                        <div className="rounded-lg bg-white/80 border border-amber-200/70 p-2">
                          <label className="block text-[10px] font-extrabold text-slate-800">
                            Rows Down
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={6}
                            value={flipGridRows}
                            onChange={(e) => setFlipGridRows(Math.max(1, Math.min(6, Number(e.target.value) || 2)))}
                            className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900 mt-1"
                          />
                          <p className="text-[9px] text-slate-500 mt-1">
                            How many rows top-to-bottom ({flipGridCols}×{flipGridRows} = {flipGridCols * flipGridRows} total cards).
                          </p>
                        </div>
                        <div className="rounded-lg bg-white/80 border border-amber-200/70 p-2">
                          <div className="flex items-center justify-between">
                            <label className="block text-[10px] font-extrabold text-slate-800">
                              Flip Speed ({flipFps} cards/sec)
                            </label>
                            <div className="flex items-center gap-1">
                              {[5, 8, 10].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => setFlipFps(preset)}
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition ${
                                    flipFps === preset
                                      ? "bg-amber-600 text-white"
                                      : "bg-amber-100 text-amber-800 hover:bg-amber-200"
                                  }`}
                                >
                                  {preset} fps
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={12}
                            value={flipFps}
                            onChange={(e) => setFlipFps(Number(e.target.value))}
                            className="w-full accent-amber-600 mt-1.5"
                          />
                          <p className="text-[9px] text-slate-500 mt-1">
                            5 = slow · 8 = smooth · 10 = crisp dance (~
                            {(
                              Math.max(3, (flipGridCols * flipGridRows * 3) / Math.max(2, flipFps)) +
                              (flipIncludeIntro
                                ? flipStyle === "desk_cards"
                                  ? 4.3
                                  : flipStyle === "cutout_puppets"
                                  ? 6.0
                                  : 1.1
                                : 0) +
                              1.0
                            ).toFixed(1)}
                            s total MP4).
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Flipbook Staging, Art Style & Audio Controls */}
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Flipbook Staging</label>
                      <select
                        value={flipStyle}
                        onChange={(e) => {
                          const nextStyle = e.target.value as
                            | "desk_cards"
                            | "thumb_flip"
                            | "cutout_puppets"
                            | "solo_stickman";
                          setFlipStyle(nextStyle);
                          if (nextStyle === "solo_stickman") {
                            setFlipArtStyle("stickman");
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                      >
                        <option value="desk_cards">🃏 Desk Cards (L-Marks + Card Spread)</option>
                        <option value="cutout_puppets">✂️ Paper-Cutout Puppets (Kalyani Style)</option>
                        <option value="thumb_flip">👍 Thumb-Flip Pad (Notebook)</option>
                        <option value="solo_stickman">🏃 Solo 2D Stickman (Full Screen MP4)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Sketch Look</label>
                      <select
                        value={flipStyle === "solo_stickman" ? "stickman" : flipArtStyle}
                        onChange={(e) => {
                          const nextArt = e.target.value as
                            | "flat_comic"
                            | "pencil_ink"
                            | "color_pencil"
                            | "oil_paint"
                            | "oil_paint_warm"
                            | "oil_paint_gfpgan"
                            | "paper_sketch_blank"
                            | "stickman";
                          setFlipArtStyle(nextArt);
                          if (nextArt === "stickman" && flipStyle === "cutout_puppets") {
                            setFlipStyle("solo_stickman");
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                      >
                        <option value="flat_comic">🎨 Bold Cartoon / Doodle</option>
                        <option value="oil_paint">🖌️ Oil Paint (Cinema Sketch)</option>
                        <option value="oil_paint_warm">✨ Oil Paint — Warm Face Polish ($0)</option>
                        <option value="oil_paint_gfpgan">💎 Oil Paint + GFPGAN v1.4 Face Restore ($0 Local)</option>
                        <option value="paper_sketch_blank">🗒️ 5-Color Paper Sketch (Blank Face)</option>
                        <option value="stickman">🕺 2D Stickman Animation (5 Styles)</option>
                        <option value="color_pencil">🖍️ Colored Pencil</option>
                        <option value="pencil_ink">✏️ B&amp;W Pencil Ink</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Flipbook Audio</label>
                      <select
                        value={flipAudioMode}
                        onChange={(e) =>
                          setFlipAudioMode(
                            e.target.value as "song_and_flip" | "song_only" | "paper_asmr" | "custom_audio" | "mute"
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                      >
                        <option value="song_and_flip">🎵 Song + Paper Flip ASMR</option>
                        <option value="song_only">🎶 Song Audio Only</option>
                        <option value="paper_asmr">📄 Paper Flip ASMR Only</option>
                        <option value="custom_audio" disabled={!customAudioFile && !customAudioPathInput}>
                          🎧 Selected Custom MP3
                        </option>
                        <option value="mute">🔇 Silent</option>
                      </select>
                    </div>
                  </div>

                  {/* Audio Start Timing & Fine Offset Nudge */}
                  {flipAudioMode !== "mute" && flipAudioMode !== "paper_asmr" && (
                    <div className="grid gap-2 sm:grid-cols-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 items-end">
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                          Audio Start Timing (vs Opening Hook)
                        </label>
                        <select
                          value={flipAudioSyncMode}
                          onChange={(e) =>
                            setFlipAudioSyncMode(e.target.value as "sync_to_dance" | "from_start" | "loop_full")
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800"
                        >
                          <option value="from_start">▶ Start song at 0:00 (plays over Opening Hook)</option>
                          <option value="sync_to_dance">🎯 Sync song to Card #1 (delays by Opening Hook)</option>
                          <option value="loop_full">🔁 Loop audio seamlessly to fill full MP4</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                          Audio Nudge (sec)
                        </label>
                        <input
                          type="number"
                          min={-30}
                          max={30}
                          step={0.1}
                          value={flipAudioOffsetSec}
                          onChange={(e) =>
                            setFlipAudioOffsetSec(
                              Math.max(-30, Math.min(30, Number(e.target.value) || 0))
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-900"
                          title="Negative starts earlier into the song; positive delays song start."
                        />
                      </div>
                    </div>
                  )}

                  {(flipStyle === "solo_stickman" || flipArtStyle === "stickman") && (
                    <div className="w-full rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-extrabold text-emerald-950">
                            🕺 2D Stickman Character Style &amp; Expression
                          </p>
                          <p className="text-[9px] text-emerald-800/80">
                            Uses fast MediaPipe pose tracking — zero face likeness, works in Solo MP4, Thumb-Flip Pad &amp; Desk Cards.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setStickmanShowFace((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-extrabold transition ${
                            stickmanShowFace
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {stickmanShowFace ? "😊 Show Face: ON" : "⚪ Show Face: OFF"}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                        {(
                          [
                            { id: "classic_hollow", label: "1. Classic Hollow", hint: "Bold outline · face toggle" },
                            { id: "cap_mascot", label: "2. Cap Mascot", hint: "Sticker · thumb/fingers" },
                            { id: "hiphop_thin", label: "3. Hip-Hop Thin", hint: "Minimal line · faceless" },
                            { id: "sketch_mannequin", label: "4. Pencil Sketch", hint: "Crosshairs / soft face" },
                            { id: "solid_line", label: "5. Solid Black", hint: "Classic GIF · faceless" },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setStickmanType(st.id)}
                            className={`rounded-lg border px-2.5 py-2 text-left transition ${
                              stickmanType === st.id
                                ? "border-emerald-600 bg-white ring-1 ring-emerald-500/30 text-emerald-950 shadow-xs"
                                : "border-emerald-200/80 bg-white/60 text-slate-700 hover:bg-white"
                            }`}
                          >
                            <span className="block text-[11px] font-extrabold">{st.label}</span>
                            <span className="block text-[9px] text-slate-500 mt-0.5">{st.hint}</span>
                          </button>
                        ))}
                      </div>
                      <p className="text-[9px] text-emerald-900/75">
                        {stickmanType === "hiphop_thin" || stickmanType === "solid_line"
                          ? "Types 3 & 5 stay cleanly faceless to match their minimalist silhouettes."
                          : stickmanType === "sketch_mannequin"
                          ? stickmanShowFace
                            ? "Show Face ON fades the + guide lines lightly and sketches soft eyes + smile."
                            : "Show Face OFF keeps the bold classic + artist construction crosshairs."
                          : stickmanShowFace
                          ? "Show Face ON adds clean animated eyes & smile that gently shift when turning."
                          : "Show Face OFF keeps the classic blank head silhouette."}
                      </p>
                    </div>
                  )}

                  {flipStyle === "cutout_puppets" && flipArtStyle !== "stickman" && (
                    <div className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-extrabold text-slate-900">
                          🎬 Studio Stage Backdrop &amp; Lighting
                        </p>
                        <p className="text-[9px] text-slate-500">
                          Warm Neutral Spotlight makes every costume color pop; Indigo Studio gives a deep cool contrast.
                        </p>
                      </div>
                      <select
                        value={flipStudioBg}
                        onChange={(e) => setFlipStudioBg(e.target.value as "warm_spotlight" | "indigo_studio")}
                        className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800"
                      >
                        <option value="warm_spotlight">✨ Warm Softbox Spotlight (All Costumes)</option>
                        <option value="indigo_studio">💜 Indigo Studio (Cool Contrast)</option>
                      </select>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {!(flipStyle === "solo_stickman" || flipArtStyle === "stickman") && (
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 flex-1">
                      <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={flipIsolateSubject}
                          onChange={(e) => setFlipIsolateSubject(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 mt-0.5 shrink-0"
                        />
                        <span className="leading-tight">
                          <span className="block text-[11px] font-bold text-slate-800">
                            ✂️ Erase Movie Background (Cutout)
                          </span>
                          <span className="block text-[9px] text-slate-500 mt-0.5">
                            ON = removes video scenery onto white paper. OFF = keeps white ChatGPT sheets clean.
                          </span>
                        </span>
                      </label>
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2">
                        <label className="block text-[11px] font-bold text-slate-800 mb-1">
                          🌸 Character Face Style (Claim-Safe)
                        </label>
                        <select
                          value={flipFaceStyle}
                          disabled={flipArtStyle === "paper_sketch_blank"}
                          onChange={(e) =>
                            setFlipFaceStyle(e.target.value as "drawn" | "ghibli_painted" | "minimal_clean")
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-800 disabled:opacity-60"
                        >
                          <option value="drawn">✏️ Drawn Video Face (Default)</option>
                          <option value="ghibli_painted">🎨 Ghibli / Painted Character (No Likeness)</option>
                          <option value="minimal_clean">🛡️ Smooth Painted Silhouette (No Face)</option>
                        </select>
                        <span className="block text-[9px] text-slate-500 mt-1">
                          {flipArtStyle === "paper_sketch_blank"
                            ? "Locked to clean flat blank face matching neck & arms (5-Color Paper Sketch)."
                            : "Keeps dance & hair while painting a stylized non-claimable character face."}
                        </span>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2">
                        <label className="block text-[11px] font-bold text-slate-800 mb-1">
                          👗 Costume Color Remap
                        </label>
                        <select
                          value={flipCostumePalette}
                          onChange={(e) =>
                            setFlipCostumePalette(
                              e.target.value as
                                | "original"
                                | "emerald_gold"
                                | "crimson_rose"
                                | "royal_violet"
                                | "warm_saffron"
                                | "peacock_teal"
                            )
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-800"
                        >
                          <option value="original">🎞️ Original Video Outfit Colors</option>
                          <option value="emerald_gold">💚 Royal Emerald &amp; Gold</option>
                          <option value="crimson_rose">❤️ Ruby Crimson &amp; Gold</option>
                          <option value="royal_violet">💜 Royal Violet &amp; Copper</option>
                          <option value="warm_saffron">🧡 Marigold Saffron &amp; Maroon</option>
                          <option value="peacock_teal">🩵 Peacock Teal &amp; Coral</option>
                        </select>
                        <span className="block text-[9px] text-slate-500 mt-1">
                          Changes dress colors across every frame while keeping skin &amp; hair natural.
                        </span>
                      </div>
                      <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={flipIncludeIntro}
                          onChange={(e) => setFlipIncludeIntro(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 mt-0.5 shrink-0"
                        />
                        <span className="leading-tight">
                          <span className="block text-[11px] font-bold text-slate-800">
                            {flipStyle === "cutout_puppets"
                              ? "✋ Cut, Scrap-Slide & Cutout Table Intro (~6.0s)"
                              : flipStyle === "thumb_flip"
                              ? "👍 Desk Cover + Pick-Up + Pause Intro (~1.85s)"
                              : "🃏 Draw + Side-View 50-Card Spread (~4.3s)"}
                          </span>
                          <span className="block text-[9px] text-slate-500 mt-0.5">
                            {flipStyle === "cutout_puppets"
                              ? "Varied cards -> knife cut + scrap slide up -> cutout table -> hand stack."
                              : flipStyle === "thumb_flip"
                              ? "Book sits on wood desk -> hand reaches & lifts -> right thumb settles before flips."
                              : "Draws Card #1, scatters varied cards, then oblique 6-set oak tabletop."}
                          </span>
                        </span>
                      </label>
                    </div>
                    )}

                  {flipStyle === "thumb_flip" && (
                    <div className="w-full rounded-xl border border-amber-200 bg-amber-50/40 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-amber-950">
                          ✍️ Printed Page Lyrics &amp; Book Size (Flippist / Daytona Style)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={flipPadShape}
                            onChange={(e) => setFlipPadShape(e.target.value as "wide_horizontal" | "tall_portrait")}
                            className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-800"
                          >
                            <option value="wide_horizontal">📖 Horizontal Classic Pad (Wide)</option>
                            <option value="tall_portrait">📓 Tall Portrait Notebook</option>
                          </select>
                          {flipSourceType === "video" && (
                            <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={flipCoverPhotoHook}
                                onChange={(e) => setFlipCoverPhotoHook(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600"
                              />
                              <span>📸 Real Movie Photo on Card #1 Cover</span>
                            </label>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setFlipPageLyrics(
                                "0-1.85: GUESS THIS CLASSIC!\n1.85-4.5: Venmathi venmathiye nillu\n4.5-7.5: Nee vaanathu megathukku sollu"
                              )
                            }
                            className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100 transition"
                          >
                            Fill Sample Lyrics
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={3}
                        value={flipPageLyrics}
                        onChange={(e) => setFlipPageLyrics(e.target.value)}
                        placeholder={"Add song lyrics or captions printed cleanly on top of the flipping paper pages (e.g.\n0-1.1: GUESS THIS SONG!\n1.1-4.0: Venmathi venmathiye nillu\n4.0-8.0: Nee vaanathu megathukku sollu\n— or leave blank for clean art pages)"}
                        className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}

                  {flipSourceType === "video" &&
                    !(flipStyle === "solo_stickman" || flipArtStyle === "stickman") &&
                    (flipIsolateSubject || flipStyle === "cutout_puppets") && (
                    <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-extrabold text-slate-900">
                            🎯 Cutout Tracking Method
                          </p>
                          <p className="text-[9px] text-slate-500">
                            Classic Auto needs no clicks; SAM 2 Click-Tracked follows the dancer you click across each camera shot cleanly.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setFlipIsolationBackend("sam2")}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                              flipIsolationBackend === "sam2"
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            SAM 2 Click-Tracked (Default)
                          </button>
                          <button
                            type="button"
                            onClick={() => setFlipIsolationBackend("legacy")}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                              flipIsolationBackend === "legacy"
                                ? "bg-slate-900 text-white border-slate-900"
                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            Classic Auto (Backup)
                          </button>
                        </div>
                      </div>

                      {flipIsolationBackend === "sam2" && (
                        <div className="space-y-2 border-t border-slate-200 pt-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[10px] text-slate-700">
                              <b>Step 1:</b> Detect camera cuts → <b>Step 2:</b> Click the lead dancer once in each shot below.
                            </p>
                            <button
                              type="button"
                              disabled={detectingShots || flipRendering}
                              onClick={() => void detectFlipbookShotsUi()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1 text-[10px] font-extrabold text-white transition disabled:opacity-50"
                            >
                              {detectingShots ? (
                                <>
                                  <RefreshCw className="h-3 w-3 animate-spin" />
                                  Detecting Shots...
                                </>
                              ) : (
                                <>
                                  <Sparkles className="h-3 w-3" />
                                  {detectedShotsResult ? "Re-Detect Shots" : "Detect Camera Shots"}
                                </>
                              )}
                            </button>
                          </div>

                          {detectedShotsResult && detectedShotsResult.shots.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-emerald-900">
                                Found {detectedShotsResult.shots.length} shot(s) ({detectedShotsResult.frameCount} cards) · Clicked{" "}
                                {
                                  detectedShotsResult.shots.filter((s) => {
                                    const c = sam2ClicksByShot[s.shotIndex];
                                    return Boolean(c && (c.skip || (typeof c.xNorm === "number" && typeof c.yNorm === "number")));
                                  }).length
                                }
                                /{detectedShotsResult.shots.length}
                              </p>
                              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                                {detectedShotsResult.shots.map((shot) => {
                                  const ck = sam2ClicksByShot[shot.shotIndex];
                                  const hasPoint = Boolean(ck && !ck.skip && typeof ck.xNorm === "number");
                                  const isSkipped = Boolean(ck?.skip);
                                  return (
                                    <div
                                      key={shot.shotIndex}
                                      className={`rounded-lg border p-1.5 bg-white space-y-1 ${
                                        isSkipped
                                          ? "border-slate-300 opacity-60"
                                          : hasPoint
                                          ? "border-emerald-500 ring-1 ring-emerald-400"
                                          : "border-amber-300"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-1 text-[9px] font-bold text-slate-700">
                                        <span>
                                          Shot #{shot.shotIndex + 1} ({shot.startSec.toFixed(1)}–{shot.endSec.toFixed(1)}s)
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setSam2ClicksByShot((prev) => ({
                                              ...prev,
                                              [shot.shotIndex]: {
                                                xNorm: prev[shot.shotIndex]?.xNorm ?? 0.5,
                                                yNorm: prev[shot.shotIndex]?.yNorm ?? 0.45,
                                                skip: !prev[shot.shotIndex]?.skip,
                                              },
                                            }))
                                          }
                                          className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                                        >
                                          {isSkipped ? "Include" : "Skip"}
                                        </button>
                                      </div>
                                      <div
                                        className="relative w-full max-h-56 overflow-hidden rounded border border-slate-200 bg-slate-900 cursor-crosshair select-none mx-auto"
                                        style={{ aspectRatio: `${Math.max(1, shot.width)} / ${Math.max(1, shot.height)}` }}
                                        onClick={(e) => {
                                          const rect = e.currentTarget.getBoundingClientRect();
                                          const xNorm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                                          const yNorm = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
                                          setSam2ClicksByShot((prev) => ({
                                            ...prev,
                                            [shot.shotIndex]: { xNorm, yNorm, skip: false },
                                          }));
                                        }}
                                      >
                                        <img
                                          src={fileUrl(shot.previewImagePath, `shot-${shot.shotIndex}`)}
                                          alt={`Shot ${shot.shotIndex + 1} first frame`}
                                          draggable={false}
                                          className="w-full h-full object-fill pointer-events-none"
                                        />
                                        {hasPoint && ck && (
                                          <div
                                            className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                                            style={{
                                              left: `${ck.xNorm * 100}%`,
                                              top: `${ck.yNorm * 100}%`,
                                            }}
                                          >
                                            <div className="h-4 w-4 rounded-full bg-emerald-500 border-2 border-white shadow-md" />
                                          </div>
                                        )}
                                      </div>
                                      <p className="text-[9px] text-center font-semibold text-slate-600">
                                        {isSkipped
                                          ? "Skipped"
                                          : hasPoint
                                          ? "✓ Dancer selected"
                                          : "Click dancer above"}
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={flipPreviewing || flipRendering}
                        onClick={() => void runFlipbook(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 transition disabled:opacity-50"
                      >
                        <Eye className="h-3.5 w-3.5 text-slate-600" />
                        {flipPreviewing ? "Previewing..." : "Preview 4 Cards"}
                      </button>
                      <button
                        type="button"
                        disabled={flipRendering || flipPreviewing}
                        onClick={() => void runFlipbook(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50"
                      >
                        {flipRendering ? (
                          <>
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            Running ({flipJob?.progressPercent ?? 0}%)...
                          </>
                        ) : (
                          <>
                            <BookOpen className="h-3.5 w-3.5" />
                            Create Flipbook MP4 ({exportResLabel})
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Dedicated Flipbook Background Progress & Success/Failure Alerts */}
                  {flipJob && isFlipJobActive(flipJob.status) && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <RefreshCw className="h-4 w-4 text-emerald-700 animate-spin shrink-0" />
                          <div>
                            <p className="text-xs font-extrabold text-emerald-950">
                              {flipJob.progress?.stageLabel || "Starting Flipbook Render..."} ·{" "}
                              {flipJob.progressPercent}%
                            </p>
                            <p className="text-[10px] text-emerald-800">
                              {flipJob.progress?.detail || "Preparing background render job..."}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-white border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                            {flipJob.isolationBackend === "sam2" ? "SAM 2" : "Classic Auto"} ·{" "}
                            {flipJob.artStyle.replace(/_/g, " ")} · {flipJob.flipFps} fps ·{" "}
                            {String(Math.floor(flipElapsedSec / 60)).padStart(2, "0")}:
                            {String(flipElapsedSec % 60).padStart(2, "0")}
                          </span>
                          <button
                            type="button"
                            disabled={flipCancelling}
                            onClick={() => void cancelFlipbookRender()}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700 transition disabled:opacity-50"
                          >
                            <X className="h-3 w-3" />
                            {flipCancelling ? "Stopping..." : "Cancel"}
                          </button>
                        </div>
                      </div>
                      <div className="h-2 w-full rounded-full bg-emerald-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 transition-all duration-500"
                          style={{ width: `${Math.max(3, Math.min(100, flipJob.progressPercent))}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-emerald-900/80">
                        Safe to switch tabs or browse other pages — this render keeps running in the background and alerts you when done.
                      </p>
                    </div>
                  )}

                  {flipAlert && (
                    <div
                      role="alert"
                      className={`rounded-xl border p-3 flex items-start justify-between gap-2 ${
                        flipAlert.type === "success"
                          ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                          : flipAlert.type === "error"
                          ? "border-rose-300 bg-rose-50 text-rose-950"
                          : "border-slate-300 bg-slate-50 text-slate-900"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {flipAlert.type === "success" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                        ) : (
                          <AlertTriangle
                            className={`h-4 w-4 mt-0.5 shrink-0 ${
                              flipAlert.type === "error" ? "text-rose-600" : "text-slate-600"
                            }`}
                          />
                        )}
                        <div>
                          <p className="text-xs font-extrabold">{flipAlert.title}</p>
                          <p className="text-[11px] opacity-90">{flipAlert.message}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFlipAlert(null)}
                        className="rounded p-1 hover:bg-black/5 transition"
                        aria-label="Dismiss flipbook alert"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Tab 2 Thumbnail Generator (Dropdown matching Drawing Sketch) */}
                  <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-extrabold text-amber-950">
                        🔥 Thumbnail Style:
                      </span>
                      <select
                        value={flipThumbStyle}
                        onChange={(e) =>
                          setFlipThumbStyle(
                            e.target.value as
                              | "eyes_wip"
                              | "diagonal_split"
                              | "color_spotlight"
                              | "hero_color_bloom"
                          )
                        }
                        className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800"
                      >
                        <option value="diagonal_split">⚡ 45° Diagonal Split (Real ↔ Art/Stickman)</option>
                        <option value="eyes_wip">👁️ Eyes WIP Focus</option>
                        <option value="color_spotlight">🎯 Color Pop Spotlight</option>
                        <option value="hero_color_bloom">🌺 Hero Color Bloom</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={flipThumbLoading || flipRendering || (!flipVideoFile && !flipProbedVideo && !activeVideo)}
                      onClick={() => void generateFlipbookThumbnail()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      {flipThumbLoading ? "Creating Thumbnail…" : "Generate Thumbnail PNG"}
                    </button>
                  </div>

                  {/* Tab 2 Gemini AI YouTube Pack */}
                  <div className="rounded-xl border border-violet-200 bg-violet-50/40 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-extrabold text-violet-950 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                          AI Shorts Pack (Titles, Hashtags &amp; Hook Caption)
                        </p>
                        <p className="text-[9.5px] text-violet-800/80">
                          Uses your server-side Gemini API key from Settings (falls back transparently if offline).
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={flipAiLoading}
                        onClick={() => void generateFlipbookAiPack()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-xs transition disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {flipAiLoading ? "Generating…" : "Generate AI Pack"}
                      </button>
                    </div>
                    {flipAiPack && (
                      <div className="rounded-lg border border-violet-200 bg-white p-2.5 space-y-2 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span
                            className={`text-[9.5px] font-extrabold px-2 py-0.5 rounded-full ${
                              flipAiPack.source === "ai"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {flipAiPack.source === "ai"
                              ? `Live AI · ${flipAiPack.providerId} (${flipAiPack.modelId})`
                              : "Local Template Fallback"}
                          </span>
                          {flipAiPack.notice && (
                            <span className="text-[9.5px] text-amber-800">{flipAiPack.notice}</span>
                          )}
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] font-extrabold text-slate-700">Suggested Titles:</p>
                          {flipAiPack.pack.titles.map((t, ti) => (
                            <div key={ti} className="flex items-center justify-between gap-2 bg-slate-50 rounded px-2 py-1">
                              <span className="text-slate-900 font-semibold">{t}</span>
                              <button
                                type="button"
                                onClick={() => void copyText(t, `fb_title_${ti}`)}
                                className="text-slate-500 hover:text-slate-900 shrink-0"
                                title="Copy title"
                              >
                                {copiedKey === `fb_title_${ti}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2 bg-amber-50 rounded px-2 py-1">
                          <span>
                            <strong className="text-amber-950">Opening Hook Caption:</strong>{" "}
                            {flipAiPack.pack.openingHookCaption}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyText(flipAiPack.pack.openingHookCaption, "fb_hook")}
                            className="text-amber-800 hover:text-amber-950 shrink-0"
                          >
                            {copiedKey === "fb_hook" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 bg-slate-50 rounded px-2 py-1">
                          <span className="truncate text-slate-700">{flipAiPack.pack.hashtags}</span>
                          <button
                            type="button"
                            onClick={() => void copyText(`${flipAiPack.pack.description}\n\n${flipAiPack.pack.hashtags}`, "fb_desc")}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 shrink-0"
                          >
                            {copiedKey === "fb_desc" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            Copy Desc + Tags
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {flipPreviewPath && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-bold text-amber-900">
                          4-Card Preview: {flipPreviewLabel || "Ready"}
                        </p>
                        <span className="text-[10px] text-amber-800">
                          {flipSourceType === "video"
                            ? `Final MP4: ~${(
                                Math.max(1, flipEndSec - flipStartSec) +
                                (flipIncludeIntro && flipStyle !== "solo_stickman"
                                  ? flipStyle === "desk_cards"
                                    ? 4.3
                                    : flipStyle === "cutout_puppets"
                                    ? 6.0
                                    : 1.85
                                  : 0) +
                                1.0
                              ).toFixed(1)}s`
                            : `${flipGridCols * flipGridRows} cards looped ×3`}
                        </span>
                      </div>
                      <img
                        src={fileUrl(flipPreviewPath, `${flipPreviewPath}-${flipPreviewVersion}`)}
                        alt="Flipbook 4-card preview"
                        className="w-full rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
            )}

            {/* Tab 1: Universal Art Prompt & Shorts Pack */}
            {activeStudioTab === "drawing" && (
            <>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-rose-600" />
                  1. ChatGPT / Gemini Image Prompt &amp; YouTube Pack
                </h2>
                <div className="flex items-center gap-1 text-[11px]">
                  {(
                    [
                      { id: "single_scene", label: "Single Scene" },
                      { id: "portrait", label: "Hero Portrait" },
                      { id: "3panel", label: "3-Panel" },
                    ] as const
                  ).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setPanelLayout(l.id)}
                      className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                        panelLayout === l.id
                          ? "bg-rose-600 text-white border-rose-600"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Art Style Selector for Any Sketch Type */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: "color_pencil", label: "🎨 Color Pencil" },
                    { id: "graphite", label: "✏️ B&W Graphite" },
                    { id: "anime_ink", label: "🖌️ Anime / Ink" },
                    { id: "photo_to_sketch", label: "📸 Photo → Sketch" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setArtStyle(s.id)}
                    className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                      artStyle === s.id
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  value={songOrMovie}
                  onChange={(e) => setSongOrMovie(e.target.value)}
                  placeholder="Subject / Movie / Song (e.g. Classic Girl Portrait or Movie Moment)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-rose-400 focus:outline-none"
                />
                <input
                  value={characterFocus}
                  onChange={(e) => setCharacterFocus(e.target.value)}
                  placeholder="Style Focus (e.g. bun hairstyle, soft side profile)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-rose-400 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void generatePromptPack()}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-1.5 text-xs font-bold text-white transition"
              >
                <Sparkles className="h-3.5 w-3.5 text-rose-400" />
                Generate {aspect} Prompt ({artStyle === "photo_to_sketch" ? "Photo Transform" : "AI Art"})
              </button>

              {promptPack && (
                <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-rose-900">
                      {aspect} ChatGPT / Gemini Illustration Prompt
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
                  <p className="text-[11px] text-slate-700 leading-relaxed bg-white p-2 rounded-lg border border-slate-200">
                    {promptPack.imagePrompt}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                      Copy YouTube Pack
                    </button>
                  </div>

                  {/* 3 High-CTR Curiosity WIP Thumbnail Prompts */}
                  {promptPack.thumbnailPrompts && promptPack.thumbnailPrompts.length > 0 && (
                    <div className="mt-2 pt-2.5 border-t border-rose-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-900">
                          🔥 Curiosity WIP Thumbnail Prompts
                        </span>
                        <div className="flex items-center gap-1">
                          {promptPack.thumbnailPrompts.map((tp) => (
                            <button
                              key={tp.id}
                              type="button"
                              onClick={() => setActiveThumbPromptTab(tp.id)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                activeThumbPromptTab === tp.id
                                  ? "bg-rose-600 text-white border-rose-600"
                                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                              }`}
                            >
                              {tp.id === "eyes_wip"
                                ? "1. Eyes WIP"
                                : tp.id === "diagonal_split"
                                ? "2. 45° Split"
                                : tp.id === "color_spotlight"
                                ? "3. Color Pop"
                                : "4. Hero Bloom"}
                            </button>
                          ))}
                        </div>
                      </div>
                      {(() => {
                        const chosen =
                          promptPack.thumbnailPrompts?.find((t) => t.id === activeThumbPromptTab) ||
                          promptPack.thumbnailPrompts?.[0];
                        if (!chosen) return null;
                        return (
                          <div className="space-y-1.5">
                            <p className="text-[10px] font-semibold text-amber-800">{chosen.hookAngle}</p>
                            <p className="text-[11px] text-slate-700 leading-relaxed bg-white p-2 rounded-lg border border-slate-200">
                              {chosen.prompt}
                            </p>
                            <button
                              type="button"
                              onClick={() => copyText(chosen.prompt, `thumb_${chosen.id}`)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:text-rose-900"
                            >
                              {copiedKey === `thumb_${chosen.id}` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              {copiedKey === `thumb_${chosen.id}` ? "Copied Thumbnail Prompt" : `Copy "${chosen.label}" Prompt`}
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Step 2: Upload & Full Drawing Customizer */}
            <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Video className="h-4 w-4 text-rose-600" />
                  2. Upload Image &amp; Render ({exportResLabel})
                </h2>
                <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
                  {selectedFile
                    ? "New Upload Ready"
                    : sourceImagePathInput
                    ? "Collage Ready to Render"
                    : activeProjectId
                    ? "Re-render Saved or Upload New"
                    : "Step 2A: Drop Image Below"}
                </span>
              </div>

              {/* Prominent Drag-and-Drop / Click-to-Upload Dropzone + Primary Render Actions Above the Fold */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0] || null;
                  if (f && f.type.startsWith("image/")) handleFileChange(f);
                }}
                className="rounded-xl border-2 border-dashed border-rose-300 bg-rose-50/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <label className="cursor-pointer flex items-center gap-3 flex-1 min-w-[220px]">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                  />
                  {previewSrc ? (
                    <img
                      src={previewSrc}
                      alt="Selected artwork"
                      className="h-14 w-14 rounded-lg object-cover border border-slate-300 bg-white shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-lg bg-white border border-rose-200 flex items-center justify-center shrink-0">
                      <Upload className="h-5 w-5 text-rose-600" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 truncate">
                      {selectedFile
                        ? `Selected: ${selectedFile.name}`
                        : previewSrc
                        ? "Click or Drop Image Here to Start a New Clip"
                        : "Click or Drag & Drop Image Here (JPG, PNG, WEBP)"}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Uploading any new image automatically creates a fresh Cinema Sketch clip.
                    </p>
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={previewing || rendering || (!selectedFile && !sourceImagePathInput && !activeStill)}
                    onClick={() => void runTracePreview()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 transition disabled:opacity-50"
                  >
                    <Eye className="h-3.5 w-3.5 text-slate-600" />
                    {previewing ? "Tracing…" : "2s Preview"}
                  </button>

                  <button
                    type="button"
                    disabled={rendering || previewing || (!selectedFile && !sourceImagePathInput && !activeStill)}
                    onClick={() => void renderSketchVideo()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50"
                  >
                    {rendering ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        Rendering… ({elapsedSec}s)
                      </>
                    ) : (
                      <>
                        <Video className="h-3.5 w-3.5" />
                        {selectedFile || sourceImagePathInput ? `Create New ${exportResLabel} Clip` : `Render ${exportResLabel} MP4`}
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* How should it be drawn? + Colour Order */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-700">
                    How should it be drawn?
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawMode("pencil_color");
                        setAspect("9:16");
                      }}
                      className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                        drawMode === "pencil_color"
                          ? "border-indigo-700 bg-indigo-700 text-white"
                          : "border-indigo-200 bg-indigo-50/70 text-indigo-900 hover:bg-indigo-100"
                      }`}
                    >
                      ✏️ Pencil then Colour
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawMode("lines_color")}
                      className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                        drawMode === "lines_color"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Lines + Colour
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawMode("lines_only")}
                      className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                        drawMode === "lines_only"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Lines Only
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Colour Reveal Order
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: "subject_first", label: "Subject 1st" },
                        { id: "background_first", label: "BG 1st" },
                        { id: "sweep", label: "Sweep" },
                      ] as const
                    ).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        disabled={drawMode !== "lines_color"}
                        onClick={() => setColorOrder(o.id)}
                        className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition disabled:opacity-40 ${
                          colorOrder === o.id
                            ? "border-rose-600 bg-rose-50 text-rose-900"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Hand / Tool Picker */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700">Hand / Drawing Tool</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {POINTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handlePointerSelect(opt.id)}
                      className={`rounded-xl border px-2.5 py-2 text-center transition ${
                        pointer === opt.id
                          ? "border-rose-600 bg-rose-50 ring-1 ring-rose-500/30 text-rose-950 font-bold"
                          : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold"
                      }`}
                    >
                      <span className="block text-base leading-none mb-1">{opt.badge}</span>
                      <span className="block text-[11px] leading-tight">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Format, Surface, Pen Hold, Fit, Opening Hook, Draw Sequence (3x2 grid so full option text never truncates) */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Format</label>
                  <div className={drawMode === "pencil_color" ? "grid grid-cols-1 gap-1" : "grid grid-cols-3 gap-1"}>
                    {(drawMode === "pencil_color" ? (["9:16"] as const) : (["9:16", "16:9", "1:1"] as const)).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => setAspect(a)}
                        className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                          aspect === a
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      >
                        {drawMode === "pencil_color" ? "9:16 (1080×1920 only)" : a}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Surface</label>
                  <select
                    value={surface}
                    onChange={(e) => handleSurfaceSelect(e.target.value as SurfaceOption)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                  >
                    <option value="paper">Cream Sketchpad</option>
                    <option value="whiteboard">Whiteboard</option>
                    <option value="chalkboard">Chalkboard</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Pen Hold</label>
                  <select
                    value={penHold}
                    onChange={(e) => setPenHold(e.target.value as PenHoldOption)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                  >
                    <option value="light">Light Lines</option>
                    <option value="medium">Balanced</option>
                    <option value="strong">Strong Detail</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Fit</label>
                  <select
                    value={fitMode}
                    onChange={(e) => setFitMode(e.target.value as FitModeOption)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                  >
                    <option value="contain">Full Image</option>
                    <option value="cover">Fill Frame</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Opening Hook (0–3s)</label>
                  <select
                    value={openingHook}
                    onChange={(e) => setOpeningHook(e.target.value as OpeningHookOption)}
                    className="w-full rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs font-bold text-rose-950"
                  >
                    <option value="none">None (Standard)</option>
                    <option value="reverse_erase">1. Option-4 Reverse (3s)</option>
                    <option value="robotic_angles">2. 3-Angle Robotic</option>
                    <option value="confetti_crunch">3. Confetti Crunch (3s)</option>
                    <option value="compare_wipe">4. B&amp;W ↔ Color Wipe (3s)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Draw Sequence</label>
                  <select
                    value={drawSequence}
                    onChange={(e) => setDrawSequence(e.target.value as DrawSequenceOption)}
                    className="w-full rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-xs font-bold text-indigo-950"
                  >
                    <option value="full_bw_then_color">Full B&amp;W → Color</option>
                    <option value="vignette_by_vignette">Scene by Scene (Doodle)</option>
                  </select>
                </div>
              </div>

              {/* Duration Stepper/Slider + Lines/Colour Phase Split + Sound */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2 items-start">
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-700">Length</span>
                        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          Total MP4: {totalOutputSec}s{hookExtraSec > 0 ? ` (${durationSeconds}s + ${hookExtraSec}s hook)` : ""}
                        </span>
                        {extractedVideo && (
                          <button
                            type="button"
                            onClick={() =>
                              setDurationSeconds(Math.max(8, Math.min(120, Math.round(extractedVideo.durationSeconds) - hookExtraSec)))
                            }
                            className="rounded-full bg-indigo-100 hover:bg-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-800 transition"
                            title="Match draw duration so Total MP4 matches your extracted song clip"
                          >
                            Match Song ({Math.round(extractedVideo.durationSeconds)}s)
                          </button>
                        )}
                      </div>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDurationSeconds((d) => Math.max(8, d - 5))}
                          className="p-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="text-xs font-extrabold text-slate-900 min-w-[44px] text-center">
                          {durationSeconds}s
                        </span>
                        <button
                          type="button"
                          onClick={() => setDurationSeconds((d) => Math.min(120, d + 5))}
                          className="p-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={120}
                      value={durationSeconds}
                      onChange={(e) => setDurationSeconds(Number(e.target.value))}
                      className="w-full accent-rose-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                        <Music className="h-3 w-3 text-rose-600" />
                        Sound Style
                      </label>
                      <label className="cursor-pointer inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:text-indigo-900">
                        <input
                          type="file"
                          accept="audio/mpeg,audio/wav,audio/mp4,audio/aac,.mp3,.wav,.m4a"
                          className="hidden"
                          onChange={(e) => handleCustomAudioUpload(e.target.files?.[0] || null)}
                        />
                        + Pick Custom MP3
                      </label>
                    </div>
                    <select
                      value={audioStyle}
                      onChange={(e) => setAudioStyle(e.target.value as AudioStyleOption)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                    >
                      <option value="plotter">Plotter Servo + Pencil ASMR</option>
                      <option value="marker">Artist Pen / Marker Glide</option>
                      <option value="chalk">Chalkboard Grit Sound</option>
                      <option value="mute">Silent (Use Shorts Audio Library)</option>
                      <option
                        value="custom_audio"
                        disabled={!customAudioFile && !customAudioPathInput}
                      >
                        {customAudioLabel
                          ? `🎵 ${customAudioLabel}`
                          : "🎵 Extracted / Custom Song MP3 (Extract video or Pick MP3 first)"}
                      </option>
                    </select>
                  </div>
                </div>

                {/* Pencil then Colour Phase Bar & Optional Face Click Picker */}
                {drawMode === "pencil_color" && (
                  <div className="space-y-2.5 pt-2 border-t border-indigo-200">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-indigo-950">
                          Pencil then Colour Stages ({durationSeconds}s · 9:16 · 30 fps)
                        </span>
                        <span className="text-[10px] font-semibold text-indigo-700">
                          Soft grey shading → Exact upload on final hold
                        </span>
                      </div>
                      <div className="h-5 w-full rounded-lg overflow-hidden border border-indigo-300 flex text-[10px] font-bold">
                        <div style={{ width: "7%" }} className="bg-slate-200 text-slate-800 flex items-center justify-center">
                          Line
                        </div>
                        <div style={{ width: "8%" }} className="bg-rose-200 text-rose-950 flex items-center justify-center">
                          Eyes
                        </div>
                        <div style={{ width: "33%" }} className="bg-slate-700 text-white flex items-center justify-center">
                          Light-Skin Shade 33%
                        </div>
                        <div style={{ width: "42%" }} className="bg-amber-200 text-amber-950 flex items-center justify-center">
                          Colouring 42%
                        </div>
                        <div style={{ width: "10%" }} className="bg-emerald-200 text-emerald-950 flex items-center justify-center">
                          Hold
                        </div>
                      </div>
                    </div>

                    {previewSrc && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-indigo-950">
                            🎯 Face Focus (Optional — Auto BlazeFace if empty)
                          </span>
                          {pencilFocusPoints.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPencilFocusPoints([])}
                              className="text-[10px] font-bold text-indigo-700 hover:underline"
                            >
                              Clear ({pencilFocusPoints.length})
                            </button>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-600">
                          Click face(s) below so outlines, shading &amp; colouring start there first. Leave empty for automatic BlazeFace detection.
                        </p>
                        <div
                          className="relative mx-auto max-h-56 w-fit cursor-crosshair overflow-hidden rounded-lg border border-indigo-300 bg-white"
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                            const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
                            setPencilFocusPoints((prev) => [...prev.slice(-5), { x, y }]);
                          }}
                        >
                          <img src={previewSrc} alt="Click to mark face focus" className="block max-h-56 w-auto select-none pointer-events-none" />
                          {pencilFocusPoints.map((pt, idx) => (
                            <span
                              key={`${pt.x}-${pt.y}-${idx}`}
                              style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                              className="absolute -translate-x-1/2 -translate-y-1/2 h-5 w-5 rounded-full bg-emerald-500 border-2 border-white text-[10px] font-black text-white flex items-center justify-center shadow"
                            >
                              {idx + 1}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Live Lines vs Colour Split Bar */}
                {drawMode === "lines_color" && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-200">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700">
                        Lines vs Colour Split ({Math.round(linesRatio * 100)}% Lines)
                      </span>
                      <span className="font-mono text-slate-600">
                        Lines {linesSec}s · Colour {colourSec}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={40}
                      max={80}
                      value={Math.round(linesRatio * 100)}
                      onChange={(e) => setLinesRatio(Number(e.target.value) / 100)}
                      className="w-full accent-slate-800"
                    />
                    <div className="h-5 w-full rounded-lg overflow-hidden border border-slate-300 flex text-[10px] font-bold">
                      <div
                        style={{ width: `${Math.round(linesRatio * 100)}%` }}
                        className="bg-slate-800 text-white flex items-center justify-between px-2"
                      >
                        <span>Lines</span>
                        <span>{linesSec}s</span>
                      </div>
                      <div className="flex-1 bg-amber-100 text-amber-950 flex items-center justify-between px-2">
                        <span>Colour</span>
                        <span>{colourSec}s</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 1-Click Curiosity WIP Thumbnail Generator (hidden for pencil_color) */}
              {drawMode !== "pencil_color" && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-extrabold text-amber-950 mr-1">
                    Curiosity Thumbnail Style:
                  </span>
                  {(
                    [
                      { id: "eyes_wip", label: "👁️ 1. Eyes WIP" },
                      { id: "diagonal_split", label: "⚡ 2. 45° Diagonal" },
                      { id: "color_spotlight", label: "🎯 3. Color Pop" },
                      { id: "hero_color_bloom", label: "🌺 4. Hero Bloom" },
                    ] as const
                  ).map((ts) => (
                    <button
                      key={ts.id}
                      type="button"
                      onClick={() => setThumbStyle(ts.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                        thumbStyle === ts.id
                          ? "bg-amber-600 text-white border-amber-600"
                          : "bg-white text-slate-700 border-amber-200 hover:bg-amber-50"
                      }`}
                    >
                      {ts.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={thumbLoading || rendering || previewing || (!selectedFile && !sourceImagePathInput && !activeStill)}
                  onClick={() => void generateWipThumbnail()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  {thumbLoading ? "Creating Thumbnail…" : "Generate WIP Thumbnail PNG"}
                </button>
              </div>
              )}

              {/* Live progress bar while Pencil then Colour renders */}
              {rendering && drawMode === "pencil_color" && pencilProgress && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-indigo-950">
                    <span>{pencilProgress.label}</span>
                    <span className="font-mono">{pencilProgress.percent}% · {elapsedSec}s</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-indigo-100 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(2, Math.min(100, pencilProgress.percent))}%` }}
                      className="h-full bg-indigo-600 transition-all duration-300"
                    />
                  </div>
                  {pencilProgress.detail && (
                    <p className="text-[10px] text-indigo-800">{pencilProgress.detail}</p>
                  )}
                </div>
              )}

              {/* Action Buttons: Fast 2s Trace Preview (hidden for pencil_color) + Full Render */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {drawMode !== "pencil_color" && (
                <button
                  type="button"
                  disabled={previewing || rendering || (!selectedFile && !activeStill)}
                  onClick={() => void runTracePreview()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800 transition disabled:opacity-50"
                >
                  <Eye className="h-4 w-4 text-slate-600" />
                  {previewing ? "Tracing Preview…" : "Fast Trace Preview (2s)"}
                </button>
                )}

                <button
                  type="button"
                  disabled={rendering || previewing || (!selectedFile && !activeStill)}
                  onClick={() => void renderSketchVideo()}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50"
                >
                  {rendering ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Rendering {exportResLabel} MP4… ({elapsedSec}s)
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      {selectedFile ? `Render ${exportResLabel} Sketch Video` : `Re-Render ${exportResLabel} MP4`}
                    </>
                  )}
                </button>
              </div>
            </div>
            </>
            )}
          </div>

          {/* Right Column: Dynamic Preview, Trace Sheet & Library */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRightPreviewTab("output")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      rightPreviewTab === "output" || !flipProbedVideo
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {aspect} Output Preview
                  </button>
                  {flipProbedVideo && (
                    <button
                      type="button"
                      onClick={() => setRightPreviewTab("source")}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                        rightPreviewTab === "source"
                          ? "bg-amber-600 text-white"
                          : "bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100"
                      }`}
                    >
                      🎬 Source Video ({flipProbedVideo.durationSeconds.toFixed(1)}s)
                    </button>
                  )}
                </div>
                {activeVideo && rightPreviewTab === "output" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/editor?importPath=${encodeURIComponent(activeVideo.storagePath)}&importTitle=${encodeURIComponent(projects.find((p) => p.id === activeProjectId)?.title || activeVideo.filename)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition"
                      title="Open this MP4 in the Video Editor to add songs, speed, text overlays, and export"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      Send to Video Editor
                    </Link>
                    <a
                      href={fileUrl(activeVideo.storagePath, activeVideo.id)}
                      download={activeVideo.filename}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download MP4
                    </a>
                  </div>
                )}
              </div>

              {rightPreviewTab === "source" && flipProbedVideo ? (
                <div className="space-y-2">
                  <div className={`mx-auto w-full ${previewAspectClass} rounded-xl overflow-hidden border border-amber-200 bg-black flex items-center justify-center`}>
                    <video
                      ref={sourceVideoRef}
                      key={flipProbedVideo.sourceVideoPath}
                      src={fileUrl(flipProbedVideo.sourceVideoPath, flipProbedVideo.sourceVideoPath)}
                      controls
                      playsInline
                      className="w-full h-full object-contain bg-black"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const t = Math.round((sourceVideoRef.current?.currentTime ?? 0) * 10) / 10;
                        setFlipStartSec(Math.max(0, Math.min(t, Math.max(0, flipEndSec - 1))));
                        resetDetectedShots();
                      }}
                      className="flex-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-950"
                    >
                      ⏮ Set Trim Start Here
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const t = Math.round((sourceVideoRef.current?.currentTime ?? flipProbedVideo.durationSeconds) * 10) / 10;
                        setFlipEndSec(Math.max(flipStartSec + 1, Math.min(flipProbedVideo.durationSeconds, t)));
                        resetDetectedShots();
                      }}
                      className="flex-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-950"
                    >
                      ⏭ Set Trim End Here
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 text-center">
                    Scrub to any dance step or lyric line, then tap Set Start / End to sync your flipbook slice.
                  </p>
                </div>
              ) : (
                <div className={`mx-auto w-full ${previewAspectClass} rounded-xl overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center`}>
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
                      <p>Upload an image on the left, tune your Whiteboard / Plotter settings, and render.</p>
                    </div>
                  )}
                </div>
              )}

              {traceSheetPath && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-700">
                    4-Stage Trace Preview (32% Trace → Ink Lines → {colorOrder.replace("_", " ")} Fill → Final)
                  </p>
                  <img
                    src={fileUrl(traceSheetPath, traceSheetPath)}
                    alt="4-stage sketch trace preview"
                    className="w-full rounded-lg border border-slate-200"
                  />
                </div>
              )}

              {generatedThumb && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-amber-950">
                      🔥 Ready WIP Thumbnail ({exportResLabel})
                    </span>
                    <a
                      href={fileUrl(generatedThumb.path, generatedThumb.path)}
                      download={generatedThumb.filename}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      <Download className="h-3 w-3" />
                      Download PNG
                    </a>
                  </div>
                  <img
                    src={fileUrl(generatedThumb.path, generatedThumb.path)}
                    alt="Generated partial finished thumbnail"
                    className="mx-auto max-h-80 rounded-lg border border-amber-200 object-contain"
                  />
                </div>
              )}

              <p className="text-[11px] text-slate-500 text-center">
                Tip: Upload cleanly exported MP4 to YouTube Shorts and attach the licensed Tamil track from YouTube&apos;s Audio Library.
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
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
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
                            {hasVid ? "✅ Rendered MP4 Ready" : "⏳ Trace Ready"} · {p.targetRuntime}s
                          </p>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {hasVid && (() => {
                            const vidMedia = shot?.mediaVersions?.find((m) => m.kind === "VIDEO_CLIP");
                            if (!vidMedia) return null;
                            return (
                              <Link
                                href={`/editor?importPath=${encodeURIComponent(vidMedia.storagePath)}&importTitle=${encodeURIComponent(p.title)}`}
                                title="Open in Video Editor & Merge Song"
                                className="p-1.5 rounded-lg text-cyan-600 hover:text-cyan-700 hover:bg-cyan-50 transition"
                              >
                                <Scissors className="h-3.5 w-3.5" />
                              </Link>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => void deleteProject(p.id)}
                            title="Delete sketch project"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
