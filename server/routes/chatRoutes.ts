import { Router } from "express";
import fs from "node:fs";
import crypto from "node:crypto";
import { Type } from "@google/genai";
import type { FunctionDeclaration } from "@google/genai";
import { db, newId, nowIso } from "../db.ts";
import { requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import {
  generateImageArtifact,
  generatePdfArtifact,
  generateZipArtifact,
} from "../artifacts.ts";
import type { ChatArtifact } from "../artifacts.ts";
import { generateRasterImageArtifact } from "../rasterImage.ts";
import {
  cosineSimilarity,
  embedText,
  formatGeminiError,
  generateContentWithFallback,
  generateFollowUps,
  routeModel,
  streamHighDetailSvg,
  streamModelResponse,
} from "../providers.ts";
import type { ChatTurnMessage } from "../providers.ts";
import { extractFileText, resolveSafePath, uploadMiddleware, USER_FILES_DIR } from "../files.ts";
import { checkFeatureAccess, checkQuota } from "../entitlements.ts";

export const chatRouter = Router();

const chatArtifactTools: FunctionDeclaration[] = [
  {
    name: "create_image_asset",
    description:
      "Generate a real, high-detail AI image directly in chat with live progress preview and downloadable PNG/WebP/SVG files. Use mode='raster' (default) for all photorealistic images, portraits, cars, landscapes, scenes, 3D renders, digital paintings, and illustrations. Use mode='vector' ONLY when the user explicitly requests an SVG, flowchart, technical diagram, chart, or icon.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, description: "Short descriptive file name, e.g. yellow-lamborghini.png" },
        title: { type: Type.STRING, description: "Short descriptive title for the image." },
        mode: {
          type: Type.STRING,
          description: "'raster' (default) for real AI photorealistic/artistic images, or 'vector' for SVG diagrams/charts/logos.",
        },
        aspectRatio: {
          type: Type.STRING,
          description: "Aspect ratio: '1:1' (square), '16:9' (landscape), '4:3' (standard landscape), '3:4' (portrait), or '9:16' (tall portrait).",
        },
        prompt: {
          type: Type.STRING,
          description:
            "Rich English visual prompt describing the exact subject, colors, materials, camera angle, lighting, environment, and style (e.g. 'sleek metallic yellow Lamborghini Huracan supercar, dramatic dark studio lighting, photorealistic automotive photography, sharp reflections').",
        },
        style: {
          type: Type.STRING,
          description: "Visual style, e.g. photorealistic, cinematic, digital-art, studio-photography, technical-diagram, minimal-logo.",
        },
        width: { type: Type.NUMBER, description: "Optional width hint." },
        height: { type: Type.NUMBER, description: "Optional height hint." },
      },
      required: ["filename", "title", "prompt"],
    },
  },
  {
    name: "create_pdf_file",
    description:
      "Generate a real, downloadable multi-section PDF document file in chat. Use whenever the user asks to create, generate, export, or make a PDF file or report.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, description: "Output filename ending in .pdf, e.g. project-plan.pdf" },
        title: { type: Type.STRING, description: "Document title." },
        subtitle: { type: Type.STRING, description: "Optional subtitle or summary line." },
        sections: {
          type: Type.ARRAY,
          description: "Ordered sections of the PDF document.",
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              body: { type: Type.STRING, description: "Section content (supports plain text, # headings, and - bullet points)." },
            },
            required: ["body"],
          },
        },
      },
      required: ["filename", "title", "sections"],
    },
  },
  {
    name: "create_zip_archive",
    description:
      "Generate a real, downloadable ZIP archive containing multiple files and folders in chat. Use whenever the user asks to create, bundle, package, or generate a ZIP file.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, description: "Archive filename ending in .zip, e.g. starter-kit.zip" },
        description: { type: Type.STRING, description: "Short description of the archive contents." },
        files: {
          type: Type.ARRAY,
          description: "Files to include in the ZIP archive.",
          items: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING, description: "Relative POSIX file path inside the zip, e.g. src/index.ts" },
              content: { type: Type.STRING, description: "Full UTF-8 text content of the file." },
            },
            required: ["path", "content"],
          },
        },
      },
      required: ["filename", "files"],
    },
  },
];

// List conversations with search/filter
chatRouter.get("/conversations", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const projectId = req.query.project_id ? String(req.query.project_id) : null;
  const archived = req.query.archived === "1" ? 1 : 0;
  const q = String(req.query.q || "").trim();

  let sql = `SELECT * FROM conversations WHERE user_id = ? AND is_temporary = 0 AND is_archived = ?`;
  const params: (string | number)[] = [userId, archived];

  if (projectId) {
    sql += " AND project_id = ?";
    params.push(projectId);
  }
  if (q) {
    sql += " AND title LIKE ?";
    params.push(`%${q}%`);
  }
  sql += " ORDER BY is_pinned DESC, updated_at DESC LIMIT 100";

  const conversations = db.prepare(sql).all(...params);
  return res.json({ conversations });
});

chatRouter.post("/conversations", requireAuth, (req: AuthedRequest, res) => {
  const id = newId("conv");
  const ts = nowIso();
  const title = String(req.body?.title || "New Conversation").slice(0, 140);
  const modelId = String(req.body?.model_id || req.user!.preferred_model || "auto");
  const projectId = req.body?.project_id ? String(req.body.project_id) : null;
  const agentId = req.body?.agent_id ? String(req.body.agent_id) : null;
  const isTemporary = req.body?.is_temporary ? 1 : 0;
  const folder = String(req.body?.folder || "").slice(0, 60);
  const validTiers = new Set(["lite", "core", "prime", "omega", "sovereign"]);
  const tier = validTiers.has(String(req.body?.tier)) ? String(req.body.tier) : "core";

  db.prepare(
    `INSERT INTO conversations (id, user_id, project_id, folder, title, model_id, agent_id, is_pinned, is_archived, is_temporary, tone, response_length, tier, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'balanced', 'medium', ?, ?, ?)`
  ).run(id, req.user!.id, projectId, folder, title, modelId, agentId, isTemporary, tier, ts, ts);

  const conversation = db.prepare("SELECT * FROM conversations WHERE id = ?").get(id);
  return res.status(201).json({ conversation });
});

chatRouter.get("/conversations/:id", requireAuth, (req: AuthedRequest, res) => {
  const conv = db
    .prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id);
  if (!conv) return res.status(404).json({ error: "Conversation not found." });

  const messages = db
    .prepare("SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC")
    .all(req.params.id, req.user!.id);

  return res.json({ conversation: conv, messages });
});

chatRouter.patch("/conversations/:id", requireAuth, (req: AuthedRequest, res) => {
  const conv = db
    .prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as
    | { title: string; folder: string; model_id: string; is_pinned: number; is_archived: number; tone: string; response_length: string; tier?: string }
    | undefined;
  if (!conv) return res.status(404).json({ error: "Conversation not found." });

  const title = req.body?.title !== undefined ? String(req.body.title).slice(0, 140) : conv.title;
  const folder = req.body?.folder !== undefined ? String(req.body.folder).slice(0, 60) : conv.folder;
  const model_id = req.body?.model_id !== undefined ? String(req.body.model_id) : conv.model_id;
  const is_pinned = req.body?.is_pinned !== undefined ? (req.body.is_pinned ? 1 : 0) : conv.is_pinned;
  const is_archived = req.body?.is_archived !== undefined ? (req.body.is_archived ? 1 : 0) : conv.is_archived;
  const tone = req.body?.tone !== undefined ? String(req.body.tone) : conv.tone;
  const response_length = req.body?.response_length !== undefined ? String(req.body.response_length) : conv.response_length;
  const validTiers = new Set(["lite", "core", "prime", "omega", "sovereign"]);
  const tier =
    req.body?.tier !== undefined && validTiers.has(String(req.body.tier))
      ? String(req.body.tier)
      : conv.tier || "core";

  db.prepare(
    `UPDATE conversations SET title = ?, folder = ?, model_id = ?, is_pinned = ?, is_archived = ?, tone = ?, response_length = ?, tier = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(title, folder, model_id, is_pinned, is_archived, tone, response_length, tier, nowIso(), String(req.params.id), req.user!.id);

  const updated = db.prepare("SELECT * FROM conversations WHERE id = ?").get(req.params.id);
  return res.json({ conversation: updated });
});

chatRouter.delete("/conversations/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

// Share & Export
chatRouter.post("/conversations/:id/share", requireAuth, (req: AuthedRequest, res) => {
  const conv = db
    .prepare("SELECT id FROM conversations WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id);
  if (!conv) return res.status(404).json({ error: "Conversation not found." });

  const token = crypto.randomBytes(16).toString("hex");
  const expiresHours = Math.min(720, Math.max(1, Number(req.body?.expiresHours || 72)));
  const expiresAt = new Date(Date.now() + expiresHours * 3600_000).toISOString();

  db.prepare("UPDATE conversations SET share_token = ?, share_expires_at = ? WHERE id = ? AND user_id = ?").run(
    token,
    expiresAt,
    req.params.id,
    req.user!.id
  );
  return res.json({ shareToken: token, expiresAt });
});

chatRouter.delete("/conversations/:id/share", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("UPDATE conversations SET share_token = NULL, share_expires_at = NULL WHERE id = ? AND user_id = ?").run(
    req.params.id,
    req.user!.id
  );
  return res.json({ ok: true });
});

chatRouter.get("/shared/:token", (req, res) => {
  const token = String(req.params.token || "");
  const conv = db
    .prepare("SELECT id, title, model_id, share_expires_at, created_at FROM conversations WHERE share_token = ?")
    .get(token) as { id: string; title: string; model_id: string; share_expires_at: string | null; created_at: string } | undefined;

  if (!conv) return res.status(404).json({ error: "Shared link not found or revoked." });
  if (conv.share_expires_at && new Date(conv.share_expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: "This shared link has expired." });
  }
  const rawMessages = db
    .prepare(
      "SELECT id, role, content, model_id, attachments_json, citations_json, artifacts_json, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC"
    )
    .all(conv.id) as Array<{
    id: string;
    role: string;
    content: string;
    model_id?: string;
    attachments_json?: string;
    citations_json?: string;
    artifacts_json?: string;
    created_at: string;
  }>;

  const messages = rawMessages.map((m) => {
    let attachmentsJson = m.attachments_json || "[]";
    try {
      const parsed = JSON.parse(attachmentsJson) as Array<{ id?: string; name: string; mimeType: string; previewUrl?: string }>;
      attachmentsJson = JSON.stringify(
        parsed.map((att) => ({
          ...att,
          ...(att.id && att.mimeType?.startsWith("image/")
            ? { previewUrl: `/api/shared/${encodeURIComponent(token)}/files/${encodeURIComponent(att.id)}` }
            : { previewUrl: undefined }),
        }))
      );
    } catch {
      attachmentsJson = "[]";
    }
    return { ...m, attachments_json: attachmentsJson };
  });

  return res.json({ conversation: conv, messages });
});

chatRouter.get("/shared/:token/files/:fileId", (req, res) => {
  const token = String(req.params.token || "");
  const fileId = String(req.params.fileId || "");
  const conv = db
    .prepare("SELECT id, user_id, share_expires_at FROM conversations WHERE share_token = ?")
    .get(token) as { id: string; user_id: string; share_expires_at: string | null } | undefined;

  if (!conv) return res.status(404).json({ error: "Shared link not found." });
  if (conv.share_expires_at && new Date(conv.share_expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: "This shared link has expired." });
  }

  const msgs = db
    .prepare("SELECT attachments_json FROM messages WHERE conversation_id = ?")
    .all(conv.id) as Array<{ attachments_json?: string }>;

  const referenced = msgs.some((m) => {
    try {
      const atts = JSON.parse(m.attachments_json || "[]") as Array<{ id?: string }>;
      return atts.some((a) => a.id === fileId);
    } catch {
      return false;
    }
  });
  if (!referenced) {
    return res.status(404).json({ error: "File not attached to this shared conversation." });
  }

  const f = db
    .prepare("SELECT stored_name, mime_type FROM files WHERE id = ? AND user_id = ?")
    .get(fileId, conv.user_id) as { stored_name: string; mime_type: string } | undefined;

  if (!f || !f.mime_type.startsWith("image/")) {
    return res.status(404).json({ error: "Image not found." });
  }

  try {
    const safePath = resolveSafePath(USER_FILES_DIR, f.stored_name);
    if (!fs.existsSync(safePath)) {
      return res.status(404).json({ error: "File content missing." });
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("Content-Type", f.mime_type);
    if (f.mime_type.includes("svg") || f.stored_name.toLowerCase().endsWith(".svg")) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    return res.sendFile(safePath);
  } catch {
    return res.status(404).json({ error: "File not found." });
  }
});

chatRouter.get("/conversations/:id/export", requireAuth, (req: AuthedRequest, res) => {
  const conv = db
    .prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
  if (!conv) return res.status(404).json({ error: "Conversation not found." });

  const messages = db
    .prepare("SELECT role, content, model_id, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC")
    .all(req.params.id) as Array<{ role: string; content: string; model_id: string | null; created_at: string }>;

  const format = String(req.query.format || "md");
  if (format === "json") {
    return res.json({ conversation: conv, messages });
  }
  const md = [
    `# ${conv.title}`,
    `Exported: ${nowIso()}`,
    "",
    ...messages.map((m) => `### ${m.role === "user" ? "User" : `Assistant (${m.model_id || "AI"})`}\n\n${m.content}\n`),
  ].join("\n---\n\n");
  res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  return res.send(md);
});

// Edit/Delete specific message
chatRouter.patch("/messages/:id", requireAuth, (req: AuthedRequest, res) => {
  const msg = db
    .prepare("SELECT * FROM messages WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as { id: string; conversation_id: string; created_at: string } | undefined;
  if (!msg) return res.status(404).json({ error: "Message not found." });

  const content = String(req.body?.content || "").trim();
  if (!content) return res.status(400).json({ error: "Message content cannot be empty." });

  db.prepare("UPDATE messages SET content = ? WHERE id = ? AND user_id = ?").run(content, msg.id, req.user!.id);
  if (req.body?.truncateAfter) {
    db.prepare("DELETE FROM messages WHERE conversation_id = ? AND user_id = ? AND created_at > ?").run(
      msg.conversation_id,
      req.user!.id,
      msg.created_at
    );
  }
  return res.json({ ok: true });
});

// Main Streaming Chat Endpoint (SSE)
chatRouter.post("/chat/stream", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const conversationId = String(req.body?.conversationId || "");
  const prompt = String(req.body?.prompt || "").trim();
  const requestedModel = String(req.body?.modelId || "auto");
  const preset = req.body?.preset ? String(req.body.preset) : undefined;
  const enableWebSearch = Boolean(req.body?.enableWebSearch);
  const thinkingLevel = req.body?.thinkingLevel as "low" | "medium" | "high" | "xhigh" | undefined;
  const tone = String(req.body?.tone || "balanced");
  const responseLength = String(req.body?.responseLength || "medium");
  const rawTier = String(req.body?.tier || "core").toLowerCase();
  const tierConfigMap: Record<
    string,
    { label: string; preferredModel: string; thinking: "low" | "medium" | "high" | "xhigh"; guidance: string }
  > = {
    lite: {
      label: "Lite (Ultra Fast)",
      preferredModel: "gemini-3.1-flash-lite",
      thinking: "low",
      guidance: "Intelligence Tier: Lite — prioritize instant clarity, directness, and concise high-value answers.",
    },
    core: {
      label: "Core (Daily Engine)",
      preferredModel: "gemini-4-hydrogen",
      thinking: "low",
      guidance: "Intelligence Tier: Core — deliver balanced everyday precision, crisp structure, and practical utility.",
    },
    prime: {
      label: "Prime (Technical & Analysis)",
      preferredModel: "gemini-4-hydrogen",
      thinking: "medium",
      guidance: "Intelligence Tier: Prime — apply rigorous technical analysis, clean code patterns, edge-case awareness, and structured breakdowns.",
    },
    omega: {
      label: "Omega (Heavy Engineering)",
      preferredModel: "gemini-4-hydrogen",
      thinking: "high",
      guidance: "Intelligence Tier: Omega — perform deep multi-layered reasoning for architecture, mathematics, proofs, and complex systems design.",
    },
    sovereign: {
      label: "Sovereign (Apex Depth)",
      preferredModel: "gemini-4-hydrogen",
      thinking: "xhigh",
      guidance: "Intelligence Tier: Sovereign — deliver exhaustive strategic depth, multi-vector trade-off evaluation, risk analysis, and executive-grade synthesis.",
    },
  };
  const activeTier = tierConfigMap[rawTier] || tierConfigMap.core;
  const effectiveThinking = thinkingLevel || activeTier.thinking;
  const effectiveModelRequest = requestedModel === "auto" ? activeTier.preferredModel : requestedModel;

  const fileIds: string[] = Array.isArray(req.body?.fileIds) ? req.body.fileIds : [];
  const skipUserSave = Boolean(req.body?.skipUserSave);
  const isContinue = Boolean(req.body?.isContinue);

  if (!conversationId || (!prompt && !isContinue)) {
    return res.status(400).json({ error: "conversationId and prompt are required." });
  }

  const conv = db
    .prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
    .get(conversationId, userId) as Record<string, unknown> | undefined;
  if (!conv) {
    return res.status(404).json({ error: "Conversation not found." });
  }

  const tierLimit = checkFeatureAccess(req.user!.plan, "tier", rawTier);
  if (tierLimit) {
    return res.status(403).json(tierLimit);
  }
  if (!skipUserSave && !isContinue) {
    const msgLimit = checkQuota(userId, req.user!.plan, "messages");
    if (msgLimit) {
      return res.status(429).json(msgLimit);
    }
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const { model, routeReason } = routeModel(effectiveModelRequest, prompt || "continue", preset);
    sendEvent("meta", {
      modelId: model.id,
      modelName: model.name,
      provider: model.providerName,
      routeReason: `${activeTier.label} · ${routeReason}`,
    });

    // Load attached files owned by this user
    const attachedFiles: Array<{ id: string; name: string; mimeType: string; dataBase64?: string; textContent?: string }> = [];
    for (const fid of fileIds.slice(0, 6)) {
      const f = db
        .prepare("SELECT * FROM files WHERE id = ? AND user_id = ?")
        .get(fid, userId) as { id: string; original_name: string; stored_name: string; mime_type: string; extracted_text: string } | undefined;
      if (!f) continue;
      if (f.extracted_text) {
        attachedFiles.push({ id: f.id, name: f.original_name, mimeType: f.mime_type, textContent: f.extracted_text });
      } else {
        try {
          const safePath = resolveSafePath(USER_FILES_DIR, f.stored_name);
          const buf = fs.readFileSync(safePath);
          attachedFiles.push({
            id: f.id,
            name: f.original_name,
            mimeType: f.mime_type,
            dataBase64: buf.toString("base64"),
          });
        } catch {
          // skip unreadable file
        }
      }
    }

    if (!skipUserSave && !isContinue) {
      db.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, attachments_json, created_at)
         VALUES (?, ?, ?, 'user', ?, ?, ?)`
      ).run(
        newId("msg"),
        conversationId,
        userId,
        prompt,
        JSON.stringify(
          attachedFiles.map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            ...(f.mimeType.startsWith("image/") ? { previewUrl: `/api/files/${f.id}/content` } : {}),
          }))
        ),
        nowIso()
      );
      if (conv.title === "New Conversation") {
        const autoTitle = prompt.slice(0, 56) + (prompt.length > 56 ? "..." : "");
        db.prepare("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?").run(autoTitle, nowIso(), conversationId);
      }
    }

    // Build context: Project instructions + Project docs + Private RAG Memories + History
    const TONE_GUIDANCE: Record<string, string> = {
      direct: "Tone: Direct & Crisp — lead immediately with the answer, stay concise and high-signal, zero filler.",
      socratic: "Tone: Warm Socratic Guide — teach patiently with clear analogies, structured steps, and one thoughtful follow-up question.",
      witty: "Tone: Witty Collaborator — sharp, engaging, creative, and energetic while staying completely accurate.",
      executive: "Tone: Executive Strategist — executive summary first, quantified assumptions, trade-offs, risks, and prioritized action items.",
    };
    const customPersona = String(req.body?.customPersona || "").trim().slice(0, 2000);
    const sysParts: string[] = [
      `You are ULTIMATE AI, an advanced, truthful, and precise intelligence assistant.`,
      TONE_GUIDANCE[tone] || `Tone preference: ${tone}.`,
      `Desired response length: ${responseLength}.`,
      ...(customPersona ? [`Active Persona Instructions:\n${customPersona}`] : []),
      activeTier.guidance,
      `Never fabricate URLs, citations, or capabilities. Format equations in LaTeX ($...$ or $$...$$) and code in fenced blocks.`,
      `You have built-in file generation tools: create_image_asset (which generates real AI raster images by default for photos, scenes, vehicles, portraits, and artwork, or crisp SVG vectors when mode='vector' is requested for diagrams/charts/logos), create_pdf_file (for real downloadable PDF documents), and create_zip_archive (for real downloadable ZIP archives). Whenever the user asks you to generate, create, draw, or export an image, PDF, or ZIP file, ALWAYS invoke the appropriate tool(s) immediately instead of saying you cannot create images. When creating a raster image inspired by an uploaded image, carefully inspect the uploaded image and capture its visual details in the prompt. Describe the generated image naturally without claiming you can only draw SVGs or lecturing about external rendering engines.`,
    ];

    if (conv.project_id) {
      const proj = db
        .prepare("SELECT name, instructions FROM projects WHERE id = ? AND user_id = ?")
        .get(String(conv.project_id), userId) as { name: string; instructions: string } | undefined;
      if (proj) {
        sysParts.push(`Active Project: "${proj.name}".\nProject Instructions: ${proj.instructions || "None"}`);
      }
      const projDocs = db
        .prepare("SELECT original_name, extracted_text FROM files WHERE project_id = ? AND user_id = ? AND extracted_text != '' LIMIT 5")
        .all(String(conv.project_id), userId) as Array<{ original_name: string; extracted_text: string }>;
      if (projDocs.length > 0) {
        sysParts.push(
          "Project Documents Reference:\n" +
            projDocs.map((d) => `--- ${d.original_name} ---\n${d.extracted_text.slice(0, 6000)}`).join("\n\n")
        );
      }
    }

    if (conv.agent_id) {
      const agent = db
        .prepare("SELECT name, instructions FROM agents WHERE id = ? AND (user_id = ? OR is_builtin = 1)")
        .get(String(conv.agent_id), userId) as { name: string; instructions: string } | undefined;
      if (agent) {
        sysParts.push(`Active Specialized Agent (${agent.name}): ${agent.instructions}`);
      }
    }

    // Private RAG Memory injection (only if memory enabled, consented, and not temporary chat)
    if (req.user!.memory_enabled && req.user!.memory_consent && !conv.is_temporary) {
      const memRows = db
        .prepare("SELECT category, content, embedding_json, importance FROM memories WHERE user_id = ? ORDER BY importance DESC, updated_at DESC LIMIT 40")
        .all(userId) as Array<{ category: string; content: string; embedding_json: string | null; importance: number }>;

      if (memRows.length > 0) {
        const qVec = await embedText(prompt || "context");
        const ranked = memRows
          .map((m) => {
            let sim = m.importance * 0.05;
            if (qVec && m.embedding_json) {
              try {
                sim += cosineSimilarity(qVec, JSON.parse(m.embedding_json));
              } catch {
                // ignore
              }
            }
            return { ...m, sim };
          })
          .sort((a, b) => b.sim - a.sim)
          .slice(0, 6);

        sysParts.push(
          "User Private Memory Context (use subtly when relevant):\n" +
            ranked.map((m) => `- [${m.category}] ${m.content}`).join("\n")
        );
      }
    }

    const historyRows = db
      .prepare("SELECT role, content FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 30")
      .all(conversationId, userId) as Array<{ role: "user" | "assistant" | "system"; content: string }>;

    const chatMessages: ChatTurnMessage[] = historyRows.map((m, idx) => {
      const isLastUser = idx === historyRows.length - 1 && m.role === "user";
      return {
        role: m.role,
        content: m.content,
        attachments: isLastUser ? attachedFiles : undefined,
      };
    });

    if (isContinue) {
      chatMessages.push({
        role: "user",
        content: "Continue directly from where you left off without repeating earlier text.",
      });
    }

    let citations: Array<{ title: string; uri: string }> = [];
    let artifacts: ChatArtifact[] = [];
    let emittedChunk = false;

    const persistAndFinish = async (fullText: string, tokensEstimate: number, usedModelId: string) => {
      const finalText =
        fullText.trim() ||
        (artifacts.length > 0
          ? `Generated ${artifacts.map((a) => `${a.filename} (${a.kind.toUpperCase()})`).join(", ")}.`
          : "");
      const followUps = await generateFollowUps(prompt, finalText);
      const msgId = newId("msg");
      db.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, model_id, citations_json, artifacts_json, follow_ups_json, tokens_used, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        msgId,
        conversationId,
        userId,
        finalText,
        usedModelId,
        JSON.stringify(citations),
        JSON.stringify(artifacts),
        JSON.stringify(followUps),
        tokensEstimate,
        nowIso()
      );
      db.prepare("UPDATE conversations SET updated_at = ?, model_id = ? WHERE id = ?").run(
        nowIso(),
        usedModelId,
        conversationId
      );

      if (
        req.user!.memory_enabled &&
        req.user!.memory_consent &&
        !conv.is_temporary &&
        /\b(remember that|save to memory|don't forget|my name is|i prefer)\b/i.test(prompt)
      ) {
        const vec = await embedText(prompt);
        db.prepare(
          `INSERT INTO memories (id, user_id, project_id, category, content, embedding_json, importance, created_at, updated_at)
           VALUES (?, ?, ?, 'preference', ?, ?, 4, ?, ?)`
        ).run(
          newId("mem"),
          userId,
          conv.project_id ? String(conv.project_id) : null,
          prompt.slice(0, 300),
          vec ? JSON.stringify(vec) : null,
          nowIso(),
          nowIso()
        );
      }

      sendEvent("done", {
        messageId: msgId,
        content: finalText,
        followUps,
        citations,
        artifacts,
        modelId: usedModelId,
        tokensUsed: tokensEstimate,
      });
      res.end();
    };

    // Build hard 'auto' fallback chain: requested/routed model -> primary Gemini 4 Hydrogen -> Gemini 3.1 Flash Lite
    const candidates = [model];
    for (const fallbackId of ["gemini-4-hydrogen", "gemini-3.1-flash-lite"]) {
      if (!candidates.some((c) => c.id === fallbackId)) {
        try {
          candidates.push(routeModel(fallbackId, prompt || "continue", preset, true).model);
        } catch {
          // ignore if unavailable
        }
      }
    }

    let lastStreamErr: unknown = null;
    let completed = false;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (i > 0) {
        sendEvent("meta", {
          modelId: candidate.id,
          modelName: candidate.name,
          provider: candidate.providerName,
          routeReason: `Auto fallback to ${candidate.name}`,
        });
      }
      try {
        await streamModelResponse({
          model: candidate,
          messages: chatMessages,
          systemInstruction: sysParts.join("\n\n"),
          enableWebSearch,
          thinkingLevel: effectiveThinking,
          firstChunkTimeoutMs: i < candidates.length - 1 ? 10_000 : 45_000,
          tools: chatArtifactTools,
          onToolCall: async (calls) => {
            const createdNow: ChatArtifact[] = [];
            const functionResponses: Array<Record<string, unknown>> = [];
            for (const call of calls) {
              try {
                let art: ChatArtifact;
                if (call.name === "create_image_asset") {
                  const title = call.args.title ? String(call.args.title) : "Generated Image";
                  const width = Number(call.args.width) || 960;
                  const height = Number(call.args.height) || 600;
                  const aspectRatio = call.args.aspectRatio ? String(call.args.aspectRatio) : undefined;
                  const requestedMode = String(call.args.mode || "raster").toLowerCase();
                  const style = call.args.style ? String(call.args.style) : "";
                  const inlineSvg = call.args.svg ? String(call.args.svg) : "";
                  const visualPrompt = call.args.prompt ? String(call.args.prompt) : `${title}. ${prompt}`;

                  const wantsVectorOnly =
                    requestedMode === "vector" ||
                    /\.svg$/i.test(String(call.args.filename || "")) ||
                    /\b(svg|diagram|flowchart|architecture|wireframe|chart|graph|mindmap)\b/i.test(
                      `${style} ${prompt}`
                    );

                  if (!wantsVectorOnly) {
                    try {
                      art = await generateRasterImageArtifact({
                        filename: call.args.filename ? String(call.args.filename) : undefined,
                        title,
                        prompt: visualPrompt,
                        aspectRatio,
                        width,
                        height,
                        onProgress: (info) =>
                          sendEvent("preview", {
                            kind: "image",
                            status: info.status,
                            title,
                            statusText: info.statusText,
                            progressPct: info.progressPct,
                            etaSeconds: info.etaSeconds,
                            width: info.width,
                            height: info.height,
                          }),
                      });
                    } catch {
                      // Graceful vector fallback if community diffusion cluster is temporarily unreachable
                      const svgMarkup =
                        inlineSvg.trim().length >= 2400
                          ? inlineSvg
                          : await streamHighDetailSvg({
                              title,
                              prompt: visualPrompt,
                              style: style || undefined,
                              width,
                              height,
                              referenceAttachments: attachedFiles,
                              preferredModel: candidate.id,
                              onPreview: (preview) => sendEvent("preview", preview),
                            });
                      art = await generateImageArtifact({
                        filename: call.args.filename ? String(call.args.filename) : undefined,
                        title,
                        width,
                        height,
                        svg: svgMarkup,
                      });
                    }
                  } else {
                    const svgMarkup =
                      inlineSvg.trim().length >= 2400
                        ? inlineSvg
                        : await streamHighDetailSvg({
                            title,
                            prompt: visualPrompt,
                            style: style || undefined,
                            width,
                            height,
                            referenceAttachments: attachedFiles,
                            preferredModel: candidate.id,
                            onPreview: (preview) => sendEvent("preview", preview),
                          });

                    art = await generateImageArtifact({
                      filename: call.args.filename ? String(call.args.filename) : undefined,
                      title,
                      width,
                      height,
                      svg: svgMarkup,
                    });
                  }
                } else if (call.name === "create_pdf_file") {
                  art = await generatePdfArtifact({
                    filename: call.args.filename ? String(call.args.filename) : undefined,
                    title: String(call.args.title || "Generated Document"),
                    subtitle: call.args.subtitle ? String(call.args.subtitle) : undefined,
                    sections: Array.isArray(call.args.sections)
                      ? (call.args.sections as Array<{ heading?: string; body: string }>)
                      : undefined,
                  });
                } else if (call.name === "create_zip_archive") {
                  art = await generateZipArtifact({
                    filename: call.args.filename ? String(call.args.filename) : undefined,
                    description: call.args.description ? String(call.args.description) : undefined,
                    files: Array.isArray(call.args.files)
                      ? (call.args.files as Array<{ path: string; content: string }>)
                      : [],
                  });
                } else {
                  throw new Error(`Unsupported tool: ${call.name}`);
                }
                createdNow.push(art);
                artifacts.push(art);
                functionResponses.push({
                  functionResponse: {
                    ...(call.id ? { id: call.id } : {}),
                    name: call.name,
                    response: {
                      ok: true,
                      kind: art.kind,
                      filename: art.filename,
                      sizeBytes: art.sizeBytes,
                      fileUrl: art.fileUrl,
                      meta: art.meta || {},
                    },
                  },
                });
              } catch (toolErr) {
                functionResponses.push({
                  functionResponse: {
                    ...(call.id ? { id: call.id } : {}),
                    name: call.name,
                    response: {
                      ok: false,
                      error: toolErr instanceof Error ? toolErr.message : "Tool execution failed",
                    },
                  },
                });
              }
            }
            return { functionResponses, artifacts: createdNow };
          },
          callbacks: {
            onChunk: (chunk) => {
              emittedChunk = true;
              sendEvent("delta", { text: chunk });
            },
            onCitations: (cits) => {
              citations = cits;
              sendEvent("citations", { citations: cits });
            },
            onPreview: (preview) => {
              sendEvent("preview", preview);
            },
            onArtifacts: (newArtifacts) => {
              emittedChunk = true;
              sendEvent("artifacts", { artifacts: newArtifacts });
            },
            onDone: async (fullText, tokensEstimate) => {
              await persistAndFinish(fullText, tokensEstimate, candidate.id);
            },
          },
        });
        completed = true;
        break;
      } catch (streamErr) {
        lastStreamErr = streamErr;
        if (emittedChunk) {
          throw streamErr;
        }
      }
    }

    if (!completed && lastStreamErr) {
      throw lastStreamErr;
    }
  } catch (err) {
    const errMsg = formatGeminiError(err);
    sendEvent("error", { error: errMsg });
    res.end();
  }
});

// One-click PDF export for any chat message
chatRouter.post("/chat/export-pdf", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const title = String(req.body?.title || "ULTIMATE AI Response").trim();
    const content = String(req.body?.content || "").trim();
    const filename = req.body?.filename ? String(req.body.filename) : undefined;
    if (!content) {
      return res.status(400).json({ error: "Content is required to generate a PDF." });
    }
    const artifact = await generatePdfArtifact({
      filename,
      title,
      markdownContent: content,
    });
    return res.json({ artifact });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : "PDF generation failed." });
  }
});

// Compare Answers Across Multiple Models
chatRouter.post("/chat/compare", requireAuth, async (req: AuthedRequest, res) => {
  const compareLimit = checkFeatureAccess(req.user!.plan, "compareMode");
  if (compareLimit) {
    return res.status(403).json(compareLimit);
  }
  const prompt = String(req.body?.prompt || "").trim();
  const modelIds: string[] = Array.isArray(req.body?.modelIds) ? req.body.modelIds.slice(0, 3) : [];
  if (!prompt || modelIds.length < 2) {
    return res.status(400).json({ error: "Provide a prompt and at least 2 models to compare." });
  }

  const results = await Promise.all(
    modelIds.map(async (mid) => {
      const started = Date.now();
      try {
        const { model } = routeModel(mid, prompt, undefined, true);
        let text = "";
        await streamModelResponse({
          model,
          messages: [{ role: "user", content: prompt }],
          systemInstruction: "Provide a concise, high-signal, accurate response.",
          firstChunkTimeoutMs: 12_000,
          callbacks: {
            onChunk: (c) => {
              text += c;
            },
            onDone: () => {},
          },
        });
        return {
          modelId: model.id,
          modelName: model.name,
          provider: model.providerName,
          text,
          latencyMs: Date.now() - started,
          error: null,
        };
      } catch (err) {
        return {
          modelId: mid,
          modelName: mid,
          provider: "Unavailable",
          text: "",
          latencyMs: Date.now() - started,
          error: formatGeminiError(err),
        };
      }
    })
  );

  return res.json({ results });
});

// File Uploads & Document Intelligence
chatRouter.get("/files", requireAuth, (req: AuthedRequest, res) => {
  const projectId = req.query.project_id ? String(req.query.project_id) : null;
  const rows = (
    projectId
      ? db
          .prepare("SELECT id, project_id, original_name, mime_type, size_bytes, substr(extracted_text, 1, 500) as preview, created_at FROM files WHERE user_id = ? AND project_id = ? ORDER BY created_at DESC")
          .all(req.user!.id, projectId)
      : db
          .prepare("SELECT id, project_id, original_name, mime_type, size_bytes, substr(extracted_text, 1, 500) as preview, created_at FROM files WHERE user_id = ? ORDER BY created_at DESC")
          .all(req.user!.id)
  ) as Array<{ id: string; project_id: string | null; original_name: string; mime_type: string; size_bytes: number; preview: string; created_at: string }>;

  return res.json({
    files: rows.map((r) => ({
      ...r,
      preview_url: r.mime_type.startsWith("image/") ? `/api/files/${r.id}/content` : null,
    })),
  });
});

chatRouter.get("/files/:id/content", requireAuth, (req: AuthedRequest, res) => {
  const f = db
    .prepare("SELECT id, original_name, stored_name, mime_type FROM files WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as
    | { id: string; original_name: string; stored_name: string; mime_type: string }
    | undefined;
  if (!f) {
    return res.status(404).json({ error: "File not found." });
  }
  try {
    const safePath = resolveSafePath(USER_FILES_DIR, f.stored_name);
    if (!fs.existsSync(safePath)) {
      return res.status(404).json({ error: "File content missing." });
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=3600");
    if (f.mime_type) {
      res.setHeader("Content-Type", f.mime_type);
    }
    if (f.mime_type.includes("svg") || f.stored_name.toLowerCase().endsWith(".svg")) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    return res.sendFile(safePath);
  } catch {
    return res.status(404).json({ error: "File not found." });
  }
});

chatRouter.post("/files/upload", requireAuth, uploadMiddleware.single("file"), async (req: AuthedRequest, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file provided." });
    }
    const projectId = req.body?.project_id ? String(req.body.project_id) : null;
    const safePath = resolveSafePath(USER_FILES_DIR, req.file.filename);
    const extractedText = await extractFileText(safePath, req.file.mimetype, req.file.originalname);

    const id = newId("file");
    const ts = nowIso();
    db.prepare(
      `INSERT INTO files (id, user_id, project_id, original_name, stored_name, mime_type, size_bytes, extracted_text, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.user!.id, projectId, req.file.originalname, req.file.filename, req.file.mimetype, req.file.size, extractedText, ts);

    return res.status(201).json({
      file: {
        id,
        project_id: projectId,
        original_name: req.file.originalname,
        mime_type: req.file.mimetype,
        size_bytes: req.file.size,
        preview: extractedText.slice(0, 500),
        preview_url: req.file.mimetype.startsWith("image/") ? `/api/files/${id}/content` : null,
        created_at: ts,
      },
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : "File upload failed." });
  }
});

chatRouter.post("/files/:id/analyze", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const f = db
      .prepare("SELECT * FROM files WHERE id = ? AND user_id = ?")
      .get(req.params.id, req.user!.id) as { id: string; original_name: string; stored_name: string; mime_type: string; extracted_text: string } | undefined;
    if (!f) return res.status(404).json({ error: "File not found." });

    const task = String(req.body?.task || "summarize");
    const question = String(req.body?.question || "");

    const instructionMap: Record<string, string> = {
      summarize: "Provide a structured executive summary with key takeaways and section references.",
      extract_tables: "Extract all structured data and tables cleanly in Markdown table format.",
      contract: "Perform a contract analysis: parties, key obligations, payment/renewal terms, liabilities, and potential risks.",
      qa: question || "Answer questions accurately citing relevant sections or page numbers.",
      classify: "Classify this document type, domain, sentiment, and key entities.",
      translate: `Translate the core content clearly into ${String(req.body?.targetLanguage || "English")}.`,
    };

    const promptText = `Document: "${f.original_name}"\nTask: ${instructionMap[task] || question || instructionMap.summarize}\n\n${question ? `Specific Question: ${question}` : ""}`;

    const parts: Array<Record<string, unknown>> = [];
    if (f.extracted_text) {
      parts.push({ text: `Document Content:\n${f.extracted_text.slice(0, 60000)}\n\n${promptText}` });
    } else {
      const safePath = resolveSafePath(USER_FILES_DIR, f.stored_name);
      const b64 = fs.readFileSync(safePath).toString("base64");
      parts.push({ inlineData: { mimeType: f.mime_type, data: b64 } });
      parts.push({ text: promptText });
    }

    const response = await generateContentWithFallback({
      contents: { parts },
    });

    return res.json({ analysis: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

chatRouter.delete("/files/:id", requireAuth, (req: AuthedRequest, res) => {
  const f = db
    .prepare("SELECT stored_name FROM files WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as { stored_name: string } | undefined;
  if (f) {
    try {
      const p = resolveSafePath(USER_FILES_DIR, f.stored_name);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore
    }
    db.prepare("DELETE FROM files WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  }
  return res.json({ ok: true });
});
