import { Router } from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import * as XLSX from "xlsx";
import { db, newId, nowIso } from "../db.ts";
import { requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import { extractFileText, GENERATED_MEDIA_DIR, resolveSafePath, USER_FILES_DIR } from "../files.ts";
import { sanitizeDisplayFilename } from "../artifacts.ts";
import { formatGeminiError, generateContentWithFallback } from "../providers.ts";
import { checkFeatureAccess } from "../entitlements.ts";

export const workspaceExtrasRouter = Router();

// 1. Saved Prompt & Persona Library CRUD
workspaceExtrasRouter.get("/prompts", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const prompts = db
    .prepare(
      `SELECT id, user_id, kind, title, category, content, target_workspace, is_builtin, created_at, updated_at
       FROM prompt_templates
       WHERE is_builtin = 1 OR user_id = ?
       ORDER BY is_builtin DESC, updated_at DESC`
    )
    .all(userId);
  return res.json({ prompts });
});

workspaceExtrasRouter.post("/prompts", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const kind = req.body?.kind === "persona" ? "persona" : "prompt";
  const title = String(req.body?.title || "").trim().slice(0, 120);
  const category = String(req.body?.category || "General").trim().slice(0, 40) || "General";
  const content = String(req.body?.content || "").trim().slice(0, 8000);
  const allowedTargets = new Set(["chat", "books", "coding", "writing", "research"]);
  const target_workspace = allowedTargets.has(String(req.body?.target_workspace))
    ? String(req.body.target_workspace)
    : "chat";

  if (!title || !content) {
    return res.status(400).json({ error: "Title and content are required." });
  }
  const id = newId("prm");
  const ts = nowIso();
  db.prepare(
    `INSERT INTO prompt_templates (id, user_id, kind, title, category, content, target_workspace, is_builtin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(id, userId, kind, title, category, content, target_workspace, ts, ts);

  const created = db.prepare("SELECT * FROM prompt_templates WHERE id = ?").get(id);
  return res.status(201).json({ prompt: created });
});

workspaceExtrasRouter.patch("/prompts/:id", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const existing = db
    .prepare("SELECT * FROM prompt_templates WHERE id = ? AND user_id = ? AND is_builtin = 0")
    .get(req.params.id, userId) as Record<string, unknown> | undefined;
  if (!existing) {
    return res.status(404).json({ error: "Custom prompt not found." });
  }

  const kind = req.body?.kind === "persona" || req.body?.kind === "prompt" ? req.body.kind : String(existing.kind);
  const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 120) : String(existing.title);
  const category =
    req.body?.category !== undefined ? String(req.body.category).trim().slice(0, 40) : String(existing.category);
  const content =
    req.body?.content !== undefined ? String(req.body.content).trim().slice(0, 8000) : String(existing.content);
  const allowedTargets = new Set(["chat", "books", "coding", "writing", "research"]);
  const target_workspace =
    req.body?.target_workspace && allowedTargets.has(String(req.body.target_workspace))
      ? String(req.body.target_workspace)
      : String(existing.target_workspace);

  db.prepare(
    `UPDATE prompt_templates
     SET kind = ?, title = ?, category = ?, content = ?, target_workspace = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(kind, title || String(existing.title), category || "General", content || String(existing.content), target_workspace, nowIso(), req.params.id, userId);

  const updated = db.prepare("SELECT * FROM prompt_templates WHERE id = ?").get(req.params.id);
  return res.json({ prompt: updated });
});

workspaceExtrasRouter.delete("/prompts/:id", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const info = db
    .prepare("DELETE FROM prompt_templates WHERE id = ? AND user_id = ? AND is_builtin = 0")
    .run(req.params.id, userId);
  if (info.changes === 0) {
    return res.status(404).json({ error: "Custom prompt not found." });
  }
  return res.json({ ok: true });
});

// 2. Isolated Python 3 Execution (no shell interpolation, strict timeout & size cap)
workspaceExtrasRouter.post("/code/execute", requireAuth, (req: AuthedRequest, res) => {
  const pyGate = checkFeatureAccess(req.user!.plan, "pythonExecution");
  if (pyGate) {
    return res.status(403).json(pyGate);
  }
  const language = String(req.body?.language || "python").toLowerCase();
  const code = String(req.body?.code || "");
  if (language !== "python" && language !== "py") {
    return res.status(400).json({ error: "Only Python 3 server execution is supported here. Use Live Preview for HTML/CSS/JS." });
  }
  if (!code.trim()) {
    return res.status(400).json({ error: "Code cannot be empty." });
  }
  if (code.length > 40_000) {
    return res.status(400).json({ error: "Code exceeds 40KB execution limit." });
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "uai-py-"));
  const scriptPath = path.join(tmpDir, "main.py");
  const start = Date.now();
  try {
    fs.writeFileSync(scriptPath, code, "utf8");
    const result = spawnSync("python3", ["-I", "-B", scriptPath], {
      cwd: tmpDir,
      encoding: "utf8",
      timeout: 5000,
      maxBuffer: 64 * 1024,
      env: {
        PATH: process.env.PATH || "/usr/bin:/bin",
        PYTHONDONTWRITEBYTECODE: "1",
        PYTHONUNBUFFERED: "1",
      },
    });
    const durationMs = Date.now() - start;
    const stdout = String(result.stdout || "").slice(0, 32_000);
    const stderr = String(result.stderr || "").slice(0, 16_000);
    const timedOut = Boolean(result.error && (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT");
    const diagnostics: Array<{ line: number; severity: "error" | "warning"; message: string }> = [];
    if (stderr) {
      const lineMatch = stderr.match(/line\s+(\d+)/i);
      const lastLine = stderr.trim().split(/\r?\n/).pop() || "Execution error";
      diagnostics.push({
        line: lineMatch ? Number(lineMatch[1]) : 1,
        severity: "error",
        message: lastLine.slice(0, 240),
      });
    }
    return res.json({
      stdout,
      stderr: timedOut ? "Execution timed out after 5 seconds." : stderr,
      exitCode: result.status ?? (timedOut ? 124 : 1),
      timedOut,
      durationMs,
      diagnostics,
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : "Python execution unavailable.",
      durationMs: Date.now() - start,
    });
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
});

// 3. Multi-File Quick Actions in Documents Studio
const FILE_ACTION_PROMPTS: Record<string, string> = {
  compare: "Compare these documents thoroughly. Highlight agreements, contradictions, key metrics, and structural differences in a crisp markdown table followed by takeaways.",
  summarise_all: "Produce a unified executive summary synthesizing all selected documents with key points, themes, and action items.",
  dates_figures: "Extract every important date, deadline, dollar amount, percentage, metric, and named entity across these documents into organized tables.",
  summarise: "Write a clear, structured summary of the document with headline takeaway, bullet highlights, and conclusions.",
  explain_simply: "Explain the contents of this document in plain, everyday language as if teaching an intelligent newcomer.",
  study_notes: "Convert this document into clean, exam-ready study notes with key definitions, main concepts, quick takeaways, and 5 self-check questions.",
};

workspaceExtrasRouter.post("/files/action", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const action = String(req.body?.action || "summarise");
  const fileIds = Array.isArray(req.body?.fileIds) ? req.body.fileIds.map(String).slice(0, 6) : [];
  if (fileIds.length === 0) {
    return res.status(400).json({ error: "Select at least one document." });
  }
  const instruction = FILE_ACTION_PROMPTS[action] || FILE_ACTION_PROMPTS.summarise;

  const docs: Array<{ name: string; text: string }> = [];
  for (const id of fileIds) {
    const row = db
      .prepare("SELECT original_name, stored_name, mime_type, extracted_text FROM files WHERE id = ? AND user_id = ?")
      .get(id, userId) as
      | { original_name: string; stored_name: string; mime_type: string; extracted_text: string }
      | undefined;
    if (!row) continue;
    let text = row.extracted_text || "";
    if (!text) {
      try {
        const fp = resolveSafePath(USER_FILES_DIR, row.stored_name);
        text = await extractFileText(fp, row.mime_type, row.original_name);
      } catch {
        text = "";
      }
    }
    docs.push({ name: row.original_name, text: text.slice(0, 24_000) });
  }

  if (docs.length === 0) {
    return res.status(404).json({ error: "No accessible files found." });
  }

  const combined = docs
    .map((d, idx) => `### Document ${idx + 1}: ${d.name}\n${d.text || "(No extractable text)"}`)
    .join("\n\n---\n\n");

  try {
    const response = await generateContentWithFallback({
      preferredModel: "gemini-4-hydrogen",
      contents: `${instruction}\n\n${combined}`,
      config: {
        systemInstruction: "You are an expert document analyst. Ground every claim strictly in the provided document text. Use clean markdown headings and tables.",
      },
    });
    return res.json({ action, documents: docs.map((d) => d.name), resultMarkdown: response.text || "" });
  } catch (err) {
    return res.status(502).json({ error: formatGeminiError(err) });
  }
});

// 4. Data Lab Export (CSV / XLSX / Markdown report)
workspaceExtrasRouter.post("/data/export", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const format = String(req.body?.format || "csv").toLowerCase();
  const baseName = String(req.body?.filename || "dataset-export").replace(/\.[^.]+$/, "");
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const narrative = String(req.body?.narrative || "");
  const saveToMyFiles = Boolean(req.body?.saveToMyFiles);

  if (!["csv", "xlsx", "md"].includes(format)) {
    return res.status(400).json({ error: "Format must be csv, xlsx, or md." });
  }
  if (format === "xlsx") {
    const xlsxGate = checkFeatureAccess(req.user!.plan, "dataXlsxExport");
    if (xlsxGate) return res.status(403).json(xlsxGate);
  }

  let buffer: Buffer;
  let mimeType: string;
  let ext: string;

  if (format === "csv") {
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ note: "Empty dataset" }]);
    const csvText = XLSX.utils.sheet_to_csv(ws);
    buffer = Buffer.from(csvText, "utf8");
    mimeType = "text/csv; charset=utf-8";
    ext = ".csv";
  } else if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ note: "Empty dataset" }]);
    XLSX.utils.book_append_sheet(wb, ws, "Data");
    buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    ext = ".xlsx";
  } else {
    const cols = rows.length > 0 && typeof rows[0] === "object" && rows[0] !== null ? Object.keys(rows[0] as Record<string, unknown>) : [];
    let tableMd = "";
    if (cols.length > 0) {
      const header = `| ${cols.join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |`;
      const body = rows
        .slice(0, 100)
        .map((r: unknown) => `| ${cols.map((c) => String((r as Record<string, unknown>)[c] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`)
        .join("\n");
      tableMd = `\n\n## Data Preview\n\n${header}\n${body}`;
    }
    const md = `# ${baseName}\n\n${narrative || "Exported from ULTIMATE AI Data Lab."}${tableMd}\n`;
    buffer = Buffer.from(md, "utf8");
    mimeType = "text/markdown; charset=utf-8";
    ext = ".md";
  }

  const downloadName = sanitizeDisplayFilename(baseName, ext, "dataset-export");
  const storedName = `${Date.now()}_${crypto.randomBytes(6).toString("hex")}${ext}`;
  const outPath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);
  fs.writeFileSync(outPath, buffer);

  let savedFileId: string | null = null;
  if (saveToMyFiles) {
    const userStored = `${Date.now()}_${crypto.randomBytes(6).toString("hex")}${ext}`;
    fs.writeFileSync(resolveSafePath(USER_FILES_DIR, userStored), buffer);
    savedFileId = newId("file");
    db.prepare(
      `INSERT INTO files (id, user_id, project_id, original_name, stored_name, mime_type, size_bytes, extracted_text, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
    ).run(
      savedFileId,
      userId,
      downloadName,
      userStored,
      mimeType,
      buffer.length,
      format === "xlsx" ? `Excel workbook with ${rows.length} rows` : buffer.toString("utf8").slice(0, 120_000),
      nowIso()
    );
  }

  return res.json({
    filename: downloadName,
    mimeType,
    sizeBytes: buffer.length,
    downloadUrl: `/api/generated/${storedName}?name=${encodeURIComponent(downloadName)}`,
    savedFileId,
  });
});
