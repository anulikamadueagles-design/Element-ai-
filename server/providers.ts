import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { FunctionDeclaration } from "@google/genai";
import { db, newId, nowIso } from "./db.ts";
import { svgToDataUri, tryBuildPreviewSvg } from "./artifacts.ts";

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  providerName: string;
  category: "fast" | "reasoning" | "coding" | "research" | "creative" | "image" | "video" | "audio";
  description: string;
  connected: boolean;
  requiresPaidKey?: boolean;
  missingEnvVar?: string;
  supportsSearch?: boolean;
  supportsVision?: boolean;
  supportsThinking?: boolean;
}

export function getGeminiClient(apiVersion?: "v1" | "v1beta"): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the server environment.");
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function getGeminiV1BetaClient(): GoogleGenAI {
  return getGeminiClient("v1beta");
}

export function isProviderConfigured(providerKey: string): { configured: boolean; envVar: string } {
  if (providerKey !== "gemini") {
    return { configured: false, envVar: "" };
  }
  const envVar = "GEMINI_API_KEY";
  const cfg = db
    .prepare("SELECT is_enabled FROM provider_configs WHERE provider_key = ?")
    .get(providerKey) as { is_enabled: number } | undefined;
  const enabled = cfg ? cfg.is_enabled === 1 : true;
  return {
    configured: Boolean(enabled && process.env[envVar]?.trim()),
    envVar,
  };
}

export function getModelCatalog(): ModelInfo[] {
  const geminiStatus = isProviderConfigured("gemini");

  return [
    {
      id: "gemini-4-hydrogen",
      name: "Gemini 4 Hydrogen",
      provider: "gemini",
      providerName: "Google Gemini",
      category: "reasoning",
      description: "Primary frontier Gemini model for reasoning, coding, writing, and multimodal vision.",
      connected: geminiStatus.configured,
      missingEnvVar: geminiStatus.configured ? undefined : geminiStatus.envVar,
      supportsSearch: false,
      supportsVision: true,
      supportsThinking: true,
    },
    {
      id: "gemini-3.1-flash-lite",
      name: "Gemini 3.1 Flash Lite",
      provider: "gemini",
      providerName: "Google Gemini",
      category: "fast",
      description: "Ultra-low latency model for rapid drafting, translation, and high-throughput chat.",
      connected: geminiStatus.configured,
      missingEnvVar: geminiStatus.configured ? undefined : geminiStatus.envVar,
      supportsSearch: false,
      supportsVision: true,
      supportsThinking: false,
    },
  ];
}

export function routeModel(
  requestedModel: string,
  prompt: string,
  preset?: string,
  allowGeminiFallback = true
): { model: ModelInfo; routeReason: string; isFallback?: boolean } {
  const catalog = getModelCatalog();
  const connected = catalog.filter((m) => m.connected);

  if (connected.length === 0) {
    throw new Error("No AI provider API keys are configured on the server. Set GEMINI_API_KEY in Settings > Secrets.");
  }

  const primaryGemini =
    connected.find((m) => m.id === "gemini-4-hydrogen") || connected[0];

  if (requestedModel && requestedModel !== "auto") {
    const exact = connected.find((m) => m.id === requestedModel);
    if (exact) {
      return { model: exact, routeReason: `Selected by user (${exact.name})` };
    }
    if (allowGeminiFallback) {
      return {
        model: primaryGemini,
        isFallback: true,
        routeReason: `Auto fallback to ${primaryGemini.name}`,
      };
    }
    throw new Error(
      `Model "${requestedModel}" is not available. Choose Auto or a connected Gemini model.`
    );
  }

  const lower = prompt.toLowerCase();
  let targetCategory: ModelInfo["category"] = "reasoning";
  if (preset && ["fast", "reasoning", "coding", "research", "creative"].includes(preset)) {
    targetCategory = preset as ModelInfo["category"];
  } else if (/\b(quick|brief|fast|tldr|short)\b/.test(lower)) {
    targetCategory = "fast";
  }

  const chosen =
    targetCategory === "fast"
      ? connected.find((m) => m.id === "gemini-3.1-flash-lite") || primaryGemini
      : primaryGemini;

  return {
    model: chosen,
    routeReason: `Auto-routed to ${chosen.name}`,
  };
}

export async function generateContentWithFallback(params: {
  contents: unknown;
  config?: Record<string, unknown>;
  preferredModel?: string;
}) {
  const ai = getGeminiClient();
  const order =
    params.preferredModel === "gemini-3.1-flash-lite"
      ? ["gemini-3.1-flash-lite", "gemini-4-hydrogen"]
      : ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];

  let lastErr: unknown;
  for (let i = 0; i < order.length; i++) {
    const modelId = order[i];
    const isLast = i === order.length - 1;
    const baseConfig = params.config || {};
    const abortSignal = baseConfig.abortSignal ?? AbortSignal.timeout(isLast ? 45_000 : 8_000);
    try {
      return await ai.models.generateContent({
        model: modelId,
        contents: params.contents as never,
        config: {
          ...baseConfig,
          abortSignal,
        } as never,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export interface ChatTurnMessage {
  role: "user" | "assistant" | "system";
  content: string;
  attachments?: Array<{ mimeType: string; dataBase64?: string; textContent?: string; name: string }>;
}

export interface ImagePreviewEvent {
  kind: "image";
  status: "generating" | "rendering";
  title?: string;
  statusText?: string;
  progressPct?: number;
  etaSeconds?: number;
  svgDataUrl?: string;
  width?: number;
  height?: number;
}

export interface StreamCallbacks {
  onChunk: (text: string) => void;
  onCitations?: (citations: Array<{ title: string; uri: string }>) => void;
  onPreview?: (preview: ImagePreviewEvent) => void;
  onArtifacts?: (artifacts: unknown[]) => void;
  onDone: (fullText: string, tokensEstimate: number) => void;
}

export async function streamModelResponse(params: {
  model: ModelInfo;
  messages: ChatTurnMessage[];
  systemInstruction: string;
  enableWebSearch?: boolean;
  thinkingLevel?: "low" | "medium" | "high" | "xhigh";
  firstChunkTimeoutMs?: number;
  tools?: FunctionDeclaration[];
  onToolCall?: (calls: Array<{ id?: string; name: string; args: Record<string, unknown> }>) => Promise<{
    functionResponses: Array<Record<string, unknown>>;
    artifacts?: unknown[];
  }>;
  callbacks: StreamCallbacks;
}) {
  const { model, messages, systemInstruction, thinkingLevel, firstChunkTimeoutMs, tools, onToolCall, callbacks } = params;
  const startedAt = Date.now();

  if (model.provider === "gemini") {
    const ai = getGeminiClient();
    const geminiContents = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        const parts: Array<Record<string, unknown>> = [];
        if (m.attachments) {
          for (const att of m.attachments) {
            if (att.dataBase64 && (att.mimeType.startsWith("image/") || att.mimeType.startsWith("audio/") || att.mimeType.startsWith("video/") || att.mimeType === "application/pdf")) {
              parts.push({ inlineData: { mimeType: att.mimeType, data: att.dataBase64 } });
            } else if (att.textContent) {
              parts.push({ text: `[Attached file: ${att.name}]\n${att.textContent.slice(0, 25000)}` });
            }
          }
        }
        parts.push({ text: m.content });
        return {
          role: m.role === "assistant" ? "model" : "user",
          parts,
        };
      });

    const config: Record<string, unknown> = {
      systemInstruction,
    };
    if (model.supportsThinking && thinkingLevel) {
      const levelMap: Record<string, ThinkingLevel> = {
        low: ThinkingLevel.LOW,
        medium: ThinkingLevel.MEDIUM,
        high: ThinkingLevel.HIGH,
        xhigh: ThinkingLevel.XHIGH,
      };
      const effectiveLevel =
        thinkingLevel === "xhigh" && model.id !== "gemini-4-hydrogen"
          ? ThinkingLevel.HIGH
          : levelMap[thinkingLevel];
      config.thinkingConfig = { thinkingLevel: effectiveLevel };
    }

    if (tools && tools.length > 0) {
      config.tools = [{ functionDeclarations: tools }];
    }

    const firstChunkController = new AbortController();
    const timeoutMs = firstChunkTimeoutMs ?? 30_000;
    let firstChunkReceived = false;
    const timer = setTimeout(() => {
      if (!firstChunkReceived) {
        firstChunkController.abort(new Error(`${model.name} timed out before first response token.`));
      }
    }, timeoutMs);
    config.abortSignal = firstChunkController.signal;

    let fullText = "";
    const collectedParts: Array<Record<string, unknown>> = [];
    const collectedCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];

    const hasImageTool = Boolean(tools?.some((t) => t.name === "create_image_asset"));
    const latestUserPrompt = [...messages].reverse().find((m) => m.role === "user")?.content || "";
    const isLikelyImagePrompt =
      hasImageTool &&
      (/\b(generate|create|draw|design|sketch|illustrate|render|make|paint)\b[\s\S]{0,60}\b(image|picture|photo|illustration|diagram|chart|infographic|logo|icon|svg|artwork|poster|visual)\b/i.test(
        latestUserPrompt
      ) ||
        /\b(image|diagram|illustration|logo|icon|svg|artwork)\s+(of|for)\b/i.test(latestUserPrompt));

    let lastPreviewSentAt = 0;
    let lastPreviewSvgLen = 0;
    let emittedGeneratingPreview = false;

    const emitPreviewThrottled = (preview: ImagePreviewEvent, force = false) => {
      if (!callbacks.onPreview) return;
      const now = Date.now();
      if (!force && now - lastPreviewSentAt < 160) return;
      lastPreviewSentAt = now;
      callbacks.onPreview(preview);
    };

    if (isLikelyImagePrompt) {
      emittedGeneratingPreview = true;
      emitPreviewThrottled(
        {
          kind: "image",
          status: "generating",
          title: "Composing visual preview...",
        },
        true
      );
    }

    try {
      const stream = await ai.models.generateContentStream({
        model: model.id,
        contents: geminiContents as never,
        config: config as never,
      });

      for await (const chunk of stream) {
        if (!firstChunkReceived) {
          firstChunkReceived = true;
          clearTimeout(timer);
        }
        const candidateParts = chunk.candidates?.[0]?.content?.parts as Array<Record<string, unknown>> | undefined;
        if (candidateParts && candidateParts.length > 0) {
          for (const part of candidateParts) {
            collectedParts.push(part);
            const fc = part.functionCall as
              | { id?: string; name?: string; args?: Record<string, unknown>; partialArgs?: unknown }
              | undefined;
            if (fc?.name) {
              const args = (fc.args && typeof fc.args === "object" ? fc.args : {}) as Record<string, unknown>;
              collectedCalls.push({
                id: fc.id,
                name: fc.name,
                args,
              });

              if (fc.name === "create_image_asset") {
                const rawSvg = typeof args.svg === "string" ? args.svg : "";
                const w = Number(args.width) || 800;
                const h = Number(args.height) || 600;
                const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Live Image Preview";
                const previewSvg = rawSvg ? tryBuildPreviewSvg(rawSvg, w, h) : null;
                if (previewSvg && rawSvg.length !== lastPreviewSvgLen) {
                  lastPreviewSvgLen = rawSvg.length;
                  emitPreviewThrottled(
                    {
                      kind: "image",
                      status: "rendering",
                      title,
                      svgDataUrl: svgToDataUri(previewSvg),
                      width: w,
                      height: h,
                    },
                    true
                  );
                } else if (!emittedGeneratingPreview) {
                  emittedGeneratingPreview = true;
                  emitPreviewThrottled(
                    {
                      kind: "image",
                      status: "generating",
                      title,
                      width: w,
                      height: h,
                    },
                    true
                  );
                }
              }
            }
          }
        }
        const t = chunk.text || "";
        if (t) {
          fullText += t;
          if (hasImageTool && fullText.includes("<svg")) {
            const previewSvg = tryBuildPreviewSvg(fullText);
            if (previewSvg && fullText.length !== lastPreviewSvgLen) {
              lastPreviewSvgLen = fullText.length;
              emitPreviewThrottled({
                kind: "image",
                status: "rendering",
                title: "Live Image Preview",
                svgDataUrl: svgToDataUri(previewSvg),
              });
            }
          }
          callbacks.onChunk(t);
        }
      }

      if (collectedCalls.length > 0 && onToolCall) {
        const imageCall = collectedCalls.find((c) => c.name === "create_image_asset");
        if (imageCall) {
          const w = Number(imageCall.args.width) || 800;
          const h = Number(imageCall.args.height) || 600;
          const title =
            typeof imageCall.args.title === "string" && imageCall.args.title.trim()
              ? imageCall.args.title.trim()
              : "Rendering visual asset...";
          const rawSvg = typeof imageCall.args.svg === "string" ? imageCall.args.svg : "";
          const previewSvg = rawSvg ? tryBuildPreviewSvg(rawSvg, w, h) : null;
          emitPreviewThrottled(
            {
              kind: "image",
              status: "rendering",
              title,
              svgDataUrl: previewSvg ? svgToDataUri(previewSvg) : undefined,
              width: w,
              height: h,
            },
            true
          );
        }

        const toolOutcome = await onToolCall(collectedCalls);
        if (toolOutcome.artifacts && toolOutcome.artifacts.length > 0) {
          callbacks.onArtifacts?.(toolOutcome.artifacts);
        }
        const turn2Config: Record<string, unknown> = {
          systemInstruction,
          abortSignal: AbortSignal.timeout(45_000),
        };
        if (config.thinkingConfig) {
          turn2Config.thinkingConfig = config.thinkingConfig;
        }
        const turn2Contents = [
          ...geminiContents,
          { role: "model", parts: collectedParts },
          { role: "user", parts: toolOutcome.functionResponses },
        ];
        const stream2 = await ai.models.generateContentStream({
          model: model.id,
          contents: turn2Contents as never,
          config: turn2Config as never,
        });
        for await (const chunk2 of stream2) {
          const t2 = chunk2.text || "";
          if (t2) {
            fullText += t2;
            callbacks.onChunk(t2);
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }

    const tokensEstimate = Math.ceil((systemInstruction.length + fullText.length) / 4);
    logUsage(null, "chat", model.provider, model.id, Math.ceil(JSON.stringify(messages).length / 4), tokensEstimate, Date.now() - startedAt, "ok");
    callbacks.onDone(fullText, tokensEstimate);
    return;
  }

  if (model.provider === "anthropic") {
    const apiKey = process.env.ANTHROPIC_API_KEY!;
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: model.id,
        max_tokens: 4096,
        stream: true,
        system: systemInstruction,
        messages: messages
          .filter((m) => m.role !== "system")
          .map((m) => ({ role: m.role, content: m.content })),
      }),
    });

    if (!response.ok || !response.body) {
      const errText = await response.text();
      throw new Error(`Anthropic API error (${response.status}): ${errText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw || raw === "[DONE]") continue;
        try {
          const parsed = JSON.parse(raw);
          if (parsed.type === "content_block_delta" && parsed.delta?.text) {
            fullText += parsed.delta.text;
            callbacks.onChunk(parsed.delta.text);
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
    }

    const tokensEstimate = Math.ceil(fullText.length / 4);
    logUsage(null, "chat", model.provider, model.id, 0, tokensEstimate, Date.now() - startedAt, "ok");
    callbacks.onDone(fullText, tokensEstimate);
    return;
  }

  // OpenAI-compatible providers (openai, groq, deepseek, mistral, openrouter, together, xai, cerebras, huggingface, github)
  const { envVar } = isProviderConfigured(model.provider);
  const apiKey = process.env[envVar]!;
  const cfg = db
    .prepare("SELECT endpoint FROM provider_configs WHERE provider_key = ?")
    .get(model.provider) as { endpoint: string } | undefined;
  const endpoint = cfg?.endpoint || "https://api.openai.com/v1";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (model.provider === "openrouter") {
    headers["HTTP-Referer"] = process.env.APP_URL || "https://localhost:3000";
    headers["X-Title"] = "ULTIMATE AI";
  }

  const formattedMessages = [
    { role: "system", content: systemInstruction },
    ...messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        const textAttachments = (m.attachments || [])
          .filter((att) => att.textContent)
          .map((att) => `[Attached file: ${att.name}]\n${att.textContent!.slice(0, 25000)}`)
          .join("\n\n");
        const combinedText = textAttachments ? `${textAttachments}\n\n${m.content}` : m.content;
        const imageAttachments = model.supportsVision
          ? (m.attachments || []).filter((att) => att.dataBase64 && att.mimeType.startsWith("image/"))
          : [];
        if (imageAttachments.length > 0) {
          return {
            role: m.role,
            content: [
              { type: "text", text: combinedText },
              ...imageAttachments.map((img) => ({
                type: "image_url",
                image_url: { url: `data:${img.mimeType};base64,${img.dataBase64}` },
              })),
            ],
          };
        }
        return { role: m.role, content: combinedText };
      }),
  ];

  const response = await fetch(`${endpoint}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: model.id,
      stream: true,
      messages: formattedMessages,
    }),
  });

  if (!response.ok || !response.body) {
    const errText = await response.text();
    throw new Error(`${model.providerName} API error (${response.status}): ${errText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const raw = line.slice(6).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        const parsed = JSON.parse(raw);
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          fullText += delta;
          callbacks.onChunk(delta);
        }
      } catch {
        // ignore partial SSE line
      }
    }
  }

  const tokensEstimate = Math.ceil(fullText.length / 4);
  logUsage(null, "chat", model.provider, model.id, 0, tokensEstimate, Date.now() - startedAt, "ok");
  callbacks.onDone(fullText, tokensEstimate);
}

export async function streamHighDetailSvg(params: {
  title: string;
  prompt: string;
  style?: string;
  width?: number;
  height?: number;
  referenceAttachments?: Array<{ mimeType: string; dataBase64?: string }>;
  preferredModel?: string;
  onPreview?: (preview: ImagePreviewEvent) => void;
}): Promise<string> {
  const ai = getGeminiClient();
  const width = Math.min(1600, Math.max(320, Number(params.width) || 960));
  const height = Math.min(1600, Math.max(240, Number(params.height) || 600));
  const title = params.title || "Generated Visual";
  const styleGuide = params.style || "studio vector illustration";

  const order =
    params.preferredModel === "gemini-3.1-flash-lite"
      ? ["gemini-3.1-flash-lite", "gemini-4-hydrogen"]
      : ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];

  const systemInstruction = [
    `You are an elite studio vector illustrator and technical visual designer.`,
    `Output ONLY valid standalone XML SVG markup starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"> and ending with </svg>.`,
    `Do NOT wrap in markdown code fences or add commentary.`,
    `Visual standards:`,
    `- Create rich, publication-grade multi-layered artwork (${styleGuide}) with 35 to 120+ crafted vector primitives.`,
    `- Use rich <defs> with multi-stop <linearGradient> and <radialGradient> fills for ambient lighting, atmospheric depth, surface shading, metallic/glass reflections, and soft ground shadows.`,
    `- Compose a complete scene: rich background atmosphere/horizon/studio backdrop, layered midground depth, crisp detailed foreground subject with fine structural lines, rim lights, vents/textures, and balanced typography only if requested.`,
    `- Ensure strict XML compliance: escape any ampersand as &amp;, never include <script>, <foreignObject>, <iframe>, event attributes, or external URLs.`,
  ].join("\n");

  const parts: Array<Record<string, unknown>> = [];
  for (const att of params.referenceAttachments || []) {
    if (att.dataBase64 && att.mimeType.startsWith("image/")) {
      parts.push({ inlineData: { mimeType: att.mimeType, data: att.dataBase64 } });
    }
  }
  parts.push({
    text: `Create a high-detail ${styleGuide} (${width}x${height}) for:\nTitle: ${title}\nDetailed visual brief: ${params.prompt}`,
  });

  let lastErr: unknown;
  for (let i = 0; i < order.length; i++) {
    const modelId = order[i];
    const isLast = i === order.length - 1;
    const firstChunkController = new AbortController();
    let firstChunk = false;
    const timer = setTimeout(() => {
      if (!firstChunk) {
        firstChunkController.abort(new Error(`${modelId} timed out before SVG generation started.`));
      }
    }, isLast ? 45_000 : 12_000);

    let fullSvg = "";
    let lastPreviewAt = 0;
    let lastPreviewLen = 0;

    try {
      const cfg: Record<string, unknown> = {
        systemInstruction,
        abortSignal: firstChunkController.signal,
      };
      if (modelId === "gemini-4-hydrogen") {
        cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const stream = await ai.models.generateContentStream({
        model: modelId,
        contents: { parts } as never,
        config: cfg as never,
      });

      for await (const chunk of stream) {
        if (!firstChunk) {
          firstChunk = true;
          clearTimeout(timer);
        }
        const t = chunk.text || "";
        if (!t) continue;
        fullSvg += t;

        const now = Date.now();
        if (params.onPreview && now - lastPreviewAt >= 180 && fullSvg.length - lastPreviewLen >= 160) {
          const candidate = tryBuildPreviewSvg(fullSvg, width, height);
          if (candidate) {
            lastPreviewAt = now;
            lastPreviewLen = fullSvg.length;
            params.onPreview({
              kind: "image",
              status: "rendering",
              title,
              svgDataUrl: svgToDataUri(candidate),
              width,
              height,
            });
          }
        }
      }

      const finalValid = tryBuildPreviewSvg(fullSvg, width, height);
      if (!finalValid) {
        throw new Error("Visual renderer did not produce valid SVG markup.");
      }

      params.onPreview?.({
        kind: "image",
        status: "rendering",
        title,
        svgDataUrl: svgToDataUri(finalValid),
        width,
        height,
      });

      return finalValid;
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("Failed to render SVG visual.");
}

export async function generateFollowUps(userPrompt: string, assistantAnswer: string): Promise<string[]> {
  try {
    const ai = getGeminiClient();
    const res = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: `Given the user prompt and assistant response, suggest 3 concise, high-value follow-up questions.\nUser: ${userPrompt.slice(0, 600)}\nAssistant: ${assistantAnswer.slice(0, 1200)}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        abortSignal: AbortSignal.timeout(6_000),
      },
    });
    const parsed = JSON.parse((res.text || "[]").trim());
    return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
  } catch {
    return [];
  }
}

export async function embedText(text: string): Promise<number[] | null> {
  try {
    if (!process.env.GEMINI_API_KEY) return null;
    const ai = getGeminiClient();
    const result = await ai.models.embedContent({
      model: "gemini-embedding-2",
      contents: text.slice(0, 4000),
    });
    return result.embeddings?.[0]?.values ?? null;
  } catch {
    return null;
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export function logUsage(
  userId: string | null,
  feature: string,
  provider: string,
  modelId: string,
  tokensIn: number,
  tokensOut: number,
  latencyMs: number,
  status: "ok" | "error",
  errorMessage?: string
) {
  try {
    db.prepare(
      `INSERT INTO usage_logs (id, user_id, feature, provider, model_id, tokens_in, tokens_out, latency_ms, status, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId("use"),
      userId,
      feature,
      provider,
      modelId,
      tokensIn,
      tokensOut,
      latencyMs,
      status,
      errorMessage || null,
      nowIso()
    );
  } catch {
    // non-fatal
  }
}

export function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("RESOURCE_EXHAUSTED") || msg.includes("429")) {
    return "API quota exhausted or selected model requires a billing-enabled Gemini API key in Settings > Secrets.";
  }
  if (msg.includes("PERMISSION_DENIED") || msg.includes("403") || msg.includes("API_KEY_INVALID")) {
    return "Gemini API key permission error. Please verify GEMINI_API_KEY in Settings > Secrets.";
  }
  return msg;
}
