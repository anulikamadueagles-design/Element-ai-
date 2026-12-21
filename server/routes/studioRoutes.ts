import { Router } from "express";
import fs from "node:fs";
import { Type } from "@google/genai";
import { db, newId, nowIso } from "../db.ts";
import { requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import { generateImageArtifact } from "../artifacts.ts";
import type { ChatArtifact } from "../artifacts.ts";
import { generateRasterImageArtifact } from "../rasterImage.ts";
import {
  formatGeminiError,
  generateContentWithFallback,
  getGeminiClient,
  getGeminiV1BetaClient,
  logUsage,
  streamHighDetailSvg,
} from "../providers.ts";
import { GENERATED_MEDIA_DIR, resolveSafePath, uploadMiddleware } from "../files.ts";
import { checkFeatureAccess, checkQuota } from "../entitlements.ts";

export const studioRouter = Router();

// 1. Deep Research & Structured Synthesis
studioRouter.get("/research", requireAuth, (req: AuthedRequest, res) => {
  const reports = db
    .prepare("SELECT * FROM research_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 30")
    .all(req.user!.id);
  return res.json({ reports });
});

studioRouter.post("/research/run", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const query = String(req.body?.query || "").trim();
  const mode = String(req.body?.mode || "deep");
  const projectId = req.body?.project_id ? String(req.body.project_id) : null;

  if (!query) return res.status(400).json({ error: "Research query is required." });

  const researchLimit = checkQuota(userId, req.user!.plan, "research");
  if (researchLimit) {
    return res.status(429).json(researchLimit);
  }

  const startedAt = Date.now();
  try {
    if (mode === "quick" || mode === "comparison" || mode === "technical") {
      const modeGuide: Record<string, string> = {
        quick: "Provide a concise, well-structured analytical answer.",
        comparison: "Compare top options, evaluation criteria, trade-offs, and key specifications.",
        technical: "Reference architectural specifications, standards, and implementation caveats.",
      };

      const promptText = `${modeGuide[mode] || modeGuide.quick}\n\nQuestion: ${query}\n\nDistinguish well-established facts from assumptions or estimates. Never fabricate URLs.`;

      const response = await generateContentWithFallback({
        contents: promptText,
      });

      const id = newId("res");
      const reportMd = response.text || "";
      const ts = nowIso();
      db.prepare(
        `INSERT INTO research_reports (id, user_id, project_id, query, mode, plan_json, report_markdown, sources_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, '[]', ?, '[]', 'completed', ?)`
      ).run(id, userId, projectId, query, mode, reportMd, ts);

      logUsage(userId, "research_quick", "gemini", "gemini-4-hydrogen", 0, Math.ceil(reportMd.length / 4), Date.now() - startedAt, "ok");
      return res.json({
        report: { id, query, mode, plan: [], report_markdown: reportMd, sources: [], created_at: ts },
      });
    }

    // Multi-step Deep Research Synthesis
    const planRes = await generateContentWithFallback({
      contents: `Create a structured 4-subtopic research plan to thoroughly investigate:\n"${query}"\nReturn a JSON array of 4 focused analytical subtopics.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    });
    const planSteps: string[] = JSON.parse((planRes.text || "[]").trim()).slice(0, 4);

    const subFindings = await Promise.all(
      planSteps.map(async (subQuery) => {
        const subRes = await generateContentWithFallback({
          contents: `Analyze this research subtopic rigorously. Separate well-established facts, frameworks, and key open questions:\n${subQuery}`,
        });
        return {
          subQuery,
          notes: subRes.text || "",
        };
      })
    );

    const synthesisRes = await generateContentWithFallback({
      contents: `Synthesize a comprehensive, publication-grade ${mode} research report answering:\n"${query}"\n\nSubtopic Findings:\n${subFindings
        .map((f, i) => `## Subtopic ${i + 1}: ${f.subQuery}\n${f.notes}`)
        .join("\n\n")}\n\nInstructions:\n1. Structure with Executive Summary, Detailed Analysis by Subtopic, Comparison / Data Table, Assumptions & Caveats, and Conclusions.\n2. Clearly label any estimates or uncertainties separately from established facts.\n3. Never invent or fabricate URLs.`,
    });

    const reportMd = synthesisRes.text || "";
    const id = newId("res");
    const ts = nowIso();
    db.prepare(
      `INSERT INTO research_reports (id, user_id, project_id, query, mode, plan_json, report_markdown, sources_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'completed', ?)`
    ).run(id, userId, projectId, query, mode, JSON.stringify(planSteps), reportMd, ts);

    logUsage(userId, "research_deep", "gemini", "gemini-4-hydrogen", 0, Math.ceil(reportMd.length / 4), Date.now() - startedAt, "ok");
    return res.json({
      report: { id, query, mode, plan: planSteps, report_markdown: reportMd, sources: [], created_at: ts },
    });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// 2. Visual Intelligence, Generation & Gallery
studioRouter.get("/media/images", requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare("SELECT * FROM media_jobs WHERE user_id = ? AND kind = 'image' ORDER BY created_at DESC LIMIT 40")
    .all(req.user!.id) as Array<{
    id: string;
    kind: string;
    model_id: string;
    prompt: string;
    config_json: string;
    status: string;
    output_url: string | null;
    output_meta_json: string;
    error_message: string | null;
    created_at: string;
  }>;
  return res.json({ images: rows });
});

studioRouter.post("/media/image/generate/stream", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const prompt = String(req.body?.prompt || "").trim();
  const aspectRatio = String(req.body?.aspectRatio || "1:1");
  const style = String(req.body?.style || "photorealistic").trim();
  const mode = String(req.body?.mode || "raster").toLowerCase() === "vector" ? "vector" : "raster";

  if (!prompt) {
    return res.status(400).json({ error: "Image prompt is required." });
  }

  const imgLimit = checkQuota(userId, req.user!.plan, "images");
  if (imgLimit) {
    return res.status(429).json(imgLimit);
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const startedAt = Date.now();
  const title = prompt.slice(0, 80);
  const styledPrompt = style && !prompt.toLowerCase().includes(style.toLowerCase()) ? `${prompt}, ${style}` : prompt;

  try {
    let artifact: ChatArtifact;
    if (mode === "raster") {
      try {
        artifact = await generateRasterImageArtifact({
          title,
          prompt: styledPrompt,
          aspectRatio,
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
        const dims =
          aspectRatio === "16:9"
            ? { width: 960, height: 540 }
            : aspectRatio === "9:16"
            ? { width: 540, height: 960 }
            : aspectRatio === "4:3"
            ? { width: 880, height: 660 }
            : aspectRatio === "3:4"
            ? { width: 660, height: 880 }
            : { width: 760, height: 760 };

        const svgMarkup = await streamHighDetailSvg({
          title,
          prompt: styledPrompt,
          style,
          width: dims.width,
          height: dims.height,
          onPreview: (preview) => sendEvent("preview", preview),
        });
        artifact = await generateImageArtifact({
          title,
          width: dims.width,
          height: dims.height,
          svg: svgMarkup,
        });
      }
    } else {
      const dims =
        aspectRatio === "16:9"
          ? { width: 960, height: 540 }
          : aspectRatio === "9:16"
          ? { width: 540, height: 960 }
          : aspectRatio === "4:3"
          ? { width: 880, height: 660 }
          : aspectRatio === "3:4"
          ? { width: 660, height: 880 }
          : { width: 760, height: 760 };

      const svgMarkup = await streamHighDetailSvg({
        title,
        prompt: styledPrompt,
        style,
        width: dims.width,
        height: dims.height,
        onPreview: (preview) => sendEvent("preview", preview),
      });
      artifact = await generateImageArtifact({
        title,
        width: dims.width,
        height: dims.height,
        svg: svgMarkup,
      });
    }

    const jobId = newId("img");
    const ts = nowIso();
    const modelLabel = artifact.meta?.model || (artifact.mimeType === "image/svg+xml" ? "Gemini Vector Engine" : "AI Diffusion Cluster");
    db.prepare(
      `INSERT INTO media_jobs (id, user_id, kind, model_id, prompt, config_json, status, output_url, output_meta_json, created_at)
       VALUES (?, ?, 'image', ?, ?, ?, 'completed', ?, ?, ?)`
    ).run(
      jobId,
      userId,
      modelLabel,
      prompt,
      JSON.stringify({ aspectRatio, style, mode }),
      artifact.fileUrl,
      JSON.stringify({ artifact }),
      ts
    );

    const job = db.prepare("SELECT * FROM media_jobs WHERE id = ?").get(jobId);
    logUsage(userId, "studio_image_generate", artifact.mimeType === "image/svg+xml" ? "gemini" : "aihorde", modelLabel, 0, 1, Date.now() - startedAt, "ok");

    sendEvent("done", { job, artifact });
    res.end();
  } catch (err) {
    sendEvent("error", { error: formatGeminiError(err) });
    res.end();
  }
});

studioRouter.post("/media/image/edit/stream", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const editPrompt = String(req.body?.editPrompt || "").trim();
  const aspectRatio = String(req.body?.aspectRatio || "1:1");
  const style = String(req.body?.style || "photorealistic").trim();
  const sourceJobId = req.body?.sourceJobId ? String(req.body.sourceJobId) : null;
  let sourceBase64 = req.body?.sourceImageBase64 ? String(req.body.sourceImageBase64) : "";
  let sourceMimeType = req.body?.sourceMimeType ? String(req.body.sourceMimeType) : "image/png";

  if (!editPrompt) {
    return res.status(400).json({ error: "Describe the edits you want to make." });
  }

  const editImgLimit = checkQuota(userId, req.user!.plan, "images");
  if (editImgLimit) {
    return res.status(429).json(editImgLimit);
  }

  if (!sourceBase64 && sourceJobId) {
    const job = db
      .prepare("SELECT output_url FROM media_jobs WHERE id = ? AND user_id = ? AND kind = 'image'")
      .get(sourceJobId, userId) as { output_url: string | null } | undefined;
    if (job?.output_url) {
      const storedName = job.output_url.split("/").pop() || "";
      try {
        const safePath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);
        if (fs.existsSync(safePath)) {
          sourceBase64 = fs.readFileSync(safePath).toString("base64");
          sourceMimeType = storedName.endsWith(".svg")
            ? "image/svg+xml"
            : storedName.endsWith(".webp")
            ? "image/webp"
            : storedName.endsWith(".jpg") || storedName.endsWith(".jpeg")
            ? "image/jpeg"
            : "image/png";
        }
      } catch {
        // ignore missing source image
      }
    }
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const startedAt = Date.now();
  const title = `Remix: ${editPrompt.slice(0, 68)}`;

  try {
    let synthesizedPrompt = `${editPrompt}, ${style}`;
    if (sourceBase64 && sourceMimeType !== "image/svg+xml") {
      try {
        const visionRes = await generateContentWithFallback({
          contents: {
            parts: [
              { inlineData: { mimeType: sourceMimeType, data: sourceBase64 } },
              {
                text: `You are an expert image prompt engineer. Inspect this reference image carefully and rewrite a single rich English generation prompt that preserves its core subject, framing, and key identity while applying these exact edits: "${editPrompt}". Desired style: ${style}. Output ONLY the single final prompt string.`,
              },
            ],
          },
        });
        const candidate = (visionRes.text || "").trim();
        if (candidate.length > 15) synthesizedPrompt = candidate;
      } catch {
        // proceed with edit prompt directly
      }
    } else if (sourceJobId) {
      const job = db
        .prepare("SELECT prompt FROM media_jobs WHERE id = ? AND user_id = ?")
        .get(sourceJobId, userId) as { prompt: string } | undefined;
      if (job?.prompt) {
        synthesizedPrompt = `${job.prompt}. Applied edits: ${editPrompt}. Style: ${style}`;
      }
    }

    let artifact: ChatArtifact;
    try {
      artifact = await generateRasterImageArtifact({
        title,
        prompt: synthesizedPrompt,
        aspectRatio,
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
      const dims =
        aspectRatio === "16:9"
          ? { width: 960, height: 540 }
          : aspectRatio === "9:16"
          ? { width: 540, height: 960 }
          : aspectRatio === "4:3"
          ? { width: 880, height: 660 }
          : aspectRatio === "3:4"
          ? { width: 660, height: 880 }
          : { width: 760, height: 760 };
      const svgMarkup = await streamHighDetailSvg({
        title,
        prompt: synthesizedPrompt,
        style,
        width: dims.width,
        height: dims.height,
        onPreview: (preview) => sendEvent("preview", preview),
      });
      artifact = await generateImageArtifact({
        title,
        width: dims.width,
        height: dims.height,
        svg: svgMarkup,
      });
    }

    const jobId = newId("img");
    const ts = nowIso();
    const modelLabel = artifact.meta?.model || "AI Diffusion Cluster";
    db.prepare(
      `INSERT INTO media_jobs (id, user_id, kind, model_id, prompt, config_json, status, output_url, output_meta_json, created_at)
       VALUES (?, ?, 'image', ?, ?, ?, 'completed', ?, ?, ?)`
    ).run(
      jobId,
      userId,
      modelLabel,
      editPrompt,
      JSON.stringify({ aspectRatio, style, mode: "edit", sourceJobId }),
      artifact.fileUrl,
      JSON.stringify({ artifact, synthesizedPrompt }),
      ts
    );

    const job = db.prepare("SELECT * FROM media_jobs WHERE id = ?").get(jobId);
    logUsage(userId, "studio_image_edit", "aihorde", modelLabel, 0, 1, Date.now() - startedAt, "ok");

    sendEvent("done", { job, artifact, synthesizedPrompt });
    res.end();
  } catch (err) {
    sendEvent("error", { error: formatGeminiError(err) });
    res.end();
  }
});

studioRouter.delete("/media/images/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM media_jobs WHERE id = ? AND user_id = ? AND kind = 'image'").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

studioRouter.post("/media/image/analyze", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const images: Array<{ base64: string; mimeType: string }> = Array.isArray(req.body?.images) ? req.body.images : [];
    const prompt = String(req.body?.prompt || "Analyze this image thoroughly, extract all visible text, diagrams, charts, and layout structure.");
    if (images.length === 0) return res.status(400).json({ error: "Provide at least one image to analyze." });

    const parts: Array<Record<string, unknown>> = images.slice(0, 4).map((img) => ({
      inlineData: { data: img.base64, mimeType: img.mimeType || "image/png" },
    }));
    parts.push({ text: prompt });

    const response = await generateContentWithFallback({
      contents: { parts },
    });
    return res.json({ analysis: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// 3. Video Studio: Storyboard & Video Analysis/Transcription/Subtitles
studioRouter.post("/media/video/storyboard", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const concept = String(req.body?.concept || "").trim();
    const format = String(req.body?.format || "Short-form social video (30s)");
    if (!concept) return res.status(400).json({ error: "Video concept is required." });

    const response = await generateContentWithFallback({
      contents: `Create a detailed production script, shot-by-shot storyboard, voiceover script, and SRT-style caption timeline for:\nConcept: ${concept}\nFormat: ${format}`,
    });
    return res.json({ storyboard: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

studioRouter.post(
  "/media/video/analyze",
  requireAuth,
  (req: AuthedRequest, res, next) => {
    const gate = checkFeatureAccess(req.user!.plan, "videoTranslate");
    if (gate) return res.status(403).json(gate);
    next();
  },
  uploadMiddleware.single("video"),
  async (req: AuthedRequest, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Upload a video file first." });
      const targetLang = String(req.body?.targetLang || "").trim();
      const baseTask = String(req.body?.task || "Summarize scenes, transcribe dialogue, and generate timestamped subtitles.");
      const task = targetLang
        ? `${baseTask}\nTranslate all spoken dialogue and timestamped SRT subtitles accurately into ${targetLang}.`
        : baseTask;
      const safePath = req.file.path;
      const b64 = fs.readFileSync(safePath).toString("base64");

      const response = await generateContentWithFallback({
        contents: {
          parts: [
            { inlineData: { mimeType: req.file.mimetype || "video/mp4", data: b64 } },
            { text: task },
          ],
        },
      });
      return res.json({ analysis: response.text || "" });
    } catch (err) {
      return res.status(500).json({ error: formatGeminiError(err) });
    }
  }
);

// 4. Voice STT & TTS (v1beta probe)
studioRouter.post("/voice/transcribe", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const audioBase64 = String(req.body?.audioBase64 || "");
    const mimeType = String(req.body?.mimeType || "audio/webm");
    const languageHint = String(req.body?.language || "");
    if (!audioBase64) return res.status(400).json({ error: "Audio payload is required." });

    const aiBeta = getGeminiV1BetaClient();
    let response;
    try {
      response = await aiBeta.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: languageHint ? `Transcribe this audio accurately (language: ${languageHint}).` : "Transcribe this audio accurately." },
          ],
        } as never,
      });
    } catch {
      const ai = getGeminiClient();
      response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: languageHint ? `Transcribe this audio accurately in ${languageHint}. Output only the clean transcript.` : "Transcribe this audio accurately. Output only the clean transcript." },
          ],
        } as never,
      });
    }
    return res.json({ transcript: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

studioRouter.post("/voice/tts", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const text = String(req.body?.text || "").trim();
    const voiceName = String(req.body?.voiceName || "Kore");
    const style = String(req.body?.style || "Clear, natural, articulate assistant");
    if (!text) return res.status(400).json({ error: "Text is required for speech synthesis." });

    const ai = getGeminiV1BetaClient();
    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [{ text: text.slice(0, 4000), speechMetadata: { style } } as never],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) throw new Error("TTS returned no audio data.");

    return res.json({ audioBase64: base64Audio, mimeType: "audio/wav" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

studioRouter.post("/voice/preview", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const voiceName = String(req.body?.voiceName || "Kore");
    const label = String(req.body?.label || voiceName);
    const accent = String(req.body?.accent || "Neutral");
    const style = String(req.body?.style || `Natural, warm ${accent} accent`);
    const sampleText = `Hello! I'm ${label}, ready to assist you inside ULTIMATE AI.`;

    const ai = getGeminiV1BetaClient();
    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [{ text: sampleText, speechMetadata: { style } } as never],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) throw new Error("Voice preview returned no audio data.");

    return res.json({ audioBase64: base64Audio, mimeType: "audio/wav", sampleText });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});
