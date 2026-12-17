"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import { AppShell } from "@/components/nav/AppShell";
import { ProjectWorkflowNav } from "@/components/nav/ProjectWorkflowNav";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Trash2,
  Scissors,
  ZoomIn,
  ZoomOut,
  Download,
  AlertCircle,
  Film,
  Music,
  Type,
  Plus,
  Upload,
  Sparkles,
  RefreshCw,
  Sliders,
  X,
  CheckCircle2,
  Repeat,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import type { Timeline, TimelineItem } from "@/lib/edit/timeline";
import {
  emptyTimeline,
  secondsToFrames,
  itemDurationSeconds,
} from "@/lib/edit/timeline";

export interface ChannelMediaClip {
  id: string;
  title: string;
  channelLabel: string;
  projectId: string;
  storagePath: string;
  mediaKind: "video" | "audio" | "image";
  durationSeconds: number;
  width: number | null;
  height: number | null;
  createdAt?: string;
}

interface SequenceRecord {
  id: string;
  projectId: string;
  name: string;
  status: string;
  timelineJson: string;
  frameRate: number;
  width: number;
  height: number;
}

interface ExportJobRecord {
  id: string;
  status: string;
  outputPath?: string | null;
  outputFilename?: string | null;
  outputFileSize?: number | null;
  errorMessage?: string | null;
  durationSeconds?: number | null;
  createdAt: string;
}

function formatTimecode(seconds: number, fps = 30): string {
  const totalFrames = Math.max(0, Math.floor(seconds * fps));
  const f = totalFrames % Math.max(1, Math.round(fps));
  const totalSecs = Math.floor(totalFrames / Math.max(1, Math.round(fps)));
  const s = totalSecs % 60;
  const m = Math.floor(totalSecs / 60) % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
}

function generateSongWaveBars(seedText: string, count: number): number[] {
  let seed = 17;
  for (let i = 0; i < seedText.length; i++) {
    seed = (seed * 31 + seedText.charCodeAt(i)) & 0xffffff;
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    const beat = Math.abs(Math.sin(i * 0.65 + (seed % 11)));
    const barMod = i % 4 === 0 ? 1.15 : 0.82;
    const h = Math.round(18 + beat * 64 * barMod);
    bars.push(Math.min(95, Math.max(16, h)));
  }
  return bars;
}

function mediaUrl(storagePath: string) {
  return `/api/media/file?path=${encodeURIComponent(storagePath)}`;
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36)}`;
}

export function NleEditorWorkspace({
  initialProjectId,
  importPath,
  importTitle,
  showProjectNav = false,
}: {
  initialProjectId?: string;
  importPath?: string;
  importTitle?: string;
  showProjectNav?: boolean;
}) {
  const [projectId, setProjectId] = useState(initialProjectId || "");
  const [projectTitle, setProjectTitle] = useState("Video Editor Studio");
  const [sequence, setSequence] = useState<SequenceRecord | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [channelMedia, setChannelMedia] = useState<ChannelMediaClip[]>([]);
  const [uploadedMedia, setUploadedMedia] = useState<ChannelMediaClip[]>([]);
  const [exportsList, setExportsList] = useState<ExportJobRecord[]>([]);
  const [ffmpegReady, setFfmpegReady] = useState(true);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<string | null>(null);
  const [buildingShots, setBuildingShots] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportJobId, setExportJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Playback & monitor state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [selectedItem, setSelectedItem] = useState<{ trackType: "VIDEO" | "AUDIO" | "TEXT"; id: string } | null>(null);
  const [previewMode, setPreviewMode] = useState<"timeline" | "export">("timeline");
  const [pixelsPerSecond, setPixelsPerSecond] = useState(42);
  const [muteV1, setMuteV1] = useState(false);
  const [muteA1, setMuteA1] = useState(false);

  // Library UI
  const [activeTab, setActiveTab] = useState<"media" | "music" | "text" | "exports">("media");
  const [channelFilter, setChannelFilter] = useState<string>("ALL");

  // Live synced media refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (initialProjectId) qs.set("projectId", initialProjectId);
      if (importPath) qs.set("importPath", importPath);
      if (importTitle) qs.set("importTitle", importTitle);

      const res = await fetch(`/api/editor/workspace?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message || "Failed to load Video Editor workspace");
        return;
      }
      const data = json.data || json;
      setProjectId(data.project.id);
      setProjectTitle(data.project.title);
      setSequence(data.sequence);
      setChannelMedia(data.channelMedia || []);
      setUploadedMedia(data.uploadedMedia || []);
      setExportsList(data.exports || []);
      setFfmpegReady(data.exportCapabilities?.ffmpegAvailable ?? true);

      let tl: Timeline = emptyTimeline(data.sequence.frameRate || 30, data.sequence.width || 1080, data.sequence.height || 1920);
      try {
        const parsed = JSON.parse(data.sequence.timelineJson || "{}");
        if (parsed?.tracks) tl = parsed;
      } catch {}
      // Ensure VIDEO, AUDIO, TEXT tracks exist cleanly
      if (!tl.tracks.some((t) => t.type === "VIDEO")) tl.tracks.push({ id: "track-video-1", type: "VIDEO", items: [] });
      if (!tl.tracks.some((t) => t.type === "AUDIO")) tl.tracks.push({ id: "track-audio-1", type: "AUDIO", items: [] });
      if (!tl.tracks.some((t) => t.type === "TEXT")) tl.tracks.push({ id: "track-text-1", type: "TEXT", items: [] });

      setTimeline(tl);

      const vItems = tl.tracks.find((t) => t.type === "VIDEO")?.items || [];
      if (data.importedItemId) {
        setSelectedItem({ trackType: "VIDEO", id: data.importedItemId });
        setActiveTab("music");
        setSuccessMsg("Clip imported onto Track V1! Now upload or pick a song on Music / Songs to merge.");
      } else if (vItems.length > 0) {
        setSelectedItem({ trackType: "VIDEO", id: vItems[0]!.id });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to initialize editor");
    } finally {
      setLoading(false);
    }
  }, [initialProjectId, importPath, importTitle]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Persist timeline (debounced)
  function commitTimeline(next: Timeline, immediate = false) {
    setTimeline(next);
    if (!sequence) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const runSave = async () => {
      setSaving(true);
      try {
        const res = await fetch(`/api/sequences/${sequence.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timelineJson: JSON.stringify(next) }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          setError(j.error?.message || "Failed to save timeline changes");
        }
      } finally {
        setSaving(false);
      }
    };
    if (immediate) {
      void runSave();
    } else {
      saveTimerRef.current = setTimeout(() => { void runSave(); }, 350);
    }
  }

  // Export job poll
  useEffect(() => {
    if (!exportJobId || !sequence) return;
    const iv = setInterval(async () => {
      try {
        const r = await fetch(`/api/jobs/${exportJobId}`);
        const d = await r.json();
        const st = d.data?.job?.status;
        if (st === "SUCCEEDED" || st === "FAILED") {
          clearInterval(iv);
          setExportJobId(null);
          setExporting(false);
          const er = await fetch(`/api/sequences/${sequence.id}/export`);
          const ed = await er.json();
          const list = (ed.data?.exports || ed.exports || []) as ExportJobRecord[];
          setExportsList(list);
          if (st === "SUCCEEDED") {
            setPreviewMode("export");
            setActiveTab("exports");
            setSuccessMsg("Final merged MP4 exported! Watch it in the Monitor or click Download Merged MP4.");
          } else {
            setError(d.data?.job?.errorMessage || "FFmpeg export failed.");
          }
        }
      } catch {}
    }, 1800);
    return () => clearInterval(iv);
  }, [exportJobId, sequence]);

  const fps = timeline?.frameRate || 30;
  const videoClips = timeline?.tracks.find((t) => t.type === "VIDEO")?.items || [];
  const audioClips = timeline?.tracks.find((t) => t.type === "AUDIO")?.items || [];
  const textClips = timeline?.tracks.find((t) => t.type === "TEXT")?.items || [];

  const totalVideoSeconds = useMemo(() => {
    if (videoClips.length === 0) return 0;
    return videoClips.reduce((acc, it) => Math.max(acc, it.timelineStartFrames / fps + itemDurationSeconds(it, fps)), 0);
  }, [videoClips, fps]);

  const currentVideoClip = useMemo(() => {
    return (
      videoClips.find((it) => {
        const s = it.timelineStartFrames / fps;
        const e = s + itemDurationSeconds(it, fps);
        return currentTime >= s && currentTime < e;
      }) || videoClips[0] || null
    );
  }, [videoClips, currentTime, fps]);

  const activeAudioClip = useMemo(() => {
    return (
      audioClips.find((it) => {
        const s = it.timelineStartFrames / fps;
        const rawDur = itemDurationSeconds(it, fps);
        const e = it.loop ? Math.max(totalVideoSeconds, s + rawDur) : s + rawDur;
        return currentTime >= s && currentTime < e;
      }) || audioClips[0] || null
    );
  }, [audioClips, currentTime, fps, totalVideoSeconds]);

  const visibleTextClips = useMemo(() => {
    return textClips.filter((t) => {
      const s = t.timelineStartFrames / fps;
      const e = s + itemDurationSeconds(t, fps);
      return currentTime >= s && currentTime <= e;
    });
  }, [textClips, currentTime, fps]);

  const inspectorClip: TimelineItem | null = useMemo(() => {
    if (!timeline || !selectedItem) return currentVideoClip;
    const track = timeline.tracks.find((t) => t.type === selectedItem.trackType);
    return track?.items.find((i) => i.id === selectedItem.id) || currentVideoClip;
  }, [timeline, selectedItem, currentVideoClip]);

  const latestExport = exportsList.find((e) => e.status === "SUCCEEDED" && e.outputPath);

  // Recalculate contiguous V1 timestamps
  function reflowVideoItems(items: TimelineItem[]): TimelineItem[] {
    let curFrames = 0;
    return items.map((it) => {
      const durF = Math.max(1, Math.round((it.sourceOutFrames - it.sourceInFrames) / (it.speed || 1)));
      const updated = { ...it, timelineStartFrames: curFrames };
      curFrames += durF;
      return updated;
    });
  }

  // Sync live playback speed & volume across <video> and <audio>
  useEffect(() => {
    const vid = videoRef.current;
    if (vid && currentVideoClip && previewMode === "timeline") {
      vid.playbackRate = Math.max(0.25, Math.min(4, currentVideoClip.speed ?? 1));
      const vVol = muteV1 ? 0 : Math.min(1, currentVideoClip.volume ?? 1);
      vid.muted = vVol === 0;
      vid.volume = vVol;
    } else if (vid && previewMode === "export") {
      vid.playbackRate = 1;
      vid.muted = muteV1;
      vid.volume = 1;
    }
  }, [currentVideoClip, previewMode, muteV1]);

  useEffect(() => {
    const aud = audioRef.current;
    if (!aud || !activeAudioClip || previewMode !== "timeline") return;
    const startSec = activeAudioClip.timelineStartFrames / fps;
    const songDur = itemDurationSeconds(activeAudioClip, fps);
    const inSec = activeAudioClip.sourceInFrames / fps;
    const relTime = currentTime - startSec;
    const inRange = relTime >= 0 && (activeAudioClip.loop ? currentTime <= totalVideoSeconds : relTime < songDur);

    const aVol = muteA1 || !inRange ? 0 : Math.min(1, activeAudioClip.volume ?? 0.85);
    aud.volume = aVol;
    aud.muted = aVol === 0;
    aud.loop = Boolean(activeAudioClip.loop);
    aud.playbackRate = Math.max(0.25, Math.min(4, activeAudioClip.speed ?? 1));

    if (isPlaying) {
      if (inRange) {
        const targetPos = inSec + (activeAudioClip.loop ? relTime % Math.max(0.2, songDur) : relTime);
        if (Math.abs(aud.currentTime - targetPos) > 0.35) {
          aud.currentTime = targetPos;
        }
        if (aud.paused) aud.play().catch(() => {});
      } else if (!aud.paused) {
        aud.pause();
      }
    } else if (!aud.paused) {
      aud.pause();
    }
  }, [activeAudioClip, currentTime, isPlaying, muteA1, fps, previewMode, totalVideoSeconds]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    const aud = audioRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().then(() => {
        setIsPlaying(true);
        if (aud && previewMode === "timeline" && activeAudioClip) {
          aud.play().catch(() => {});
        }
      }).catch(() => {});
    } else {
      vid.pause();
      if (aud) aud.pause();
      setIsPlaying(false);
    }
  }, [previewMode, activeAudioClip]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if ((e.code === "Delete" || e.code === "Backspace") && selectedItem) {
        e.preventDefault();
        handleDeleteItem(selectedItem.trackType, selectedItem.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, selectedItem]);

  function handleVideoTimeUpdate() {
    const vid = videoRef.current;
    if (!vid) return;
    if (previewMode === "export") {
      setCurrentTime(vid.currentTime);
      return;
    }
    if (!currentVideoClip) return;
    const inSec = currentVideoClip.sourceInFrames / fps;
    const outSec = currentVideoClip.sourceOutFrames / fps;
    if (vid.currentTime >= outSec - 0.04) {
      const idx = videoClips.findIndex((i) => i.id === currentVideoClip.id);
      if (idx >= 0 && idx < videoClips.length - 1) {
        const nextClip = videoClips[idx + 1]!;
        const nextStart = nextClip.timelineStartFrames / fps;
        setCurrentTime(nextStart);
        setTimeout(() => {
          if (videoRef.current && isPlaying) {
            videoRef.current.currentTime = nextClip.sourceInFrames / fps;
            videoRef.current.play().catch(() => {});
          }
        }, 40);
      } else {
        setIsPlaying(false);
        if (audioRef.current) audioRef.current.pause();
        setCurrentTime(0);
      }
      return;
    }
    const startSec = currentVideoClip.timelineStartFrames / fps;
    const spd = currentVideoClip.speed ?? 1;
    setCurrentTime(startSec + Math.max(0, vid.currentTime - inSec) / spd);
  }

  function seekToTime(sec: number) {
    const t = Math.max(0, Math.min(totalVideoSeconds || 60, sec));
    setCurrentTime(t);
    if (previewMode === "export" && videoRef.current) {
      videoRef.current.currentTime = t;
      return;
    }
    const target = videoClips.find((it) => {
      const s = it.timelineStartFrames / fps;
      return t >= s && t < s + itemDurationSeconds(it, fps);
    });
    if (target && videoRef.current) {
      const localSrc = target.sourceInFrames / fps + (t - target.timelineStartFrames / fps) * (target.speed ?? 1);
      videoRef.current.currentTime = Math.max(0, localSrc);
    }
    if (activeAudioClip && audioRef.current) {
      const rel = t - activeAudioClip.timelineStartFrames / fps;
      if (rel >= 0) {
        const sd = itemDurationSeconds(activeAudioClip, fps);
        audioRef.current.currentTime = activeAudioClip.sourceInFrames / fps + (activeAudioClip.loop ? rel % Math.max(0.2, sd) : rel);
      }
    }
  }

  // --- Mutations ---

  async function handleFileUpload(file: File, kind: "audio" | "video") {
    setUploadingKind(kind);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", kind);
      const res = await fetch("/api/editor/upload", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message || "Upload failed");
        return;
      }
      const d = json.data || json;
      const newClip: ChannelMediaClip = {
        id: makeId("up"),
        title: d.filename,
        channelLabel: "My Uploads",
        projectId: "uploads",
        storagePath: d.storagePath,
        mediaKind: d.mediaKind,
        durationSeconds: d.durationSeconds,
        width: d.width,
        height: d.height,
        createdAt: new Date().toISOString(),
      };
      setUploadedMedia((prev) => [newClip, ...prev]);
      insertMediaClip(newClip);
      setSuccessMsg(
        kind === "audio"
          ? `Added song "${d.filename}" (${d.durationSeconds}s) onto Track A1!`
          : `Added "${d.filename}" onto Track V1!`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload error");
    } finally {
      setUploadingKind(null);
    }
  }

  function insertMediaClip(clip: ChannelMediaClip) {
    if (!timeline) return;
    const isAudio = clip.mediaKind === "audio";
    const trackType = isAudio ? "AUDIO" : "VIDEO";
    const durFrames = Math.max(Math.round(fps * 0.5), secondsToFrames(clip.durationSeconds || 10, fps));

    const trackItems = timeline.tracks.find((t) => t.type === trackType)?.items || [];
    const startF = isAudio
      ? 0
      : trackItems.reduce((acc, it) => Math.max(acc, it.timelineStartFrames + Math.round((it.sourceOutFrames - it.sourceInFrames) / (it.speed ?? 1))), 0);

    const newItem: TimelineItem = {
      id: makeId("clip"),
      mediaId: clip.id,
      storagePath: clip.storagePath,
      timelineStartFrames: startF,
      sourceInFrames: 0,
      sourceOutFrames: durFrames,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: isAudio ? 0.85 : 1,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: isAudio ? Math.round(fps * 0.5) : 0,
      fadeOutFrames: isAudio ? Math.round(fps * 1.0) : 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: isAudio && totalVideoSeconds > clip.durationSeconds,
      mediaKind: clip.mediaKind,
      label: clip.title.slice(0, 64),
    };

    const nextTracks = timeline.tracks.map((t) =>
      t.type === trackType ? { ...t, items: isAudio ? [newItem] : reflowVideoItems([...t.items, newItem]) } : t,
    );
    const nextW = !isAudio && videoClips.length === 0 && clip.width ? clip.width : timeline.width;
    const nextH = !isAudio && videoClips.length === 0 && clip.height ? clip.height : timeline.height;

    const updated: Timeline = { ...timeline, width: nextW, height: nextH, tracks: nextTracks };
    setSelectedItem({ trackType, id: newItem.id });
    setPreviewMode("timeline");
    commitTimeline(updated, true);
  }

  function addTextOverlay(presetText: string, position: "top" | "center" | "bottom") {
    if (!timeline) return;
    const startF = Math.max(0, secondsToFrames(currentTime, fps));
    const durF = Math.min(secondsToFrames(Math.max(2, totalVideoSeconds || 5), fps), secondsToFrames(4, fps));
    const newText: TimelineItem = {
      id: makeId("txt"),
      mediaId: makeId("text"),
      storagePath: "",
      timelineStartFrames: startF,
      sourceInFrames: 0,
      sourceOutFrames: durF,
      layer: 0,
      transitionIn: null,
      transitionOut: null,
      transitionDurationFrames: 0,
      volume: 1,
      speed: 1,
      fitMode: "contain",
      fadeInFrames: 0,
      fadeOutFrames: 0,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      loop: false,
      mediaKind: "text",
      textContent: presetText,
      textStyle: { fontSize: 52, color: "#FFFFFF", bgColor: "#000000", bgOpacity: 0.55, position },
      label: presetText.slice(0, 28),
    };
    const nextTracks = timeline.tracks.map((t) =>
      t.type === "TEXT" ? { ...t, items: [...t.items, newText] } : t,
    );
    commitTimeline({ ...timeline, tracks: nextTracks }, true);
    setSelectedItem({ trackType: "TEXT", id: newText.id });
    setPreviewMode("timeline");
    setSuccessMsg(`Added text overlay "${presetText}" at ${currentTime.toFixed(1)}s`);
  }

  function updateItem(trackType: "VIDEO" | "AUDIO" | "TEXT", id: string, patch: Partial<TimelineItem>) {
    if (!timeline) return;
    const nextTracks = timeline.tracks.map((t) => {
      if (t.type !== trackType) return t;
      const mapped = t.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
      return { ...t, items: trackType === "VIDEO" ? reflowVideoItems(mapped) : mapped };
    });
    commitTimeline({ ...timeline, tracks: nextTracks });
  }

  function handleDeleteItem(trackType: "VIDEO" | "AUDIO" | "TEXT", id: string) {
    if (!timeline) return;
    const nextTracks = timeline.tracks.map((t) => {
      if (t.type !== trackType) return t;
      const filtered = t.items.filter((i) => i.id !== id);
      return { ...t, items: trackType === "VIDEO" ? reflowVideoItems(filtered) : filtered };
    });
    commitTimeline({ ...timeline, tracks: nextTracks }, true);
    setSelectedItem(null);
  }

  function handleSplitSelected() {
    if (!timeline || !selectedItem || selectedItem.trackType === "TEXT") return;
    const track = timeline.tracks.find((t) => t.type === selectedItem.trackType);
    const clip = track?.items.find((i) => i.id === selectedItem.id);
    if (!clip) return;
    const spd = clip.speed ?? 1;
    const startSec = clip.timelineStartFrames / fps;
    const durSec = itemDurationSeconds(clip, fps);
    const relSec = currentTime - startSec;
    if (relSec <= 0.25 || relSec >= durSec - 0.25) {
      setError("Place the cyan playhead at least 0.25s inside the clip to split it.");
      return;
    }
    const splitSrcFrames = secondsToFrames(relSec * spd, fps);
    const partA: TimelineItem = { ...clip, sourceOutFrames: clip.sourceInFrames + splitSrcFrames };
    const partB: TimelineItem = {
      ...clip,
      id: makeId("clip"),
      timelineStartFrames: clip.timelineStartFrames + secondsToFrames(relSec, fps),
      sourceInFrames: clip.sourceInFrames + splitSrcFrames,
      label: `${clip.label || "Clip"} (2)`,
    };
    const nextItems: TimelineItem[] = [];
    for (const it of track!.items) {
      if (it.id === clip.id) nextItems.push(partA, partB);
      else nextItems.push(it);
    }
    const nextTracks = timeline.tracks.map((t) =>
      t.type === selectedItem.trackType
        ? { ...t, items: selectedItem.trackType === "VIDEO" ? reflowVideoItems(nextItems) : nextItems }
        : t,
    );
    commitTimeline({ ...timeline, tracks: nextTracks }, true);
    setSelectedItem({ trackType: selectedItem.trackType, id: partB.id });
    setSuccessMsg(`Split clip cleanly at ${currentTime.toFixed(1)}s`);
  }

  function handleMoveVideoClip(dir: -1 | 1) {
    if (!timeline || !selectedItem || selectedItem.trackType !== "VIDEO") return;
    const idx = videoClips.findIndex((i) => i.id === selectedItem.id);
    if (idx < 0 || idx + dir < 0 || idx + dir >= videoClips.length) return;
    const copy = [...videoClips];
    const [m] = copy.splice(idx, 1);
    copy.splice(idx + dir, 0, m!);
    const nextTracks = timeline.tracks.map((t) => (t.type === "VIDEO" ? { ...t, items: reflowVideoItems(copy) } : t));
    commitTimeline({ ...timeline, tracks: nextTracks }, true);
  }

  function changeCanvasFormat(w: number, h: number) {
    if (!timeline) return;
    commitTimeline({ ...timeline, width: w, height: h }, true);
  }

  async function rebuildFromProjectShots() {
    if (!projectId) return;
    setBuildingShots(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/sequences/build-from-shots`, { method: "POST" });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error?.message || "Failed to assemble project clips");
        return;
      }
      await loadWorkspace();
      setSuccessMsg("Loaded all project shots onto Track V1!");
    } finally {
      setBuildingShots(false);
    }
  }

  async function handleExportMergedMp4() {
    if (!sequence || !timeline) return;
    if (videoClips.length === 0) {
      setError("Add at least one video clip to Track V1 before exporting.");
      return;
    }
    setExporting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      // Save latest timeline synchronously first
      await fetch(`/api/sequences/${sequence.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timelineJson: JSON.stringify(timeline) }),
      });

      const res = await fetch(`/api/sequences/${sequence.id}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: `final-mix-${Date.now()}.mp4`,
          width: timeline.width,
          height: timeline.height,
          frameRate: timeline.frameRate,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setExporting(false);
        setError(json.error?.message || "Export failed to start");
        return;
      }
      const d = json.data || json;
      setExportJobId(d.jobId);
      setSuccessMsg("Merging video, song, speed & text overlays via FFmpeg...");
    } catch (e) {
      setExporting(false);
      setError(e instanceof Error ? e.message : "Export failed");
    }
  }

  const allLibraryClips = useMemo(() => {
    const merged = [...uploadedMedia, ...channelMedia];
    if (channelFilter === "ALL") return merged;
    return merged.filter((c) => c.channelLabel === channelFilter);
  }, [uploadedMedia, channelMedia, channelFilter]);

  const channelNames = useMemo(() => {
    const set = new Set<string>(["My Uploads"]);
    for (const c of channelMedia) set.add(c.channelLabel);
    return ["ALL", ...Array.from(set)];
  }, [channelMedia]);

  const activeAspectClass =
    timeline && timeline.width > timeline.height
      ? "aspect-video max-w-2xl"
      : timeline && timeline.width === timeline.height
      ? "aspect-square max-w-md"
      : "aspect-[9/16] max-h-[420px]";

  const monitorSrc =
    previewMode === "export" && latestExport?.outputPath
      ? mediaUrl(latestExport.outputPath)
      : currentVideoClip?.storagePath
      ? mediaUrl(currentVideoClip.storagePath)
      : null;

  const isSelectedImage =
    previewMode === "timeline" &&
    currentVideoClip &&
    (currentVideoClip.mediaKind === "image" || /\.(png|jpe?g|webp|gif)$/i.test(currentVideoClip.storagePath));

  const monitorCssFilter =
    previewMode === "timeline" && currentVideoClip
      ? `brightness(${1 + (currentVideoClip.brightness ?? 0)}) contrast(${currentVideoClip.contrast ?? 1}) saturate(${currentVideoClip.saturation ?? 1})`
      : undefined;

  return (
    <AppShell>
      {showProjectNav && projectId && (
        <ProjectWorkflowNav projectId={projectId} activeStep="editor" projectTitle={projectTitle} />
      )}

      <div className="flex-1 flex flex-col h-[calc(100vh-0px)] bg-[#0f1014] text-zinc-100 overflow-hidden">
        {/* Top Studio Toolbar */}
        <header className="h-12 bg-[#16171d] border-b border-zinc-800 px-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-extrabold text-white truncate">
              <Scissors className="h-4 w-4 text-cyan-400 shrink-0" />
              <span className="truncate">{projectTitle}</span>
            </div>
            <div className="hidden md:flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-0.5 text-[11px]">
              {[
                { label: "9:16 Shorts", w: 1080, h: 1920 },
                { label: "16:9 Wide", w: 1920, h: 1080 },
                { label: "1:1 Square", w: 1080, h: 1080 },
              ].map((fmt) => {
                const active = timeline?.width === fmt.w && timeline?.height === fmt.h;
                return (
                  <button
                    key={fmt.label}
                    type="button"
                    onClick={() => changeCanvasFormat(fmt.w, fmt.h)}
                    className={`px-2 py-0.5 rounded font-semibold transition ${
                      active ? "bg-cyan-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>
            {saving && <span className="text-[11px] text-amber-400 font-mono">Saving…</span>}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showProjectNav && (
              <button
                type="button"
                disabled={buildingShots}
                onClick={() => void rebuildFromProjectShots()}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                {buildingShots ? "Loading Clips…" : "Sync Project Clips"}
              </button>
            )}

            {latestExport?.outputPath && (
              <a
                href={mediaUrl(latestExport.outputPath)}
                download={latestExport.outputFilename || "final-video.mp4"}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" />
                Download Final MP4
              </a>
            )}

            <button
              type="button"
              disabled={exporting || videoClips.length === 0 || !ffmpegReady}
              onClick={() => void handleExportMergedMp4()}
              className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              {exporting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
              {exporting ? "Merging & Exporting…" : "Export Merged MP4"}
            </button>
          </div>
        </header>

        {/* Notifications */}
        {(error || successMsg || !ffmpegReady) && (
          <div className="px-4 py-1.5 bg-[#1b1d24] border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {!ffmpegReady && (
                <span className="text-rose-400 flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" /> FFmpeg not detected — export disabled.
                </span>
              )}
              {error && (
                <span className="text-rose-400 flex items-center gap-1 truncate">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
                </span>
              )}
              {successMsg && !error && (
                <span className="text-emerald-400 flex items-center gap-1 truncate">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {successMsg}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => { setError(null); setSuccessMsg(null); }}
              className="text-zinc-500 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Hidden Dual-Synced Audio Element */}
        {activeAudioClip?.storagePath && (
          <audio ref={audioRef} src={mediaUrl(activeAudioClip.storagePath)} preload="auto" />
        )}

        {/* Upper Workspace: Left Library + Center Monitor + Right Inspector */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* LEFT: Multi-Channel Media, Song Upload & Text Hub */}
          <aside className="w-80 bg-[#15161b] border-r border-zinc-800 flex flex-col shrink-0 overflow-hidden">
            <div className="grid grid-cols-4 border-b border-zinc-800 text-[11px] font-bold">
              {(
                [
                  { id: "media", label: "Clips", icon: Film },
                  { id: "music", label: "Music", icon: Music },
                  { id: "text", label: "Text", icon: Type },
                  { id: "exports", label: "Exports", icon: Download },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-2.5 flex flex-col items-center gap-0.5 border-b-2 transition ${
                      active ? "border-cyan-400 text-cyan-300 bg-zinc-900/60" : "border-transparent text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
              {activeTab === "media" && (
                <>
                  <label className="block cursor-pointer rounded-xl border border-dashed border-cyan-500/40 bg-cyan-950/20 hover:bg-cyan-950/35 p-3 text-center transition">
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleFileUpload(f, "video");
                        e.target.value = "";
                      }}
                    />
                    <Upload className="h-4 w-4 mx-auto text-cyan-400 mb-1" />
                    <span className="font-bold text-cyan-200 block">
                      {uploadingKind === "video" ? "Uploading Video…" : "+ Upload Video or Image"}
                    </span>
                    <span className="text-[10px] text-zinc-400">MP4, MOV, WEBM, JPG, PNG</span>
                  </label>

                  {/* Channel Filter Pills */}
                  <div className="flex flex-wrap gap-1">
                    {channelNames.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setChannelFilter(ch)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition ${
                          channelFilter === ch
                            ? "bg-cyan-600/30 border-cyan-500 text-cyan-200"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {ch === "ALL" ? "All Channels" : ch}
                      </button>
                    ))}
                  </div>

                  {loading ? (
                    <p className="text-zinc-500 text-center py-6">Loading channel clips…</p>
                  ) : (
                    <div className="space-y-1.5">
                      {allLibraryClips
                        .filter((c) => c.mediaKind !== "audio")
                        .map((clip) => (
                          <div
                            key={clip.id + clip.storagePath}
                            className="p-2 rounded-lg bg-[#1c1d24] border border-zinc-800 hover:border-cyan-500/40 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-zinc-200 truncate">{clip.title}</p>
                              <p className="text-[10px] text-zinc-500 truncate">
                                {clip.channelLabel} · {clip.durationSeconds.toFixed(1)}s
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => insertMediaClip(clip)}
                              className="px-2 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold shrink-0 flex items-center gap-0.5"
                            >
                              <Plus className="h-3 w-3" /> Add
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}

              {activeTab === "music" && (
                <>
                  <label className="block cursor-pointer rounded-xl border border-dashed border-purple-500/50 bg-purple-950/25 hover:bg-purple-950/40 p-3.5 text-center transition">
                    <input
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleFileUpload(f, "audio");
                        e.target.value = "";
                      }}
                    />
                    <Music className="h-5 w-5 mx-auto text-purple-400 mb-1" />
                    <span className="font-bold text-purple-200 block">
                      {uploadingKind === "audio" ? "Uploading Song…" : "+ Upload Your Song / BGM"}
                    </span>
                    <span className="text-[10px] text-zinc-400">MP3, WAV, M4A, AAC — merges into final video</span>
                  </label>

                  <p className="text-[10px] uppercase font-bold text-zinc-500 pt-1">Uploaded &amp; Studio Audio</p>
                  <div className="space-y-1.5">
                    {allLibraryClips
                      .filter((c) => c.mediaKind === "audio")
                      .map((aud) => (
                        <div
                          key={aud.id + aud.storagePath}
                          className="p-2 rounded-lg bg-[#1c1d24] border border-zinc-800 hover:border-purple-500/50 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-zinc-200 truncate">{aud.title}</p>
                            <p className="text-[10px] text-zinc-500">{aud.durationSeconds.toFixed(1)}s · {aud.channelLabel}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => insertMediaClip(aud)}
                            className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold shrink-0"
                          >
                            Use Song
                          </button>
                        </div>
                      ))}
                    {allLibraryClips.filter((c) => c.mediaKind === "audio").length === 0 && (
                      <p className="text-[11px] text-zinc-500 italic">No songs uploaded yet. Upload your MP3/WAV track above.</p>
                    )}
                  </div>
                </>
              )}

              {activeTab === "text" && (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-zinc-400">Add CapCut-style titles, song lyrics, or your channel watermark:</p>
                  <button
                    type="button"
                    onClick={() => addTextOverlay("Wait till the end!", "top")}
                    className="w-full p-2.5 rounded-lg bg-amber-950/40 hover:bg-amber-900/50 border border-amber-700/50 text-left font-bold text-amber-200"
                  >
                    + Hook Title (Top)
                  </button>
                  <button
                    type="button"
                    onClick={() => addTextOverlay("Song Title / Lyrics", "bottom")}
                    className="w-full p-2.5 rounded-lg bg-amber-950/40 hover:bg-amber-900/50 border border-amber-700/50 text-left font-bold text-amber-200"
                  >
                    + Caption / Lyrics (Bottom)
                  </button>
                  <button
                    type="button"
                    onClick={() => addTextOverlay("@CinemaSceneSketch", "center")}
                    className="w-full p-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-left font-bold text-zinc-200"
                  >
                    + Watermark Handle (Center)
                  </button>
                </div>
              )}

              {activeTab === "exports" && (
                <div className="space-y-2">
                  {exportsList.length === 0 ? (
                    <p className="text-zinc-500 text-center py-6">No exported MP4s yet. Click &quot;Export Merged MP4&quot; above.</p>
                  ) : (
                    exportsList.map((ex) => (
                      <div key={ex.id} className="p-2.5 rounded-lg bg-[#1c1d24] border border-zinc-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-zinc-200 truncate">{ex.outputFilename || "Exported MP4"}</span>
                          <span className={`text-[10px] font-mono ${ex.status === "SUCCEEDED" ? "text-emerald-400" : "text-amber-400"}`}>
                            {ex.status}
                          </span>
                        </div>
                        {ex.status === "SUCCEEDED" && ex.outputPath && (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewMode("export")}
                              className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-semibold"
                            >
                              Preview
                            </button>
                            <a
                              href={mediaUrl(ex.outputPath)}
                              download={ex.outputFilename || "final-video.mp4"}
                              className="flex-1 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-center text-[10px] font-bold"
                            >
                              Download
                            </a>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>

          {/* CENTER: Cinema Monitor + Live Text Overlays + Transport */}
          <main className="flex-1 flex flex-col bg-[#0b0c0f] min-w-0">
            <div className="h-8 px-3 border-b border-zinc-900 flex items-center justify-between text-[11px]">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewMode("timeline")}
                  className={`px-2 py-0.5 rounded font-semibold ${previewMode === "timeline" ? "bg-zinc-800 text-cyan-300" : "text-zinc-500"}`}
                >
                  Live Mix Preview
                </button>
                {latestExport?.outputPath && (
                  <button
                    type="button"
                    onClick={() => setPreviewMode("export")}
                    className={`px-2 py-0.5 rounded font-semibold ${previewMode === "export" ? "bg-emerald-900/50 text-emerald-300" : "text-zinc-500"}`}
                  >
                    Exported Master MP4
                  </button>
                )}
              </div>
              <span className="font-mono text-zinc-500">
                {timeline?.width}×{timeline?.height} · {fps}fps
              </span>
            </div>

            <div className="flex-1 flex items-center justify-center p-3 overflow-hidden relative">
              {monitorSrc ? (
                <div className={`relative w-full h-full mx-auto flex items-center justify-center bg-black rounded-lg overflow-hidden border border-zinc-800 ${activeAspectClass}`}>
                  {isSelectedImage ? (
                    <img
                      src={monitorSrc}
                      alt="Timeline visual"
                      style={{ filter: monitorCssFilter }}
                      className={`w-full h-full ${currentVideoClip?.fitMode === "cover" ? "object-cover" : "object-contain"}`}
                    />
                  ) : (
                    <video
                      ref={videoRef}
                      key={monitorSrc}
                      src={monitorSrc}
                      onTimeUpdate={handleVideoTimeUpdate}
                      onEnded={() => {
                        setIsPlaying(false);
                        if (audioRef.current) audioRef.current.pause();
                      }}
                      style={{ filter: monitorCssFilter }}
                      playsInline
                      className={`w-full h-full ${currentVideoClip?.fitMode === "cover" ? "object-cover" : "object-contain"}`}
                    />
                  )}

                  {/* Live Text Overlays in Monitor */}
                  {previewMode === "timeline" &&
                    visibleTextClips.map((tc) => {
                      const st = tc.textStyle ?? { fontSize: 48, color: "#FFFFFF", bgColor: "#000000", bgOpacity: 0.55, position: "bottom" as const };
                      const posClass =
                        st.position === "top"
                          ? "top-[10%]"
                          : st.position === "center"
                          ? "top-1/2 -translate-y-1/2"
                          : "bottom-[14%]";
                      return (
                        <div
                          key={tc.id}
                          style={{
                            color: st.color,
                            backgroundColor: st.bgOpacity > 0.02 ? `rgba(0,0,0,${st.bgOpacity})` : "transparent",
                            fontSize: `${Math.max(12, Math.round(st.fontSize * 0.36))}px`,
                          }}
                          className={`absolute left-1/2 -translate-x-1/2 px-3 py-1 rounded-md font-extrabold text-center max-w-[90%] shadow-md pointer-events-none ${posClass}`}
                        >
                          {tc.textContent}
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="text-center text-zinc-500 text-xs space-y-2 max-w-xs">
                  <Film className="h-10 w-10 mx-auto text-zinc-700" />
                  <p>Upload a video clip from your computer or pick one from Cinema Sketch / All Channels on the left.</p>
                </div>
              )}
            </div>

            {/* Playback Controls */}
            <div className="h-11 bg-[#14151a] border-t border-zinc-800 px-4 flex items-center justify-between shrink-0 text-xs">
              <span className="font-mono text-cyan-400">
                {formatTimecode(currentTime, fps)} / {formatTimecode(totalVideoSeconds, fps)}
              </span>

              <div className="flex items-center gap-2">
                <button type="button" onClick={() => seekToTime(0)} className="p-1.5 text-zinc-400 hover:text-white" title="Start">
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="h-8 w-8 rounded-full bg-cyan-500 hover:bg-cyan-400 text-zinc-950 flex items-center justify-center shadow"
                  title="Play / Pause (Space)"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => seekToTime(totalVideoSeconds)}
                  className="p-1.5 text-zinc-400 hover:text-white"
                  title="End"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                <span>V1 Vol: {Math.round((currentVideoClip?.volume ?? 1) * 100)}%</span>
                <span>A1 Song: {activeAudioClip ? `${Math.round((activeAudioClip.volume ?? 0.85) * 100)}%` : "None"}</span>
              </div>
            </div>
          </main>

          {/* RIGHT: CapCut Property Inspector */}
          <aside className="w-72 bg-[#15161b] border-l border-zinc-800 p-3 overflow-y-auto shrink-0 text-xs space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <span className="font-bold text-zinc-200 flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-cyan-400" />
                {selectedItem?.trackType === "AUDIO"
                  ? "Song / Audio Mix"
                  : selectedItem?.trackType === "TEXT"
                  ? "Text Overlay Style"
                  : "Clip Properties"}
              </span>
              {inspectorClip && (
                <button
                  type="button"
                  onClick={() => handleDeleteItem(selectedItem?.trackType || "VIDEO", inspectorClip.id)}
                  className="text-rose-400 hover:text-rose-300"
                  title="Remove from timeline"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!inspectorClip ? (
              <p className="text-zinc-500 text-center py-8">Click any Video, Song, or Text block below to edit speed, volume, fades, or filters.</p>
            ) : selectedItem?.trackType === "TEXT" ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">Text Content</label>
                  <input
                    type="text"
                    value={inspectorClip.textContent || ""}
                    onChange={(e) => updateItem("TEXT", inspectorClip.id, { textContent: e.target.value, label: e.target.value.slice(0, 28) })}
                    className="w-full rounded bg-zinc-900 border border-zinc-700 px-2 py-1.5 text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                    Font Size ({inspectorClip.textStyle?.fontSize ?? 52}px)
                  </label>
                  <input
                    type="range"
                    min={20}
                    max={110}
                    value={inspectorClip.textStyle?.fontSize ?? 52}
                    onChange={(e) =>
                      updateItem("TEXT", inspectorClip.id, {
                        textStyle: {
                          fontSize: Number(e.target.value),
                          color: inspectorClip.textStyle?.color ?? "#FFFFFF",
                          bgColor: inspectorClip.textStyle?.bgColor ?? "#000000",
                          bgOpacity: inspectorClip.textStyle?.bgOpacity ?? 0.55,
                          position: inspectorClip.textStyle?.position ?? "bottom",
                        },
                      })
                    }
                    className="w-full accent-amber-400"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(["top", "center", "bottom"] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() =>
                        updateItem("TEXT", inspectorClip.id, {
                          textStyle: {
                            fontSize: inspectorClip.textStyle?.fontSize ?? 52,
                            color: inspectorClip.textStyle?.color ?? "#FFFFFF",
                            bgColor: inspectorClip.textStyle?.bgColor ?? "#000000",
                            bgOpacity: inspectorClip.textStyle?.bgOpacity ?? 0.55,
                            position: pos,
                          },
                        })
                      }
                      className={`py-1 rounded border capitalize font-semibold ${
                        (inspectorClip.textStyle?.position ?? "bottom") === pos
                          ? "bg-amber-600 text-white border-amber-500"
                          : "bg-zinc-900 border-zinc-700 text-zinc-400"
                      }`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateItem("TEXT", inspectorClip.id, {
                        sourceOutFrames: Math.max(fps, inspectorClip.sourceOutFrames - Math.round(fps * 0.5)),
                      })
                    }
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700"
                  >
                    -0.5s Dur
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateItem("TEXT", inspectorClip.id, {
                        sourceOutFrames: inspectorClip.sourceOutFrames + Math.round(fps * 0.5),
                      })
                    }
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700"
                  >
                    +0.5s Dur
                  </button>
                </div>
              </div>
            ) : selectedItem?.trackType === "AUDIO" ? (
              <div className="space-y-3">
                <p className="font-bold text-purple-300 truncate">{inspectorClip.label}</p>
                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                    Song Volume ({Math.round((inspectorClip.volume ?? 0.85) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={Math.round((inspectorClip.volume ?? 0.85) * 100)}
                    onChange={(e) => updateItem("AUDIO", inspectorClip.id, { volume: Number(e.target.value) / 100 })}
                    className="w-full accent-purple-400"
                  />
                </div>
                <label className="flex items-center justify-between p-2 rounded bg-zinc-900 border border-zinc-800 cursor-pointer">
                  <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Repeat className="h-3.5 w-3.5 text-purple-400" /> Loop to Video End
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(inspectorClip.loop)}
                    onChange={(e) => updateItem("AUDIO", inspectorClip.id, { loop: e.target.checked })}
                    className="accent-purple-500"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-400">Fade In ({((inspectorClip.fadeInFrames ?? 0) / fps).toFixed(1)}s)</label>
                    <input
                      type="range"
                      min={0}
                      max={Math.round(fps * 3)}
                      value={inspectorClip.fadeInFrames ?? 0}
                      onChange={(e) => updateItem("AUDIO", inspectorClip.id, { fadeInFrames: Number(e.target.value) })}
                      className="w-full accent-purple-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-400">Fade Out ({((inspectorClip.fadeOutFrames ?? 0) / fps).toFixed(1)}s)</label>
                    <input
                      type="range"
                      min={0}
                      max={Math.round(fps * 4)}
                      value={inspectorClip.fadeOutFrames ?? 0}
                      onChange={(e) => updateItem("AUDIO", inspectorClip.id, { fadeOutFrames: Number(e.target.value) })}
                      className="w-full accent-purple-400"
                    />
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateItem("AUDIO", inspectorClip.id, { timelineStartFrames: 0 })}
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]"
                  >
                    Start at 0s
                  </button>
                  <button
                    type="button"
                    onClick={() => updateItem("AUDIO", inspectorClip.id, { timelineStartFrames: secondsToFrames(currentTime, fps) })}
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]"
                  >
                    Align to Playhead
                  </button>
                </div>
              </div>
            ) : (
              /* VIDEO CLIP INSPECTOR */
              <div className="space-y-3">
                <p className="font-bold text-cyan-300 truncate">{inspectorClip.label}</p>

                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                    Original Video Audio ({Math.round((inspectorClip.volume ?? 1) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={Math.round((inspectorClip.volume ?? 1) * 100)}
                    onChange={(e) => updateItem("VIDEO", inspectorClip.id, { volume: Number(e.target.value) / 100 })}
                    className="w-full accent-cyan-400"
                  />
                  <div className="flex gap-1 mt-1 text-[10px]">
                    {[
                      { label: "Mute 0%", v: 0 },
                      { label: "ASMR 35%", v: 0.35 },
                      { label: "100%", v: 1 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => updateItem("VIDEO", inspectorClip.id, { volume: p.v })}
                        className="flex-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 hover:border-cyan-500 text-zinc-300"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                    Clip Speed ({(inspectorClip.speed ?? 1).toFixed(2)}× · {itemDurationSeconds(inspectorClip, fps).toFixed(1)}s)
                  </label>
                  <div className="grid grid-cols-5 gap-1">
                    {[0.5, 1, 1.5, 2, 3].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => updateItem("VIDEO", inspectorClip.id, { speed: spd })}
                        className={`py-1 rounded border text-[10px] font-bold ${
                          Math.abs((inspectorClip.speed ?? 1) - spd) < 0.05
                            ? "bg-cyan-600 text-white border-cyan-500"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400"
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(["contain", "cover"] as const).map((fm) => (
                    <button
                      key={fm}
                      type="button"
                      onClick={() => updateItem("VIDEO", inspectorClip.id, { fitMode: fm })}
                      className={`py-1 rounded border text-[10px] font-bold ${
                        (inspectorClip.fitMode ?? "contain") === fm
                          ? "bg-cyan-600 text-white border-cyan-500"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400"
                      }`}
                    >
                      {fm === "contain" ? "Fit Canvas" : "Fill Crop"}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="bg-zinc-900 border border-zinc-800 rounded p-1.5 space-y-1">
                    <span className="text-[9px] text-zinc-400 block">Trim Start ({(inspectorClip.sourceInFrames / fps).toFixed(1)}s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateItem("VIDEO", inspectorClip.id, { sourceInFrames: Math.max(0, inspectorClip.sourceInFrames - Math.round(fps * 0.5)) })}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextIn = inspectorClip.sourceInFrames + Math.round(fps * 0.5);
                          if (nextIn < inspectorClip.sourceOutFrames - Math.round(fps * 0.5)) {
                            updateItem("VIDEO", inspectorClip.id, { sourceInFrames: nextIn });
                          }
                        }}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                  <div className="bg-zinc-900 border border-zinc-800 rounded p-1.5 space-y-1">
                    <span className="text-[9px] text-zinc-400 block">Trim End ({(inspectorClip.sourceOutFrames / fps).toFixed(1)}s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const nextOut = inspectorClip.sourceOutFrames - Math.round(fps * 0.5);
                          if (nextOut > inspectorClip.sourceInFrames + Math.round(fps * 0.5)) {
                            updateItem("VIDEO", inspectorClip.id, { sourceOutFrames: nextOut });
                          }
                        }}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => updateItem("VIDEO", inspectorClip.id, { sourceOutFrames: inspectorClip.sourceOutFrames + Math.round(fps * 0.5) })}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleMoveVideoClip(-1)}
                    className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center gap-1"
                  >
                    <ArrowLeft className="h-3 w-3" /> Move Left
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveVideoClip(1)}
                    className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center gap-1"
                  >
                    Move Right <ArrowRight className="h-3 w-3" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-400">Fade In ({((inspectorClip.fadeInFrames ?? 0) / fps).toFixed(1)}s)</label>
                    <input
                      type="range"
                      min={0}
                      max={Math.round(fps * 2)}
                      value={inspectorClip.fadeInFrames ?? 0}
                      onChange={(e) => updateItem("VIDEO", inspectorClip.id, { fadeInFrames: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-400">Fade Out ({((inspectorClip.fadeOutFrames ?? 0) / fps).toFixed(1)}s)</label>
                    <input
                      type="range"
                      min={0}
                      max={Math.round(fps * 2)}
                      value={inspectorClip.fadeOutFrames ?? 0}
                      onChange={(e) => updateItem("VIDEO", inspectorClip.id, { fadeOutFrames: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-1 border-t border-zinc-800">
                  <div className="flex justify-between text-[10px] text-zinc-400">
                    <span>Color Adjustments</span>
                    <button
                      type="button"
                      onClick={() => updateItem("VIDEO", inspectorClip.id, { brightness: 0, contrast: 1, saturation: 1 })}
                      className="text-cyan-400 hover:underline"
                    >
                      Reset
                    </button>
                  </div>
                  <label className="block text-[10px] text-zinc-500">
                    Brightness ({Math.round((inspectorClip.brightness ?? 0) * 100)}%)
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      value={Math.round((inspectorClip.brightness ?? 0) * 100)}
                      onChange={(e) => updateItem("VIDEO", inspectorClip.id, { brightness: Number(e.target.value) / 100 })}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                  <label className="block text-[10px] text-zinc-500">
                    Contrast ({Math.round((inspectorClip.contrast ?? 1) * 100)}%)
                    <input
                      type="range"
                      min={60}
                      max={180}
                      value={Math.round((inspectorClip.contrast ?? 1) * 100)}
                      onChange={(e) => updateItem("VIDEO", inspectorClip.id, { contrast: Number(e.target.value) / 100 })}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                  <label className="block text-[10px] text-zinc-500">
                    Saturation ({Math.round((inspectorClip.saturation ?? 1) * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={Math.round((inspectorClip.saturation ?? 1) * 100)}
                      onChange={(e) => updateItem("VIDEO", inspectorClip.id, { saturation: Number(e.target.value) / 100 })}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                </div>
              </div>
            )}
          </aside>
        </div>

        {/* BOTTOM: Multi-Track CapCut Timeline (V1 Video, A1 Song, T1 Text) */}
        <section className="h-60 bg-[#121318] border-t border-zinc-800 flex flex-col shrink-0">
          <div className="h-9 bg-[#17181f] border-b border-zinc-800 px-3 flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSplitSelected}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 border border-zinc-700"
              >
                <Scissors className="h-3 w-3 text-cyan-400" /> Split at Playhead
              </button>
              <button
                type="button"
                disabled={!selectedItem}
                onClick={() => selectedItem && handleDeleteItem(selectedItem.trackType, selectedItem.id)}
                className="px-2.5 py-1 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-200 border border-rose-800 flex items-center gap-1 disabled:opacity-40"
              >
                <Trash2 className="h-3 w-3" /> Delete
              </button>
              <span className="text-[11px] text-zinc-500 hidden sm:inline">
                Total: {totalVideoSeconds.toFixed(1)}s · {videoClips.length} Video · {audioClips.length} Song · {textClips.length} Text
              </span>
            </div>

            <div className="flex items-center gap-2">
              <ZoomOut className="h-3.5 w-3.5 text-zinc-500" />
              <input
                type="range"
                min={18}
                max={100}
                value={pixelsPerSecond}
                onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
                className="w-24 accent-cyan-400"
              />
              <ZoomIn className="h-3.5 w-3.5 text-zinc-500" />
            </div>
          </div>

          <div className="flex-1 flex overflow-hidden">
            {/* Track Headers */}
            <div className="w-28 bg-[#15161c] border-r border-zinc-800 flex flex-col shrink-0 text-[11px]">
              <div className="h-6 border-b border-zinc-800 px-2 flex items-center text-[10px] text-zinc-500 font-bold uppercase">
                Tracks
              </div>
              <div className="h-14 border-b border-zinc-800 px-2 flex items-center justify-between">
                <span className="font-bold text-cyan-300 flex items-center gap-1">
                  <Film className="h-3 w-3" /> V1 Video
                </span>
                <button type="button" onClick={() => setMuteV1(!muteV1)} className={muteV1 ? "text-rose-400" : "text-zinc-400"}>
                  {muteV1 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              </div>
              <div className="h-14 border-b border-zinc-800 px-2 flex items-center justify-between">
                <span className="font-bold text-purple-300 flex items-center gap-1">
                  <Music className="h-3 w-3" /> A1 Song
                </span>
                <button type="button" onClick={() => setMuteA1(!muteA1)} className={muteA1 ? "text-rose-400" : "text-zinc-400"}>
                  {muteA1 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              </div>
              <div className="h-10 px-2 flex items-center justify-between">
                <span className="font-bold text-amber-300 flex items-center gap-1">
                  <Type className="h-3 w-3" /> T1 Text
                </span>
              </div>
            </div>

            {/* Scrollable Timeline Canvas */}
            <div className="flex-1 overflow-x-auto overflow-y-hidden bg-[#0c0d10] relative">
              {/* Time Ruler */}
              <div
                ref={rulerRef}
                onClick={(e) => {
                  const rect = rulerRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  seekToTime(Math.max(0, (e.clientX - rect.left) / pixelsPerSecond));
                }}
                style={{ width: `${Math.max(totalVideoSeconds + 15, 60) * pixelsPerSecond}px` }}
                className="h-6 border-b border-zinc-800 bg-[#14151a] relative cursor-pointer select-none"
              >
                {Array.from({ length: Math.ceil(Math.max(totalVideoSeconds + 10, 60)) }).map((_, s) => (
                  <div
                    key={s}
                    style={{ left: `${s * pixelsPerSecond}px` }}
                    className="absolute top-0 bottom-0 border-l border-zinc-800/80"
                  >
                    {s % 5 === 0 && <span className="text-[9px] font-mono text-zinc-500 pl-1">{s}s</span>}
                  </div>
                ))}
              </div>

              {/* Lanes Container + Playhead */}
              <div
                style={{ width: `${Math.max(totalVideoSeconds + 15, 60) * pixelsPerSecond}px` }}
                className="relative"
              >
                {/* Playhead */}
                <div
                  style={{ left: `${currentTime * pixelsPerSecond}px` }}
                  className="absolute top-0 bottom-0 z-30 w-0.5 bg-cyan-400 pointer-events-none"
                />

                {/* V1 Lane */}
                <div className="h-14 border-b border-zinc-800/70 relative">
                  {videoClips.map((item) => {
                    const dur = itemDurationSeconds(item, fps);
                    const left = (item.timelineStartFrames / fps) * pixelsPerSecond;
                    const widthPx = Math.max(28, dur * pixelsPerSecond);
                    const isSel = selectedItem?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedItem({ trackType: "VIDEO", id: item.id });
                          seekToTime(item.timelineStartFrames / fps);
                        }}
                        style={{ left: `${left}px`, width: `${widthPx}px` }}
                        className={`absolute top-1 bottom-1 rounded-md border px-2 py-1 cursor-pointer overflow-hidden flex flex-col justify-between ${
                          isSel ? "border-cyan-400 bg-cyan-950/70 ring-1 ring-cyan-400" : "border-cyan-800/60 bg-[#14232a]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-cyan-200">
                          <span className="truncate">{item.label || "Clip"}</span>
                          <span className="font-mono text-[9px] text-cyan-400 shrink-0">{dur.toFixed(1)}s</span>
                        </div>
                        <div className="text-[9px] font-mono text-zinc-400 flex justify-between">
                          <span>{(item.speed ?? 1).toFixed(1)}×</span>
                          <span>Vol {Math.round((item.volume ?? 1) * 100)}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* A1 Song Lane */}
                <div className="h-14 border-b border-zinc-800/70 relative bg-[#101015]">
                  {audioClips.map((item) => {
                    const rawDur = itemDurationSeconds(item, fps);
                    const startSec = item.timelineStartFrames / fps;
                    const visDur = item.loop ? Math.max(rawDur, totalVideoSeconds - startSec) : rawDur;
                    const left = startSec * pixelsPerSecond;
                    const widthPx = Math.max(32, visDur * pixelsPerSecond);
                    const isSel = selectedItem?.id === item.id;
                    const bars = generateSongWaveBars(item.label || item.id, Math.max(16, Math.floor(widthPx / 4)));
                    return (
                      <div
                        key={item.id}
                        onClick={() => setSelectedItem({ trackType: "AUDIO", id: item.id })}
                        style={{ left: `${left}px`, width: `${widthPx}px` }}
                        className={`absolute top-1 bottom-1 rounded-md border px-2 py-1 cursor-pointer overflow-hidden flex flex-col justify-between ${
                          isSel ? "border-purple-400 bg-purple-950/80 ring-1 ring-purple-400" : "border-purple-800/60 bg-purple-950/40"
                        }`}
                      >
                        <div className="absolute inset-0 px-1 flex items-center gap-[2px] opacity-60 pointer-events-none">
                          {bars.map((bh, bi) => (
                            <div key={bi} style={{ height: `${bh}%` }} className="w-[2px] bg-purple-400 rounded-full" />
                          ))}
                        </div>
                        <div className="relative z-10 flex items-center justify-between text-[10px] font-bold text-purple-200">
                          <span className="truncate">{item.label || "Uploaded Song"}</span>
                          <span className="text-[9px] font-mono shrink-0">{item.loop ? "Loop" : `${visDur.toFixed(1)}s`}</span>
                        </div>
                        <div className="relative z-10 text-[9px] font-mono text-purple-300">
                          Vol {Math.round((item.volume ?? 0.85) * 100)}%
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* T1 Text Lane */}
                <div className="h-10 relative bg-[#0e0f12]">
                  {textClips.map((item) => {
                    const dur = itemDurationSeconds(item, fps);
                    const left = (item.timelineStartFrames / fps) * pixelsPerSecond;
                    const widthPx = Math.max(36, dur * pixelsPerSecond);
                    const isSel = selectedItem?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedItem({ trackType: "TEXT", id: item.id });
                          seekToTime(item.timelineStartFrames / fps);
                        }}
                        style={{ left: `${left}px`, width: `${widthPx}px` }}
                        className={`absolute top-1 bottom-1 rounded border px-2 flex items-center text-[10px] font-bold cursor-pointer truncate ${
                          isSel ? "border-amber-400 bg-amber-950/80 text-amber-200" : "border-amber-800/60 bg-amber-950/40 text-amber-300"
                        }`}
                      >
                        {item.textContent || "Text"}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
