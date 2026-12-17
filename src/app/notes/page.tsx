"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/nav/AppShell";
import {
  StickyNote,
  Plus,
  Pin,
  PinOff,
  Check,
  Copy,
  Pencil,
  Trash2,
  Search,
  RotateCcw,
  PenTool,
  CheckCircle2,
  Circle,
  X,
  Save,
} from "lucide-react";

interface StudioNoteItem {
  id: string;
  title: string;
  channelTag: string;
  category: string;
  content: string;
  isPinned: boolean;
  isDone: boolean;
  presetKey?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

const CHANNEL_OPTIONS = [
  "CinemaSceneSketch",
  "TheInedibleKitchen",
  "TVKadviser",
  "General",
] as const;

const CATEGORY_OPTIONS = [
  "Viral Strategy",
  "Episode Idea",
  "Hook & Title",
  "Checklist",
] as const;

const CHANNEL_BADGE_STYLES: Record<string, string> = {
  CinemaSceneSketch: "bg-rose-50 text-rose-700 border-rose-200",
  TheInedibleKitchen: "bg-amber-50 text-amber-700 border-amber-200",
  TVKadviser: "bg-sky-50 text-sky-700 border-sky-200",
  General: "bg-slate-100 text-slate-700 border-slate-200",
};

export default function NotesPage() {
  const [notes, setNotes] = useState<StudioNoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [channelFilter, setChannelFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [hideDone, setHideDone] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Composer / Edit state
  const [showComposer, setShowComposer] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formChannelTag, setFormChannelTag] = useState<string>("CinemaSceneSketch");
  const [formCategory, setFormCategory] = useState<string>("Episode Idea");
  const [formContent, setFormContent] = useState("");
  const [formPinned, setFormPinned] = useState(true);

  const loadNotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/notes", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Failed to load notes");
      }
      setNotes(json.data?.notes || json.notes || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((n) => {
      if (channelFilter !== "ALL" && n.channelTag !== channelFilter) return false;
      if (hideDone && n.isDone) return false;
      if (q) {
        const hay = `${n.title}\n${n.content}\n${n.category}\n${n.channelTag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notes, channelFilter, hideDone, searchQuery]);

  function openNewComposer() {
    setEditingId(null);
    setFormTitle("");
    setFormChannelTag(channelFilter !== "ALL" ? channelFilter : "CinemaSceneSketch");
    setFormCategory("Episode Idea");
    setFormContent("");
    setFormPinned(false);
    setShowComposer(true);
  }

  function openEditComposer(note: StudioNoteItem) {
    setEditingId(note.id);
    setFormTitle(note.title);
    setFormChannelTag(note.channelTag);
    setFormCategory(note.category);
    setFormContent(note.content);
    setFormPinned(note.isPinned);
    setShowComposer(true);
  }

  function closeComposer() {
    setShowComposer(false);
    setEditingId(null);
  }

  async function saveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) {
      setError("Please enter both a title and note content.");
      return;
    }

    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const payload = {
        title: formTitle.trim(),
        channelTag: formChannelTag,
        category: formCategory,
        content: formContent.trim(),
        isPinned: formPinned,
      };
      const res = await fetch(editingId ? `/api/notes/${editingId}` : "/api/notes", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to save note");
      }
      closeComposer();
      setStatusMessage(editingId ? "Note updated." : "New note saved.");
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setSaving(false);
    }
  }

  async function togglePin(note: StudioNoteItem) {
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned: !note.isPinned }),
      });
      if (!res.ok) throw new Error("Failed to update pin");
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update pin");
    }
  }

  async function toggleDone(note: StudioNoteItem) {
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDone: !note.isDone }),
      });
      if (!res.ok) throw new Error("Failed to update status");
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    }
  }

  async function deleteNote(note: StudioNoteItem) {
    try {
      const res = await fetch(`/api/notes/${note.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete note");
      setStatusMessage(`Deleted "${note.title}".`);
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete note");
    }
  }

  async function restoreStarterNotes() {
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore_defaults" }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Failed to restore starter notes");
      }
      const payload = json.data || json;
      setNotes(payload.notes || []);
      const restoredCount = payload.restoredCount ?? 0;
      setStatusMessage(
        restoredCount > 0
          ? `Restored ${restoredCount} missing starter idea(s).`
          : "All 6 CinemaSceneSketch starter ideas are already in your Notes."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore starter notes");
    } finally {
      setSaving(false);
    }
  }

  async function copyNote(note: StudioNoteItem) {
    try {
      await navigator.clipboard.writeText(`${note.title}\n\n${note.content}`);
      setCopiedId(note.id);
      setTimeout(() => setCopiedId((prev) => (prev === note.id ? null : prev)), 1800);
    } catch {
      // Clipboard may be blocked in insecure contexts
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-5 py-6 space-y-5">
        {/* Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-amber-500/10 p-2 text-amber-600 border border-amber-500/20">
                <StickyNote className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                  Channel Notes &amp; Content Ideas
                </h1>
                <p className="text-xs text-slate-500">
                  Keep your high-retention Short formulas, movie/song episode ideas, hooks, and pinned comment plans in one place.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void restoreStarterNotes()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
              title="Re-add any deleted CinemaSceneSketch starter ideas without overwriting custom notes"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
              Restore 6 Starter Ideas
            </button>
            <button
              type="button"
              onClick={openNewComposer}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 transition shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              New Note
            </button>
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700">
            {statusMessage}
          </div>
        )}

        {/* Composer / Editor Modal-like Card */}
        {showComposer && (
          <form
            onSubmit={(e) => void saveNote(e)}
            className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingId ? "Edit Note" : "Add New Channel Note / Episode Idea"}
              </h2>
              <button
                type="button"
                onClick={closeComposer}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Title
                </label>
                <input
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder='e.g. Ep. 2 — "Venmathi Venmathiye" (Minnale) Hook & Song Cut'
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Channel
                </label>
                <select
                  value={formChannelTag}
                  onChange={(e) => setFormChannelTag(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-400 focus:outline-none"
                >
                  {CHANNEL_OPTIONS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Category
                </label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-400 focus:outline-none"
                >
                  {CATEGORY_OPTIONS.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formPinned}
                    onChange={(e) => setFormPinned(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  Pin note to top
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Notes / Strategy / Hook Text
              </label>
              <textarea
                value={formContent}
                onChange={(e) => setFormContent(e.target.value)}
                rows={6}
                placeholder="Write your scene notes, opening hook text, exact song timestamp, or title ideas..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs text-slate-900 leading-relaxed focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeComposer}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 transition disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : editingId ? "Update Note" : "Save Note"}
              </button>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {["ALL", ...CHANNEL_OPTIONS].map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={`rounded-xl px-3 py-1.5 text-[11px] font-bold border transition ${
                  channelFilter === ch
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {ch === "ALL" ? `All (${notes.length})` : ch}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={hideDone}
                onChange={(e) => setHideDone(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600"
              />
              Hide completed
            </label>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes..."
                className="w-56 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-amber-400 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Notes Grid */}
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
            Loading notes...
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
            <p className="text-xs font-semibold text-slate-600">
              No matching notes found.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={openNewComposer}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Add a Note
              </button>
              <button
                type="button"
                onClick={() => {
                  setChannelFilter("ALL");
                  setSearchQuery("");
                  setHideDone(false);
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Clear Filters
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredNotes.map((note) => {
              const badgeStyle =
                CHANNEL_BADGE_STYLES[note.channelTag] ||
                "bg-slate-100 text-slate-700 border-slate-200";
              const lines = note.content.split("\n");

              return (
                <article
                  key={note.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs transition ${
                    note.isDone
                      ? "border-slate-200 opacity-75"
                      : note.isPinned
                        ? "border-amber-200/90 ring-1 ring-amber-500/10"
                        : "border-slate-200"
                  }`}
                >
                  <div className="space-y-3">
                    {/* Card Top Metadata + Actions */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {note.isPinned && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            <Pin className="h-2.5 w-2.5" />
                            Pinned
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeStyle}`}
                        >
                          {note.channelTag}
                        </span>
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {note.category}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleDone(note)}
                          title={note.isDone ? "Mark active" : "Mark completed"}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-600 transition"
                        >
                          {note.isDone ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Circle className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void togglePin(note)}
                          title={note.isPinned ? "Unpin note" : "Pin to top"}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-amber-600 transition"
                        >
                          {note.isPinned ? (
                            <PinOff className="h-3.5 w-3.5 text-amber-600" />
                          ) : (
                            <Pin className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyNote(note)}
                          title="Copy note"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                        >
                          {copiedId === note.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditComposer(note)}
                          title="Edit note"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteNote(note)}
                          title="Delete note"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Title */}
                    <h3
                      className={`text-sm font-extrabold leading-snug ${
                        note.isDone ? "line-through text-slate-400" : "text-slate-900"
                      }`}
                    >
                      {note.title}
                    </h3>

                    {/* Body */}
                    <div className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                      {lines.map((line, idx) => {
                        const trimmed = line.trim();
                        if (!trimmed) return <div key={idx} className="h-1" />;
                        if (trimmed.startsWith("Why it works:")) {
                          return (
                            <div
                              key={idx}
                              className="mt-2 rounded-xl border border-amber-200/70 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950"
                            >
                              <span className="font-bold">Why it works:</span>
                              {trimmed.slice("Why it works:".length)}
                            </div>
                          );
                        }
                        if (trimmed.startsWith("•") || trimmed.startsWith("-")) {
                          return (
                            <p key={idx} className="pl-2 text-slate-700">
                              {trimmed}
                            </p>
                          );
                        }
                        return <p key={idx}>{trimmed}</p>;
                      })}
                    </div>
                  </div>

                  {/* Card Footer */}
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">
                      Updated {new Date(note.updatedAt).toLocaleDateString()}
                    </span>
                    {note.channelTag === "CinemaSceneSketch" && (
                      <Link
                        href="/sketch-studio"
                        className="inline-flex items-center gap-1 font-bold text-rose-600 hover:text-rose-700 transition"
                      >
                        <PenTool className="h-3 w-3" />
                        Open in Cinema Sketch →
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
