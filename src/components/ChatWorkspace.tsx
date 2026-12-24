import React, { useEffect, useRef, useState } from "react";
import { apiFetch, downloadDocumentExport, streamChat } from "../lib/api";
import { detectSensitiveData, redactSensitiveText } from "../lib/redaction";
import {
  INTELLIGENCE_TIERS,
  TONE_PRESETS,
  type ChatArtifact,
  type ChatAttachment,
  type ChatMessage,
  type Conversation,
  type FileRecord,
  type ImagePreviewState,
  type IntelligenceTierId,
  type ModelInfo,
  type User,
} from "../types";
import { SolarEmblem } from "./SolarEmblem";
import { MarkdownRenderer } from "./MarkdownRenderer";
import {
  ArtifactList,
  ImageLightboxModal,
  LightboxImageData,
  ProtectedImage,
  formatBytes,
} from "./ChatArtifacts";
import { HolographicAIFace } from "./HolographicAIFace";
import {
  ArrowRight,
  ArrowUp,
  Check,
  Columns2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Lock,
  Mic,
  MicOff,
  Paperclip,
  RefreshCw,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  X,
} from "lucide-react";

interface ChatWorkspaceProps {
  user: User;
  models: ModelInfo[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  activeConversation: Conversation | null;
  onConversationCreated: (conv: Conversation) => void;
  onConversationUpdated: (conv: Conversation) => void;
  isTemporaryMode: boolean;
  prefillPrompt?: string | null;
  onPrefillConsumed?: () => void;
  activePersona?: string | null;
  onClearPersona?: () => void;
  onOpenUpgrade?: (detail?: { feature: string; requiredPlan: "pro" | "business" | "enterprise"; error: string }) => void;
  onUsageChanged?: () => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  user,
  models,
  selectedModel,
  activeConversation,
  onConversationCreated,
  onConversationUpdated,
  isTemporaryMode,
  prefillPrompt,
  onPrefillConsumed,
  activePersona,
  onClearPersona,
  onOpenUpgrade,
  onUsageChanged,
}) => {
  const isFreePlan = user.plan === "free";
  const proOnlyTiers = new Set(["prime", "omega", "sovereign"]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [streamingCitations, setStreamingCitations] = useState<Array<{ title: string; uri: string }>>([]);
  const [streamingImagePreview, setStreamingImagePreview] = useState<ImagePreviewState | null>(null);
  const [streamingArtifacts, setStreamingArtifacts] = useState<ChatArtifact[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageData | null>(null);

  // Controls
  const [thinkingLevel, setThinkingLevel] = useState<"low" | "medium" | "high" | "xhigh">("medium");
  const [tone, setTone] = useState("direct");
  const [responseLength, setResponseLength] = useState("medium");
  const [preset, setPreset] = useState<string>("auto");
  const [tier, setTier] = useState<IntelligenceTierId>("core");
  const [showStyleControls, setShowStyleControls] = useState(false);
  const [exportSaveDocs, setExportSaveDocs] = useState(false);
  const [showHologramAvatar, setShowHologramAvatar] = useState(false);
  const [memoryToast, setMemoryToast] = useState<string | null>(null);

  // Attachments
  const [attachedFiles, setAttachedFiles] = useState<FileRecord[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Compare Mode
  const [compareMode, setCompareMode] = useState(false);
  const [compareModels, setCompareModels] = useState<string[]>(["gemini-4-hydrogen", "gemini-3.1-flash-lite"]);
  const [compareResults, setCompareResults] = useState<
    Array<{ modelId: string; modelName: string; provider: string; text: string; latencyMs: number; error: string | null }>
  >([]);
  const [comparing, setComparing] = useState(false);

  // Edit / Share / Audio
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [recordingMic, setRecordingMic] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefillPrompt) {
      setInput(prefillPrompt);
      onPrefillConsumed?.();
    }
  }, [prefillPrompt]);

  useEffect(() => {
    if (!activeConversation) {
      setMessages([]);
      setShareUrl(null);
      return;
    }
    setTone(activeConversation.tone || "balanced");
    setResponseLength(activeConversation.response_length || "medium");
    if (activeConversation.tier) {
      setTier(activeConversation.tier);
    }
    if (activeConversation.share_token) {
      setShareUrl(`${window.location.origin}/?share=${activeConversation.share_token}`);
    } else {
      setShareUrl(null);
    }

    apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(`/api/conversations/${activeConversation.id}`)
      .then((d) => setMessages(d.messages))
      .catch((e) => setError(e.message));
  }, [activeConversation?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streamingText, streamingArtifacts.length, streamingImagePreview?.status, streamingImagePreview?.svgDataUrl]);

  const handleFileUpload = async (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(filesList)) {
        const localPreviewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
        const fd = new FormData();
        fd.append("file", file);
        if (activeConversation?.project_id) {
          fd.append("project_id", activeConversation.project_id);
        }
        const res = await apiFetch<{ file: FileRecord }>("/api/files/upload", {
          method: "POST",
          body: fd,
        });
        setAttachedFiles((prev) => [
          ...prev,
          {
            ...res.file,
            localPreviewUrl,
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSend = async (customPrompt?: string, options?: { skipUserSave?: boolean; isContinue?: boolean }) => {
    const textToSend = (customPrompt ?? input).trim();
    if (!textToSend && !options?.isContinue) return;
    if (isStreaming) return;

    if (compareMode) {
      await handleCompare(textToSend);
      return;
    }

    setError(null);
    let conv = activeConversation;
    if (!conv) {
      const created = await apiFetch<{ conversation: Conversation }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({
          title: textToSend.slice(0, 56) || "New Conversation",
          model_id: selectedModel,
          tier,
          is_temporary: isTemporaryMode,
        }),
      });
      conv = created.conversation;
      onConversationCreated(conv);
    }

    const fileIds = attachedFiles.map((f) => f.id);
    if (!options?.skipUserSave && !options?.isContinue) {
      const optimisticAttachments: ChatAttachment[] = attachedFiles.map((f) => ({
        id: f.id,
        name: f.original_name,
        mimeType: f.mime_type,
        previewUrl: f.preview_url || (f.mime_type.startsWith("image/") ? `/api/files/${f.id}/content` : undefined),
        localPreviewUrl: f.localPreviewUrl,
      }));
      const optimisticUser: ChatMessage = {
        id: `tmp_u_${Date.now()}`,
        conversation_id: conv.id,
        role: "user",
        content: textToSend,
        attachments_json: JSON.stringify(optimisticAttachments),
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setInput("");
      setAttachedFiles([]);
    }

    const connectedIds = new Set(models.filter((m) => m.connected).map((m) => m.id));
    const initialModelId = selectedModel !== "auto" && connectedIds.has(selectedModel) ? selectedModel : "auto";

    setIsStreaming(true);
    setStreamingText("");
    setStreamingCitations([]);
    setStreamingImagePreview(null);
    setStreamingArtifacts([]);
    const controller = new AbortController();
    abortRef.current = controller;

    let accText = "";
    let accCitations: Array<{ title: string; uri: string }> = [];
    let accArtifacts: ChatArtifact[] = [];

    const runStreamAttempt = async (modelToTry: string, reuseUserMsg: boolean): Promise<{ ok: boolean; errMsg?: string }> => {
      let attemptErr: string | undefined;
      try {
        await streamChat(
          {
            conversationId: conv!.id,
            prompt: textToSend,
            modelId: modelToTry,
            preset: preset !== "auto" ? preset : undefined,
            tier,
            thinkingLevel,
            tone,
            customPersona: activePersona || undefined,
            responseLength,
            fileIds,
            skipUserSave: reuseUserMsg,
            isContinue: options?.isContinue,
          },
          {
            onMeta: (meta) => {
              setRouteNotice(`${meta.modelName} · ${meta.routeReason}`);
            },
            onDelta: (chunk) => {
              accText += chunk;
              setStreamingText(accText);
            },
            onCitations: (cits) => {
              accCitations = cits;
              setStreamingCitations(cits);
            },
            onPreview: (preview) => {
              setStreamingImagePreview(preview);
            },
            onArtifacts: (arts) => {
              accArtifacts = [...accArtifacts, ...arts];
              setStreamingArtifacts(accArtifacts);
              if (arts.some((a) => a.kind === "image")) {
                setStreamingImagePreview(null);
              }
            },
            onDone: (done) => {
              const finalArtifacts = done.artifacts && done.artifacts.length > 0 ? done.artifacts : accArtifacts;
              const assistantMsg: ChatMessage = {
                id: done.messageId,
                conversation_id: conv!.id,
                role: "assistant",
                content: accText || done.content || "",
                model_id: done.modelId,
                citations_json: JSON.stringify(done.citations || accCitations),
                artifacts_json: JSON.stringify(finalArtifacts),
                follow_ups_json: JSON.stringify(done.followUps || []),
                tokens_used: done.tokensUsed,
                created_at: new Date().toISOString(),
              };
              setMessages((prev) => [...prev, assistantMsg]);
              setStreamingText("");
              setStreamingCitations([]);
              setStreamingImagePreview(null);
              setStreamingArtifacts([]);
              setIsStreaming(false);
              onConversationUpdated({ ...conv!, updated_at: new Date().toISOString() });
              onUsageChanged?.();

              // Background auto-memory extraction when enabled, consented, and not temporary
              if (user.memory_enabled && user.memory_consent && !isTemporaryMode && textToSend.length >= 12) {
                apiFetch<{ extracted: Array<{ content: string }> }>("/api/memory/extract", {
                  method: "POST",
                  body: JSON.stringify({
                    userMessage: textToSend,
                    assistantReply: accText || done.content || "",
                    projectId: conv!.project_id,
                  }),
                })
                  .then((r) => {
                    if (r.extracted && r.extracted.length > 0) {
                      setMemoryToast(`Saved ${r.extracted.length} memory ${r.extracted.length === 1 ? "note" : "notes"}`);
                      setTimeout(() => setMemoryToast(null), 3500);
                    }
                  })
                  .catch(() => {});
              }
            },
            onError: (msg) => {
              attemptErr = msg;
            },
          },
          controller.signal
        );
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          return { ok: true };
        }
        attemptErr = err instanceof Error ? err.message : "Streaming interrupted";
      }
      return { ok: !attemptErr, errMsg: attemptErr };
    };

    let result = await runStreamAttempt(initialModelId, Boolean(options?.skipUserSave));
    if (!result.ok && !accText && accArtifacts.length === 0 && initialModelId !== "auto" && !controller.signal.aborted) {
      result = await runStreamAttempt("auto", !options?.isContinue);
    }

    if (!result.ok && !controller.signal.aborted) {
      setError(result.errMsg || "Streaming failed");
      setIsStreaming(false);
      setStreamingText("");
      setStreamingImagePreview(null);
      setStreamingArtifacts([]);
    } else if (controller.signal.aborted) {
      setIsStreaming(false);
      setStreamingImagePreview(null);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingImagePreview(null);
    if (streamingText && activeConversation) {
      setMessages((prev) => [
        ...prev,
        {
          id: `stopped_${Date.now()}`,
          conversation_id: activeConversation.id,
          role: "assistant",
          content: streamingText,
          model_id: selectedModel,
          created_at: new Date().toISOString(),
        },
      ]);
      setStreamingText("");
    }
  };

  const handleCompare = async (promptText: string) => {
    setComparing(true);
    setError(null);
    setCompareResults([]);
    try {
      const res = await apiFetch<{
        results: Array<{ modelId: string; modelName: string; provider: string; text: string; latencyMs: number; error: string | null }>;
      }>("/api/chat/compare", {
        method: "POST",
        body: JSON.stringify({ prompt: promptText, modelIds: compareModels }),
      });
      setCompareResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Comparison failed");
    } finally {
      setComparing(false);
    }
  };

  const handleRegenerate = async () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser || !activeConversation) return;
    await apiFetch(`/api/messages/${lastUser.id}`, {
      method: "PATCH",
      body: JSON.stringify({ content: lastUser.content, truncateAfter: true }),
    }).catch(() => {});
    const idx = messages.findIndex((m) => m.id === lastUser.id);
    if (idx >= 0) setMessages(messages.slice(0, idx + 1));
    await handleSend(lastUser.content, { skipUserSave: true });
  };

  const handleSaveEdit = async (msg: ChatMessage) => {
    if (!editingText.trim()) return;
    try {
      await apiFetch(`/api/messages/${msg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editingText.trim(), truncateAfter: true }),
      });
      const idx = messages.findIndex((m) => m.id === msg.id);
      const updated = messages.slice(0, idx + 1).map((m) => (m.id === msg.id ? { ...m, content: editingText.trim() } : m));
      setMessages(updated);
      setEditingMsgId(null);
      await handleSend(editingText.trim(), { skipUserSave: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to edit message");
    }
  };

  const handleShare = async () => {
    if (!activeConversation) return;
    const res = await apiFetch<{ shareToken: string }>(`/api/conversations/${activeConversation.id}/share`, {
      method: "POST",
      body: JSON.stringify({ expiresHours: 72 }),
    });
    const url = `${window.location.origin}/?share=${res.shareToken}`;
    setShareUrl(url);
    navigator.clipboard.writeText(url);
  };

  const handleExport = async (format: "md" | "json" | "pdf" | "html" | "txt") => {
    if (!activeConversation) return;
    if (format === "json") {
      const content = await apiFetch<string | object>(`/api/conversations/${activeConversation.id}/export?format=json`);
      const text = typeof content === "string" ? content : JSON.stringify(content, null, 2);
      const blob = new Blob([text], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeConversation.title.replace(/[^a-z0-9]/gi, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const compiled = [
      `# ${activeConversation.title}`,
      ...messages.map((m) => `### ${m.role === "user" ? "User" : `Assistant (${m.model_id || "ULTIMATE AI"})`}\n\n${m.content}`),
    ].join("\n\n---\n\n");

    const res = await downloadDocumentExport({
      title: activeConversation.title,
      content: compiled,
      format,
      saveToMyFiles: exportSaveDocs,
    });
    if (res.savedFile) {
      setMemoryToast(`Saved "${res.savedFile.original_name}" to Documents`);
      setTimeout(() => setMemoryToast(null), 3500);
    }
  };

  const sensitiveFindings = detectSensitiveData(input);

  const toggleMic = async () => {
    if (recordingMic && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingMic(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const b64 = String(reader.result || "").split(",")[1];
          if (!b64) return;
          try {
            const res = await apiFetch<{ transcript: string }>("/api/voice/transcribe", {
              method: "POST",
              body: JSON.stringify({ audioBase64: b64, mimeType: "audio/webm" }),
            });
            if (res.transcript) {
              setInput((prev) => (prev ? `${prev} ${res.transcript}` : res.transcript));
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : "Voice transcription failed");
          }
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecordingMic(true);
    } catch {
      setError("Microphone access denied or unavailable.");
    }
  };

  const speakMessage = async (msg: ChatMessage) => {
    setSpeakingMsgId(msg.id);
    try {
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>("/api/voice/tts", {
        method: "POST",
        body: JSON.stringify({ text: msg.content.slice(0, 2000), voiceName: "Kore" }),
      });
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      audio.onended = () => setSpeakingMsgId(null);
      await audio.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Speech synthesis failed");
      setSpeakingMsgId(null);
    }
  };

  const exportMessagePdf = async (msg: ChatMessage) => {
    setExportingPdfId(msg.id);
    setError(null);
    try {
      const title = activeConversation?.title || "ULTIMATE AI Response";
      const res = await apiFetch<{ artifact: ChatArtifact }>("/api/chat/export-pdf", {
        method: "POST",
        body: JSON.stringify({
          title,
          content: msg.content,
          filename: `${title.toLowerCase().replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "response"}.pdf`,
        }),
      });
      const a = document.createElement("a");
      a.href = res.artifact.downloadUrl;
      a.download = res.artifact.filename;
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF export failed");
    } finally {
      setExportingPdfId(null);
    }
  };

  const renderArtifacts = (arts: ChatArtifact[]) => (
    <ArtifactList
      artifacts={arts}
      onExpandImage={setLightboxImage}
      onError={setError}
    />
  );

  const connectedModels = models.filter((m) => m.connected);

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0d0e14]">
      {shareUrl && (
        <div className="flex items-center justify-between gap-3 bg-amber-50 dark:bg-[#12141c] border-b border-[#e8decb] dark:border-white/10 px-4 py-2 text-xs text-amber-900 dark:text-amber-200">
          <span className="truncate">Shared link copied (expires in 72h): {shareUrl}</span>
          <button type="button" onClick={() => setShareUrl(null)} className="hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {compareMode && (
        <div className="border-b border-[#e8decb] dark:border-white/[0.08] bg-[#f5f2eb] dark:bg-[#08090d] px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-neutral-600 dark:text-neutral-300">Compare models:</span>
          {connectedModels.map((m) => {
            const active = compareModels.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  if (active && compareModels.length > 2) {
                    setCompareModels(compareModels.filter((x) => x !== m.id));
                  } else if (!active && compareModels.length < 3) {
                    setCompareModels([...compareModels, m.id]);
                  }
                }}
                className={`px-3 py-1 rounded-lg border transition-colors ${
                  active
                    ? "border-amber-500 bg-amber-600 text-white font-medium"
                    : "border-[#e8decb] dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:bg-amber-50 dark:hover:bg-[#12141c]"
                }`}
              >
                {m.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Message Viewport */}
      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-amber-300 flex items-center justify-between">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {compareMode && (comparing || compareResults.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {comparing
                ? compareModels.map((id) => (
                    <div key={id} className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-4 animate-pulse space-y-2">
                      <div className="h-4 w-1/2 bg-red-200/70 dark:bg-red-900/40 rounded" />
                      <div className="h-24 bg-red-200/70 dark:bg-red-900/40 rounded" />
                    </div>
                  ))
                : compareResults.map((r) => (
                    <div key={r.modelId} className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-amber-50/30 dark:bg-[#12141c] p-4 space-y-2">
                      <div className="flex items-center justify-between border-b border-[#e8decb] dark:border-white/10 pb-2 text-xs">
                        <span className="font-semibold">{r.modelName}</span>
                        <span className="font-mono tabular-nums text-neutral-500">{r.latencyMs}ms</span>
                      </div>
                      {r.error ? (
                        <p className="text-xs text-red-400">{r.error}</p>
                      ) : (
                        <MarkdownRenderer content={r.text} />
                      )}
                    </div>
                  ))}
            </div>
          )}

          {messages.length === 0 && !isStreaming && !compareMode && (
            <div className="pt-10 md:pt-16 pb-8 text-center space-y-7">
              <div className="space-y-3">
                <div className="flex justify-center">
                  <SolarEmblem size="xl" animated={false} />
                </div>
                <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-[#2c2620] dark:text-white [text-wrap:balance]">
                  What shall we build, {user.name.split(" ")[0]}?
                </h1>
                <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-lg mx-auto">
                  {isTemporaryMode
                    ? "Temporary chat active — messages won't appear in history or memory."
                    : "Choose a tier and tone, ask anything, upload documents, or create images, PDFs, and code."}
                </p>
                {activePersona && (
                  <div className="inline-flex items-center gap-2 rounded-lg bg-accent-soft border border-accent px-3 py-1.5 text-xs text-accent">
                    <span className="truncate max-w-xs">Custom persona active</span>
                    {onClearPersona && (
                      <button type="button" onClick={onClearPersona} className="hover:opacity-75">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-2xl mx-auto">
                {TONE_PRESETS.map((tp) => (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => setTone(tp.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                      tone === tp.id
                        ? "bg-accent-soft border-accent text-accent"
                        : "border-[#e8decb] dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:border-accent"
                    }`}
                  >
                    {tp.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-2xl mx-auto text-left">
                {[
                  "Generate a photorealistic image of a solar-powered orbital station",
                  "Create a downloadable PDF guide on REST API security best practices",
                  "Build a ZIP archive containing a TypeScript Express API starter project",
                  "Compare microservices vs modular monolith trade-offs for a fintech API",
                ].map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => handleSend(starter)}
                    className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] hover:border-accent dark:hover:bg-[#161a26] p-4 text-xs text-[#2c2620] dark:text-neutral-200 transition-colors text-left leading-relaxed"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            const isUser = msg.role === "user";
            const citations: Array<{ title: string; uri: string }> = (() => {
              try {
                return JSON.parse(msg.citations_json || "[]");
              } catch {
                return [];
              }
            })();
            const followUps: string[] = (() => {
              try {
                return JSON.parse(msg.follow_ups_json || "[]");
              } catch {
                return [];
              }
            })();
            const attachments: ChatAttachment[] = (() => {
              try {
                return JSON.parse(msg.attachments_json || "[]");
              } catch {
                return [];
              }
            })();
            const artifacts: ChatArtifact[] = (() => {
              try {
                return JSON.parse(msg.artifacts_json || "[]");
              } catch {
                return [];
              }
            })();

            if (isUser) {
              const imageAttachments = attachments.filter(
                (att) => att.mimeType?.startsWith("image/") && (att.localPreviewUrl || att.previewUrl || att.id)
              );
              const fileAttachments = attachments.filter(
                (att) => !(att.mimeType?.startsWith("image/") && (att.localPreviewUrl || att.previewUrl || att.id))
              );

              return (
                <div key={msg.id} className="group flex flex-col items-end space-y-1.5">
                  <div className="max-w-[85%] md:max-w-[75%] min-w-0 overflow-hidden rounded-3xl bg-amber-50 border border-[#e8decb] dark:bg-amber-950/40 dark:border-white/10 px-4 sm:px-5 py-3 text-neutral-900 dark:text-[#f3f4f6]">
                    {imageAttachments.length > 0 && (
                      <div
                        className={`mb-2.5 grid gap-2 w-full max-w-full ${
                          imageAttachments.length === 1 ? "grid-cols-1" : "grid-cols-2 max-w-[340px]"
                        }`}
                      >
                        {imageAttachments.map((att, i) => {
                          const remoteUrl = att.previewUrl || (att.id ? `/api/files/${att.id}/content` : undefined);
                          return (
                            <div
                              key={att.id || i}
                              className={`group/thumb relative overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-black/5 dark:bg-black/25 max-w-full ${
                                imageAttachments.length > 1 ? "aspect-[4/3]" : ""
                              }`}
                            >
                              <ProtectedImage
                                src={remoteUrl}
                                localSrc={att.localPreviewUrl}
                                alt={att.name}
                                onClick={() =>
                                  setLightboxImage({
                                    url: remoteUrl,
                                    localUrl: att.localPreviewUrl,
                                    title: att.name,
                                    subtitle: "Uploaded image",
                                  })
                                }
                                className={
                                  imageAttachments.length === 1
                                    ? "block w-auto max-w-full max-h-[240px] sm:max-h-[280px] h-auto object-contain mx-auto cursor-zoom-in"
                                    : "block w-full h-full object-cover cursor-zoom-in"
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {fileAttachments.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2 text-xs text-neutral-500 dark:text-neutral-300 max-w-full">
                        {fileAttachments.map((att, i) => (
                          <span key={att.id || i} className="inline-flex items-center gap-1 rounded-lg bg-black/5 dark:bg-white/10 px-2.5 py-1 max-w-full">
                            <Paperclip className="h-3 w-3 shrink-0" />
                            <span className="truncate">{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    {editingMsgId === msg.id ? (
                      <div className="space-y-2 min-w-[260px]">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={3}
                          className="w-full rounded-xl bg-white dark:bg-[#0d0e14] p-2.5 text-sm text-neutral-900 dark:text-white border border-[#e8decb] dark:border-white/10 focus:outline-none focus:border-amber-500"
                        />
                        <div className="flex items-center gap-2 justify-end text-xs">
                          <button type="button" onClick={() => setEditingMsgId(null)} className="px-3 py-1.5 rounded-lg border border-[#e8decb] dark:border-white/10">
                            Cancel
                          </button>
                          <button type="button" onClick={() => handleSaveEdit(msg)} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium">
                            Send
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity text-xs text-neutral-400 pr-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditingText(msg.content);
                      }}
                      className="inline-flex items-center gap-1 hover:text-neutral-700 dark:hover:text-neutral-200 p-1"
                      title="Edit message"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(msg.content);
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="inline-flex items-center gap-1 hover:text-neutral-700 dark:hover:text-neutral-200 p-1"
                      title="Copy"
                    >
                      {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="group flex items-start gap-3.5">
                <img
                  src="/src/assets/images/ultimate_ai_emblem_1795639753762.jpg"
                  alt="ULTIMATE AI"
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded-full object-cover border border-neutral-200 dark:border-white/10 mt-0.5 shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-2">
                  {msg.content && <MarkdownRenderer content={msg.content} />}
                  {renderArtifacts(artifacts)}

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
                            className="inline-flex items-center gap-1 rounded-lg border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] px-2.5 py-1 text-xs text-neutral-700 dark:text-neutral-200 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28]"
                          >
                            <span className="truncate max-w-[220px]">[{i + 1}] {c.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-1 pt-1 text-xs text-neutral-500 dark:text-neutral-400">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(msg.content);
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="inline-flex items-center gap-1 hover:text-amber-700 dark:hover:text-red-300 px-2 py-1 rounded-lg hover:bg-amber-50 dark:hover:bg-[#12141c]"
                    >
                      {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => speakMessage(msg)}
                      className="inline-flex items-center gap-1 hover:text-amber-700 dark:hover:text-red-300 px-2 py-1 rounded-lg hover:bg-amber-50 dark:hover:bg-[#12141c]"
                    >
                      <Volume2 className={`h-3.5 w-3.5 ${speakingMsgId === msg.id ? "text-red-500" : ""}`} />
                      <span>{speakingMsgId === msg.id ? "Reading..." : "Read"}</span>
                    </button>

                    {msg.content && (
                      <button
                        type="button"
                        disabled={exportingPdfId === msg.id}
                        onClick={() => exportMessagePdf(msg)}
                        className="inline-flex items-center gap-1 hover:text-amber-700 dark:hover:text-red-300 px-2 py-1 rounded-lg hover:bg-amber-50 dark:hover:bg-[#12141c] disabled:opacity-50"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{exportingPdfId === msg.id ? "Exporting..." : "PDF"}</span>
                      </button>
                    )}

                    {idx === messages.length - 1 && (
                      <>
                        <button
                          type="button"
                          onClick={handleRegenerate}
                          className="inline-flex items-center gap-1 hover:text-amber-700 dark:hover:text-red-300 px-2 py-1 rounded-lg hover:bg-amber-50 dark:hover:bg-[#12141c]"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Regenerate</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSend("Continue", { isContinue: true })}
                          className="inline-flex items-center gap-1 hover:text-amber-700 dark:hover:text-red-300 px-2 py-1 rounded-lg hover:bg-amber-50 dark:hover:bg-[#12141c]"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                          <span>Continue</span>
                        </button>
                      </>
                    )}
                  </div>

                  {idx === messages.length - 1 && followUps.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {followUps.map((fq, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleSend(fq)}
                          className="rounded-xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] px-3 py-1.5 text-xs text-neutral-700 dark:text-neutral-200 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] transition-colors text-left"
                        >
                          {fq}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isStreaming && (
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 shrink-0">
                <SolarEmblem size="md" animated={true} />
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                {streamingText ? (
                  <MarkdownRenderer content={streamingText} />
                ) : streamingArtifacts.length === 0 && !streamingImagePreview ? (
                  <span className="text-sm text-accent">Thinking...</span>
                ) : null}

                {streamingImagePreview && !streamingArtifacts.some((a) => a.kind === "image") && (
                  <div className="w-full max-w-full sm:max-w-lg min-w-0 overflow-hidden rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-3 space-y-2.5">
                    {streamingImagePreview.svgDataUrl ? (
                      <div
                        className="relative w-full max-w-full overflow-hidden rounded-xl border border-[#e8decb] dark:border-white/10 bg-white flex items-center justify-center"
                        style={
                          streamingImagePreview.width && streamingImagePreview.height
                            ? {
                                aspectRatio: `${streamingImagePreview.width} / ${streamingImagePreview.height}`,
                                maxHeight: "360px",
                              }
                            : undefined
                        }
                      >
                        <img
                          src={streamingImagePreview.svgDataUrl}
                          alt={streamingImagePreview.title || "Live image preview"}
                          className="w-full max-w-full h-full max-h-[280px] sm:max-h-[360px] object-contain mx-auto block"
                        />
                      </div>
                    ) : (
                      <div
                        className="w-full max-h-[260px] rounded-xl border border-dashed border-red-300 dark:border-red-500/25 bg-amber-50/60 dark:bg-[#0d0e14] flex flex-col items-center justify-center gap-2.5 text-neutral-600 dark:text-neutral-300 p-5 text-center"
                        style={
                          streamingImagePreview.width && streamingImagePreview.height
                            ? {
                                aspectRatio: `${streamingImagePreview.width} / ${streamingImagePreview.height}`,
                                maxHeight: "280px",
                              }
                            : { aspectRatio: "4 / 3" }
                        }
                      >
                        <Sparkles className="h-5 w-5 animate-pulse text-red-500" />
                        <span className="text-xs font-medium">
                          {streamingImagePreview.statusText || "Creating image..."}
                        </span>
                        {typeof streamingImagePreview.progressPct === "number" && (
                          <div className="w-full max-w-[220px] h-1.5 rounded-full bg-red-200/60 dark:bg-amber-950/50 overflow-hidden">
                            <div
                              className="h-full bg-red-500 transition-all duration-500"
                              style={{ width: `${Math.max(8, Math.min(100, streamingImagePreview.progressPct))}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-300 min-w-0">
                      <span className="font-medium truncate">
                        {streamingImagePreview.title || "Live Image Preview"}
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0 text-neutral-500 dark:text-neutral-400">
                        <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                        <span>{streamingImagePreview.status === "rendering" ? "Rendering" : "Generating"}</span>
                      </span>
                    </div>
                  </div>
                )}

                {renderArtifacts(streamingArtifacts)}
                {streamingCitations.length > 0 && (
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    Sources found: {streamingCitations.length}
                  </div>
                )}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Floating Rounded Composer */}
      <div className="px-4 pb-4 pt-2 bg-white dark:bg-[#0d0e14]">
        <div className="mx-auto max-w-3xl space-y-2">
          {showStyleControls && (
            <div className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-[#f5f2eb] dark:bg-[#12141c] p-3.5 space-y-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-neutral-700 dark:text-neutral-200">Intelligence Tier</span>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {INTELLIGENCE_TIERS.find((t) => t.id === tier)?.description}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {INTELLIGENCE_TIERS.map((t) => {
                    const locked = isFreePlan && proOnlyTiers.has(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            onOpenUpgrade?.({
                              feature: `${t.name} Reasoning Tier`,
                              requiredPlan: "pro",
                              error: `Upgrade to ULTIMATE Pro to unlock ${t.name} (${t.tagline}).`,
                            });
                            return;
                          }
                          setTier(t.id);
                          setThinkingLevel(t.thinkingLevel);
                          if (activeConversation) {
                            apiFetch(`/api/conversations/${activeConversation.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ tier: t.id }),
                            }).catch(() => {});
                          }
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                          tier === t.id
                            ? "border-amber-500 bg-amber-600 text-white"
                            : locked
                            ? "border-[#e8decb] dark:border-white/10 bg-black/[0.02] dark:bg-[#0a0b10] text-neutral-500 dark:text-neutral-400 hover:border-amber-500/50"
                            : "border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#0d0e14] text-neutral-700 dark:text-neutral-200 hover:bg-amber-50 dark:hover:bg-[#1a1d28]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold flex items-center gap-1">
                            <span>{t.name}</span>
                            {locked && <Lock className="h-3 w-3 text-amber-500 shrink-0" />}
                          </span>
                          <span className={`text-[10px] ${tier === t.id ? "text-amber-100" : "text-neutral-400"}`}>
                            {locked ? "Pro" : t.badge}
                          </span>
                        </div>
                        <p className={`text-[10px] truncate ${tier === t.id ? "text-amber-50" : "text-neutral-500 dark:text-neutral-400"}`}>
                          {t.tagline}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e8decb] dark:border-white/10">
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { id: "auto", label: "Auto" },
                    { id: "fast", label: "Fast" },
                    { id: "reasoning", label: "Reasoning" },
                    { id: "coding", label: "Coding" },
                    { id: "research", label: "Research" },
                    { id: "creative", label: "Creative" },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPreset(p.id)}
                      className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap ${
                        preset === p.id
                          ? "bg-amber-600 text-white font-medium"
                          : "text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28]"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Response Tone"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="rounded-lg border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] px-2.5 py-1 text-xs"
                >
                  {TONE_PRESETS.map((tp) => (
                    <option key={tp.id} value={tp.id}>Tone: {tp.label}</option>
                  ))}
                  <option value="technical">Tone: Technical</option>
                  <option value="academic">Tone: Academic</option>
                </select>

                <select
                  aria-label="Response Length"
                  value={responseLength}
                  onChange={(e) => setResponseLength(e.target.value)}
                  className="rounded-lg border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#0d0e14] px-2.5 py-1 text-xs"
                >
                  <option value="short">Length: Brief</option>
                  <option value="medium">Length: Standard</option>
                  <option value="detailed">Length: Detailed</option>
                </select>
              </div>

              {activeConversation && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#e8decb] dark:border-white/10">
                  <button
                    type="button"
                    onClick={handleShare}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e8decb] dark:border-white/10 px-2.5 py-1 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] whitespace-nowrap"
                  >
                    <Share2 className="h-3 w-3" />
                    <span>Share Link</span>
                  </button>
                  <span className="text-neutral-400 mx-1">|</span>
                  <span className="text-[11px] text-neutral-500">Export:</span>
                  {(["pdf", "md", "html", "txt", "json"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => handleExport(fmt)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e8decb] dark:border-white/10 px-2 py-1 uppercase hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] whitespace-nowrap"
                    >
                      <Download className="h-3 w-3" />
                      <span>{fmt}</span>
                    </button>
                  ))}
                  <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-neutral-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exportSaveDocs}
                      onChange={(e) => setExportSaveDocs(e.target.checked)}
                      className="accent-red-600"
                    />
                    <span>Save to Documents</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {memoryToast && (
            <div className="rounded-xl border border-[#e8decb] dark:border-white/10 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between">
              <span>{memoryToast}</span>
              <button type="button" onClick={() => setMemoryToast(null)} className="text-red-500 hover:text-amber-700">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {sensitiveFindings.length > 0 && (
            <div className="rounded-xl border border-red-500/40 bg-amber-50 dark:bg-red-950/40 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  Sensitive data detected:{" "}
                  <strong>{sensitiveFindings.map((f) => `${f.label} (${f.count})`).join(", ")}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const { redacted } = redactSensitiveText(input);
                  setInput(redacted);
                }}
                className="rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Redact Automatically
              </button>
            </div>
          )}

          {attachedFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachedFiles.map((f) => {
                const isImg = f.mime_type.startsWith("image/");
                const remoteUrl = f.preview_url || (isImg ? `/api/files/${f.id}/content` : undefined);
                return (
                  <div
                    key={f.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#e8decb] dark:border-white/10 bg-amber-50/70 dark:bg-[#12141c] p-1.5 pr-2.5 text-xs max-w-full"
                  >
                    {isImg ? (
                      <div className="h-10 w-10 rounded-lg overflow-hidden border border-black/10 dark:border-white/10 bg-black/5 shrink-0">
                        <ProtectedImage
                          src={remoteUrl}
                          localSrc={f.localPreviewUrl}
                          alt={f.original_name}
                          onClick={() =>
                            setLightboxImage({
                              url: remoteUrl,
                              localUrl: f.localPreviewUrl,
                              title: f.original_name,
                              subtitle: formatBytes(f.size_bytes),
                            })
                          }
                          className="h-full w-full object-cover cursor-zoom-in"
                        />
                      </div>
                    ) : (
                      <Paperclip className="h-3.5 w-3.5 ml-1.5 text-neutral-500 shrink-0" />
                    )}
                    <span className="truncate max-w-[160px]">{f.original_name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (f.localPreviewUrl) URL.revokeObjectURL(f.localPreviewUrl);
                        setAttachedFiles((prev) => prev.filter((x) => x.id !== f.id));
                      }}
                      className="text-neutral-400 hover:text-red-500 shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="rounded-[26px] border border-[#e8decb] dark:border-white/10 bg-[#f5f2eb] dark:bg-[#12141c] px-4 py-3 shadow-sm">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                compareMode
                  ? "Ask a prompt to compare models..."
                  : uploading
                  ? "Uploading file..."
                  : "Message ULTIMATE AI"
              }
              rows={1}
              className="w-full max-h-44 min-h-[28px] resize-none bg-transparent text-[15px] text-neutral-900 dark:text-[#f3f4f6] placeholder:text-neutral-500 dark:placeholder:text-neutral-400 focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  title="Attach files"
                  className="p-2 rounded-full text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] transition-colors"
                >
                  <Paperclip className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (isFreePlan && !compareMode) {
                      onOpenUpgrade?.({
                        feature: "Model Compare Mode",
                        requiredPlan: "pro",
                        error: "Compare answers side-by-side across models with ULTIMATE Pro.",
                      });
                      return;
                    }
                    setCompareMode(!compareMode);
                  }}
                  title={isFreePlan ? "Pro feature: Compare models side-by-side" : "Compare models side-by-side"}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    compareMode
                      ? "bg-amber-600 text-white"
                      : "text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28]"
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>Compare</span>
                  {isFreePlan && <Lock className="h-3 w-3 text-amber-500 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => setInput((prev) => (prev.trim() ? prev : "Generate an image of "))}
                  title="Generate an image in chat"
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] transition-colors whitespace-nowrap"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Image</span>
                </button>

                <button
                  type="button"
                  onClick={() => setInput((prev) => (prev.trim() ? prev : "Create a downloadable PDF document about "))}
                  title="Generate a PDF file in chat"
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] transition-colors whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => setInput((prev) => (prev.trim() ? prev : "Create a downloadable ZIP archive for "))}
                  title="Generate a ZIP archive in chat"
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28] transition-colors whitespace-nowrap"
                >
                  <FileArchive className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">ZIP</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowStyleControls(!showStyleControls)}
                  title="Customize style, preset, share & export"
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    showStyleControls
                      ? "bg-amber-600 text-white"
                      : "text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28]"
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Options</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleMic}
                  title={recordingMic ? "Stop voice input" : "Dictate"}
                  className={`p-2 rounded-full transition-colors ${
                    recordingMic
                      ? "bg-amber-600 text-white"
                      : "text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70 dark:hover:bg-[#1a1d28]"
                  }`}
                >
                  {recordingMic ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    aria-label="Stop generating"
                    className="h-8 w-8 rounded-full bg-amber-600 hover:bg-amber-500 text-white flex items-center justify-center transition-colors"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSend()}
                    disabled={(!input.trim() && attachedFiles.length === 0) || comparing}
                    aria-label="Send message"
                    className="h-8 w-8 rounded-full bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-30 flex items-center justify-center transition-colors"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-center text-neutral-500 dark:text-neutral-400">
            {routeNotice ? routeNotice : "ULTIMATE AI runs on your configured Gemini engine. Verify critical outputs."}
          </p>
        </div>
      </div>

      <ImageLightboxModal image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
};
