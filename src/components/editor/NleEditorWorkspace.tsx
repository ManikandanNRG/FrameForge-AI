"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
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
  Undo2,
  Redo2,
  Maximize2,
  ArrowLeftToLine,
  ArrowRightToLine,
} from "lucide-react";
import type { Timeline, TimelineItem, Track } from "@/lib/edit/timeline";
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

interface SelectedClipRef {
  trackId: string;
  trackType: "VIDEO" | "AUDIO" | "TEXT";
  id: string;
}

interface DragTrimState {
  mode: "move" | "trim-left" | "trim-right";
  trackId: string;
  trackType: "VIDEO" | "AUDIO" | "TEXT";
  itemId: string;
  startX: number;
  origTimelineStartFrames: number;
  origSourceInFrames: number;
  origSourceOutFrames: number;
  maxSourceFrames: number;
  speed: number;
}

const MIN_ZOOM_PX_PER_SEC = 2;
const MAX_ZOOM_PX_PER_SEC = 180;
const BASE_ZOOM_PX_PER_SEC = 30;

function formatTimecode(seconds: number, fps = 30): string {
  const totalFrames = Math.max(0, Math.floor(seconds * fps));
  const f = totalFrames % Math.max(1, Math.round(fps));
  const totalSecs = Math.floor(totalFrames / Math.max(1, Math.round(fps)));
  const s = totalSecs % 60;
  const m = Math.floor(totalSecs / 60) % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
}

function formatRulerSec(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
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

function inferKindFromFile(file: File): "audio" | "video" {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (file.type.startsWith("audio/") || ["mp3", "wav", "m4a", "aac", "ogg", "flac"].includes(ext)) {
    return "audio";
  }
  return "video";
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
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
  const [undoStack, setUndoStack] = useState<Timeline[]>([]);
  const [redoStack, setRedoStack] = useState<Timeline[]>([]);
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
  const [selectedItem, setSelectedItem] = useState<SelectedClipRef | null>(null);
  const [previewMode, setPreviewMode] = useState<"timeline" | "export">("timeline");
  const [pixelsPerSecond, setPixelsPerSecond] = useState(24);
  const [mutedTracks, setMutedTracks] = useState<Record<string, boolean>>({});
  const [dropHighlightTarget, setDropHighlightTarget] = useState<string | null>(null);

  // Library UI
  const [activeTab, setActiveTab] = useState<"media" | "music" | "text" | "exports">("media");
  const [channelFilter, setChannelFilter] = useState<string>("ALL");

  // Refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const timelineSectionRef = useRef<HTMLElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const trackLaneRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const newAudioTrackLaneRef = useRef<HTMLDivElement | null>(null);
  const dragHoverTrackRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubbingRef = useRef(false);
  const dragTrimRef = useRef<DragTrimState | null>(null);
  const draggingLibraryClipRef = useRef<ChannelMediaClip | null>(null);
  const timelineRef = useRef<Timeline | null>(null);
  timelineRef.current = timeline;

  const fps = timeline?.frameRate || 30;
  const tracks = useMemo(() => timeline?.tracks || [], [timeline]);
  const videoTrack = useMemo(() => tracks.find((t) => t.type === "VIDEO") || null, [tracks]);
  const videoClips = useMemo(() => videoTrack?.items || [], [videoTrack]);
  const audioTracks = useMemo(() => tracks.filter((t) => t.type === "AUDIO"), [tracks]);
  const textTracks = useMemo(() => tracks.filter((t) => t.type === "TEXT"), [tracks]);
  // Display Video -> Text -> Audio tracks grouped together above the bottom "+ New Audio Track" drop zone
  const orderedTracks = useMemo(
    () => [...tracks.filter((t) => t.type === "VIDEO"), ...tracks.filter((t) => t.type === "TEXT"), ...tracks.filter((t) => t.type === "AUDIO")],
    [tracks],
  );
  const allAudioClips = useMemo(() => audioTracks.flatMap((t) => t.items), [audioTracks]);
  const allTextClips = useMemo(() => textTracks.flatMap((t) => t.items), [textTracks]);

  const totalVideoSeconds = useMemo(() => {
    if (videoClips.length === 0) return 0;
    return videoClips.reduce(
      (acc, it) => Math.max(acc, it.timelineStartFrames / fps + itemDurationSeconds(it, fps)),
      0,
    );
  }, [videoClips, fps]);

  const timelineMaxSeconds = useMemo(() => {
    let maxSec = Math.max(totalVideoSeconds, 20);
    for (const it of allAudioClips) {
      const end = it.timelineStartFrames / fps + (it.loop ? Math.max(totalVideoSeconds, itemDurationSeconds(it, fps)) : itemDurationSeconds(it, fps));
      if (end > maxSec) maxSec = end;
    }
    for (const it of allTextClips) {
      const end = it.timelineStartFrames / fps + itemDurationSeconds(it, fps);
      if (end > maxSec) maxSec = end;
    }
    return Math.ceil(maxSec + 10);
  }, [totalVideoSeconds, allAudioClips, allTextClips, fps]);

  const fitZoomToScreen = useCallback((maxSecOverride?: number) => {
    const containerW = timelineScrollRef.current?.clientWidth || 900;
    const span = Math.max(15, maxSecOverride ?? timelineMaxSeconds);
    const nextPx = clamp((containerW - 32) / span, MIN_ZOOM_PX_PER_SEC, 80);
    setPixelsPerSecond(Number(nextPx.toFixed(2)));
  }, [timelineMaxSeconds]);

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
      if (!tl.tracks.some((t) => t.type === "VIDEO")) tl.tracks.unshift({ id: "track-video-1", type: "VIDEO", items: [] });
      if (!tl.tracks.some((t) => t.type === "AUDIO")) tl.tracks.push({ id: "track-audio-1", type: "AUDIO", items: [] });
      if (!tl.tracks.some((t) => t.type === "TEXT")) tl.tracks.push({ id: "track-text-1", type: "TEXT", items: [] });

      setTimeline(tl);
      setUndoStack([]);
      setRedoStack([]);

      const vTrack = tl.tracks.find((t) => t.type === "VIDEO");
      const vItems = vTrack?.items || [];
      if (data.importedItemId && vTrack) {
        setSelectedItem({ trackId: vTrack.id, trackType: "VIDEO", id: data.importedItemId });
        setActiveTab("music");
        setSuccessMsg("Clip imported onto Track V1! Upload or drag a song onto A1 to merge.");
      } else if (vItems.length > 0 && vTrack) {
        setSelectedItem({ trackId: vTrack.id, trackType: "VIDEO", id: vItems[0]!.id });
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

  // Persist timeline (with optional undo snapshot)
  const persistTimeline = useCallback(
    (next: Timeline, immediate = false, recordUndo = true) => {
      if (recordUndo && timelineRef.current) {
        const prevSnap = timelineRef.current;
        setUndoStack((st) => [...st.slice(-39), prevSnap]);
        setRedoStack([]);
      }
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
    },
    [sequence],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0 || !timelineRef.current) return u;
      const previous = u[u.length - 1]!;
      const cur = timelineRef.current;
      setRedoStack((r) => [...r.slice(-39), cur]);
      persistTimeline(previous, true, false);
      setSuccessMsg("Undid last timeline edit.");
      return u.slice(0, -1);
    });
  }, [persistTimeline]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0 || !timelineRef.current) return r;
      const next = r[r.length - 1]!;
      const cur = timelineRef.current;
      setUndoStack((u) => [...u.slice(-39), cur]);
      persistTimeline(next, true, false);
      setSuccessMsg("Redid timeline edit.");
      return r.slice(0, -1);
    });
  }, [persistTimeline]);

  // Intercept Ctrl+MouseWheel inside the timeline so Chrome NEVER zooms the browser window!
  useEffect(() => {
    const container = timelineSectionRef.current;
    if (!container) return;

    const handleNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();

        const scroller = timelineScrollRef.current;
        const rect = scroller?.getBoundingClientRect();
        const cursorOffsetX = rect ? e.clientX - rect.left : 0;
        const scrollBefore = scroller?.scrollLeft || 0;

        setPixelsPerSecond((prev) => {
          const factor = e.deltaY < 0 ? 1.18 : 0.85;
          const next = Number(clamp(prev * factor, MIN_ZOOM_PX_PER_SEC, MAX_ZOOM_PX_PER_SEC).toFixed(2));
          if (scroller && next !== prev) {
            const anchorSec = (scrollBefore + cursorOffsetX) / prev;
            requestAnimationFrame(() => {
              if (timelineScrollRef.current) {
                timelineScrollRef.current.scrollLeft = Math.max(0, anchorSec * next - cursorOffsetX);
              }
            });
          }
          return next;
        });
        return;
      }

      if (e.shiftKey && timelineScrollRef.current && Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        timelineScrollRef.current.scrollLeft += e.deltaY;
      }
    };

    container.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleNativeWheel);
  }, []);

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
            setSuccessMsg("Final merged MP4 exported! Watch it in the Monitor or click Download Final MP4.");
          } else {
            setError(d.data?.job?.errorMessage || "FFmpeg export failed.");
          }
        }
      } catch {}
    }, 1800);
    return () => clearInterval(iv);
  }, [exportJobId, sequence]);

  const currentVideoClip = useMemo(() => {
    return (
      videoClips.find((it) => {
        const s = it.timelineStartFrames / fps;
        const e = s + itemDurationSeconds(it, fps);
        return currentTime >= s && currentTime < e;
      }) || videoClips[0] || null
    );
  }, [videoClips, currentTime, fps]);

  const visibleTextClips = useMemo(() => {
    return allTextClips.filter((t) => {
      const s = t.timelineStartFrames / fps;
      const e = s + itemDurationSeconds(t, fps);
      return currentTime >= s && currentTime <= e;
    });
  }, [allTextClips, currentTime, fps]);

  const inspectorClip: TimelineItem | null = useMemo(() => {
    if (!timeline || !selectedItem) return currentVideoClip;
    const track = timeline.tracks.find((t) => t.id === selectedItem.trackId);
    return track?.items.find((i) => i.id === selectedItem.id) || currentVideoClip;
  }, [timeline, selectedItem, currentVideoClip]);

  const inspectorTrackType: "VIDEO" | "AUDIO" | "TEXT" = useMemo(() => {
    if (selectedItem && timeline?.tracks.some((t) => t.id === selectedItem.trackId && t.items.some((i) => i.id === selectedItem.id))) {
      return selectedItem.trackType;
    }
    return "VIDEO";
  }, [selectedItem, timeline]);

  const latestExport = exportsList.find((e) => e.status === "SUCCEEDED" && e.outputPath);

  function reflowVideoItems(items: TimelineItem[]): TimelineItem[] {
    let curFrames = 0;
    return items.map((it) => {
      const durF = Math.max(1, Math.round((it.sourceOutFrames - it.sourceInFrames) / (it.speed || 1)));
      const updated = { ...it, timelineStartFrames: curFrames };
      curFrames += durF;
      return updated;
    });
  }

  function resolveMaxSourceFrames(item: TimelineItem): number {
    if (item.sourceDurationFrames && item.sourceDurationFrames > item.sourceOutFrames) {
      return item.sourceDurationFrames;
    }
    const found = [...uploadedMedia, ...channelMedia].find((m) => m.storagePath === item.storagePath);
    if (found && found.durationSeconds > 0) {
      return Math.max(item.sourceOutFrames, secondsToFrames(found.durationSeconds, fps));
    }
    return Math.max(item.sourceOutFrames, secondsToFrames(600, fps));
  }

  // Sync live playback speed & volume for V1 + ALL audio tracks (A1, A2...)
  useEffect(() => {
    const vid = videoRef.current;
    const vMuted = videoTrack ? Boolean(mutedTracks[videoTrack.id]) : false;
    if (vid && currentVideoClip && previewMode === "timeline") {
      vid.playbackRate = clamp(currentVideoClip.speed ?? 1, 0.25, 4);
      const vVol = vMuted ? 0 : Math.min(1, currentVideoClip.volume ?? 1);
      vid.muted = vVol === 0;
      vid.volume = vVol;
    } else if (vid && previewMode === "export") {
      vid.playbackRate = 1;
      vid.muted = vMuted;
      vid.volume = 1;
    }
  }, [currentVideoClip, previewMode, mutedTracks, videoTrack]);

  // Active clip per audio track for multi-track live audio sync
  const activeClipByAudioTrack = useMemo(() => {
    const map: Record<string, TimelineItem | null> = {};
    for (const tr of audioTracks) {
      const active =
        tr.items.find((it) => {
          const s = it.timelineStartFrames / fps;
          const dur = itemDurationSeconds(it, fps);
          const e = it.loop ? Math.max(totalVideoSeconds, s + dur) : s + dur;
          return currentTime >= s && currentTime < e;
        }) || null;
      map[tr.id] = active;
    }
    return map;
  }, [audioTracks, currentTime, fps, totalVideoSeconds]);

  useEffect(() => {
    for (const tr of audioTracks) {
      const aud = audioRefs.current[tr.id];
      const clip = activeClipByAudioTrack[tr.id];
      if (!aud) continue;
      if (!clip || previewMode !== "timeline" || mutedTracks[tr.id]) {
        if (!aud.paused) aud.pause();
        aud.muted = true;
        continue;
      }

      const startSec = clip.timelineStartFrames / fps;
      const inSec = clip.sourceInFrames / fps;
      const spd = clamp(clip.speed ?? 1, 0.25, 4);
      const relTime = Math.max(0, currentTime - startSec);
      const aVol = Math.min(1, clip.volume ?? 0.85);
      aud.volume = aVol;
      aud.muted = aVol === 0;
      aud.loop = Boolean(clip.loop);
      aud.playbackRate = spd;

      if (isPlaying) {
        const srcOffset = clip.loop ? (relTime * spd) % Math.max(0.2, (clip.sourceOutFrames - clip.sourceInFrames) / fps) : relTime * spd;
        const targetPos = inSec + srcOffset;
        if (Math.abs(aud.currentTime - targetPos) > 0.35) {
          aud.currentTime = targetPos;
        }
        if (aud.paused) aud.play().catch(() => {});
      } else if (!aud.paused) {
        aud.pause();
      }
    }
  }, [audioTracks, activeClipByAudioTrack, currentTime, isPlaying, mutedTracks, fps, previewMode]);

  const seekToTime = useCallback(
    (sec: number) => {
      const maxSeek = Math.max(totalVideoSeconds, timelineMaxSeconds - 5, 10);
      const t = clamp(sec, 0, maxSeek);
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
      for (const tr of audioTracks) {
        const aud = audioRefs.current[tr.id];
        if (!aud) continue;
        const clip = tr.items.find((it) => {
          const s = it.timelineStartFrames / fps;
          const dur = itemDurationSeconds(it, fps);
          const e = it.loop ? Math.max(totalVideoSeconds, s + dur) : s + dur;
          return t >= s && t < e;
        });
        if (clip) {
          const spd = clamp(clip.speed ?? 1, 0.25, 4);
          const rel = t - clip.timelineStartFrames / fps;
          const span = Math.max(0.2, (clip.sourceOutFrames - clip.sourceInFrames) / fps);
          aud.currentTime = clip.sourceInFrames / fps + (clip.loop ? (rel * spd) % span : rel * spd);
        }
      }
    },
    [totalVideoSeconds, timelineMaxSeconds, previewMode, videoClips, fps, audioTracks],
  );

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (previewMode === "timeline" && currentVideoClip) {
        const inSec = currentVideoClip.sourceInFrames / fps;
        const outSec = currentVideoClip.sourceOutFrames / fps;
        if (vid.currentTime < inSec - 0.05 || vid.currentTime >= outSec - 0.05) {
          vid.currentTime = inSec + Math.max(0, currentTime - currentVideoClip.timelineStartFrames / fps) * (currentVideoClip.speed ?? 1);
        }
      }
      vid.play().then(() => {
        setIsPlaying(true);
      }).catch(() => {});
    } else {
      vid.pause();
      for (const tr of audioTracks) audioRefs.current[tr.id]?.pause();
      setIsPlaying(false);
    }
  }, [previewMode, currentVideoClip, fps, currentTime, audioTracks]);

  // Helper: find best clip to split/trim
  const resolveSplitTarget = useCallback((): { track: Track; item: TimelineItem } | null => {
    if (!timeline) return null;
    if (selectedItem) {
      const tr = timeline.tracks.find((t) => t.id === selectedItem.trackId);
      const it = tr?.items.find((i) => i.id === selectedItem.id);
      if (tr && it) {
        const s = it.timelineStartFrames / fps;
        const d = itemDurationSeconds(it, fps);
        if (currentTime > s + 0.15 && currentTime < s + d - 0.15) {
          return { track: tr, item: it };
        }
      }
    }
    for (const tr of timeline.tracks) {
      for (const it of tr.items) {
        const s = it.timelineStartFrames / fps;
        const d = itemDurationSeconds(it, fps);
        if (currentTime > s + 0.15 && currentTime < s + d - 0.15) {
          return { track: tr, item: it };
        }
      }
    }
    return null;
  }, [timeline, selectedItem, fps, currentTime]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!timeline) return;
    const hit = resolveSplitTarget();
    if (!hit) {
      setError("Place the cyan playhead at least 0.15s inside any Video, Song, or Text block to split it.");
      return;
    }
    const { track, item } = hit;
    const spd = item.speed ?? 1;
    const startSec = item.timelineStartFrames / fps;
    const relSec = currentTime - startSec;
    const splitTimelineFrames = Math.max(1, secondsToFrames(relSec, fps));
    const splitSrcFrames = Math.max(1, secondsToFrames(relSec * spd, fps));

    const partA: TimelineItem = {
      ...item,
      sourceOutFrames: item.sourceInFrames + splitSrcFrames,
    };
    const partB: TimelineItem = {
      ...item,
      id: makeId(track.type === "TEXT" ? "txt" : "clip"),
      timelineStartFrames: item.timelineStartFrames + splitTimelineFrames,
      sourceInFrames: item.sourceInFrames + splitSrcFrames,
      label: `${item.label || "Clip"} (2)`,
    };

    const nextItems: TimelineItem[] = [];
    for (const existing of track.items) {
      if (existing.id === item.id) nextItems.push(partA, partB);
      else nextItems.push(existing);
    }

    const nextTracks = timeline.tracks.map((t) =>
      t.id === track.id ? { ...t, items: track.type === "VIDEO" ? reflowVideoItems(nextItems) : nextItems } : t,
    );
    persistTimeline({ ...timeline, tracks: nextTracks }, true);
    setSelectedItem({ trackId: track.id, trackType: track.type, id: partB.id });
    setError(null);
    setSuccessMsg(`Split "${item.label || track.type}" cleanly at ${currentTime.toFixed(1)}s`);
  }, [timeline, resolveSplitTarget, fps, currentTime, persistTimeline]);

  const handleTrimEdgeAtPlayhead = useCallback(
    (side: "left" | "right") => {
      if (!timeline) return;
      const hit = resolveSplitTarget();
      if (!hit) {
        setError(`Place playhead inside a clip to trim its ${side} side.`);
        return;
      }
      const { track, item } = hit;
      const spd = item.speed ?? 1;
      const startSec = item.timelineStartFrames / fps;
      const relSec = currentTime - startSec;
      const cutSrcFrames = Math.max(1, secondsToFrames(relSec * spd, fps));

      let patched: TimelineItem;
      if (side === "left") {
        patched = {
          ...item,
          timelineStartFrames: track.type === "VIDEO" ? item.timelineStartFrames : secondsToFrames(currentTime, fps),
          sourceInFrames: item.sourceInFrames + cutSrcFrames,
        };
      } else {
        patched = {
          ...item,
          sourceOutFrames: item.sourceInFrames + cutSrcFrames,
          loop: track.type === "AUDIO" ? false : item.loop,
        };
      }

      const nextTracks = timeline.tracks.map((t) => {
        if (t.id !== track.id) return t;
        const mapped = t.items.map((it) => (it.id === item.id ? patched : it));
        return { ...t, items: track.type === "VIDEO" ? reflowVideoItems(mapped) : mapped };
      });
      persistTimeline({ ...timeline, tracks: nextTracks }, true);
      setSelectedItem({ trackId: track.id, trackType: track.type, id: item.id });
      setError(null);
      setSuccessMsg(`Trimmed ${side} of "${item.label || track.type}" at ${currentTime.toFixed(1)}s`);
    },
    [timeline, resolveSplitTarget, fps, currentTime, persistTimeline],
  );

  const handleDeleteItem = useCallback(
    (trackId: string, trackType: "VIDEO" | "AUDIO" | "TEXT", id: string) => {
      if (!timeline) return;
      const nextTracks = timeline.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const filtered = t.items.filter((i) => i.id !== id);
        return { ...t, items: trackType === "VIDEO" ? reflowVideoItems(filtered) : filtered };
      });
      persistTimeline({ ...timeline, tracks: nextTracks }, true);
      setSelectedItem(null);
    },
    [timeline, persistTimeline],
  );

  // Keyboard shortcuts (Space, Del, Ctrl+B Split, Ctrl+Z Undo, Ctrl+Y / Ctrl+Shift+Z Redo, [ Trim Left, ] Trim Right)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === "[") {
        e.preventDefault();
        handleTrimEdgeAtPlayhead("left");
      } else if (e.key === "]") {
        e.preventDefault();
        handleTrimEdgeAtPlayhead("right");
      } else if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if ((e.code === "Delete" || e.code === "Backspace") && selectedItem) {
        e.preventDefault();
        handleDeleteItem(selectedItem.trackId, selectedItem.trackType, selectedItem.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, selectedItem, handleUndo, handleRedo, handleSplitAtPlayhead, handleTrimEdgeAtPlayhead, handleDeleteItem]);

  // Global pointer drag listeners (scrubber + direct clip edge-trim + 2D horizontal/vertical multi-track drag)
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (scrubbingRef.current && rulerRef.current) {
        const rect = rulerRef.current.getBoundingClientRect();
        seekToTime(Math.max(0, (e.clientX - rect.left) / pixelsPerSecond));
        return;
      }
      const d = dragTrimRef.current;
      const curTl = timelineRef.current;
      if (!d || !curTl) return;
      const dxPx = e.clientX - d.startX;
      const deltaSec = dxPx / pixelsPerSecond;
      const deltaTimelineFrames = Math.round(deltaSec * fps);
      const deltaSourceFrames = Math.round(deltaSec * fps * d.speed);

      // Detect vertical target track when dragging an AUDIO clip between tracks (A1 <-> A2 <-> New Track at bottom)
      if (d.mode === "move" && d.trackType === "AUDIO") {
        let hoverId: string | null = null;
        for (const tr of curTl.tracks) {
          if (tr.type !== "AUDIO") continue;
          const r = trackLaneRefs.current[tr.id]?.getBoundingClientRect();
          if (r && e.clientY >= r.top && e.clientY <= r.bottom) {
            hoverId = tr.id;
            break;
          }
        }
        if (!hoverId) {
          const nr = newAudioTrackLaneRef.current?.getBoundingClientRect();
          if (nr && e.clientY >= nr.top) {
            hoverId = "__NEW_AUDIO_TRACK__";
          }
        }
        dragHoverTrackRef.current = hoverId;
        setDropHighlightTarget(hoverId && hoverId !== d.trackId ? hoverId : null);
      }

      const snapToleranceSec = clamp(14 / pixelsPerSecond, 0.2, 6);
      const nextTracks = curTl.tracks.map((tr) => {
        if (tr.id !== d.trackId) return tr;
        const mapped = tr.items.map((it) => {
          if (it.id !== d.itemId) return it;
          const minSpanFrames = Math.max(Math.round(fps * 0.25), 5);
          if (d.mode === "move") {
            let newStart = Math.max(0, d.origTimelineStartFrames + deltaTimelineFrames);
            const snapZeroFrames = secondsToFrames(snapToleranceSec, fps);
            const playheadFrames = secondsToFrames(currentTime, fps);
            const vidEndFrames = secondsToFrames(totalVideoSeconds, fps);
            if (newStart <= snapZeroFrames) newStart = 0;
            else if (Math.abs(newStart - playheadFrames) <= snapZeroFrames * 0.65) newStart = playheadFrames;
            else if (vidEndFrames > 0 && Math.abs(newStart - vidEndFrames) <= snapZeroFrames * 0.65) newStart = vidEndFrames;
            return { ...it, timelineStartFrames: newStart };
          }
          if (d.mode === "trim-left") {
            const clampedDelta = clamp(
              deltaSourceFrames,
              -d.origSourceInFrames,
              d.origSourceOutFrames - d.origSourceInFrames - minSpanFrames,
            );
            const newSourceIn = d.origSourceInFrames + clampedDelta;
            const tlDelta = Math.round(clampedDelta / d.speed);
            return {
              ...it,
              sourceInFrames: newSourceIn,
              timelineStartFrames: tr.type === "VIDEO" ? it.timelineStartFrames : Math.max(0, d.origTimelineStartFrames + tlDelta),
            };
          }
          const newSourceOut = clamp(
            d.origSourceOutFrames + deltaSourceFrames,
            d.origSourceInFrames + minSpanFrames,
            d.maxSourceFrames,
          );
          return {
            ...it,
            sourceOutFrames: newSourceOut,
            loop: tr.type === "AUDIO" && newSourceOut < d.origSourceOutFrames ? false : it.loop,
          };
        });
        return { ...tr, items: tr.type === "VIDEO" ? reflowVideoItems(mapped) : mapped };
      });
      setTimeline({ ...curTl, tracks: nextTracks });
    };

    const onPointerUp = () => {
      if (scrubbingRef.current) scrubbingRef.current = false;
      const d = dragTrimRef.current;
      const curTl = timelineRef.current;
      const hoverTarget = dragHoverTrackRef.current;
      dragHoverTrackRef.current = null;
      setDropHighlightTarget(null);

      if (d && curTl) {
        dragTrimRef.current = null;
        if (d.mode === "move" && d.trackType === "AUDIO" && hoverTarget && hoverTarget !== d.trackId) {
          const srcTrack = curTl.tracks.find((t) => t.id === d.trackId);
          const movedClip = srcTrack?.items.find((i) => i.id === d.itemId);
          if (movedClip) {
            if (hoverTarget === "__NEW_AUDIO_TRACK__") {
              const newTrackId = makeId("track-audio");
              const nextTracks = curTl.tracks
                .map((t) => (t.id === d.trackId ? { ...t, items: t.items.filter((i) => i.id !== d.itemId) } : t))
                .concat({ id: newTrackId, type: "AUDIO", items: [movedClip] });
              persistTimeline({ ...curTl, tracks: nextTracks }, true);
              setSelectedItem({ trackId: newTrackId, trackType: "AUDIO", id: movedClip.id });
              setSuccessMsg(`Moved "${movedClip.label || "Audio"}" onto new audio track at bottom!`);
              return;
            }
            const nextTracks = curTl.tracks.map((t) => {
              if (t.id === d.trackId) return { ...t, items: t.items.filter((i) => i.id !== d.itemId) };
              if (t.id === hoverTarget) return { ...t, items: [...t.items, movedClip] };
              return t;
            });
            persistTimeline({ ...curTl, tracks: nextTracks }, true);
            setSelectedItem({ trackId: hoverTarget, trackType: "AUDIO", id: movedClip.id });
            return;
          }
        }
        persistTimeline(curTl, true, false);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [pixelsPerSecond, fps, currentTime, totalVideoSeconds, seekToTime, persistTimeline]);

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
        for (const tr of audioTracks) audioRefs.current[tr.id]?.pause();
        setCurrentTime(0);
      }
      return;
    }
    const startSec = currentVideoClip.timelineStartFrames / fps;
    const spd = currentVideoClip.speed ?? 1;
    setCurrentTime(startSec + Math.max(0, vid.currentTime - inSec) / spd);
  }

  // --- Insert / Track Management / Upload ---

  function buildTimelineItemFromClip(clip: ChannelMediaClip, startFrames: number): TimelineItem {
    const isAudio = clip.mediaKind === "audio";
    const durFrames = Math.max(Math.round(fps * 0.5), secondsToFrames(clip.durationSeconds || 10, fps));
    return {
      id: makeId("clip"),
      mediaId: clip.id,
      storagePath: clip.storagePath,
      timelineStartFrames: Math.max(0, startFrames),
      sourceInFrames: 0,
      sourceOutFrames: durFrames,
      sourceDurationFrames: durFrames,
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
      loop: false,
      mediaKind: clip.mediaKind,
      label: clip.title.slice(0, 64),
    };
  }

  function insertClipIntoTimeline(
    clip: ChannelMediaClip,
    options?: { targetTrackId?: string; createNewTrack?: boolean; dropSeconds?: number },
  ) {
    if (!timeline) return;
    const isAudio = clip.mediaKind === "audio";
    const trackType: "VIDEO" | "AUDIO" = isAudio ? "AUDIO" : "VIDEO";
    let nextTracks = [...timeline.tracks];
    let targetTrackId = options?.targetTrackId;

    if (isAudio) {
      if (options?.createNewTrack) {
        const newTrackId = makeId("track-audio");
        const startF = secondsToFrames(options.dropSeconds ?? currentTime, fps);
        const newItem = buildTimelineItemFromClip(clip, startF);
        nextTracks = [...nextTracks, { id: newTrackId, type: "AUDIO", items: [newItem] }];
        const updated = { ...timeline, tracks: nextTracks };
        setSelectedItem({ trackId: newTrackId, trackType: "AUDIO", id: newItem.id });
        setPreviewMode("timeline");
        persistTimeline(updated, true);
        setSuccessMsg(`Added "${clip.title}" onto new bottom track!`);
        return;
      }

      const targetTrack =
        (targetTrackId && nextTracks.find((t) => t.id === targetTrackId && t.type === "AUDIO")) ||
        nextTracks.find((t) => t.type === "AUDIO");

      if (!targetTrack) return;
      targetTrackId = targetTrack.id;

      let startF = 0;
      if (options?.dropSeconds !== undefined) {
        startF = Math.max(0, secondsToFrames(options.dropSeconds, fps));
      } else if (targetTrack.items.length > 0) {
        // Place after existing audio clips so previous song is preserved for cut/merge!
        const lastEndFrames = targetTrack.items.reduce(
          (acc, it) => Math.max(acc, it.timelineStartFrames + Math.round((it.sourceOutFrames - it.sourceInFrames) / (it.speed ?? 1))),
          0,
        );
        if (totalVideoSeconds > 0 && lastEndFrames >= secondsToFrames(totalVideoSeconds, fps) - 5) {
          // Existing song already fills up to/past video end -> create clean extra A2 track instead of colliding!
          const newTrackId = makeId("track-audio");
          const newItem = buildTimelineItemFromClip(clip, 0);
          nextTracks = [...nextTracks, { id: newTrackId, type: "AUDIO", items: [newItem] }];
          persistTimeline({ ...timeline, tracks: nextTracks }, true);
          setSelectedItem({ trackId: newTrackId, trackType: "AUDIO", id: newItem.id });
          setPreviewMode("timeline");
          setSuccessMsg(`Added "${clip.title}" on new Track A${audioTracks.length + 1} (preserving A1)!`);
          return;
        }
        startF = lastEndFrames;
      }

      const newItem = buildTimelineItemFromClip(clip, startF);
      nextTracks = nextTracks.map((t) => (t.id === targetTrack.id ? { ...t, items: [...t.items, newItem] } : t));
      persistTimeline({ ...timeline, tracks: nextTracks }, true);
      setSelectedItem({ trackId: targetTrack.id, trackType: "AUDIO", id: newItem.id });
      setPreviewMode("timeline");
      setSuccessMsg(`Added "${clip.title}" onto Track A${audioTracks.findIndex((a) => a.id === targetTrack.id) + 1}!`);
      return;
    }

    // Video / image clip always merges onto V1 sequentially (or at desired position)
    const vTrack = nextTracks.find((t) => t.type === "VIDEO");
    if (!vTrack) return;
    const endFrames = vTrack.items.reduce(
      (acc, it) => Math.max(acc, it.timelineStartFrames + Math.round((it.sourceOutFrames - it.sourceInFrames) / (it.speed ?? 1))),
      0,
    );
    const newItem = buildTimelineItemFromClip(clip, endFrames);
    const nextW = videoClips.length === 0 && clip.width ? clip.width : timeline.width;
    const nextH = videoClips.length === 0 && clip.height ? clip.height : timeline.height;

    nextTracks = nextTracks.map((t) =>
      t.id === vTrack.id ? { ...t, items: reflowVideoItems([...t.items, newItem]) } : t,
    );
    persistTimeline({ ...timeline, width: nextW, height: nextH, tracks: nextTracks }, true);
    setSelectedItem({ trackId: vTrack.id, trackType: trackType, id: newItem.id });
    setPreviewMode("timeline");
    setSuccessMsg(`Merged "${clip.title}" onto Track V1!`);
  }

  async function handleFileUpload(
    file: File,
    kind: "audio" | "video",
    dropOptions?: { targetTrackId?: string; createNewTrack?: boolean; dropSeconds?: number },
  ) {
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
      insertClipIntoTimeline(newClip, dropOptions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload error");
    } finally {
      setUploadingKind(null);
    }
  }

  function addExtraAudioTrack() {
    if (!timeline) return;
    const newId = makeId("track-audio");
    const updated: Timeline = {
      ...timeline,
      tracks: [...timeline.tracks, { id: newId, type: "AUDIO", items: [] }],
    };
    persistTimeline(updated, true);
    setSuccessMsg(`Added Track A${audioTracks.length + 1} at the bottom.`);
  }

  function removeExtraTrack(trackId: string) {
    if (!timeline) return;
    const tr = timeline.tracks.find((t) => t.id === trackId);
    if (!tr) return;
    if (tr.type === "VIDEO") return;
    if (tr.type === "AUDIO" && audioTracks.length <= 1) return;
    if (tr.type === "TEXT" && textTracks.length <= 1) return;
    const nextTracks = timeline.tracks.filter((t) => t.id !== trackId);
    persistTimeline({ ...timeline, tracks: nextTracks }, true);
    if (selectedItem?.trackId === trackId) setSelectedItem(null);
  }

  function addTextOverlay(presetText: string, position: "top" | "center" | "bottom") {
    if (!timeline) return;
    const tTrack = textTracks[0];
    if (!tTrack) return;
    const startF = Math.max(0, secondsToFrames(currentTime, fps));
    const durF = Math.min(secondsToFrames(Math.max(2, totalVideoSeconds || 5), fps), secondsToFrames(4, fps));
    const newText: TimelineItem = {
      id: makeId("txt"),
      mediaId: makeId("text"),
      storagePath: "",
      timelineStartFrames: startF,
      sourceInFrames: 0,
      sourceOutFrames: durF,
      sourceDurationFrames: secondsToFrames(600, fps),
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
    const nextTracks = timeline.tracks.map((t) => (t.id === tTrack.id ? { ...t, items: [...t.items, newText] } : t));
    persistTimeline({ ...timeline, tracks: nextTracks }, true);
    setSelectedItem({ trackId: tTrack.id, trackType: "TEXT", id: newText.id });
    setPreviewMode("timeline");
    setSuccessMsg(`Added text overlay "${presetText}" at ${currentTime.toFixed(1)}s`);
  }

  function updateItem(trackId: string, trackType: "VIDEO" | "AUDIO" | "TEXT", id: string, patch: Partial<TimelineItem>) {
    if (!timeline) return;
    const nextTracks = timeline.tracks.map((t) => {
      if (t.id !== trackId) return t;
      const mapped = t.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
      return { ...t, items: trackType === "VIDEO" ? reflowVideoItems(mapped) : mapped };
    });
    persistTimeline({ ...timeline, tracks: nextTracks });
  }

  function fitAudioClipToVideoEnd(trackId: string, item: TimelineItem) {
    if (!timeline || totalVideoSeconds <= 0) return;
    const spd = item.speed ?? 1;
    const startSec = item.timelineStartFrames / fps;
    const desiredVisDur = Math.max(0.5, totalVideoSeconds - startSec);
    const maxSrc = resolveMaxSourceFrames(item);
    const nextOut = clamp(item.sourceInFrames + secondsToFrames(desiredVisDur * spd, fps), item.sourceInFrames + Math.round(fps * 0.5), maxSrc);
    updateItem(trackId, "AUDIO", item.id, { sourceOutFrames: nextOut, loop: false });
    setSuccessMsg(`Trimmed song to match video end (${totalVideoSeconds.toFixed(1)}s).`);
  }

  function moveAudioClipToNewTrack(sourceTrackId: string, item: TimelineItem, startAtZero = true) {
    if (!timeline) return;
    const nextStart = startAtZero ? 0 : item.timelineStartFrames;
    const moved: TimelineItem = { ...item, timelineStartFrames: nextStart };
    const newTrackId = makeId("track-audio");
    const nextTracks = timeline.tracks
      .map((t) => (t.id === sourceTrackId ? { ...t, items: t.items.filter((i) => i.id !== item.id) } : t))
      .concat({ id: newTrackId, type: "AUDIO", items: [moved] });
    persistTimeline({ ...timeline, tracks: nextTracks }, true);
    setSelectedItem({ trackId: newTrackId, trackType: "AUDIO", id: moved.id });
    setSuccessMsg(
      startAtZero
        ? `Moved "${item.label || "Audio"}" onto Track A${audioTracks.length + 1} starting at 0.0s!`
        : `Moved "${item.label || "Audio"}" onto Track A${audioTracks.length + 1}!`,
    );
  }

  function handleMoveVideoClip(dir: -1 | 1) {
    if (!timeline || !selectedItem || selectedItem.trackType !== "VIDEO" || !videoTrack) return;
    const idx = videoClips.findIndex((i) => i.id === selectedItem.id);
    if (idx < 0 || idx + dir < 0 || idx + dir >= videoClips.length) return;
    const copy = [...videoClips];
    const [m] = copy.splice(idx, 1);
    copy.splice(idx + dir, 0, m!);
    const nextTracks = timeline.tracks.map((t) => (t.id === videoTrack.id ? { ...t, items: reflowVideoItems(copy) } : t));
    persistTimeline({ ...timeline, tracks: nextTracks }, true);
  }

  function handleDropOnLane(e: React.DragEvent<HTMLDivElement>, target: { trackId?: string; trackType?: "VIDEO" | "AUDIO" | "TEXT"; createNewTrack?: boolean }) {
    e.preventDefault();
    e.stopPropagation();
    setDropHighlightTarget(null);

    const rect = rulerRef.current?.getBoundingClientRect();
    const dropSec = rect ? Math.max(0, (e.clientX - rect.left) / pixelsPerSecond) : currentTime;

    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      const f = files[0]!;
      const fKind = inferKindFromFile(f);
      void handleFileUpload(f, fKind, {
        targetTrackId: target.trackId,
        createNewTrack: Boolean(target.createNewTrack && fKind === "audio"),
        dropSeconds: dropSec,
      });
      return;
    }

    const libClip = draggingLibraryClipRef.current;
    if (libClip) {
      draggingLibraryClipRef.current = null;
      insertClipIntoTimeline(libClip, {
        targetTrackId: target.trackId,
        createNewTrack: Boolean(target.createNewTrack && libClip.mediaKind === "audio"),
        dropSeconds: dropSec,
      });
    }
  }

  function changeCanvasFormat(w: number, h: number) {
    if (!timeline) return;
    persistTimeline({ ...timeline, width: w, height: h }, true);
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
      : "aspect-[9/16] max-h-[400px]";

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

  const firstActiveAudio = Object.values(activeClipByAudioTrack).find(Boolean) || allAudioClips[0] || null;
  const tickStepSec = pixelsPerSecond >= 42 ? 5 : pixelsPerSecond >= 16 ? 10 : pixelsPerSecond >= 7 ? 30 : 60;
  const minorTickStepSec = pixelsPerSecond >= 42 ? 1 : pixelsPerSecond >= 16 ? 5 : 15;
  const rulerTicks = useMemo(() => {
    const list: number[] = [];
    for (let s = 0; s <= timelineMaxSeconds; s += minorTickStepSec) list.push(s);
    return list;
  }, [timelineMaxSeconds, minorTickStepSec]);

  return (
    <AppShell>
      {showProjectNav && projectId && (
        <ProjectWorkflowNav projectId={projectId} activeStep="editor" projectTitle={projectTitle} />
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); }}
        onDrop={(e) => {
          if (e.dataTransfer.files?.length) {
            e.preventDefault();
          }
        }}
        className="flex-1 flex flex-col h-[calc(100vh-0px)] bg-[#0f1014] text-zinc-100 overflow-hidden select-none"
      >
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

        {/* Hidden Multi-Track Synced Audio Elements */}
        {audioTracks.map((tr) => {
          const clip = activeClipByAudioTrack[tr.id] || tr.items[0];
          if (!clip?.storagePath) return null;
          return (
            <audio
              key={`${tr.id}:${clip.storagePath}`}
              ref={(el) => { audioRefs.current[tr.id] = el; }}
              src={mediaUrl(clip.storagePath)}
              preload="auto"
              onLoadedMetadata={(e) => {
                const aud = e.currentTarget;
                const startSec = clip.timelineStartFrames / fps;
                const spd = clamp(clip.speed ?? 1, 0.25, 4);
                const rel = Math.max(0, currentTime - startSec);
                aud.currentTime = clip.sourceInFrames / fps + rel * spd;
              }}
            />
          );
        })}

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
                    <span className="text-[10px] text-zinc-400">Or drag &amp; drop onto Timeline</span>
                  </label>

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
                            draggable
                            onDragStart={() => { draggingLibraryClipRef.current = clip; }}
                            onDragEnd={() => { draggingLibraryClipRef.current = null; }}
                            className="p-2 rounded-lg bg-[#1c1d24] border border-zinc-800 hover:border-cyan-500/40 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-zinc-200 truncate">{clip.title}</p>
                              <p className="text-[10px] text-zinc-500 truncate">
                                {clip.channelLabel} · {clip.durationSeconds.toFixed(1)}s
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => insertClipIntoTimeline(clip)}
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
                    <span className="text-[10px] text-zinc-400">Drag any song onto A1 or bottom New Track</span>
                  </label>

                  <p className="text-[10px] uppercase font-bold text-zinc-500 pt-1">Uploaded &amp; Studio Audio</p>
                  <div className="space-y-1.5">
                    {allLibraryClips
                      .filter((c) => c.mediaKind === "audio")
                      .map((aud) => (
                        <div
                          key={aud.id + aud.storagePath}
                          draggable
                          onDragStart={() => { draggingLibraryClipRef.current = aud; }}
                          onDragEnd={() => { draggingLibraryClipRef.current = null; }}
                          className="p-2 rounded-lg bg-[#1c1d24] border border-zinc-800 hover:border-purple-500/50 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-zinc-200 truncate">{aud.title}</p>
                            <p className="text-[10px] text-zinc-500">{aud.durationSeconds.toFixed(1)}s · {aud.channelLabel}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => insertClipIntoTimeline(aud)}
                              className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold"
                              title="Add to audio track"
                            >
                              + Add
                            </button>
                            <button
                              type="button"
                              onClick={() => insertClipIntoTimeline(aud, { createNewTrack: true, dropSeconds: 0 })}
                              className="px-1.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-purple-300 text-[10px] font-bold border border-zinc-700"
                              title="Add on new audio track at bottom"
                            >
                              +Track
                            </button>
                          </div>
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
                        for (const tr of audioTracks) audioRefs.current[tr.id]?.pause();
                      }}
                      style={{ filter: monitorCssFilter }}
                      playsInline
                      className={`w-full h-full ${currentVideoClip?.fitMode === "cover" ? "object-cover" : "object-contain"}`}
                    />
                  )}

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
                <button type="button" onClick={() => seekToTime(0)} className="p-1.5 text-zinc-400 hover:text-white" title="Jump to Start">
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
                  title="Jump to Video End"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                <span>V1 Vol: {Math.round((currentVideoClip?.volume ?? 1) * 100)}%</span>
                <span>Audio: {firstActiveAudio ? `${Math.round((firstActiveAudio.volume ?? 0.85) * 100)}%` : "None"}</span>
              </div>
            </div>
          </main>

          {/* RIGHT: CapCut Property Inspector */}
          <aside className="w-72 bg-[#15161b] border-l border-zinc-800 p-3 overflow-y-auto shrink-0 text-xs space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <span className="font-bold text-zinc-200 flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-cyan-400" />
                {inspectorTrackType === "AUDIO"
                  ? "Song / Audio Mix"
                  : inspectorTrackType === "TEXT"
                  ? "Text Overlay Style"
                  : "Clip Properties"}
              </span>
              {inspectorClip && (
                <button
                  type="button"
                  onClick={() => {
                    const tId = selectedItem?.trackId || videoTrack?.id || "";
                    if (tId) handleDeleteItem(tId, inspectorTrackType, inspectorClip.id);
                  }}
                  className="text-rose-400 hover:text-rose-300"
                  title="Remove from timeline"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!inspectorClip ? (
              <p className="text-zinc-500 text-center py-8">Click any Video, Song, or Text block below to trim, split, adjust speed, volume, fades, or filters.</p>
            ) : inspectorTrackType === "TEXT" ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">Text Content</label>
                  <input
                    type="text"
                    value={inspectorClip.textContent || ""}
                    onChange={(e) => updateItem(selectedItem!.trackId, "TEXT", inspectorClip.id, { textContent: e.target.value, label: e.target.value.slice(0, 28) })}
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
                      updateItem(selectedItem!.trackId, "TEXT", inspectorClip.id, {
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
                        updateItem(selectedItem!.trackId, "TEXT", inspectorClip.id, {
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
                      updateItem(selectedItem!.trackId, "TEXT", inspectorClip.id, {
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
                      updateItem(selectedItem!.trackId, "TEXT", inspectorClip.id, {
                        sourceOutFrames: inspectorClip.sourceOutFrames + Math.round(fps * 0.5),
                      })
                    }
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700"
                  >
                    +0.5s Dur
                  </button>
                </div>
              </div>
            ) : inspectorTrackType === "AUDIO" ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-purple-300 truncate">{inspectorClip.label}</p>
                  <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                    {itemDurationSeconds(inspectorClip, fps).toFixed(1)}s
                  </span>
                </div>

                {totalVideoSeconds > 0 && (
                  <button
                    type="button"
                    onClick={() => fitAudioClipToVideoEnd(selectedItem!.trackId, inspectorClip)}
                    className="w-full py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/50 text-purple-200 font-bold text-[11px]"
                  >
                    ✂ Trim Song to Video End ({totalVideoSeconds.toFixed(1)}s)
                  </button>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { timelineStartFrames: 0 });
                      setSuccessMsg(`Moved "${inspectorClip.label || "Audio"}" to 0.0s.`);
                    }}
                    className="py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-bold text-cyan-200"
                    title="Snap clip start to 0.0s (timeline start)"
                  >
                    ⏮ Start at 0s
                  </button>
                  <button
                    type="button"
                    onClick={() => moveAudioClipToNewTrack(selectedItem!.trackId, inspectorClip, true)}
                    className="py-1.5 rounded bg-purple-900/50 hover:bg-purple-800 border border-purple-700 text-[10px] font-bold text-purple-200"
                    title="Move down to a new audio track starting at 0s"
                  >
                    ⬇ New Track @ 0s
                  </button>
                </div>

                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                    Song Volume ({Math.round((inspectorClip.volume ?? 0.85) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={Math.round((inspectorClip.volume ?? 0.85) * 100)}
                    onChange={(e) => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { volume: Number(e.target.value) / 100 })}
                    className="w-full accent-purple-400"
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                    Audio Speed ({(inspectorClip.speed ?? 1).toFixed(2)}×)
                  </label>
                  <div className="grid grid-cols-4 gap-1">
                    {[0.75, 1, 1.25, 1.5].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { speed: spd })}
                        className={`py-1 rounded border text-[10px] font-bold ${
                          Math.abs((inspectorClip.speed ?? 1) - spd) < 0.05
                            ? "bg-purple-600 text-white border-purple-500"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400"
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="bg-zinc-900 border border-zinc-800 rounded p-1.5 space-y-1">
                    <span className="text-[9px] text-zinc-400 block">Trim Start ({(inspectorClip.sourceInFrames / fps).toFixed(1)}s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { sourceInFrames: Math.max(0, inspectorClip.sourceInFrames - Math.round(fps * 1)) })}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        -1s
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextIn = inspectorClip.sourceInFrames + Math.round(fps * 1);
                          if (nextIn < inspectorClip.sourceOutFrames - Math.round(fps * 0.5)) {
                            updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { sourceInFrames: nextIn });
                          }
                        }}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        +1s
                      </button>
                    </div>
                  </div>
                  <div className="bg-zinc-900 border border-zinc-800 rounded p-1.5 space-y-1">
                    <span className="text-[9px] text-zinc-400 block">Trim End ({(inspectorClip.sourceOutFrames / fps).toFixed(1)}s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const nextOut = inspectorClip.sourceOutFrames - Math.round(fps * 1);
                          if (nextOut > inspectorClip.sourceInFrames + Math.round(fps * 0.5)) {
                            updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { sourceOutFrames: nextOut, loop: false });
                          }
                        }}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        -1s
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const maxSrc = resolveMaxSourceFrames(inspectorClip);
                          updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { sourceOutFrames: Math.min(maxSrc, inspectorClip.sourceOutFrames + Math.round(fps * 1)) });
                        }}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        +1s
                      </button>
                    </div>
                  </div>
                </div>

                <label className="flex items-center justify-between p-2 rounded bg-zinc-900 border border-zinc-800 cursor-pointer">
                  <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Repeat className="h-3.5 w-3.5 text-purple-400" /> Loop to Video End
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(inspectorClip.loop)}
                    onChange={(e) => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { loop: e.target.checked })}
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
                      onChange={(e) => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { fadeInFrames: Number(e.target.value) })}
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
                      onChange={(e) => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { fadeOutFrames: Number(e.target.value) })}
                      className="w-full accent-purple-400"
                    />
                  </div>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { timelineStartFrames: 0 })}
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]"
                  >
                    Start at 0s
                  </button>
                  <button
                    type="button"
                    onClick={() => updateItem(selectedItem!.trackId, "AUDIO", inspectorClip.id, { timelineStartFrames: secondsToFrames(currentTime, fps) })}
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]"
                  >
                    Align Playhead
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
                    onChange={(e) => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { volume: Number(e.target.value) / 100 })}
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
                        onClick={() => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { volume: p.v })}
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
                        onClick={() => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { speed: spd })}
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
                      onClick={() => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { fitMode: fm })}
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
                        onClick={() => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { sourceInFrames: Math.max(0, inspectorClip.sourceInFrames - Math.round(fps * 0.5)) })}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextIn = inspectorClip.sourceInFrames + Math.round(fps * 0.5);
                          if (nextIn < inspectorClip.sourceOutFrames - Math.round(fps * 0.5)) {
                            updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { sourceInFrames: nextIn });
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
                            updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { sourceOutFrames: nextOut });
                          }
                        }}
                        className="flex-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const maxSrc = resolveMaxSourceFrames(inspectorClip);
                          updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { sourceOutFrames: Math.min(maxSrc, inspectorClip.sourceOutFrames + Math.round(fps * 0.5)) });
                        }}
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
                      onChange={(e) => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { fadeInFrames: Number(e.target.value) })}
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
                      onChange={(e) => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { fadeOutFrames: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-1 border-t border-zinc-800">
                  <div className="flex justify-between text-[10px] text-zinc-400">
                    <span>Color Adjustments</span>
                    <button
                      type="button"
                      onClick={() => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { brightness: 0, contrast: 1, saturation: 1 })}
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
                      onChange={(e) => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { brightness: Number(e.target.value) / 100 })}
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
                      onChange={(e) => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { contrast: Number(e.target.value) / 100 })}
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
                      onChange={(e) => updateItem(videoTrack!.id, "VIDEO", inspectorClip.id, { saturation: Number(e.target.value) / 100 })}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                </div>
              </div>
            )}
          </aside>
        </div>

        {/* BOTTOM: CapCut Multi-Track Timeline (V1, T1, A1, A2+ grouped at bottom) */}
        <section
          ref={timelineSectionRef}
          className="h-72 bg-[#121318] border-t border-zinc-800 flex flex-col shrink-0"
        >
          {/* CapCut Edit Action Toolbar */}
          <div className="h-9 bg-[#17181f] border-b border-zinc-800 px-3 flex items-center justify-between text-xs shrink-0 gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>

              <div className="h-4 w-px bg-zinc-700 mx-0.5" />

              <button
                type="button"
                onClick={handleSplitAtPlayhead}
                title="Split clip at playhead (Ctrl+B)"
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 flex items-center gap-1 border border-zinc-700 font-semibold shrink-0"
              >
                <Scissors className="h-3.5 w-3.5 text-cyan-400" /> Split
              </button>
              <button
                type="button"
                onClick={() => handleTrimEdgeAtPlayhead("left")}
                title="Cut left side up to playhead ( [ )"
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 border border-zinc-700 shrink-0"
              >
                <ArrowLeftToLine className="h-3.5 w-3.5 text-amber-400" /> Trim Left
              </button>
              <button
                type="button"
                onClick={() => handleTrimEdgeAtPlayhead("right")}
                title="Cut right side from playhead ( ] )"
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 border border-zinc-700 shrink-0"
              >
                <ArrowRightToLine className="h-3.5 w-3.5 text-amber-400" /> Trim Right
              </button>
              <button
                type="button"
                disabled={!selectedItem}
                onClick={() => selectedItem && handleDeleteItem(selectedItem.trackId, selectedItem.trackType, selectedItem.id)}
                title="Delete selected clip (Del)"
                className="px-2 py-1 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-200 border border-rose-800 flex items-center gap-1 disabled:opacity-40 shrink-0"
              >
                <Trash2 className="h-3 w-3" /> Delete
              </button>

              {selectedItem?.trackType === "AUDIO" && inspectorClip && (
                <>
                  {inspectorClip.timelineStartFrames > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        updateItem(selectedItem.trackId, "AUDIO", inspectorClip.id, { timelineStartFrames: 0 });
                        setSuccessMsg(`Moved "${inspectorClip.label || "Audio"}" to 0.0s.`);
                      }}
                      className="px-2 py-1 rounded bg-cyan-950/70 hover:bg-cyan-900 text-cyan-200 border border-cyan-700 text-[11px] font-bold shrink-0"
                    >
                      ⏮ Start 0s
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => moveAudioClipToNewTrack(selectedItem.trackId, inspectorClip, true)}
                    className="px-2 py-1 rounded bg-purple-950/70 hover:bg-purple-900 text-purple-200 border border-purple-700 text-[11px] font-bold shrink-0"
                    title="Move audio clip down onto a new track at 0s"
                  >
                    ⬇ New Track @ 0s
                  </button>
                  {totalVideoSeconds > 0 && (
                    <button
                      type="button"
                      onClick={() => fitAudioClipToVideoEnd(selectedItem.trackId, inspectorClip)}
                      className="px-2 py-1 rounded bg-purple-900/50 hover:bg-purple-800 text-purple-200 border border-purple-700 text-[11px] font-bold shrink-0"
                    >
                      Fit → {totalVideoSeconds.toFixed(1)}s
                    </button>
                  )}
                </>
              )}

              <span className="text-[11px] text-zinc-500 hidden xl:inline ml-1">
                V1: {totalVideoSeconds.toFixed(1)}s · Drag audio down to A2/+New Track · Ctrl+Scroll zooms
              </span>
            </div>

            {/* Timeline Zoom Controls (2px/s to 180px/s + Fit) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fitZoomToScreen()}
                title="Fit entire timeline inside window"
                className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[10px] font-bold flex items-center gap-1"
              >
                <Maximize2 className="h-3 w-3 text-cyan-400" /> Fit
              </button>
              <button
                type="button"
                onClick={() => setPixelsPerSecond((z) => clamp(Number((z * 0.8).toFixed(2)), MIN_ZOOM_PX_PER_SEC, MAX_ZOOM_PX_PER_SEC))}
                className="p-1 text-zinc-400 hover:text-white"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                min={MIN_ZOOM_PX_PER_SEC}
                max={MAX_ZOOM_PX_PER_SEC}
                step={0.5}
                value={pixelsPerSecond}
                onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
                className="w-24 accent-cyan-400"
              />
              <button
                type="button"
                onClick={() => setPixelsPerSecond((z) => clamp(Number((z * 1.25).toFixed(2)), MIN_ZOOM_PX_PER_SEC, MAX_ZOOM_PX_PER_SEC))}
                className="p-1 text-zinc-400 hover:text-white"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <span className="text-[10px] font-mono text-zinc-400 w-9 text-right">
                {Math.round((pixelsPerSecond / BASE_ZOOM_PX_PER_SEC) * 100)}%
              </span>
            </div>
          </div>

          <div className="flex-1 flex overflow-y-auto overflow-x-hidden">
            {/* Left Track Headers */}
            <div className="w-32 bg-[#15161c] border-r border-zinc-800 flex flex-col shrink-0 text-[11px]">
              <div className="h-6 border-b border-zinc-800 px-2 flex items-center justify-between text-[10px] text-zinc-500 font-bold uppercase shrink-0">
                <span>Tracks</span>
                <button
                  type="button"
                  onClick={addExtraAudioTrack}
                  title="Add new audio track at bottom"
                  className="text-purple-400 hover:text-purple-300 flex items-center gap-0.5 text-[9px]"
                >
                  <Plus className="h-3 w-3" /> Track
                </button>
              </div>

              {orderedTracks.map((tr) => {
                const isMuted = Boolean(mutedTracks[tr.id]);
                const audioIndex = audioTracks.findIndex((a) => a.id === tr.id) + 1;
                const textIndex = textTracks.findIndex((t) => t.id === tr.id) + 1;
                const isExtraAudio = tr.type === "AUDIO" && audioTracks.length > 1 && audioIndex > 1;
                return (
                  <div
                    key={tr.id}
                    className={`${tr.type === "TEXT" ? "h-10" : tr.type === "AUDIO" ? "h-12" : "h-14"} border-b border-zinc-800 px-2 flex items-center justify-between gap-1 shrink-0`}
                  >
                    <span
                      className={`font-bold flex items-center gap-1 truncate ${
                        tr.type === "VIDEO" ? "text-cyan-300" : tr.type === "AUDIO" ? "text-purple-300" : "text-amber-300"
                      }`}
                    >
                      {tr.type === "VIDEO" && <><Film className="h-3 w-3 shrink-0" /> V1 Video</>}
                      {tr.type === "AUDIO" && <><Music className="h-3 w-3 shrink-0" /> A{audioIndex} Song</>}
                      {tr.type === "TEXT" && <><Type className="h-3 w-3 shrink-0" /> T{textIndex} Text</>}
                    </span>
                    <div className="flex items-center gap-1">
                      {tr.type !== "TEXT" && (
                        <button
                          type="button"
                          onClick={() => setMutedTracks((prev) => ({ ...prev, [tr.id]: !prev[tr.id] }))}
                          className={isMuted ? "text-rose-400" : "text-zinc-400 hover:text-zinc-200"}
                          title={isMuted ? "Unmute Track" : "Mute Track"}
                        >
                          {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                        </button>
                      )}
                      {isExtraAudio && (
                        <button
                          type="button"
                          onClick={() => removeExtraTrack(tr.id)}
                          className="text-zinc-500 hover:text-rose-400"
                          title="Remove track"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Bottom drop zone header */}
              <div className="h-9 px-2 flex items-center text-[10px] text-zinc-500 italic shrink-0">
                + New Track
              </div>
            </div>

            {/* Scrollable Timeline Canvas */}
            <div ref={timelineScrollRef} className="flex-1 overflow-x-auto overflow-y-visible bg-[#0c0d10] relative">
              {/* Time Ruler (Click OR Drag to scrub smoothly!) */}
              <div
                ref={rulerRef}
                onPointerDown={(e) => {
                  scrubbingRef.current = true;
                  const rect = rulerRef.current?.getBoundingClientRect();
                  if (rect) seekToTime(Math.max(0, (e.clientX - rect.left) / pixelsPerSecond));
                }}
                style={{ width: `${timelineMaxSeconds * pixelsPerSecond}px` }}
                className="h-6 border-b border-zinc-800 bg-[#14151a] relative cursor-ew-resize select-none"
              >
                {rulerTicks.map((s) => {
                  const major = s % tickStepSec === 0;
                  return (
                    <div
                      key={s}
                      style={{ left: `${s * pixelsPerSecond}px` }}
                      className={`absolute bottom-0 border-l ${major ? "top-0 border-zinc-700" : "top-3 border-zinc-800/80"}`}
                    >
                      {major && <span className="text-[9px] font-mono text-zinc-400 pl-1">{formatRulerSec(s)}</span>}
                    </div>
                  );
                })}
              </div>

              {/* Dynamic Tracks + Playhead */}
              <div
                style={{ width: `${timelineMaxSeconds * pixelsPerSecond}px` }}
                className="relative"
              >
                {/* Playhead Cap & Line */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    scrubbingRef.current = true;
                  }}
                  style={{ left: `${currentTime * pixelsPerSecond}px` }}
                  className="absolute top-0 bottom-0 z-30 w-0.5 bg-cyan-400 cursor-ew-resize"
                >
                  <div className="w-3 h-3 -ml-[5px] -mt-1.5 bg-cyan-400 rotate-45 rounded-[2px] shadow" />
                </div>

                {orderedTracks.map((track) => {
                  const rowHeightClass = track.type === "TEXT" ? "h-10" : track.type === "AUDIO" ? "h-12" : "h-14";
                  const isHighlighted = dropHighlightTarget === track.id;

                  return (
                    <div
                      key={track.id}
                      ref={(el) => { trackLaneRefs.current[track.id] = el; }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDropHighlightTarget(track.id);
                      }}
                      onDragLeave={() => setDropHighlightTarget((cur) => (cur === track.id ? null : cur))}
                      onDrop={(e) => handleDropOnLane(e, { trackId: track.id, trackType: track.type })}
                      onClick={(e) => {
                        if (e.target === e.currentTarget && rulerRef.current) {
                          const rect = rulerRef.current.getBoundingClientRect();
                          seekToTime(Math.max(0, (e.clientX - rect.left) / pixelsPerSecond));
                        }
                      }}
                      className={`${rowHeightClass} border-b border-zinc-800/70 relative transition-colors ${
                        isHighlighted ? "bg-purple-950/40 ring-1 ring-inset ring-purple-400/70" : track.type === "AUDIO" ? "bg-[#101015]" : ""
                      }`}
                    >
                      {track.items.map((item) => {
                        const dur = itemDurationSeconds(item, fps);
                        const startSec = item.timelineStartFrames / fps;
                        const visDur = item.loop && track.type === "AUDIO" ? Math.max(dur, totalVideoSeconds - startSec) : dur;
                        const leftPx = startSec * pixelsPerSecond;
                        const widthPx = Math.max(24, visDur * pixelsPerSecond);
                        const isSel = selectedItem?.id === item.id;
                        const maxSrcFrames = resolveMaxSourceFrames(item);

                        const startEdgeTrim = (mode: "move" | "trim-left" | "trim-right", ev: React.PointerEvent) => {
                          ev.stopPropagation();
                          setSelectedItem({ trackId: track.id, trackType: track.type, id: item.id });
                          dragTrimRef.current = {
                            mode,
                            trackId: track.id,
                            trackType: track.type,
                            itemId: item.id,
                            startX: ev.clientX,
                            origTimelineStartFrames: item.timelineStartFrames,
                            origSourceInFrames: item.sourceInFrames,
                            origSourceOutFrames: item.sourceOutFrames,
                            maxSourceFrames: maxSrcFrames,
                            speed: item.speed ?? 1,
                          };
                        };

                        const colorStyle =
                          track.type === "VIDEO"
                            ? isSel
                              ? "border-cyan-400 bg-cyan-950/75 ring-1 ring-cyan-400"
                              : "border-cyan-800/60 bg-[#14232a]"
                            : track.type === "AUDIO"
                            ? isSel
                              ? "border-purple-400 bg-purple-950/80 ring-1 ring-purple-400"
                              : "border-purple-800/60 bg-purple-950/40"
                            : isSel
                            ? "border-amber-400 bg-amber-950/80 text-amber-200 ring-1 ring-amber-400"
                            : "border-amber-800/60 bg-amber-950/40 text-amber-300";

                        const waveBars =
                          track.type === "AUDIO"
                            ? generateSongWaveBars(item.label || item.id, clamp(Math.floor(widthPx / 5), 10, 140))
                            : [];

                        return (
                          <div
                            key={item.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedItem({ trackId: track.id, trackType: track.type, id: item.id });
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              seekToTime(startSec);
                            }}
                            onPointerDown={(e) => {
                              if (track.type !== "VIDEO") startEdgeTrim("move", e);
                            }}
                            style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                            className={`group absolute top-1 bottom-1 rounded-md border px-2 py-1 overflow-hidden flex flex-col justify-between ${
                              track.type === "VIDEO" ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                            } ${colorStyle}`}
                          >
                            {/* Left Edge Trim Handle */}
                            <div
                              onPointerDown={(e) => startEdgeTrim("trim-left", e)}
                              onClick={(e) => e.stopPropagation()}
                              title="Drag to trim clip start"
                              className="absolute left-0 top-0 bottom-0 w-2 bg-white/0 group-hover:bg-white/25 hover:!bg-cyan-300 cursor-ew-resize z-20 transition-colors"
                            />
                            {/* Right Edge Trim Handle */}
                            <div
                              onPointerDown={(e) => startEdgeTrim("trim-right", e)}
                              onClick={(e) => e.stopPropagation()}
                              title="Drag to trim clip end"
                              className="absolute right-0 top-0 bottom-0 w-2 bg-white/0 group-hover:bg-white/25 hover:!bg-cyan-300 cursor-ew-resize z-20 transition-colors"
                            />

                            {track.type === "AUDIO" && (
                              <div className="absolute inset-0 px-1.5 flex items-center gap-[3px] opacity-55 pointer-events-none">
                                {waveBars.map((bh, bi) => (
                                  <div key={bi} style={{ height: `${bh}%` }} className="w-[2px] bg-purple-400 rounded-full shrink-0" />
                                ))}
                              </div>
                            )}

                            {track.type === "TEXT" ? (
                              <span className="text-[10px] font-bold truncate pointer-events-none px-1">
                                {item.textContent || "Text"}
                              </span>
                            ) : (
                              <>
                                <div className="relative z-10 flex items-center justify-between gap-1 text-[10px] font-bold pointer-events-none px-0.5">
                                  <span className={`truncate ${track.type === "VIDEO" ? "text-cyan-200" : "text-purple-200"}`}>
                                    {item.label || (track.type === "VIDEO" ? "Clip" : "Song")}
                                  </span>
                                  <span className="font-mono text-[9px] text-zinc-300 shrink-0">
                                    {item.loop ? "Loop" : `${visDur.toFixed(1)}s`}
                                  </span>
                                </div>
                                <div className="relative z-10 text-[9px] font-mono text-zinc-300/80 flex justify-between pointer-events-none px-0.5">
                                  <span>{(item.speed ?? 1).toFixed(1)}×</span>
                                  <span>Vol {Math.round((item.volume ?? (track.type === "AUDIO" ? 0.85 : 1)) * 100)}%</span>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}

                {/* Bottom Drop Zone to Add New Track cleanly */}
                <div
                  ref={newAudioTrackLaneRef}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropHighlightTarget("__NEW_AUDIO_TRACK__");
                  }}
                  onDragLeave={() => setDropHighlightTarget((cur) => (cur === "__NEW_AUDIO_TRACK__" ? null : cur))}
                  onDrop={(e) => handleDropOnLane(e, { createNewTrack: true })}
                  className={`h-9 flex items-center px-3 text-[10px] border-b border-dashed transition-colors ${
                    dropHighlightTarget === "__NEW_AUDIO_TRACK__" || dropHighlightTarget === "__NEW_TRACK__"
                      ? "bg-purple-950/50 border-purple-400 text-purple-200 font-bold"
                      : "border-zinc-800/70 text-zinc-500"
                  }`}
                >
                  Drop song/clip here (or drag any A1 clip straight down) to create A{audioTracks.length + 1} at bottom
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
