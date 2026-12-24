import fs from "node:fs";
import crypto from "node:crypto";
import { GENERATED_MEDIA_DIR, resolveSafePath } from "./files.ts";
import { sanitizeDisplayFilename } from "./artifacts.ts";
import type { ChatArtifact } from "./artifacts.ts";

const HORDE_BASE = "https://aihorde.net/api/v2";
const HORDE_CLIENT_AGENT = "UltimateAI:1.0:support@ultimateai.local";

// Fast, SFW community models that run within AI Horde's anonymous worker budget
const SAFE_HORDE_MODELS = [
  "Realistic Vision V6.0 B1",
  "EpicRealism",
  "Juggernaut XL",
  "Absolute Reality",
  "Counterfeit V3.0",
  "Photon",
  "SDXL Turbo",
  "Pony Diffusion V6",
  "Protogen v2.2",
  "Anything V5",
  "revAnimated",
  "CyberRealistic",
  "AlbedosBase",
  "Copax Timeless",
  "DVArch",
  "Lyriel",
  "MeinaMix",
  "Portrait Plus",
  "RPG v5",
  "Stable Diffusion 2.1",
  "Deliberate 3.0",
  "ICBINP - I Can't Believe It's Not Photography",
  "Dreamshaper",
  "Deliberate",
  "Anything Diffusion",
  "stable_diffusion",
];

let cachedModels: { expiresAt: number; models: string[] } | null = null;

export function normalizeHordeDimensions(aspectRatio?: string, width?: number, height?: number): { width: number; height: number } {
  const ar = String(aspectRatio || "").trim().toLowerCase();
  if (ar === "16:9" || ar === "3:2" || ar === "landscape") {
    return { width: 576, height: 384 };
  }
  if (ar === "9:16" || ar === "2:3" || ar === "portrait") {
    return { width: 384, height: 576 };
  }
  if (ar === "4:3") {
    return { width: 576, height: 448 };
  }
  if (ar === "3:4") {
    return { width: 448, height: 576 };
  }
  if (width && height) {
    if (width > height * 1.15) return { width: 576, height: 384 };
    if (height > width * 1.15) return { width: 384, height: 576 };
  }
  return { width: 512, height: 512 };
}

export async function selectSafeHordeModels(): Promise<string[]> {
  if (cachedModels && cachedModels.expiresAt > Date.now()) {
    return cachedModels.models;
  }
  try {
    const res = await fetch(`${HORDE_BASE}/status/models?type=image`, {
      headers: { "Client-Agent": HORDE_CLIENT_AGENT },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) throw new Error(`Status ${res.status}`);
    const list = (await res.json()) as Array<{ name: string; count: number; eta: number }>;
    const safeSet = new Set(SAFE_HORDE_MODELS);
    const active = list
      .filter((m) => safeSet.has(m.name) && Number(m.count) > 0)
      .sort((a, b) => Number(a.eta || 0) - Number(b.eta || 0) || Number(b.count) - Number(a.count))
      .map((m) => m.name);

    const chosen = active.length > 0 ? active.slice(0, 4) : SAFE_HORDE_MODELS.slice(0, 4);
    cachedModels = { expiresAt: Date.now() + 60_000, models: chosen };
    return chosen;
  } catch {
    return SAFE_HORDE_MODELS.slice(0, 4);
  }
}

export function detectImageFormat(buf: Buffer, contentType?: string | null): { ext: string; mimeType: string } {
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: ".webp", mimeType: "image/webp" };
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: ".png", mimeType: "image/png" };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: ".jpg", mimeType: "image/jpeg" };
  }
  const ct = String(contentType || "").toLowerCase();
  if (ct.includes("png")) return { ext: ".png", mimeType: "image/png" };
  if (ct.includes("jpeg") || ct.includes("jpg")) return { ext: ".jpg", mimeType: "image/jpeg" };
  return { ext: ".webp", mimeType: "image/webp" };
}

export interface RasterProgressInfo {
  status: "generating" | "rendering";
  statusText: string;
  progressPct?: number;
  etaSeconds?: number;
  width: number;
  height: number;
}

export async function generateRasterImageArtifact(args: {
  filename?: string;
  title?: string;
  prompt: string;
  aspectRatio?: string;
  width?: number;
  height?: number;
  onProgress?: (info: RasterProgressInfo) => void;
}): Promise<ChatArtifact> {
  const title = String(args.title || "Generated Image").trim().slice(0, 140);
  const { width, height } = normalizeHordeDimensions(args.aspectRatio, args.width, args.height);
  const rawPrompt = String(args.prompt || title).trim().slice(0, 900);
  const fullPrompt = `${rawPrompt}, high detail, sharp focus, balanced lighting ### ugly, blurry, deformed, watermark, signature, low resolution, artifacts, nsfw`;

  const models = await selectSafeHordeModels();
  const apiKey = process.env.AI_HORDE_API_KEY?.trim() || "0000000000";

  args.onProgress?.({
    status: "generating",
    statusText: "Submitting image job to AI render cluster...",
    progressPct: 8,
    width,
    height,
  });

  const submitRes = await fetch(`${HORDE_BASE}/generate/async`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: apiKey,
      "Client-Agent": HORDE_CLIENT_AGENT,
    },
    body: JSON.stringify({
      prompt: fullPrompt,
      params: {
        width,
        height,
        steps: 16,
        cfg_scale: 7,
        sampler_name: "k_euler_a",
        n: 1,
      },
      nsfw: false,
      censor_nsfw: true,
      r2: true,
      models,
    }),
    signal: AbortSignal.timeout(12_000),
  });

  if (!submitRes.ok) {
    const errBody = await submitRes.text().catch(() => "");
    throw new Error(`Image cluster rejected request (${submitRes.status}): ${errBody.slice(0, 180)}`);
  }

  const submitData = (await submitRes.json()) as { id?: string };
  const jobId = submitData.id;
  if (!jobId) {
    throw new Error("Image cluster did not return a job ID.");
  }

  const deadline = Date.now() + 45_000;
  let initialWait: number | null = null;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));

    const checkRes = await fetch(`${HORDE_BASE}/generate/check/${encodeURIComponent(jobId)}`, {
      headers: { "Client-Agent": HORDE_CLIENT_AGENT },
      signal: AbortSignal.timeout(8000),
    });

    if (!checkRes.ok) continue;
    const chk = (await checkRes.json()) as {
      done?: boolean;
      faulted?: boolean;
      is_possible?: boolean;
      wait_time?: number;
      queue_position?: number;
      processing?: number;
      waiting?: number;
    };

    if (chk.faulted || chk.is_possible === false) {
      throw new Error("No compatible GPU worker could complete this image job.");
    }

    const waitSec = Math.max(0, Number(chk.wait_time || 0));
    if (initialWait === null && waitSec > 0) {
      initialWait = waitSec;
    }

    if (chk.done) {
      args.onProgress?.({
        status: "rendering",
        statusText: "Finalizing generated image...",
        progressPct: 92,
        etaSeconds: 0,
        width,
        height,
      });
      break;
    }

    const pct =
      chk.processing && chk.processing > 0
        ? Math.min(88, Math.max(35, initialWait ? Math.round((1 - waitSec / Math.max(1, initialWait)) * 55 + 35) : 55))
        : Math.min(34, Math.max(12, 28 - Number(chk.queue_position || 0) * 3));

    const statusText =
      chk.processing && chk.processing > 0
        ? waitSec > 0
          ? `Rendering image (~${waitSec}s remaining)...`
          : "Rendering high-detail image..."
        : Number(chk.queue_position || 0) > 0
        ? `Queued (#${chk.queue_position}) · ~${waitSec || 10}s`
        : `Waiting for GPU worker...`;

    args.onProgress?.({
      status: chk.processing && chk.processing > 0 ? "rendering" : "generating",
      statusText,
      progressPct: pct,
      etaSeconds: waitSec,
      width,
      height,
    });
  }

  const statusRes = await fetch(`${HORDE_BASE}/generate/status/${encodeURIComponent(jobId)}`, {
    headers: { "Client-Agent": HORDE_CLIENT_AGENT },
    signal: AbortSignal.timeout(10_000),
  });
  if (!statusRes.ok) {
    throw new Error(`Image retrieval failed (${statusRes.status}).`);
  }

  const statusData = (await statusRes.json()) as {
    done?: boolean;
    generations?: Array<{ img?: string; model?: string; censored?: boolean }>;
  };

  const gen = statusData.generations?.[0];
  if (!statusData.done || !gen?.img) {
    throw new Error("Image generation timed out before completion.");
  }

  let imgBuf: Buffer;
  let contentType: string | null = null;
  if (gen.img.startsWith("http://") || gen.img.startsWith("https://")) {
    const imgFetch = await fetch(gen.img, { signal: AbortSignal.timeout(15_000) });
    if (!imgFetch.ok) {
      throw new Error(`Failed to download generated image (${imgFetch.status}).`);
    }
    contentType = imgFetch.headers.get("content-type");
    imgBuf = Buffer.from(await imgFetch.arrayBuffer());
  } else {
    const rawB64 = gen.img.replace(/^data:[^;]+;base64,/, "");
    imgBuf = Buffer.from(rawB64, "base64");
  }

  if (imgBuf.length < 500) {
    throw new Error("Generated image payload was empty or invalid.");
  }

  const { ext, mimeType } = detectImageFormat(imgBuf, contentType);
  const displayFilename = sanitizeDisplayFilename(args.filename || title, ext, "generated-image");
  const storedName = `art_${crypto.randomUUID()}${ext}`;
  const targetPath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);
  fs.writeFileSync(targetPath, imgBuf);

  return {
    id: `art_${crypto.randomUUID().slice(0, 12)}`,
    kind: "image",
    filename: displayFilename,
    title,
    mimeType,
    fileUrl: `/uploads/generated/${storedName}`,
    downloadUrl: `/api/generated/${storedName}?name=${encodeURIComponent(displayFilename)}`,
    sizeBytes: imgBuf.length,
    meta: {
      width,
      height,
      ...(gen.model ? { model: gen.model } : {}),
    },
  };
}
