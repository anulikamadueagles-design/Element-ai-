import type { ChatArtifact, ImagePreviewState, MediaJob } from "../types";

let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

function notifyPlanLimit(data: unknown) {
  if (
    data &&
    typeof data === "object" &&
    "code" in data &&
    (data as { code?: unknown }).code === "PLAN_LIMIT" &&
    typeof window !== "undefined"
  ) {
    window.dispatchEvent(new CustomEvent("ultimate:plan-limit", { detail: data }));
  }
}

export async function apiFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (memoryToken) {
    headers.set("Authorization", `Bearer ${memoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let errMessage = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) errMessage = data.error;
      notifyPlanLimit(data);
    } catch {
      // ignore non-JSON error
    }
    throw new Error(errMessage);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function streamChat(
  payload: Record<string, unknown>,
  handlers: {
    onMeta?: (meta: { modelId: string; modelName: string; provider: string; routeReason: string }) => void;
    onDelta: (text: string) => void;
    onCitations?: (citations: Array<{ title: string; uri: string }>) => void;
    onPreview?: (preview: ImagePreviewState) => void;
    onArtifacts?: (artifacts: ChatArtifact[]) => void;
    onDone: (data: {
      messageId: string;
      content?: string;
      followUps: string[];
      citations: Array<{ title: string; uri: string }>;
      artifacts?: ChatArtifact[];
      modelId: string;
      tokensUsed: number;
    }) => void;
    onError: (message: string) => void;
  },
  signal?: AbortSignal
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
  });
  if (memoryToken) {
    headers.set("Authorization", `Bearer ${memoryToken}`);
  }

  const res = await fetch("/api/chat/stream", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let msg = `Stream failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
      notifyPlanLimit(data);
    } catch {
      // ignore
    }
    handlers.onError(msg);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("event: ")) {
        currentEvent = line.slice(7).trim();
      } else if (line.startsWith("data: ")) {
        const raw = line.slice(6).trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (currentEvent === "meta") handlers.onMeta?.(parsed);
          else if (currentEvent === "delta") handlers.onDelta(parsed.text || "");
          else if (currentEvent === "citations") handlers.onCitations?.(parsed.citations || []);
          else if (currentEvent === "preview") handlers.onPreview?.(parsed);
          else if (currentEvent === "artifacts") handlers.onArtifacts?.(parsed.artifacts || []);
          else if (currentEvent === "done") handlers.onDone(parsed);
          else if (currentEvent === "error") handlers.onError(parsed.error || "Unknown error");
        } catch {
          // ignore malformed event
        }
      }
    }
  }
}

export async function streamStudioImage(
  payload: { prompt: string; aspectRatio: string; style: string; mode: "raster" | "vector" },
  handlers: {
    onPreview?: (preview: ImagePreviewState) => void;
    onDone: (data: { job: MediaJob; artifact: ChatArtifact }) => void;
    onError: (message: string) => void;
  },
  signal?: AbortSignal
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
  });
  if (memoryToken) {
    headers.set("Authorization", `Bearer ${memoryToken}`);
  }

  const res = await fetch("/api/media/image/generate/stream", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let msg = `Image generation failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
      notifyPlanLimit(data);
    } catch {
      // ignore
    }
    handlers.onError(msg);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("event: ")) {
        currentEvent = line.slice(7).trim();
      } else if (line.startsWith("data: ")) {
        const raw = line.slice(6).trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (currentEvent === "preview") handlers.onPreview?.(parsed);
          else if (currentEvent === "done") handlers.onDone(parsed);
          else if (currentEvent === "error") handlers.onError(parsed.error || "Image generation failed");
        } catch {
          // ignore malformed event
        }
      }
    }
  }
}

export async function streamStudioImageEdit(
  payload: {
    editPrompt: string;
    aspectRatio: string;
    style: string;
    sourceJobId?: string | null;
    sourceImageBase64?: string;
    sourceMimeType?: string;
  },
  handlers: {
    onPreview?: (preview: ImagePreviewState) => void;
    onDone: (data: { job: MediaJob; artifact: ChatArtifact; synthesizedPrompt?: string }) => void;
    onError: (message: string) => void;
  },
  signal?: AbortSignal
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
  });
  if (memoryToken) {
    headers.set("Authorization", `Bearer ${memoryToken}`);
  }

  const res = await fetch("/api/media/image/edit/stream", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let msg = `Image edit failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
      notifyPlanLimit(data);
    } catch {
      // ignore
    }
    handlers.onError(msg);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("event: ")) {
        currentEvent = line.slice(7).trim();
      } else if (line.startsWith("data: ")) {
        const raw = line.slice(6).trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (currentEvent === "preview") handlers.onPreview?.(parsed);
          else if (currentEvent === "done") handlers.onDone(parsed);
          else if (currentEvent === "error") handlers.onError(parsed.error || "Image edit failed");
        } catch {
          // ignore
        }
      }
    }
  }
}

export async function streamBookChapter(
  bookId: string,
  chapterId: string,
  payload: { targetWords?: number; direction?: string },
  handlers: {
    onDelta: (text: string) => void;
    onDone: (data: { content: string; word_count: number; updated_at: string }) => void;
    onError: (message: string) => void;
  },
  signal?: AbortSignal
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
  });
  if (memoryToken) {
    headers.set("Authorization", `Bearer ${memoryToken}`);
  }

  const res = await fetch(`/api/books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/stream`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let msg = `Chapter generation failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
      notifyPlanLimit(data);
    } catch {
      // ignore
    }
    handlers.onError(msg);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("event: ")) {
        currentEvent = line.slice(7).trim();
      } else if (line.startsWith("data: ")) {
        const raw = line.slice(6).trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (currentEvent === "delta") handlers.onDelta(parsed.text || "");
          else if (currentEvent === "done") handlers.onDone(parsed);
          else if (currentEvent === "error") handlers.onError(parsed.error || "Chapter streaming failed");
        } catch {
          // ignore
        }
      }
    }
  }
}

export async function downloadDocumentExport(payload: {
  title: string;
  content: string;
  format: "pdf" | "md" | "txt" | "html" | "json";
  saveToMyFiles?: boolean;
  source?: string;
}) {
  const res = await apiFetch<{
    format: string;
    filename?: string;
    mimeType?: string;
    content?: string;
    artifact?: ChatArtifact;
    savedFile?: { id: string; original_name: string } | null;
  }>("/api/export/document", {
    method: "POST",
    body: JSON.stringify(payload),
  });

  if (res.format === "pdf" && res.artifact) {
    const a = document.createElement("a");
    a.href = res.artifact.downloadUrl;
    a.download = res.artifact.filename;
    a.click();
    return res;
  }

  if (res.content !== undefined && res.filename) {
    const blob = new Blob([res.content], { type: res.mimeType || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  return res;
}

