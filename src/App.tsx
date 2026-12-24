import React, { useEffect, useState } from "react";
import { apiFetch, setAuthToken } from "./lib/api";
import { firebaseSignOut } from "./lib/firebaseAuth";
import type { Announcement, BillingStatus, ChatArtifact, ChatAttachment, Conversation, ModelInfo, PlanLimitDetail, User, WorkspaceId } from "./types";
import { AuthScreen } from "./components/AuthScreen";
import { ChatWorkspace } from "./components/ChatWorkspace";
import { ArtifactList, ImageLightboxModal, LightboxImageData } from "./components/ChatArtifacts";
import { MarkdownRenderer } from "./components/MarkdownRenderer";
import { BookStudio } from "./components/BookStudio";
import { PromptLibraryStudio } from "./components/PromptLibraryStudio";
import { PowerSuiteStudio } from "./components/PowerSuiteStudio";
import { EmailStudio } from "./components/EmailStudio";
import { HolographicAIFace } from "./components/HolographicAIFace";
import { SolarEmblem } from "./components/SolarEmblem";
import { OfflineIndicator, PWAInstallButton } from "./components/PWAControls";
import { UpgradeModal } from "./components/UpgradeModal";
import {
  DocumentsStudio,
  ImageStudio,
  ResearchStudio,
  VideoStudio,
  VoiceStudio,
} from "./components/ResearchAndMediaStudios";
import {
  AgentsStudio,
  CodingStudio,
  DataStudio,
  EducationStudio,
  ProductivityStudio,
  ProjectsStudio,
  SocialStudio,
  TranslationStudio,
  WritingStudio,
} from "./components/ProductivityAndToolsStudios";
import {
  AdminDashboardView,
  GlobalSearchModal,
  MemoryView,
  SettingsView,
} from "./components/AccountAndAdminViews";
import {
  Archive,
  BookOpen,
  Bot,
  Brain,
  Calendar,
  ChevronDown,
  Code2,
  Crown,
  FileSpreadsheet,
  FileText,
  Film,
  FolderKanban,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Languages,
  Library,
  LogOut,
  Mail,
  Menu,
  MessageCircleDashed,
  MessageSquare,
  Mic,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  PenTool,
  Pin,
  Plus,
  Search,
  Settings,
  Share2,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Wand2,
  X,
  ExternalLink,
} from "lucide-react";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [selectedModel, setSelectedModel] = useState("auto");
  const [workspace, setWorkspace] = useState<WorkspaceId>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [convSearch, setConvSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [isTemporaryMode, setIsTemporaryMode] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [focusRecordId, setFocusRecordId] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [prefillPrompt, setPrefillPrompt] = useState<string | null>(null);
  const [activePersona, setActivePersona] = useState<string | null>(null);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [limitContext, setLimitContext] = useState<PlanLimitDetail | null>(null);
  const [billingToast, setBillingToast] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshBilling = () => {
    apiFetch<BillingStatus>("/api/billing/status")
      .then((d) => setBilling(d))
      .catch(() => {});
  };

  useEffect(() => {
    if (!user) {
      setBilling(null);
      return;
    }
    refreshBilling();
  }, [user?.id, user?.plan]);

  useEffect(() => {
    const onPlanLimit = (e: Event) => {
      const detail = (e as CustomEvent<PlanLimitDetail>).detail;
      setLimitContext(detail || null);
      setUpgradeOpen(true);
    };
    window.addEventListener("ultimate:plan-limit", onPlanLimit);
    return () => window.removeEventListener("ultimate:plan-limit", onPlanLimit);
  }, []);

  const [sharedView, setSharedView] = useState<{
    conversation: { title: string; model_id: string };
    messages: Array<{
      id: string;
      role: string;
      content: string;
      model_id?: string;
      attachments_json?: string;
      citations_json?: string;
      artifacts_json?: string;
    }>;
  } | null>(null);
  const [sharedLightbox, setSharedLightbox] = useState<LightboxImageData | null>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.accent = user?.accent_color || "amber";
  }, [user?.accent_color]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shareToken = params.get("share");
    if (shareToken) {
      apiFetch<NonNullable<typeof sharedView>>(`/api/shared/${encodeURIComponent(shareToken)}`)
        .then((d) => setSharedView(d))
        .catch((e) => setSharedError(e.message))
        .finally(() => setBooting(false));
      return;
    }

    apiFetch<{ user: User; announcements: Announcement[] }>("/api/auth/me")
      .then(async (d) => {
        setUser(d.user);
        setAnnouncements(d.announcements || []);
        setTheme(d.user.theme || "dark");
        setSelectedModel(d.user.preferred_model || "auto");

        const billingParam = params.get("billing");
        if (billingParam === "stripe" && params.get("session_id")) {
          const sid = params.get("session_id")!;
          try {
            const v = await apiFetch<{ user: User; message: string }>("/api/billing/verify/stripe", {
              method: "POST",
              body: JSON.stringify({ sessionId: sid }),
            });
            setUser(v.user);
            setBillingToast({ ok: true, text: v.message });
          } catch (err) {
            setBillingToast({ ok: false, text: err instanceof Error ? err.message : "Could not verify Stripe payment." });
          }
          window.history.replaceState({}, document.title, window.location.pathname);
        } else if (billingParam === "paystack" && params.get("reference")) {
          const ref = params.get("reference")!;
          try {
            const v = await apiFetch<{ user: User; message: string }>("/api/billing/verify/paystack", {
              method: "POST",
              body: JSON.stringify({ reference: ref }),
            });
            setUser(v.user);
            setBillingToast({ ok: true, text: v.message });
          } catch (err) {
            setBillingToast({ ok: false, text: err instanceof Error ? err.message : "Could not verify Paystack payment." });
          }
          window.history.replaceState({}, document.title, window.location.pathname);
        } else if (billingParam === "cancelled") {
          setBillingToast({ ok: false, text: "Checkout was cancelled. Your current plan was not changed." });
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      })
      .catch(() => {})
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ models: ModelInfo[] }>("/api/models")
      .then((d) => {
        const connectedModels = d.models.filter((m) => m.connected);
        setModels(connectedModels);
        setSelectedModel((prev) => {
          if (prev === "auto") return "auto";
          return connectedModels.some((m) => m.id === prev) ? prev : "auto";
        });
      })
      .catch(() => {});
    loadConversations();
  }, [user, showArchived]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n" && user) {
        e.preventDefault();
        handleNewChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user, selectedModel, isTemporaryMode]);

  const loadConversations = () => {
    apiFetch<{ conversations: Conversation[] }>(`/api/conversations?archived=${showArchived ? "1" : "0"}`)
      .then((d) => setConversations(d.conversations))
      .catch(() => {});
  };

  const handleNewChat = async (projectId?: string) => {
    setWorkspace("chat");
    setMobileMenuOpen(false);
    const res = await apiFetch<{ conversation: Conversation }>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({
        title: "New Conversation",
        model_id: selectedModel,
        project_id: projectId || null,
        is_temporary: isTemporaryMode,
      }),
    });
    if (!isTemporaryMode) {
      setConversations((prev) => [res.conversation, ...prev]);
    }
    setActiveConversation(res.conversation);
  };

  const handlePinConv = async (conv: Conversation) => {
    const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${conv.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_pinned: !conv.is_pinned }),
    });
    setConversations((prev) => prev.map((c) => (c.id === conv.id ? res.conversation : c)));
  };

  const handleArchiveConv = async (conv: Conversation) => {
    await apiFetch(`/api/conversations/${conv.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_archived: !conv.is_archived }),
    });
    loadConversations();
    if (activeConversation?.id === conv.id) setActiveConversation(null);
  };

  const handleDeleteConv = async (id: string) => {
    await apiFetch(`/api/conversations/${id}`, { method: "DELETE" });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversation?.id === id) setActiveConversation(null);
  };

  const handleToggleTheme = async () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    if (user) {
      await apiFetch("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  };

  const handleLogout = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    await firebaseSignOut();
    setAuthToken(null);
    setUser(null);
    setConversations([]);
    setActiveConversation(null);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf9f6] dark:bg-[#0d0e14] text-neutral-500 text-sm">
        Initializing ULTIMATE AI...
      </div>
    );
  }

  if (sharedView || sharedError) {
    return (
      <div className="min-h-screen bg-[#faf9f6] dark:bg-[#0d0e14] text-neutral-900 dark:text-[#f3f4f6] p-6 md:p-12">
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="flex items-center justify-between border-b border-[#e8decb] dark:border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <img src="/src/assets/images/ultimate_ai_emblem_1795639753762.jpg" alt="ULTIMATE AI" referrerPolicy="no-referrer" className="h-7 w-7 rounded-full object-cover" />
              <span className="font-display font-semibold text-sm">ULTIMATE AI · Shared Chat</span>
            </div>
            <a href="/" className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline">Open ULTIMATE AI</a>
          </div>
          {sharedError ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-500">{sharedError}</div>
          ) : (
            sharedView && (
              <div className="space-y-6">
                <h1 className="font-display text-2xl font-bold [text-wrap:balance]">{sharedView.conversation.title}</h1>
                {sharedView.messages.map((m) => {
                  const attachments: ChatAttachment[] = (() => {
                    try {
                      return JSON.parse(m.attachments_json || "[]");
                    } catch {
                      return [];
                    }
                  })();
                  const artifacts: ChatArtifact[] = (() => {
                    try {
                      return JSON.parse(m.artifacts_json || "[]");
                    } catch {
                      return [];
                    }
                  })();
                  const citations: Array<{ title: string; uri: string }> = (() => {
                    try {
                      return JSON.parse(m.citations_json || "[]");
                    } catch {
                      return [];
                    }
                  })();

                  if (m.role === "user") {
                    const imageAtts = attachments.filter((a) => a.mimeType?.startsWith("image/") && a.previewUrl);
                    const fileAtts = attachments.filter((a) => !(a.mimeType?.startsWith("image/") && a.previewUrl));
                    return (
                      <div key={m.id} className="flex justify-end">
                        <div className="max-w-[85%] md:max-w-[75%] min-w-0 overflow-hidden rounded-3xl bg-amber-50 border border-[#e8decb] dark:bg-amber-950/40 dark:border-white/10 px-4 sm:px-5 py-3 text-sm space-y-2">
                          {imageAtts.length > 0 && (
                            <div className={`grid gap-2 ${imageAtts.length === 1 ? "grid-cols-1" : "grid-cols-2 max-w-[340px]"}`}>
                              {imageAtts.map((att, i) => (
                                <div key={att.id || i} className="overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-black/5">
                                  <img
                                    src={att.previewUrl}
                                    alt={att.name}
                                    referrerPolicy="no-referrer"
                                    onClick={() =>
                                      setSharedLightbox({
                                        url: att.previewUrl,
                                        title: att.name,
                                        subtitle: "Shared attachment",
                                      })
                                    }
                                    className="block w-auto max-w-full max-h-[260px] object-contain mx-auto cursor-zoom-in"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          {fileAtts.length > 0 && (
                            <div className="flex flex-wrap gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                              {fileAtts.map((att, i) => (
                                <span key={att.id || i} className="inline-flex items-center gap-1 rounded-lg bg-black/5 dark:bg-white/10 px-2.5 py-1">
                                  <Paperclip className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{att.name}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={m.id} className="flex items-start gap-3.5">
                      <img
                        src="/src/assets/images/ultimate_ai_emblem_1795639753762.jpg"
                        alt="ULTIMATE AI"
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 rounded-full object-cover border border-neutral-200 dark:border-white/10 mt-0.5 shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        {m.content && <MarkdownRenderer content={m.content} />}
                        <ArtifactList artifacts={artifacts} onExpandImage={setSharedLightbox} />
                        {citations.length > 0 && (
                          <div className="pt-2 space-y-1.5">
                            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Sources</p>
                            <div className="flex flex-wrap gap-2">
                              {citations.map((c, i) => (
                                <a
                                  key={i}
                                  href={c.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#e8decb] dark:border-white/10 bg-[#f5f2eb] dark:bg-[#12141c] px-2.5 py-1 text-xs text-neutral-700 dark:text-neutral-200 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28]"
                                >
                                  <span className="truncate max-w-[220px]">[{i + 1}] {c.title}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
        <ImageLightboxModal image={sharedLightbox} onClose={() => setSharedLightbox(null)} />
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => {
          setUser(u);
          setTheme(u.theme || "dark");
          setSelectedModel(u.preferred_model || "auto");
        }}
      />
    );
  }

  const sidebarTiles: Array<{ id: WorkspaceId; label: string; icon: React.ReactNode }> = [
    { id: "projects", label: "Workspaces", icon: <FolderKanban className="h-3.5 w-3.5 shrink-0" /> },
    { id: "email", label: "Email Studio", icon: <Mail className="h-3.5 w-3.5 shrink-0" /> },
    { id: "documents", label: "My Files", icon: <FileText className="h-3.5 w-3.5 shrink-0" /> },
    { id: "coding", label: "Code Studio", icon: <Code2 className="h-3.5 w-3.5 shrink-0" /> },
    { id: "productivity", label: "Tasks", icon: <Calendar className="h-3.5 w-3.5 shrink-0" /> },
    { id: "translate", label: "Translate", icon: <Languages className="h-3.5 w-3.5 shrink-0" /> },
    { id: "settings", label: "Settings", icon: <Settings className="h-3.5 w-3.5 shrink-0" /> },
    { id: "research", label: "Research", icon: <Globe className="h-3.5 w-3.5 shrink-0" /> },
    { id: "education", label: "Education", icon: <GraduationCap className="h-3.5 w-3.5 shrink-0" /> },
    { id: "agents", label: "AI Agents", icon: <Bot className="h-3.5 w-3.5 shrink-0" /> },
    { id: "data", label: "Data Lab", icon: <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" /> },
    { id: "video", label: "Video", icon: <Film className="h-3.5 w-3.5 shrink-0" /> },
    { id: "voice", label: "Live Voice", icon: <Mic className="h-3.5 w-3.5 shrink-0" /> },
    { id: "writing", label: "Writing", icon: <PenTool className="h-3.5 w-3.5 shrink-0" /> },
    { id: "social", label: "Social", icon: <Share2 className="h-3.5 w-3.5 shrink-0" /> },
    { id: "prompts", label: "Prompts", icon: <Library className="h-3.5 w-3.5 shrink-0" /> },
    { id: "memory", label: "Memory", icon: <Brain className="h-3.5 w-3.5 shrink-0" /> },
  ];

  const featuredCards: Array<{ id: WorkspaceId; label: string; badge: string; icon: React.ReactNode }> = [
    { id: "suite", label: "AI Power Suite", badge: "105 TOOLS", icon: <Wand2 className="h-4 w-4 shrink-0" /> },
    { id: "images", label: "Creative Studio", badge: "IMAGE AI", icon: <ImageIcon className="h-4 w-4 shrink-0" /> },
    { id: "books", label: "Book Studio", badge: "NOVEL & PDF", icon: <BookOpen className="h-4 w-4 shrink-0" /> },
  ];

  const navItems: Array<{ id: WorkspaceId; label: string }> = [
    { id: "chat", label: "Chat" },
    ...sidebarTiles.map(({ id, label }) => ({ id, label })),
    ...featuredCards.map(({ id, label }) => ({ id, label })),
  ];

  const filteredConversations = conversations.filter((c) =>
    !convSearch.trim() ? true : c.title.toLowerCase().includes(convSearch.toLowerCase())
  );

  const groupedConversations = (() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86_400_000;
    const startOfWeek = startOfToday - 7 * 86_400_000;
    const buckets: Array<{ label: string; items: Conversation[] }> = [
      { label: "Today", items: [] },
      { label: "Yesterday", items: [] },
      { label: "Previous 7 Days", items: [] },
      { label: "Older", items: [] },
    ];
    for (const c of filteredConversations) {
      const ts = new Date(c.updated_at || c.created_at).getTime();
      if (ts >= startOfToday) buckets[0].items.push(c);
      else if (ts >= startOfYesterday) buckets[1].items.push(c);
      else if (ts >= startOfWeek) buckets[2].items.push(c);
      else buckets[3].items.push(c);
    }
    return buckets.filter((b) => b.items.length > 0);
  })();

  const activeLabel = [...navItems, { id: "memory", label: "Memory" }, { id: "settings", label: "Settings" }, { id: "admin", label: "Admin" }].find(
    (x) => x.id === workspace
  )?.label;

  const isPro = Boolean(user.plan && user.plan.toLowerCase() !== "free");

  const sidebarContent = (
    <div className="flex flex-col h-full w-72 sm:w-80 shrink-0 bg-[#f5f2eb] dark:bg-[#0d0e14] border-r border-[#e8decb] dark:border-neutral-800/80">
      {/* Top Section: Brand, New Conversation CTA, 2-col Tiles, Featured Cards, Search */}
      <div className="p-3.5 border-b border-[#e8decb] dark:border-neutral-800/80 space-y-3 shrink-0">
        {/* Brand Header Row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <SolarEmblem size="sm" />
            <div className="flex items-baseline min-w-0">
              <span className="font-bold tracking-wider text-sm text-[#2c2620] dark:text-neutral-100 truncate">
                ULTIMATE
              </span>
              <span className="ml-1.5 text-[10px] text-amber-600 dark:text-amber-400 font-mono tracking-widest uppercase">
                AI
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title="Search (Ctrl+K)"
              aria-label="Search"
              className="p-1.5 rounded-lg text-neutral-500 hover:text-amber-600 dark:text-neutral-400 dark:hover:text-amber-400 hover:bg-black/[0.04] dark:hover:bg-neutral-800/70 transition-colors"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => { setSidebarOpen(false); setMobileMenuOpen(false); }}
              className="p-1.5 rounded-lg text-neutral-500 hover:text-amber-600 dark:text-neutral-400 dark:hover:text-amber-400 hover:bg-black/[0.04] dark:hover:bg-neutral-800/70 transition-colors"
              title="Close sidebar"
              aria-label="Close sidebar"
            >
              <PanelLeftClose className="hidden lg:block h-4 w-4" />
              <X className="block lg:hidden h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Primary Full-Width New Conversation Gradient Button */}
        <button
          type="button"
          onClick={() => handleNewChat()}
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-white dark:from-amber-950/40 dark:to-neutral-900 border border-amber-500/40 dark:border-amber-800/40 hover:border-amber-400 dark:hover:border-amber-500/60 text-[#2c2620] dark:text-neutral-100 transition-all shadow-sm group"
        >
          <span className="flex items-center gap-2 text-xs font-semibold">
            <Plus className="w-4 h-4 text-amber-500 dark:text-amber-400 group-hover:rotate-90 transition-transform" />
            <span>New Conversation</span>
          </span>
          <span className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400 bg-black/[0.04] dark:bg-neutral-800/80 px-1.5 py-0.5 rounded border border-[#e8decb] dark:border-neutral-700">
            ⌘N
          </span>
        </button>

        {/* Compact 2-Column Rounded Tile Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          {sidebarTiles.map((tile) => {
            const active = workspace === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => {
                  setWorkspace(tile.id);
                  setMobileMenuOpen(false);
                }}
                className={`px-2.5 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-amber-400 text-neutral-950 border-amber-300 font-semibold shadow-sm"
                    : "bg-white dark:bg-[#12141c] border-[#e8decb] dark:border-neutral-800 text-[#2c2620] dark:text-neutral-200 hover:border-amber-500/40"
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className={active ? "text-neutral-950" : "text-amber-600 dark:text-amber-400"}>
                    {tile.icon}
                  </span>
                  <span className="truncate">{tile.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Featured Full-Width Gradient Cards */}
        <div className="space-y-1.5">
          {featuredCards.map((card) => {
            const active = workspace === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  setWorkspace(card.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold transition-all whitespace-nowrap ${
                  active
                    ? "bg-amber-400 text-neutral-950 border-amber-300 shadow-sm"
                    : "bg-gradient-to-r from-amber-500/15 via-amber-400/10 to-white dark:from-amber-950/35 dark:via-amber-900/15 dark:to-neutral-900 border-amber-500/40 hover:border-amber-400 text-[#2c2620] dark:text-neutral-100"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className={active ? "text-neutral-950" : "text-amber-600 dark:text-amber-400"}>
                    {card.icon}
                  </span>
                  <span className="truncate">{card.label}</span>
                </span>
                <span
                  className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded uppercase shrink-0 ${
                    active
                      ? "bg-neutral-950/15 text-neutral-950"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                  }`}
                >
                  {card.badge}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setLimitContext(null);
              setUpgradeOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-amber-500/35 bg-white dark:bg-[#12141c] hover:border-amber-400 text-xs font-semibold text-[#2c2620] dark:text-neutral-100 transition-all whitespace-nowrap"
          >
            <span className="flex items-center gap-2 min-w-0">
              {isPro ? (
                <Crown className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
              ) : (
                <Sparkles className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
              )}
              <span className="truncate">ULTIMATE Pro</span>
            </span>
            <span
              className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded uppercase shrink-0 ${
                isPro
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
              }`}
            >
              {isPro ? "ACTIVE" : "UPGRADE"}
            </span>
          </button>

          {user.role === "admin" && (
            <button
              type="button"
              onClick={() => {
                setWorkspace("admin");
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold transition-all whitespace-nowrap ${
                workspace === "admin"
                  ? "bg-amber-400 text-neutral-950 border-amber-300 shadow-sm"
                  : "bg-white dark:bg-[#12141c] border-amber-500/35 hover:border-amber-400 text-[#2c2620] dark:text-neutral-100"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Shield className={`h-4 w-4 shrink-0 ${workspace === "admin" ? "text-neutral-950" : "text-amber-500 dark:text-amber-400"}`} />
                <span className="truncate">Admin Console</span>
              </span>
              <span
                className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded uppercase shrink-0 ${
                  workspace === "admin"
                    ? "bg-neutral-950/15 text-neutral-950"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                }`}
              >
                PRO OPS
              </span>
            </button>
          )}
        </div>

        {/* Always-Visible Search History Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400" />
          <input
            value={convSearch}
            onChange={(e) => setConvSearch(e.target.value)}
            placeholder="Search history..."
            aria-label="Search history"
            className="w-full rounded-xl border border-[#e8decb] dark:border-neutral-800 bg-white dark:bg-[#141620] pl-8 pr-7 py-2 text-xs text-[#2c2620] dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition-colors"
          />
          {convSearch && (
            <button
              type="button"
              onClick={() => setConvSearch("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-neutral-400 hover:text-amber-600 dark:hover:text-amber-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable History Section */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
        <div className="flex items-center justify-between px-2.5">
          <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tracking-wider uppercase font-mono">
            {showArchived ? "Archived" : "History"}
          </span>
          <div className="flex items-center gap-1 bg-black/[0.04] dark:bg-[#141620] p-0.5 rounded-lg border border-[#e8decb] dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                !showArchived
                  ? "bg-white dark:bg-[#1a1d28] text-amber-700 dark:text-amber-400 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setShowArchived(true)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                showArchived
                  ? "bg-white dark:bg-[#1a1d28] text-amber-700 dark:text-amber-400 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              Archived
            </button>
          </div>
        </div>

        {groupedConversations.length === 0 ? (
          <p className="px-2.5 py-4 text-center text-xs text-neutral-400">
            {convSearch.trim()
              ? "No matching conversations."
              : showArchived
              ? "No archived conversations."
              : "No conversations yet."}
          </p>
        ) : (
          groupedConversations.map((bucket) => (
            <div key={bucket.label} className="space-y-1">
              <p className="px-2.5 py-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tracking-wider uppercase font-mono">
                {bucket.label}
              </p>
              {bucket.items.map((c) => {
                const isActive = activeConversation?.id === c.id && workspace === "chat";
                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      setActiveConversation(c);
                      setWorkspace("chat");
                      setMobileMenuOpen(false);
                    }}
                    className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer transition-colors border ${
                      isActive
                        ? "bg-white dark:bg-[#1a1d28] text-[#2c2620] dark:text-neutral-100 font-medium border-amber-500/30 shadow-sm"
                        : "text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-[#13151f] border-transparent"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <MessageSquare
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? "text-amber-500 dark:text-amber-400" : "text-neutral-400"
                        }`}
                      />
                      <span className="truncate">
                        {c.is_pinned ? "★ " : ""}
                        {c.title}
                      </span>
                    </div>
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handlePinConv(c); }}
                        title={c.is_pinned ? "Unpin" : "Pin"}
                        className="p-1 rounded-md text-neutral-400 hover:text-amber-500 dark:hover:text-amber-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      >
                        <Pin className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleArchiveConv(c); }}
                        title={c.is_archived ? "Restore" : "Archive"}
                        className="p-1 rounded-md text-neutral-400 hover:text-amber-500 dark:hover:text-amber-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      >
                        <Archive className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleDeleteConv(c.id); }}
                        title="Delete"
                        className="p-1 rounded-md text-neutral-400 hover:text-red-500 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Bottom Account Footer */}
      <div className="border-t border-[#e8decb] dark:border-neutral-800/80 p-3 space-y-2.5 shrink-0">
        {!isPro && billing && (
          <button
            type="button"
            onClick={() => {
              setLimitContext(null);
              setUpgradeOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full text-left rounded-xl border border-amber-500/30 bg-white dark:bg-[#12141c] px-3 py-2 space-y-1.5 hover:border-amber-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-neutral-500 dark:text-neutral-400 tabular-nums">
                Today: {billing.usage.messagesToday}/{billing.entitlements.messagesPerDay} messages
              </span>
              <span className="font-semibold text-amber-700 dark:text-amber-400">Upgrade</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-black/[0.06] dark:bg-neutral-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-amber-500 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((billing.usage.messagesToday / Math.max(1, billing.entitlements.messagesPerDay)) * 100)
                  )}%`,
                }}
              />
            </div>
          </button>
        )}
        <div className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-black/[0.04] dark:hover:bg-[#13151f] transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={user.avatar_url || "/src/assets/images/default_user_avatar_1795639754409.jpg"}
              alt={user.name}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full object-cover border border-[#e8decb] dark:border-neutral-700 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate text-[#2c2620] dark:text-neutral-100">{user.name}</p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 capitalize truncate">
                {user.plan ? `${user.plan} · ` : ""}{user.role}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-red-500/10 transition-colors shrink-0"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white dark:bg-[#0d0e14] text-neutral-900 dark:text-[#f3f4f6]">
      {sidebarOpen && <aside className="hidden lg:flex h-full shrink-0">{sidebarContent}</aside>}

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-black/60 backdrop-blur-[1px]" onClick={() => setMobileMenuOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="h-full shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Minimal 3-Zone Header */}
        <header className="flex items-center justify-between gap-4 px-3 md:px-5 py-2.5 shrink-0 bg-white dark:bg-[#0d0e14]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) setMobileMenuOpen(true);
                else setSidebarOpen(!sidebarOpen);
              }}
              className={`p-2 rounded-lg text-neutral-500 hover:text-amber-700 dark:text-neutral-400 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-[#12141c] ${sidebarOpen ? "lg:hidden" : ""}`}
              aria-label="Open sidebar"
            >
              {window.innerWidth < 1024 ? <Menu className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
            </button>

            <div className="relative inline-flex items-center">
              <select
                aria-label="Select AI Model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="appearance-none cursor-pointer rounded-xl bg-transparent hover:bg-amber-50 dark:hover:bg-[#12141c] pl-3 pr-8 py-1.5 text-sm font-display font-semibold text-neutral-900 dark:text-[#f3f4f6] focus:outline-none transition-colors max-w-[240px] truncate"
              >
                <option value="auto" className="bg-white dark:bg-[#12141c]">Auto (Gemini)</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id} className="bg-white dark:bg-[#12141c]">
                    {m.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            </div>
          </div>

          <span className="hidden sm:inline-block text-xs font-medium text-neutral-500 dark:text-neutral-400 truncate whitespace-nowrap">
            {workspace === "chat" ? (activeConversation?.title && activeConversation.title !== "New Conversation" ? activeConversation.title : "ULTIMATE AI") : activeLabel}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={() => setIsTemporaryMode(!isTemporaryMode)}
              title="Temporary chat (excluded from history & memory)"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isTemporaryMode
                  ? "bg-accent-solid"
                  : "text-neutral-500 hover:bg-black/[0.04] dark:text-neutral-400 dark:hover:bg-white/[0.05]"
              }`}
            >
              <MessageCircleDashed className="h-4 w-4" />
              <span className="hidden md:inline">{isTemporaryMode ? "Temporary On" : "Temporary"}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-neutral-500 hover:text-accent dark:text-neutral-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {billingToast && (
          <div
            className={`border-b px-4 py-2 text-xs flex items-center justify-between gap-2 ${
              billingToast.ok
                ? "bg-emerald-50 dark:bg-emerald-950/35 border-emerald-500/30 text-emerald-800 dark:text-emerald-200"
                : "bg-amber-50 dark:bg-[#12141c] border-[#e8decb] dark:border-white/10 text-amber-900 dark:text-amber-200"
            }`}
          >
            <span>{billingToast.text}</span>
            <button type="button" onClick={() => setBillingToast(null)} className="hover:opacity-75" aria-label="Dismiss payment notice">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {announcements.length > 0 && (
          <div className="bg-amber-50 dark:bg-[#12141c] border-b border-[#e8decb] dark:border-white/10 px-4 py-1.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between">
            <span>
              <strong>{announcements[0].title}:</strong> {announcements[0].body}
            </span>
            <button type="button" onClick={() => setAnnouncements([])} className="hover:opacity-75">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
          {workspace === "chat" && (
            <ChatWorkspace
              user={user}
              models={models}
              selectedModel={selectedModel}
              onSelectModel={setSelectedModel}
              activeConversation={activeConversation}
              onConversationCreated={(c) => {
                setActiveConversation(c);
                if (!c.is_temporary) setConversations((prev) => [c, ...prev]);
              }}
              onConversationUpdated={(c) => {
                setConversations((prev) => prev.map((x) => (x.id === c.id ? c : x)));
              }}
              isTemporaryMode={isTemporaryMode}
              prefillPrompt={prefillPrompt}
              onPrefillConsumed={() => setPrefillPrompt(null)}
              activePersona={activePersona}
              onClearPersona={() => setActivePersona(null)}
              onOpenUpgrade={(detail) => {
                setLimitContext(detail ? { ...detail, code: "PLAN_LIMIT" } : null);
                setUpgradeOpen(true);
              }}
              onUsageChanged={refreshBilling}
            />
          )}
          {workspace === "research" && <ResearchStudio focusId={focusRecordId} />}
          {workspace === "books" && <BookStudio focusId={focusRecordId} userPlan={user.plan} />}
          {workspace === "images" && <ImageStudio focusId={focusRecordId} />}
          {workspace === "video" && <VideoStudio userPlan={user.plan} />}
          {workspace === "voice" && <VoiceStudio />}
          {workspace === "documents" && <DocumentsStudio focusId={focusRecordId} />}
          {workspace === "coding" && <CodingStudio userPlan={user.plan} />}
          {workspace === "data" && <DataStudio userPlan={user.plan} />}
          {workspace === "agents" && <AgentsStudio focusId={focusRecordId} />}
          {workspace === "projects" && <ProjectsStudio onOpenProjectChat={(pid) => handleNewChat(pid)} />}
          {workspace === "writing" && <WritingStudio />}
          {workspace === "education" && <EducationStudio />}
          {workspace === "social" && <SocialStudio />}
          {workspace === "productivity" && <ProductivityStudio />}
          {workspace === "translate" && <TranslationStudio userPlan={user.plan} />}
          {workspace === "prompts" && (
            <PromptLibraryStudio
              onLaunchInChat={(text, kind) => {
                if (kind === "persona") setActivePersona(text);
                else setPrefillPrompt(text);
                setWorkspace("chat");
              }}
              onLaunchWorkspace={(ws) => setWorkspace(ws)}
            />
          )}
          {workspace === "suite" && <PowerSuiteStudio />}
          {workspace === "memory" && <MemoryView user={user} onUserUpdated={setUser} />}
          {workspace === "settings" && (
            <SettingsView
              user={user}
              models={models}
              billing={billing}
              onOpenUpgrade={() => {
                setLimitContext(null);
                setUpgradeOpen(true);
              }}
              onUserUpdated={(u) => {
                setUser(u);
                setTheme(u.theme);
                setSelectedModel(u.preferred_model);
                refreshBilling();
              }}
              onAccountDeleted={() => {
                firebaseSignOut();
                setAuthToken(null);
                setUser(null);
              }}
            />
          )}
          {workspace === "email" && <EmailStudio user={user} onOpenUpgrade={() => setUpgradeOpen(true)} />}
          {workspace === "admin" && user.role === "admin" && <AdminDashboardView />}
        </main>
      </div>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={async (ws, id, type) => {
          setMobileMenuOpen(false);
          setFocusRecordId(id || null);
          if (ws === "chat" && id && type === "conversation") {
            const localConv = conversations.find((c) => c.id === id);
            if (localConv) {
              setActiveConversation(localConv);
            } else {
              try {
                const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`);
                if (res.conversation) {
                  setActiveConversation(res.conversation);
                }
              } catch {
                // ignore if unavailable
              }
            }
          }
          setWorkspace(ws);
        }}
      />
      <UpgradeModal
        open={upgradeOpen}
        onClose={() => {
          setUpgradeOpen(false);
          setLimitContext(null);
        }}
        user={user}
        billing={billing}
        limitContext={limitContext}
        onUserUpdated={(u) => setUser(u)}
        onBillingUpdated={(b) => setBilling(b)}
      />
      <OfflineIndicator />
    </div>
  );
}
