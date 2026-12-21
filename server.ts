import "dotenv/config";
import http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { Modality } from "@google/genai";
import type { LiveServerMessage } from "@google/genai";
import { db, initDatabase } from "./server/db.ts";
import { extractTokenFromRequest, hashToken } from "./server/auth.ts";
import { formatGeminiError, getGeminiV1BetaClient } from "./server/providers.ts";
import { GENERATED_MEDIA_DIR, resolveSafePath } from "./server/files.ts";
import { sanitizeDisplayFilename } from "./server/artifacts.ts";
import { authRouter } from "./server/routes/authRoutes.ts";
import { chatRouter } from "./server/routes/chatRoutes.ts";
import { studioRouter } from "./server/routes/studioRoutes.ts";
import { ecosystemRouter } from "./server/routes/ecosystemRoutes.ts";
import { bookAndStudyRouter } from "./server/routes/bookAndStudyRoutes.ts";
import { workspaceExtrasRouter } from "./server/routes/workspaceExtrasRoutes.ts";
import { billingRouter, handlePaystackWebhook, handleSelarWebhook, handleStripeWebhook } from "./server/routes/billingRoutes.ts";
import { powerSuiteRouter } from "./server/routes/powerSuiteRoutes.ts";

initDatabase();

const app = express();
app.set("trust proxy", 1);

// Payment gateway webhooks MUST receive raw request body for HMAC/secret verification
app.post("/api/billing/webhook/selar", express.raw({ type: "application/json", limit: "2mb" }), handleSelarWebhook);
app.post("/api/billing/webhook/stripe", express.raw({ type: "application/json", limit: "2mb" }), handleStripeWebhook);
app.post("/api/billing/webhook/paystack", express.raw({ type: "application/json", limit: "2mb" }), handlePaystackWebhook);

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "ULTIMATE AI",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

// Serve generated files safely with strict headers for SVGs
app.use(
  "/uploads/generated",
  express.static(GENERATED_MEDIA_DIR, {
    setHeaders: (res, filePath) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (filePath.toLowerCase().endsWith(".svg")) {
        res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
      }
    },
  })
);

// Explicit attachment download route for generated PDF, ZIP, and SVG files
app.get("/api/generated/:storedName", (req, res) => {
  const storedName = String(req.params.storedName || "");
  if (!/^[a-zA-Z0-9._-]+$/.test(storedName)) {
    return res.status(400).json({ error: "Invalid filename." });
  }
  try {
    const filePath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);
    const ext = path.extname(storedName).toLowerCase() || ".bin";
    const downloadName = sanitizeDisplayFilename(
      req.query.name ? String(req.query.name) : storedName,
      ext,
      "download"
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.download(filePath, downloadName);
  } catch {
    return res.status(404).json({ error: "Generated file not found." });
  }
});

// Mount modular API routes
app.use("/api", authRouter);
app.use("/api", chatRouter);
app.use("/api", studioRouter);
app.use("/api", ecosystemRouter);
app.use("/api", bookAndStudyRouter);
app.use("/api", workspaceExtrasRouter);
app.use("/api", billingRouter);
app.use("/api", powerSuiteRouter);

// Unmatched API routes return JSON 404 instead of SPA index.html
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// API error handler
app.use("/api", (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : "Internal server error";
  res.status(500).json({ error: message });
});

async function startServer() {
  const server = http.createServer(app);

  // Real-Time Voice Live WebSocket Bridge (/ws/live)
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname !== "/ws/live") {
      return; // Let Vite HMR or other sockets pass if applicable
    }

    // Authenticate WebSocket connection via token query param or cookie
    const queryToken = url.searchParams.get("token");
    const { token: reqToken } = extractTokenFromRequest(req as unknown as express.Request);
    const token = queryToken || reqToken;

    if (!token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    const sessionRow = db
      .prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?")
      .get(hashToken(token)) as { user_id: string; expires_at: string } | undefined;

    if (!sessionRow || new Date(sessionRow.expires_at).getTime() < Date.now()) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req, url);
    });
  });

  wss.on("connection", async (clientWs: WebSocket, _req: http.IncomingMessage, url: URL) => {
    const mode = url.searchParams.get("mode") || "assistant"; // assistant | translate | transcribe
    const voiceName = url.searchParams.get("voice") || "Zephyr";
    const targetLanguage = url.searchParams.get("targetLang") || "es";
    const systemPrompt =
      url.searchParams.get("system") ||
      "You are ULTIMATE AI Voice Assistant. Respond naturally, concisely, and helpfully.";

    let liveSession: Awaited<ReturnType<ReturnType<typeof getGeminiV1BetaClient>["live"]["connect"]>> | null = null;

    try {
      const ai = getGeminiV1BetaClient();

      if (mode === "translate") {
        liveSession = await ai.live.connect({
          model: "gemini-3.5-live-translate-preview",
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode: targetLanguage,
              echoTargetLanguage: false,
            },
          } as never,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
            },
            onerror: (err: unknown) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ error: formatGeminiError(err) }));
              }
            },
          },
        });
      } else if (mode === "transcribe") {
        liveSession = await ai.live.connect({
          model: "gemini-3.5-transcribe-live",
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {},
          } as never,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
              }
            },
          },
        });
      } else {
        liveSession = await ai.live.connect({
          model: "gemini-3.8-live",
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
            systemInstruction: systemPrompt,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
            },
            onerror: (err: unknown) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ error: formatGeminiError(err) }));
              }
            },
          },
        });
      }

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ ready: true, mode }));
      }
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: formatGeminiError(err) }));
        clientWs.close();
      }
      return;
    }

    clientWs.on("message", (raw) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.text) {
          liveSession.sendClientContent({
            turns: [{ role: "user", parts: [{ text: String(msg.text) }] }],
            turnComplete: true,
          });
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on("close", () => {
      try {
        liveSession?.close();
      } catch {
        // ignore
      }
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, "0.0.0.0", () => {
    console.log(`ULTIMATE AI running at http://0.0.0.0:${port}`);
  });
}

startServer();
