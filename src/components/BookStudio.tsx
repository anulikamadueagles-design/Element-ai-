import React, { useEffect, useRef, useState } from "react";
import { apiFetch, downloadDocumentExport, streamBookChapter } from "../lib/api";
import type { BookChapter, BookProject } from "../types";
import {
  BookOpen,
  Download,
  Loader2,
  Lock,
  Plus,
  Save,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from "lucide-react";

const BOOK_GENRES = [
  "Science Fiction",
  "Mystery & Crime",
  "Epic Fantasy",
  "Psychological Thriller",
  "Romance & Drama",
  "Gothic & Cosmic Horror",
  "Historical Fiction",
  "Cyberpunk & Dystopia",
  "Literary & Philosophical",
  "Action & Adventure",
];

const WRITING_STYLES = [
  "Cinematic & Vivid",
  "Deep POV & Atmospheric",
  "Literary & Crisp",
  "Fast-Paced Commercial",
  "Lyrical & Mythic",
  "Noir & Spare",
];

export const BookStudio: React.FC<{ focusId?: string | null; userPlan?: string }> = ({
  focusId,
  userPlan = "free",
}) => {
  const isFree = userPlan === "free";
  const openUpgrade = (feature: string, errorText: string) => {
    window.dispatchEvent(
      new CustomEvent("ultimate:plan-limit", {
        detail: { code: "PLAN_LIMIT", feature, requiredPlan: "pro", error: errorText },
      })
    );
  };
  const [books, setBooks] = useState<BookProject[]>([]);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state
  const [newTitle, setNewTitle] = useState("");
  const [newGenre, setNewGenre] = useState(BOOK_GENRES[0]);
  const [newStyle, setNewStyle] = useState(WRITING_STYLES[0]);
  const [newSynopsis, setNewSynopsis] = useState("");
  const [newWorld, setNewWorld] = useState("");
  const [newCharacters, setNewCharacters] = useState("");
  const [newChapterCount, setNewChapterCount] = useState(8);

  // Editor state
  const [draftContent, setDraftContent] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftOutline, setDraftOutline] = useState("");
  const [writeDirection, setWriteDirection] = useState("");
  const [revisionPrompt, setRevisionPrompt] = useState("");
  const [targetWords, setTargetWords] = useState(1200);
  const [saveToDocs, setSaveToDocs] = useState(false);

  const [loading, setLoading] = useState(false);
  const [generatingOutline, setGeneratingOutline] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [revising, setRevising] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const activeBook = books.find((b) => b.id === activeBookId) || null;
  const activeChapter = activeBook?.chapters.find((c) => c.id === activeChapterId) || null;

  const loadBooks = async (selectBookId?: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ books: BookProject[] }>("/api/books");
      setBooks(res.books || []);
      const targetId = selectBookId || focusId || activeBookId;
      const matched = res.books.find((b) => b.id === targetId) || res.books[0] || null;
      if (matched) {
        setActiveBookId(matched.id);
        setActiveChapterId((prev) =>
          matched.chapters.some((c) => c.id === prev) ? prev : matched.chapters[0]?.id || null
        );
      } else {
        setActiveBookId(null);
        setActiveChapterId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load books");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBooks(focusId || undefined);
  }, []);

  useEffect(() => {
    if (focusId && books.some((b) => b.id === focusId)) {
      setActiveBookId(focusId);
    }
  }, [focusId, books.length]);

  useEffect(() => {
    if (activeChapter) {
      setDraftTitle(activeChapter.title);
      setDraftOutline(activeChapter.outline || "");
      setDraftContent(activeChapter.content || "");
    } else {
      setDraftTitle("");
      setDraftOutline("");
      setDraftContent("");
    }
  }, [activeChapter?.id]);

  const handleCreateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setError(null);
    try {
      const res = await apiFetch<{ book: BookProject }>("/api/books", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          genre: newGenre,
          writing_style: newStyle,
          synopsis: newSynopsis.trim(),
          world_setting: newWorld.trim(),
          characters: newCharacters.trim(),
          target_chapter_count: newChapterCount,
        }),
      });
      setBooks((prev) => [res.book, ...prev]);
      setActiveBookId(res.book.id);
      setActiveChapterId(null);
      setShowCreateForm(false);
      setNewTitle("");
      setNewSynopsis("");
      setNewWorld("");
      setNewCharacters("");
      setNotice("Story Bible created. Generate a chapter outline to begin writing.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create book");
    }
  };

  const handleDeleteBook = async (id: string) => {
    try {
      await apiFetch(`/api/books/${id}`, { method: "DELETE" });
      const remaining = books.filter((b) => b.id !== id);
      setBooks(remaining);
      if (activeBookId === id) {
        setActiveBookId(remaining[0]?.id || null);
        setActiveChapterId(remaining[0]?.chapters[0]?.id || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleGenerateOutline = async (replaceExisting: boolean) => {
    if (!activeBook) return;
    setGeneratingOutline(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ chapters: BookChapter[] }>(`/api/books/${activeBook.id}/outline`, {
        method: "POST",
        body: JSON.stringify({
          chapterCount: activeBook.target_chapter_count || 8,
          replaceExisting,
        }),
      });
      setBooks((prev) =>
        prev.map((b) =>
          b.id === activeBook.id
            ? {
                ...b,
                chapters: res.chapters,
                total_words: res.chapters.reduce((s, c) => s + Number(c.word_count || 0), 0),
              }
            : b
        )
      );
      if (res.chapters.length > 0) setActiveChapterId(res.chapters[0].id);
      setNotice(`Generated ${res.chapters.length} chapters for "${activeBook.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Outline generation failed");
    } finally {
      setGeneratingOutline(false);
    }
  };

  const handleAddChapter = async () => {
    if (!activeBook) return;
    try {
      const res = await apiFetch<{ chapter: BookChapter }>(`/api/books/${activeBook.id}/chapters`, {
        method: "POST",
        body: JSON.stringify({
          title: `Chapter ${activeBook.chapters.length + 1}`,
          outline: "",
        }),
      });
      setBooks((prev) =>
        prev.map((b) => (b.id === activeBook.id ? { ...b, chapters: [...b.chapters, res.chapter] } : b))
      );
      setActiveChapterId(res.chapter.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add chapter");
    }
  };

  const handleSaveChapter = async () => {
    if (!activeBook || !activeChapter) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ chapter: BookChapter }>(
        `/api/books/${activeBook.id}/chapters/${activeChapter.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            title: draftTitle,
            outline: draftOutline,
            content: draftContent,
          }),
        }
      );
      setBooks((prev) =>
        prev.map((b) => {
          if (b.id !== activeBook.id) return b;
          const nextChapters = b.chapters.map((c) => (c.id === activeChapter.id ? res.chapter : c));
          return {
            ...b,
            chapters: nextChapters,
            total_words: nextChapters.reduce((s, c) => s + Number(c.word_count || 0), 0),
          };
        })
      );
      setNotice("Chapter saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleStreamChapter = async () => {
    if (!activeBook || !activeChapter || streaming) return;
    setStreaming(true);
    setError(null);
    setNotice(null);
    setDraftContent("");
    const controller = new AbortController();
    abortRef.current = controller;

    let acc = "";
    await streamBookChapter(
      activeBook.id,
      activeChapter.id,
      { targetWords, direction: writeDirection.trim() },
      {
        onDelta: (chunk) => {
          acc += chunk;
          setDraftContent(acc);
        },
        onDone: (data) => {
          setDraftContent(data.content);
          setBooks((prev) =>
            prev.map((b) => {
              if (b.id !== activeBook.id) return b;
              const nextChapters = b.chapters.map((c) =>
                c.id === activeChapter.id ? { ...c, content: data.content, word_count: data.word_count } : c
              );
              return {
                ...b,
                chapters: nextChapters,
                total_words: nextChapters.reduce((s, c) => s + Number(c.word_count || 0), 0),
              };
            })
          );
          setStreaming(false);
          setNotice(`Drafted ${data.word_count.toLocaleString()} words.`);
        },
        onError: (msg) => {
          setError(msg);
          setStreaming(false);
        },
      },
      controller.signal
    );
  };

  const handleReviseChapter = async () => {
    if (!activeBook || !activeChapter || !revisionPrompt.trim() || !draftContent.trim()) return;
    setRevising(true);
    setError(null);
    try {
      const res = await apiFetch<{ chapter: BookChapter }>(
        `/api/books/${activeBook.id}/chapters/${activeChapter.id}/revise`,
        {
          method: "POST",
          body: JSON.stringify({ instruction: revisionPrompt.trim(), content: draftContent }),
        }
      );
      setDraftContent(res.chapter.content);
      setBooks((prev) =>
        prev.map((b) => {
          if (b.id !== activeBook.id) return b;
          const nextChapters = b.chapters.map((c) => (c.id === activeChapter.id ? res.chapter : c));
          return {
            ...b,
            chapters: nextChapters,
            total_words: nextChapters.reduce((s, c) => s + Number(c.word_count || 0), 0),
          };
        })
      );
      setRevisionPrompt("");
      setNotice("Revision applied.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revision failed");
    } finally {
      setRevising(false);
    }
  };

  const handleExportManuscript = async (format: "pdf" | "md" | "html" | "txt") => {
    if (!activeBook) return;
    setExporting(format);
    setError(null);
    try {
      const compiled = [
        `# ${activeBook.title}`,
        `Genre: ${activeBook.genre} · Style: ${activeBook.writing_style}`,
        activeBook.synopsis ? `\n## Synopsis\n${activeBook.synopsis}` : "",
        ...activeBook.chapters.map(
          (ch) => `\n---\n\n## Chapter ${ch.chapter_number}: ${ch.title}\n\n${ch.content || ch.outline || ""}`
        ),
      ]
        .filter(Boolean)
        .join("\n\n");

      if (format === "pdf" && isFree) {
        openUpgrade("Book PDF Export", "Print-ready PDF manuscript export requires ULTIMATE Pro.");
        setExporting(null);
        return;
      }
      const res = await downloadDocumentExport({
        title: activeBook.title,
        content: compiled,
        format,
        saveToMyFiles: saveToDocs,
        source: "book",
      });
      setNotice(
        res.savedFile
          ? `Exported ${format.toUpperCase()} and saved "${res.savedFile.original_name}" to Documents.`
          : `Exported manuscript as ${format.toUpperCase()}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(null);
    }
  };

  const liveWordCount = draftContent.trim() ? draftContent.trim().split(/\s+/).length : 0;

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold tracking-tight">Book & Novel Studio</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Build story bibles, generate structured chapter outlines, stream full chapters live, revise prose, and export manuscripts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{showCreateForm ? "Close Form" : "New Book Project"}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-amber-400">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-white dark:bg-[#12141c] px-4 py-2.5 text-xs text-neutral-700 dark:text-neutral-200">
            {notice}
          </div>
        )}

        {showCreateForm && (
          <form
            onSubmit={handleCreateBook}
            className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold">Story Bible Setup</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Book Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="The Crimson Meridian"
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Genre</label>
                <select
                  value={newGenre}
                  onChange={(e) => setNewGenre(e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
                >
                  {BOOK_GENRES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Writing Style</label>
                <select
                  value={newStyle}
                  onChange={(e) => setNewStyle(e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
                >
                  {WRITING_STYLES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Synopsis / Premise</label>
                <textarea
                  rows={2}
                  value={newSynopsis}
                  onChange={(e) => setNewSynopsis(e.target.value)}
                  placeholder="Core conflict, stakes, and emotional arc..."
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Target Chapters</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={newChapterCount}
                  onChange={(e) => setNewChapterCount(Math.max(1, Math.min(24, Number(e.target.value) || 8)))}
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">World & Setting</label>
                <textarea
                  rows={2}
                  value={newWorld}
                  onChange={(e) => setNewWorld(e.target.value)}
                  placeholder="Key locations, era, rules, atmosphere..."
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Characters</label>
                <textarea
                  rows={2}
                  value={newCharacters}
                  onChange={(e) => setNewCharacters(e.target.value)}
                  placeholder="Protagonist, allies, antagonist, motivations..."
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-5 py-2 text-sm font-semibold whitespace-nowrap shrink-0"
              >
                Create Book Project
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Books & Chapters Sidebar */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Your Manuscripts</h2>
                <span className="text-xs text-neutral-500 tabular-nums">{books.length}</span>
              </div>
              {loading ? (
                <p className="text-xs text-neutral-500 py-3">Loading books...</p>
              ) : books.length === 0 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400 py-4">
                  No books yet. Create a Story Bible to draft chapters with live streaming.
                </p>
              ) : (
                <div className="space-y-2">
                  {books.map((b) => (
                    <div
                      key={b.id}
                      onClick={() => {
                        setActiveBookId(b.id);
                        setActiveChapterId(b.chapters[0]?.id || null);
                      }}
                      className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                        activeBook?.id === b.id
                          ? "border-amber-500 bg-amber-50 dark:border-red-500/50 dark:bg-amber-950/30"
                          : "border-neutral-200 dark:border-white/[0.08] hover:border-neutral-300 dark:hover:border-white/20"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{b.title}</p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                            {b.genre} · <span className="tabular-nums">{b.chapters.length} ch</span> ·{" "}
                            <span className="tabular-nums">{b.total_words.toLocaleString()} words</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Delete book"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteBook(b.id);
                          }}
                          className="p-1 text-neutral-400 hover:text-red-500 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {activeBook && (
              <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Chapters</h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleGenerateOutline(activeBook.chapters.length === 0)}
                      disabled={generatingOutline}
                      className="inline-flex items-center gap-1 rounded-md bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1 text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {generatingOutline ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      <span>{activeBook.chapters.length ? "Add Outline" : "Generate Outline"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddChapter}
                      aria-label="Add chapter"
                      className="rounded-md border border-neutral-200 dark:border-white/10 p-1 hover:bg-neutral-100 dark:hover:bg-white/[0.06]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {activeBook.chapters.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 py-3">
                    Generate an outline or add Chapter 1 manually.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                    {activeBook.chapters.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setActiveChapterId(ch.id)}
                        className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                          activeChapter?.id === ch.id
                            ? "border-amber-500 bg-amber-50 dark:border-red-500/50 dark:bg-amber-950/30"
                            : "border-transparent hover:bg-neutral-100 dark:hover:bg-white/[0.05]"
                        }`}
                      >
                        <p className="text-xs font-semibold truncate">
                          Ch {ch.chapter_number}: {ch.title}
                        </p>
                        <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                          {ch.word_count.toLocaleString()} words
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-neutral-200 dark:border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Export Manuscript</span>
                    <label className="flex items-center gap-1.5 text-[11px] text-neutral-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveToDocs}
                        onChange={(e) => setSaveToDocs(e.target.checked)}
                        className="accent-red-600"
                      />
                      <span>Save to Documents</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["pdf", "md", "html", "txt"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        disabled={exporting !== null || (activeBook.chapters.length === 0 && !(fmt === "pdf" && isFree))}
                        onClick={() => handleExportManuscript(fmt)}
                        className={`inline-flex items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-medium uppercase hover:bg-neutral-100 dark:hover:bg-white/[0.06] disabled:opacity-40 whitespace-nowrap ${
                          fmt === "pdf" && isFree
                            ? "border-amber-500/40 text-amber-700 dark:text-amber-400"
                            : "border-neutral-200 dark:border-white/10"
                        }`}
                      >
                        {exporting === fmt ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : fmt === "pdf" && isFree ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        <span>{fmt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Chapter Editor */}
          <div className="lg:col-span-8">
            {!activeBook ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/[0.1] p-12 text-center space-y-3">
                <BookOpen className="h-8 w-8 mx-auto text-red-500/70" />
                <p className="text-sm font-medium">Create or select a Book Project to open the manuscript editor.</p>
              </div>
            ) : !activeChapter ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/[0.1] p-12 text-center space-y-3">
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  <strong>{activeBook.title}</strong> ({activeBook.genre}) is ready. Generate a chapter outline to start streaming chapters.
                </p>
                <button
                  type="button"
                  onClick={() => handleGenerateOutline(true)}
                  disabled={generatingOutline}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {generatingOutline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  <span>Generate {activeBook.target_chapter_count}-Chapter Outline</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 md:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/[0.08] pb-3">
                  <div className="flex-1 min-w-[200px]">
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="w-full bg-transparent font-display text-lg font-bold focus:outline-none"
                      placeholder="Chapter title"
                    />
                    <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                      Chapter {activeChapter.chapter_number} · {liveWordCount.toLocaleString()} words
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveChapter}
                      disabled={saving || streaming}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/10 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-white/[0.06] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      <span>Save</span>
                    </button>
                    {streaming ? (
                      <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStreamChapter}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{draftContent ? "Rewrite Live" : "Write Chapter Live"}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Chapter Beat Outline</label>
                  <textarea
                    rows={2}
                    value={draftOutline}
                    onChange={(e) => setDraftOutline(e.target.value)}
                    placeholder="Key scenes, turning points, and cliffhanger..."
                    className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={writeDirection}
                    onChange={(e) => setWriteDirection(e.target.value)}
                    placeholder="Optional direction (e.g. tense dialogue, rain storm)"
                    className="sm:col-span-2 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-1.5 text-xs"
                  />
                  <select
                    value={targetWords}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val > 1200 && isFree) {
                        openUpgrade("Long-Form Chapters", "Chapters over 1,200 words require ULTIMATE Pro.");
                        return;
                      }
                      setTargetWords(val);
                    }}
                    className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-1.5 text-xs tabular-nums"
                  >
                    <option value={700}>~700 words</option>
                    <option value={1200}>~1,200 words</option>
                    <option value={2000}>{isFree ? "~2,000 words (Pro)" : "~2,000 words"}</option>
                    <option value={3000}>{isFree ? "~3,000 words (Pro)" : "~3,000 words"}</option>
                  </select>
                </div>

                <textarea
                  rows={18}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="Write your chapter here, or click 'Write Chapter Live' to stream prose from your Story Bible..."
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-4 text-sm leading-7 font-serif focus:border-amber-500/50 focus:outline-none"
                />

                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-neutral-200 dark:border-white/[0.08]">
                  <input
                    type="text"
                    value={revisionPrompt}
                    onChange={(e) => setRevisionPrompt(e.target.value)}
                    placeholder="AI revision instruction (e.g. sharpen pacing, heighten suspense, tighten dialogue)..."
                    className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (isFree) {
                        openUpgrade("AI Manuscript Revision", "AI Manuscript Revision in Book Studio requires ULTIMATE Pro.");
                        return;
                      }
                      handleReviseChapter();
                    }}
                    disabled={!isFree && (revising || !revisionPrompt.trim() || !draftContent.trim())}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {revising ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isFree ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    <span>{isFree ? "Revise Chapter (Pro)" : "Revise Chapter"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
