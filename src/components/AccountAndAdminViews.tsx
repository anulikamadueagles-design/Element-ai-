import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { ACCENT_THEMES } from "../types";
import type { AccentColorId, AccessCode, ActiveSession, BillingStatus, MemoryItem, ModelInfo, User, WorkspaceId } from "../types";
import { PWAInstallButton } from "./PWAControls";
import {
  CreditCard,
  Crown,
  Download,
  Edit3,
  KeyRound,
  Plus,
  Search,
  Server,
  Trash2,
  Users,
  X,
} from "lucide-react";

// 1. MEMORY MANAGER
export const MemoryView: React.FC<{ user: User; onUserUpdated: (u: User) => void }> = ({ user, onUserUpdated }) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [query, setQuery] = useState("");
  const [newContent, setNewContent] = useState("");
  const [category, setCategory] = useState("preference");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadMemories = (q = "") => {
    apiFetch<{ memories: MemoryItem[] }>(`/api/memory${q ? `?q=${encodeURIComponent(q)}` : ""}`)
      .then((d) => setMemories(d.memories))
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    loadMemories();
  }, []);

  const toggleSetting = async (field: "memory_enabled" | "memory_consent", val: boolean) => {
    const res = await apiFetch<{ user: User }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ [field]: val }),
    });
    onUserUpdated(res.user);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    setError(null);
    try {
      const res = await apiFetch<{ memory: MemoryItem }>("/api/memory", {
        method: "POST",
        body: JSON.stringify({ content: newContent, category, importance: 4 }),
      });
      setMemories((prev) => [res.memory, ...prev]);
      setNewContent("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save memory");
    }
  };

  const handleSaveEdit = async (id: string) => {
    await apiFetch(`/api/memory/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ content: editingText }),
    });
    setEditingId(null);
    loadMemories(query);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Private AI Memory & RAG</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Account-isolated long-term memory with semantic vector retrieval, editing, and consent controls.
            </p>
          </div>
          <button
            type="button"
            onClick={() => apiFetch("/api/memory", { method: "DELETE" }).then(() => setMemories([]))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear All Memory</span>
          </button>
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
            <div>
              <p className="font-medium">Enable Persistent Memory</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Retrieve relevant preferences and project facts across chats.</p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(user.memory_enabled)}
              onChange={(e) => toggleSetting("memory_enabled", e.target.checked)}
              className="h-4 w-4 accent-red-600"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
            <div>
              <p className="font-medium">Memory Extraction Consent</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Allow saving explicitly requested instructions and styles.</p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(user.memory_consent)}
              onChange={(e) => toggleSetting("memory_consent", e.target.checked)}
              className="h-4 w-4 accent-red-600"
            />
          </label>
        </div>

        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">{error}</div>}

        <form onSubmit={handleAdd} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 flex flex-wrap gap-3">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
            <option value="preference">Preference</option>
            <option value="writing_style">Writing Style</option>
            <option value="project">Project Context</option>
            <option value="instruction">Recurring Instruction</option>
            <option value="decision">Past Decision</option>
          </select>
          <input
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Add a memory (e.g. Always respond with TypeScript strict mode examples)..."
            className="flex-1 min-w-[220px] rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
          />
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white">
            <Plus className="h-3.5 w-3.5" />
            <span>Save Memory</span>
          </button>
        </form>

        <div className="flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadMemories(query)}
            placeholder="Semantic search across your saved memories..."
            className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-white dark:bg-[#12141c] px-4 py-2 text-sm"
          />
          <button type="button" onClick={() => loadMemories(query)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-100 hover:bg-neutral-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2 text-xs font-semibold text-neutral-900 dark:text-white">
            Search
          </button>
        </div>

        <div className="space-y-2.5">
          {memories.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/[0.1] p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
              No saved memories found.
            </div>
          ) : (
            memories.map((m) => (
              <div key={m.id} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span>{m.category} · {new Date(m.updated_at).toLocaleDateString()}</span>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => { setEditingId(m.id); setEditingText(m.content); }} className="hover:text-neutral-900 dark:hover:text-white">
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => apiFetch(`/api/memory/${m.id}`, { method: "DELETE" }).then(() => setMemories((p) => p.filter((x) => x.id !== m.id)))} className="hover:text-red-400">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {editingId === m.id ? (
                  <div className="flex gap-2">
                    <input value={editingText} onChange={(e) => setEditingText(e.target.value)} className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-1.5 text-sm" />
                    <button type="button" onClick={() => handleSaveEdit(m.id)} className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white">Save</button>
                  </div>
                ) : (
                  <p className="text-sm">{m.content}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// 3. SETTINGS & ACCOUNT PROFILE
export const SettingsView: React.FC<{
  user: User;
  models: ModelInfo[];
  billing?: BillingStatus | null;
  onOpenUpgrade?: () => void;
  onUserUpdated: (u: User) => void;
  onAccountDeleted: () => void;
}> = ({ user, models, billing, onOpenUpgrade, onUserUpdated, onAccountDeleted }) => {
  const [name, setName] = useState(user.name);
  const [preferredModel, setPreferredModel] = useState(user.preferred_model);
  const [theme, setTheme] = useState<"dark" | "light">(user.theme);
  const [accentColor, setAccentColor] = useState<AccentColorId>(user.accent_color || "amber");
  const [language, setLanguage] = useState(user.language || "en");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [accessCode, setAccessCode] = useState("");
  const [redeemMsg, setRedeemMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);

  useEffect(() => {
    apiFetch<{ sessions: ActiveSession[] }>("/api/auth/sessions")
      .then((d) => setSessions(d.sessions || []))
      .catch(() => {});
  }, []);

  const handleRevokeSession = async (prefix: string) => {
    const res = await apiFetch<{ ok: boolean; revokedCurrent: boolean }>(`/api/auth/sessions/${prefix}`, { method: "DELETE" });
    if (res.revokedCurrent) {
      onAccountDeleted();
      return;
    }
    setSessions((prev) => prev.filter((s) => s.id !== prefix));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ user: User }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ name, preferred_model: preferredModel, theme, accent_color: accentColor, language }),
    });
    document.documentElement.dataset.accent = accentColor;
    onUserUpdated(res.user);
    setSavedMsg("Settings saved.");
    setTimeout(() => setSavedMsg(null), 2500);
  };

  const handleExportAll = async () => {
    const data = await apiFetch<object>("/api/auth/export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ultimate-ai-account-${user.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteAccount = async () => {
    await apiFetch("/api/auth/account", { method: "DELETE" });
    onAccountDeleted();
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Account Settings &amp; Preferences</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Configure your default AI model, solar accent theme, mobile app install, active sessions, and privacy.
          </p>
        </div>

        <form onSubmit={handleSave} className="rounded-2xl border border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Display Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Email</label>
              <input disabled value={user.email} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.08] bg-[#f0ece3] dark:bg-[#08090d] px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Default Model</label>
              <select
                value={models.some((m) => m.connected && m.id === preferredModel) ? preferredModel : "auto"}
                onChange={(e) => setPreferredModel(e.target.value)}
                className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm"
              >
                <option value="auto">Auto (Gemini Router)</option>
                {models
                  .filter((m) => m.connected)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Interface Theme</label>
              <select value={theme} onChange={(e) => setTheme(e.target.value as "dark" | "light")} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-3 py-2 text-sm">
                <option value="dark">Obsidian Dark</option>
                <option value="light">Warm Ivory Light</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium">Accent Palette</label>
            <div className="flex flex-wrap gap-2">
              {ACCENT_THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setAccentColor(item.id);
                    document.documentElement.dataset.accent = item.id;
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    accentColor === item.id
                      ? "border-accent bg-accent-soft text-[#2c2620] dark:text-white"
                      : "border-[#e8decb] dark:border-white/10 text-neutral-600 dark:text-neutral-300"
                  }`}
                >
                  <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: item.swatch }} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button type="submit" className="rounded-lg bg-accent-solid px-5 py-2 text-xs font-semibold">
              Save Preferences
            </button>
            {savedMsg && <span className="text-xs text-emerald-500">{savedMsg}</span>}
          </div>
        </form>

        <div className="rounded-2xl border border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6">
          <PWAInstallButton variant="card" />
        </div>

        <div className="rounded-2xl border border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-3">
          <h2 className="font-display text-base font-semibold">Active Sessions ({sessions.length})</h2>
          <div className="space-y-2">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#e8decb] dark:border-white/[0.08] px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="font-mono text-[#2c2620] dark:text-neutral-200 truncate">
                    Session {s.id}{s.isCurrent ? " · This device" : ""}
                  </p>
                  <p className="text-neutral-500 tabular-nums">
                    Started {new Date(s.created_at).toLocaleDateString()} · Expires {new Date(s.expires_at).toLocaleDateString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevokeSession(s.id)}
                  className="rounded-md border border-red-500/35 px-2.5 py-1 text-red-500 hover:bg-red-500/10 whitespace-nowrap shrink-0"
                >
                  {s.isCurrent ? "Sign out" : "Revoke"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Crown className="h-4 w-4 text-amber-500 dark:text-amber-400" />
              <h2 className="font-display text-base font-semibold">Plan, Usage &amp; Access Code</h2>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold uppercase text-amber-700 dark:text-amber-400">
                Current: {user.plan}
              </span>
              {onOpenUpgrade && (
                <button
                  type="button"
                  onClick={onOpenUpgrade}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Compare Plans
                </button>
              )}
            </div>
          </div>

          {billing && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              {[
                { label: "Messages today", used: billing.usage.messagesToday, max: billing.entitlements.messagesPerDay },
                { label: "Research today", used: billing.usage.researchToday, max: billing.entitlements.researchPerDay },
                { label: "Images today", used: billing.usage.imagesToday, max: billing.entitlements.imagesPerDay },
                { label: "Book projects", used: billing.usage.booksTotal, max: billing.entitlements.maxBooks },
              ].map((item) => {
                const pct = Math.min(100, item.max > 0 ? Math.round((item.used / item.max) * 100) : 0);
                return (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-neutral-500 dark:text-neutral-400">{item.label}</span>
                      <span className="font-mono tabular-nums">{item.used}/{item.max}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-black/[0.06] dark:bg-neutral-800 overflow-hidden">
                      <div className="h-full rounded-full bg-amber-500 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!accessCode.trim()) return;
              setRedeeming(true);
              setRedeemMsg(null);
              try {
                const res = await apiFetch<{ user: User; message: string }>("/api/pro/redeem", {
                  method: "POST",
                  body: JSON.stringify({ code: accessCode.trim() }),
                });
                onUserUpdated(res.user);
                setAccessCode("");
                setRedeemMsg({ ok: true, text: res.message });
              } catch (err) {
                setRedeemMsg({ ok: false, text: err instanceof Error ? err.message : "Invalid access code" });
              } finally {
                setRedeeming(false);
              }
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="text"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
              placeholder="Enter access code (e.g. PRO-XXXX...)"
              className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs font-mono"
            />
            <button
              type="submit"
              disabled={redeeming || !accessCode.trim()}
              className="rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {redeeming ? "Redeeming..." : "Redeem Code"}
            </button>
          </form>
          {redeemMsg && (
            <p className={`text-xs ${redeemMsg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>
              {redeemMsg.text}
            </p>
          )}

          {billing?.history && billing.history.length > 0 && (
            <div className="pt-3 border-t border-[#e8decb] dark:border-white/[0.08] space-y-2">
              <p className="text-xs font-semibold">Billing History</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e8decb] dark:border-white/[0.08] text-left text-neutral-500">
                      <th className="py-1.5 pr-4">Date</th>
                      <th className="py-1.5 pr-4">Plan</th>
                      <th className="py-1.5 pr-4">Provider</th>
                      <th className="py-1.5 pr-4">Amount</th>
                      <th className="py-1.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {billing.history.map((rec) => (
                      <tr key={rec.id} className="border-b border-[#e8decb]/60 dark:border-white/[0.05]">
                        <td className="py-1.5 pr-4 tabular-nums">{new Date(rec.created_at).toLocaleDateString()}</td>
                        <td className="py-1.5 pr-4 capitalize">{rec.plan}</td>
                        <td className="py-1.5 pr-4 capitalize">{rec.provider}</td>
                        <td className="py-1.5 pr-4 font-mono tabular-nums">
                          {rec.currency === "NGN"
                            ? `₦${(rec.amount_cents / 100).toLocaleString()}`
                            : `$${(rec.amount_cents / 100).toFixed(2)} ${rec.currency}`}
                        </td>
                        <td className="py-1.5 text-right capitalize">{rec.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold">Data Portability & Account Lifecycle</h2>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={handleExportAll} className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 dark:border-white/[0.1] px-4 py-2 text-xs font-medium">
              <Download className="h-4 w-4" />
              <span>Export All My Data (JSON)</span>
            </button>

            {!confirmDelete ? (
              <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 px-4 py-2 text-xs font-medium text-red-500">
                <Trash2 className="h-4 w-4" />
                <span>Delete Account</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleDeleteAccount} className="rounded-lg bg-red-600 hover:bg-red-500 px-4 py-2 text-xs font-semibold text-white">
                  Confirm Permanent Deletion
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] px-3 py-2 text-xs">
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// 4. ADMINISTRATOR DASHBOARD (Backend-enforced RBAC)
export const AdminDashboardView: React.FC = () => {
  const [data, setData] = useState<{
    metrics: { totalUsers: number; activeUsers: number; totalConversations: number; totalMessages: number; fileStats: { count: number; totalBytes: number } };
    modelUsage: Array<{ provider: string; model_id: string; calls: number; tokens: number }>;
    users: Array<{ id: string; email: string; name: string; role: string; created_at: string }>;
    providers: Array<{ provider_key: string; display_name: string; endpoint: string; env_var_name: string; is_enabled: number; configured: boolean; rate_limit_rpm: number }>;
    announcements: Array<{ id: string; title: string; body: string; severity: string }>;
    auditLogs: Array<{ id: string; action: string; resource: string; details: string; created_at: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [codePlan, setCodePlan] = useState<"pro" | "business" | "enterprise">("pro");
  const [codeMaxUses, setCodeMaxUses] = useState(1);
  const [billingAdmin, setBillingAdmin] = useState<{
    gateways: {
      selarConfigured: boolean;
      selarWebhookConfigured: boolean;
      stripeConfigured: boolean;
      stripeWebhookConfigured: boolean;
      paystackConfigured: boolean;
      paystackCurrency: string;
      paystackNgnRate: number;
    };
    prices: Array<{
      plan_id: string;
      monthly_usd_cents: number;
      annual_usd_cents: number;
      selar_monthly_url?: string;
      selar_annual_url?: string;
    }>;
    records: Array<{ id: string; user_email?: string; plan: string; provider: string; amount_cents: number; currency: string; status: string; reference: string; created_at: string }>;
    revenueUsdCents: number;
    revenueNgnKobo: number;
  } | null>(null);
  const [proMonthly, setProMonthly] = useState("20");
  const [proAnnual, setProAnnual] = useState("192");
  const [proSelarMonthly, setProSelarMonthly] = useState("");
  const [proSelarAnnual, setProSelarAnnual] = useState("");
  const [bizMonthly, setBizMonthly] = useState("45");
  const [bizAnnual, setBizAnnual] = useState("432");
  const [bizSelarMonthly, setBizSelarMonthly] = useState("");
  const [bizSelarAnnual, setBizSelarAnnual] = useState("");
  const [priceNotice, setPriceNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = () => {
    apiFetch<NonNullable<typeof data>>("/api/admin/overview")
      .then(setData)
      .catch((e) => setError(e.message));
    apiFetch<{ codes: AccessCode[] }>("/api/admin/pro/codes")
      .then((res) => setCodes(res.codes || []))
      .catch(() => {});
    apiFetch<NonNullable<typeof billingAdmin>>("/api/admin/billing/overview")
      .then((res) => {
        setBillingAdmin(res);
        const pro = res.prices.find((p) => p.plan_id === "pro");
        const biz = res.prices.find((p) => p.plan_id === "business");
        if (pro) {
          setProMonthly(String(pro.monthly_usd_cents / 100));
          setProAnnual(String(pro.annual_usd_cents / 100));
          setProSelarMonthly(pro.selar_monthly_url || "");
          setProSelarAnnual(pro.selar_annual_url || "");
        }
        if (biz) {
          setBizMonthly(String(biz.monthly_usd_cents / 100));
          setBizAnnual(String(biz.annual_usd_cents / 100));
          setBizSelarMonthly(biz.selar_monthly_url || "");
          setBizSelarAnnual(biz.selar_annual_url || "");
        }
      })
      .catch(() => {});
  };

  const savePlanPrice = async (
    planId: "pro" | "business",
    monthlyUsd: number,
    annualUsd: number,
    selarMonthlyUrl: string,
    selarAnnualUrl: string
  ) => {
    setPriceNotice(null);
    try {
      await apiFetch(`/api/admin/billing/prices/${planId}`, {
        method: "PATCH",
        body: JSON.stringify({ monthlyUsd, annualUsd, selarMonthlyUrl, selarAnnualUrl }),
      });
      setPriceNotice({ ok: true, text: `Updated ${planId.toUpperCase()} pricing and Selar links.` });
      load();
    } catch (err) {
      setPriceNotice({ ok: false, text: err instanceof Error ? err.message : "Failed to update price." });
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (error) {
    return (
      <div className="p-8">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-500">{error}</div>
      </div>
    );
  }

  if (!data) {
    return <div className="p-8 text-sm text-neutral-500 dark:text-neutral-400">Loading administrator telemetry...</div>;
  }

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Administrator Control Center</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Real-time platform usage, provider configuration, user permissions, announcements, and security audit logs.
          </p>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Total Users", value: data.metrics.totalUsers },
            { label: "Active (24h)", value: data.metrics.activeUsers },
            { label: "Conversations", value: data.metrics.totalConversations },
            { label: "Messages", value: data.metrics.totalMessages },
            { label: "Stored Files", value: `${data.metrics.fileStats.count} (${(data.metrics.fileStats.totalBytes / 1024).toFixed(1)} KB)` },
          ].map((k) => (
            <div key={k.label} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4">
              <p className="text-xs text-neutral-500 dark:text-neutral-400">{k.label}</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums">{k.value}</p>
            </div>
          ))}
        </div>

        {/* Provider & Model Configuration */}
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4 overflow-x-auto">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <h2 className="font-display text-base font-semibold">AI Provider Configuration & Status</h2>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-white/[0.08] text-left text-neutral-500 dark:text-neutral-400">
                <th className="py-2 pr-4">Provider</th>
                <th className="py-2 pr-4">Required Server Env Var</th>
                <th className="py-2 pr-4">Connection</th>
                <th className="py-2 pr-4">Rate Limit (RPM)</th>
                <th className="py-2">Enabled</th>
              </tr>
            </thead>
            <tbody>
              {data.providers.map((p) => (
                <tr key={p.provider_key} className="border-b border-neutral-200/70 dark:border-white/[0.06]">
                  <td className="py-2.5 pr-4 font-medium">{p.display_name}</td>
                  <td className="py-2.5 pr-4 font-mono text-neutral-500 dark:text-neutral-400">{p.env_var_name}</td>
                  <td className="py-2.5 pr-4">
                    <span className={p.configured ? "text-emerald-500 font-medium" : "text-amber-500"}>
                      {p.configured ? "Connected" : "Credential Missing"}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">{p.rate_limit_rpm}</td>
                  <td className="py-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch(`/api/admin/providers/${p.provider_key}`, {
                          method: "PATCH",
                          body: JSON.stringify({ is_enabled: !p.is_enabled, rate_limit_rpm: p.rate_limit_rpm }),
                        }).then(load)
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                        p.is_enabled ? "bg-amber-600 text-white" : "bg-neutral-200 dark:bg-white/[0.08] text-neutral-500 dark:text-neutral-400"
                      }`}
                    >
                      {p.is_enabled ? "Enabled" : "Disabled"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* User Management */}
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4 overflow-x-auto">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <h2 className="font-display text-base font-semibold">User Management</h2>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-white/[0.08] text-left text-neutral-500 dark:text-neutral-400">
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 text-right">Joined</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className="border-b border-neutral-200/70 dark:border-white/[0.06]">
                  <td className="py-2.5 pr-4 font-medium">{u.name}</td>
                  <td className="py-2.5 pr-4 text-neutral-500 dark:text-neutral-400">{u.email}</td>
                  <td className="py-2.5 pr-4">
                    <select
                      value={u.role}
                      onChange={(e) => apiFetch(`/api/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ role: e.target.value }) }).then(load)}
                      className="rounded border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-2 py-1"
                    >
                      <option value="user">user</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="py-2.5 text-right tabular-nums">{new Date(u.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Announcements & Audit Logs */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
            <h2 className="font-display text-base font-semibold">System Announcements</h2>
            <div className="space-y-2">
              <input value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement title" className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
              <textarea rows={2} value={annBody} onChange={(e) => setAnnBody(e.target.value)} placeholder="Message for all users" className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-2.5 text-xs" />
              <button
                type="button"
                onClick={() =>
                  apiFetch("/api/admin/announcements", { method: "POST", body: JSON.stringify({ title: annTitle, body: annBody }) }).then(() => {
                    setAnnTitle("");
                    setAnnBody("");
                    load();
                  })
                }
                className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Publish Announcement
              </button>
            </div>
            <div className="space-y-2 pt-2">
              {data.announcements.map((a) => (
                <div key={a.id} className="flex items-start justify-between rounded-lg border border-neutral-200 dark:border-white/[0.08] p-3 text-xs">
                  <div>
                    <p className="font-semibold">{a.title}</p>
                    <p className="text-neutral-500 dark:text-neutral-400">{a.body}</p>
                  </div>
                  <button type="button" onClick={() => apiFetch(`/api/admin/announcements/${a.id}`, { method: "DELETE" }).then(load)} className="text-red-400">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
            <h2 className="font-display text-base font-semibold">Security Audit Log</h2>
            <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
              {data.auditLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between border-b border-neutral-200/70 dark:border-white/[0.06] pb-1.5">
                  <div>
                    <span className="font-mono font-semibold text-neutral-900 dark:text-white">{log.action}</span>{" "}
                    <span className="text-neutral-500 dark:text-neutral-400">{log.resource} {log.details}</span>
                  </div>
                  <span className="tabular-nums text-neutral-400">{new Date(log.created_at).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Pricing & Payment Gateways */}
        {billingAdmin && (
          <div className="rounded-2xl border border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                <h2 className="font-display text-base font-semibold">Pricing &amp; Payment Gateways</h2>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                <span>Selar Links: <strong className={billingAdmin.gateways.selarConfigured ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>{billingAdmin.gateways.selarConfigured ? "Configured" : "Add URLs below"}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Selar Webhook: <strong className={billingAdmin.gateways.selarWebhookConfigured ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>{billingAdmin.gateways.selarWebhookConfigured ? "Ready" : "Needs SELAR_WEBHOOK_SECRET"}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Stripe: <strong className={billingAdmin.gateways.stripeConfigured ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-500"}>{billingAdmin.gateways.stripeConfigured ? "Connected" : "Optional"}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Paystack: <strong className={billingAdmin.gateways.paystackConfigured ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-500"}>{billingAdmin.gateways.paystackConfigured ? "Connected" : "Optional"}</strong></span>
              </div>
            </div>

            <div className="rounded-xl border border-[#e8decb] dark:border-white/[0.08] bg-[#faf9f6] dark:bg-[#0d0e14] p-3.5 text-xs space-y-1">
              <p className="font-semibold text-[#2c2620] dark:text-neutral-100">Selar Instant Upgrade Webhook (Zapier / Make)</p>
              <p className="text-neutral-600 dark:text-neutral-300">
                POST URL:{" "}
                <code className="font-mono break-all text-amber-700 dark:text-amber-400">
                  {typeof window !== "undefined" ? `${window.location.origin}/api/billing/webhook/selar` : "/api/billing/webhook/selar"}
                </code>
              </p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Set <code className="font-mono">SELAR_WEBHOOK_SECRET</code> in Secrets, then send it in the <code className="font-mono">X-Webhook-Secret</code> header from your Selar → Zapier/Make &ldquo;New Sale&rdquo; webhook with customer email, product name, and order reference.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-[#e8decb] dark:border-white/[0.08] p-4 space-y-2.5">
                <p className="font-semibold">Pro Plan Pricing &amp; Selar Links</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-neutral-500">Monthly ($)</span>
                    <input type="number" min={1} value={proMonthly} onChange={(e) => setProMonthly(e.target.value)} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono tabular-nums" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-neutral-500">Annual total ($)</span>
                    <input type="number" min={1} value={proAnnual} onChange={(e) => setProAnnual(e.target.value)} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono tabular-nums" />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-neutral-500">Selar Monthly Product URL</span>
                  <input type="url" value={proSelarMonthly} onChange={(e) => setProSelarMonthly(e.target.value)} placeholder="https://selar.co/your-pro-monthly" className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono" />
                </label>
                <label className="block space-y-1">
                  <span className="text-neutral-500">Selar Annual Product URL</span>
                  <input type="url" value={proSelarAnnual} onChange={(e) => setProSelarAnnual(e.target.value)} placeholder="https://selar.co/your-pro-annual" className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono" />
                </label>
                <button
                  type="button"
                  onClick={() => savePlanPrice("pro", Number(proMonthly), Number(proAnnual), proSelarMonthly, proSelarAnnual)}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 px-3.5 py-1.5 font-semibold"
                >
                  Save Pro Settings
                </button>
              </div>

              <div className="rounded-xl border border-[#e8decb] dark:border-white/[0.08] p-4 space-y-2.5">
                <p className="font-semibold">Business Plan Pricing &amp; Selar Links</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-neutral-500">Monthly ($)</span>
                    <input type="number" min={1} value={bizMonthly} onChange={(e) => setBizMonthly(e.target.value)} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono tabular-nums" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-neutral-500">Annual total ($)</span>
                    <input type="number" min={1} value={bizAnnual} onChange={(e) => setBizAnnual(e.target.value)} className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono tabular-nums" />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-neutral-500">Selar Monthly Product URL</span>
                  <input type="url" value={bizSelarMonthly} onChange={(e) => setBizSelarMonthly(e.target.value)} placeholder="https://selar.co/your-business-monthly" className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono" />
                </label>
                <label className="block space-y-1">
                  <span className="text-neutral-500">Selar Annual Product URL</span>
                  <input type="url" value={bizSelarAnnual} onChange={(e) => setBizSelarAnnual(e.target.value)} placeholder="https://selar.co/your-business-annual" className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-2.5 py-1.5 font-mono" />
                </label>
                <button
                  type="button"
                  onClick={() => savePlanPrice("business", Number(bizMonthly), Number(bizAnnual), bizSelarMonthly, bizSelarAnnual)}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 px-3.5 py-1.5 font-semibold"
                >
                  Save Business Settings
                </button>
              </div>
            </div>

            {priceNotice && (
              <p className={`text-xs ${priceNotice.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>
                {priceNotice.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
              <span>Verified Revenue (USD): <strong className="text-[#2c2620] dark:text-white">${(billingAdmin.revenueUsdCents / 100).toFixed(2)}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Verified Revenue (NGN): <strong className="text-[#2c2620] dark:text-white">₦{(billingAdmin.revenueNgnKobo / 100).toLocaleString()}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Paystack Rate: <strong className="text-[#2c2620] dark:text-white">₦{billingAdmin.gateways.paystackNgnRate.toLocaleString()}/$1</strong></span>
            </div>

            {billingAdmin.records.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e8decb] dark:border-white/[0.08] text-left text-neutral-500">
                      <th className="py-2 pr-4">User</th>
                      <th className="py-2 pr-4">Plan</th>
                      <th className="py-2 pr-4">Gateway</th>
                      <th className="py-2 pr-4">Amount</th>
                      <th className="py-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {billingAdmin.records.map((r) => (
                      <tr key={r.id} className="border-b border-[#e8decb]/60 dark:border-white/[0.05]">
                        <td className="py-2 pr-4 truncate max-w-[180px]">{r.user_email || r.reference}</td>
                        <td className="py-2 pr-4 capitalize">{r.plan}</td>
                        <td className="py-2 pr-4 capitalize">{r.provider}</td>
                        <td className="py-2 pr-4 font-mono tabular-nums">
                          {r.currency === "NGN" ? `₦${(r.amount_cents / 100).toLocaleString()}` : `$${(r.amount_cents / 100).toFixed(2)}`}
                        </td>
                        <td className="py-2 text-right capitalize">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Access Codes Management */}
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-red-600 dark:text-amber-400" />
              <h2 className="font-display text-base font-semibold">Plan Access Codes</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={codePlan}
                onChange={(e) => setCodePlan(e.target.value as typeof codePlan)}
                className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-2.5 py-1.5"
              >
                <option value="pro">Pro</option>
                <option value="business">Business</option>
                <option value="enterprise">Enterprise</option>
              </select>
              <input
                type="number"
                min={1}
                max={1000}
                value={codeMaxUses}
                onChange={(e) => setCodeMaxUses(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-2.5 py-1.5 tabular-nums"
              />
              <button
                type="button"
                onClick={() =>
                  apiFetch("/api/admin/pro/codes/generate", {
                    method: "POST",
                    body: JSON.stringify({ plan: codePlan, maxUses: codeMaxUses }),
                  }).then(load)
                }
                className="rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3.5 py-1.5 font-semibold whitespace-nowrap shrink-0"
              >
                Generate Code
              </button>
            </div>
          </div>
          {codes.length === 0 ? (
            <p className="text-xs text-neutral-500">No access codes generated yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-white/[0.08] text-left text-neutral-500 dark:text-neutral-400">
                    <th className="py-2 pr-4">Code</th>
                    <th className="py-2 pr-4">Plan</th>
                    <th className="py-2 pr-4">Usage</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {codes.map((c) => (
                    <tr key={c.id} className="border-b border-neutral-200/70 dark:border-white/[0.06]">
                      <td className="py-2 pr-4 font-mono font-semibold">{c.code}</td>
                      <td className="py-2 pr-4 uppercase">{c.plan}</td>
                      <td className="py-2 pr-4 tabular-nums">{c.uses_count} / {c.max_uses}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => apiFetch(`/api/admin/pro/codes/${c.id}`, { method: "DELETE" }).then(load)}
                          className="text-red-500 hover:underline"
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// 5. GLOBAL SEARCH MODAL
export const GlobalSearchModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onNavigate: (workspace: WorkspaceId, id?: string, type?: string) => void;
}> = ({ open, onClose, onNavigate }) => {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Array<{ id: string; title: string; type: string; updated_at: string }>>([]);

  useEffect(() => {
    if (!open || !q.trim()) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ results: typeof results }>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((d) => setResults(d.results))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [q, open]);

  if (!open) return null;

  const routeForType = (t: string): WorkspaceId => {
    if (t === "conversation") return "chat";
    if (t === "book") return "books";
    if (t === "project") return "projects";
    if (t === "file") return "documents";
    if (t === "research") return "research";
    if (t === "agent") return "agents";
    if (t === "image") return "images";
    return "productivity";
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-20 p-4" onClick={onClose}>
      <div className="w-full max-w-xl rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-neutral-200 dark:border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 text-neutral-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search conversations, images, projects, documents, research, agents, notes..."
            className="flex-1 bg-transparent text-sm focus:outline-none"
          />
          <button type="button" onClick={onClose} className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <p className="p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">{q ? "No matching records found." : "Start typing to search across ULTIMATE AI..."}</p>
          ) : (
            results.map((r) => (
              <button
                key={`${r.type}_${r.id}`}
                type="button"
                onClick={() => {
                  onNavigate(routeForType(r.type), r.id, r.type);
                  onClose();
                }}
                className="w-full text-left flex items-center justify-between rounded-lg px-3 py-2.5 text-sm hover:bg-amber-50 dark:hover:bg-[#1a1d28]"
              >
                <span className="truncate">{r.title}</span>
                <span className="text-xs text-neutral-500 dark:text-neutral-400 capitalize ml-3 shrink-0">{r.type}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
