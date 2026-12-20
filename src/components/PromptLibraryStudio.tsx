import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type { PromptTemplate, WorkspaceId } from "../types";
import { BookOpen, MessageSquare, Plus, Search, Trash2, Copy, Check, Edit3, X } from "lucide-react";

interface PromptLibraryStudioProps {
  onLaunchInChat: (promptText: string, kind: "prompt" | "persona") => void;
  onLaunchWorkspace: (workspace: WorkspaceId) => void;
}

export const PromptLibraryStudio: React.FC<PromptLibraryStudioProps> = ({
  onLaunchInChat,
  onLaunchWorkspace,
}) => {
  const [prompts, setPrompts] = useState<PromptTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterKind, setFilterKind] = useState<"all" | "prompt" | "persona">("all");
  const [editing, setEditing] = useState<PromptTemplate | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [formTitle, setFormTitle] = useState("");
  const [formKind, setFormKind] = useState<"prompt" | "persona">("prompt");
  const [formCategory, setFormCategory] = useState("General");
  const [formTarget, setFormTarget] = useState<PromptTemplate["target_workspace"]>("chat");
  const [formContent, setFormContent] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ prompts: PromptTemplate[] }>("/api/prompts");
      setPrompts(res.prompts || []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load library.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setCreating(true);
    setFormTitle("");
    setFormKind("prompt");
    setFormCategory("General");
    setFormTarget("chat");
    setFormContent("");
  };

  const openEdit = (p: PromptTemplate) => {
    setCreating(false);
    setEditing(p);
    setFormTitle(p.title);
    setFormKind(p.kind);
    setFormCategory(p.category);
    setFormTarget(p.target_workspace);
    setFormContent(p.content);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/prompts/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: formTitle.trim(),
            kind: formKind,
            category: formCategory.trim() || "General",
            target_workspace: formTarget,
            content: formContent.trim(),
          }),
        });
      } else {
        await apiFetch("/api/prompts", {
          method: "POST",
          body: JSON.stringify({
            title: formTitle.trim(),
            kind: formKind,
            category: formCategory.trim() || "General",
            target_workspace: formTarget,
            content: formContent.trim(),
          }),
        });
      }
      setCreating(false);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save prompt.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/prompts/${id}`, { method: "DELETE" });
      setPrompts((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete prompt.");
    }
  };

  const handleCopy = (p: PromptTemplate) => {
    navigator.clipboard?.writeText(p.content).catch(() => {});
    setCopiedId(p.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const filtered = prompts.filter((p) => {
    if (filterKind !== "all" && p.kind !== filterKind) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.title.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.content.toLowerCase().includes(q)
    );
  });

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 lg:p-8 bg-[#faf9f6] dark:bg-[#0d0e14]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8decb] dark:border-white/10 pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#2c2620] dark:text-neutral-100">
              Prompt &amp; Persona Library
            </h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
              Save reusable prompts and AI voice personas, then launch them into Chat or Book Studio in one tap.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-accent-solid px-4 py-2 text-sm font-medium transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Plus className="h-4 w-4" />
            New Template
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-[#f0ece3] dark:bg-[#12141c] p-1 border border-[#e8decb] dark:border-white/10">
            {(["all", "persona", "prompt"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterKind(k)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 capitalize ${
                  filterKind === k
                    ? "bg-white dark:bg-[#1a1d28] text-[#2c2620] dark:text-neutral-100 shadow-xs"
                    : "text-neutral-500 hover:text-[#2c2620] dark:hover:text-neutral-200"
                }`}
              >
                {k === "all" ? "All" : `${k}s`}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search prompts or personas..."
              className="w-full rounded-lg border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] pl-9 pr-3 py-2 text-sm text-[#2c2620] dark:text-neutral-100 focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-500 dark:text-red-300">
            {error}
          </div>
        )}

        {(creating || editing) && (
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-accent bg-white dark:bg-[#12141c] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#2c2620] dark:text-neutral-100">
                {editing ? "Edit Template" : "Create Prompt or Persona"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditing(null);
                }}
                className="p-1 text-neutral-400 hover:text-neutral-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Template title"
                className="sm:col-span-2 rounded-lg border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm focus:outline-none focus:border-accent"
              />
              <select
                value={formKind}
                onChange={(e) => setFormKind(e.target.value === "persona" ? "persona" : "prompt")}
                className="rounded-lg border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm focus:outline-none focus:border-accent"
              >
                <option value="prompt">Prompt</option>
                <option value="persona">Persona</option>
              </select>
              <input
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                placeholder="Category (e.g. Coding)"
                className="rounded-lg border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm focus:outline-none focus:border-accent"
              />
            </div>
            <textarea
              required
              rows={4}
              value={formContent}
              onChange={(e) => setFormContent(e.target.value)}
              placeholder="Write the reusable prompt or persona instructions..."
              className="w-full rounded-lg border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm focus:outline-none focus:border-accent resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-neutral-500">
                <span>Default workspace:</span>
                <select
                  value={formTarget}
                  onChange={(e) => setFormTarget(e.target.value as PromptTemplate["target_workspace"])}
                  className="rounded-md border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#0d0e14] px-2 py-1 text-xs"
                >
                  <option value="chat">Chat</option>
                  <option value="books">Book Studio</option>
                  <option value="coding">Coding IDE</option>
                  <option value="writing">Writing</option>
                  <option value="research">Deep Research</option>
                </select>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setEditing(null);
                  }}
                  className="rounded-lg border border-[#e8decb] dark:border-white/10 px-4 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-accent-solid px-4 py-2 text-xs font-medium disabled:opacity-50"
                >
                  {saving ? "Saving..." : editing ? "Save Changes" : "Save Template"}
                </button>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-44 rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white/50 dark:bg-[#12141c]/50 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-10 text-center space-y-3">
            <p className="text-sm text-neutral-500">No templates match your filter.</p>
            <button type="button" onClick={openCreate} className="rounded-lg bg-accent-solid px-4 py-2 text-xs font-medium">
              Create Your First Template
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((p) => (
              <div
                key={p.id}
                className="flex flex-col rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-5 gap-3 hover:border-accent transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-neutral-500 dark:text-neutral-400 capitalize">
                      {p.category} · {p.kind}{p.is_builtin ? " · Built-in" : ""}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleCopy(p)}
                        title="Copy content"
                        className="p-1.5 rounded-md text-neutral-400 hover:text-accent hover:bg-accent-soft transition-colors"
                      >
                        {copiedId === p.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      {!p.is_builtin && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            title="Edit"
                            className="p-1.5 rounded-md text-neutral-400 hover:text-accent hover:bg-accent-soft transition-colors"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p.id)}
                            title="Delete"
                            className="p-1.5 rounded-md text-neutral-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#2c2620] dark:text-neutral-100">
                    {p.title}
                  </h3>
                </div>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed line-clamp-4 flex-1">
                  {p.content}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e8decb]/70 dark:border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => onLaunchInChat(p.content, p.kind)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent-soft border border-accent px-3 py-1.5 text-xs font-medium text-accent transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    {p.kind === "persona" ? "Use Tone in Chat" : "Use in Chat"}
                  </button>
                  {p.target_workspace === "books" && (
                    <button
                      type="button"
                      onClick={() => onLaunchWorkspace("books")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e8decb] dark:border-white/10 px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:border-accent whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Book Studio
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
