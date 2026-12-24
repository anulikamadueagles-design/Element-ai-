import { Router } from "express";
import vm from "node:vm";
import { Type } from "@google/genai";
import type { FunctionDeclaration } from "@google/genai";
import * as XLSX from "xlsx";
import { db, newId, nowIso } from "../db.ts";
import { logAudit, requireAdmin, requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import { formatGeminiError, generateContentWithFallback, getModelCatalog, isProviderConfigured, logUsage } from "../providers.ts";
import { resolveSafePath, USER_FILES_DIR } from "../files.ts";
import { checkFeatureAccess, checkQuota, getEntitlements } from "../entitlements.ts";

export const ecosystemRouter = Router();

// 1. AI Agents Ecosystem (15 built-in + custom + multi-step execution + human approval gate)
ecosystemRouter.get("/agents", requireAuth, (req: AuthedRequest, res) => {
  const agents = db
    .prepare("SELECT * FROM agents WHERE is_builtin = 1 OR user_id = ? ORDER BY is_builtin DESC, name ASC")
    .all(req.user!.id);
  const runs = db
    .prepare("SELECT * FROM agent_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 25")
    .all(req.user!.id);
  return res.json({ agents, runs });
});

ecosystemRouter.post("/agents", requireAuth, (req: AuthedRequest, res) => {
  const name = String(req.body?.name || "").trim();
  const description = String(req.body?.description || "").trim();
  const instructions = String(req.body?.instructions || "").trim();
  const category = String(req.body?.category || "Custom");
  const modelId = String(req.body?.model_id || "gemini-4-hydrogen");
  const tools = Array.isArray(req.body?.tools) ? req.body.tools : ["web_search", "save_note"];
  const requiresApproval = req.body?.requires_approval_for_external !== false ? 1 : 0;

  if (!name || !instructions) {
    return res.status(400).json({ error: "Agent name and instructions are required." });
  }

  const id = newId("agt");
  db.prepare(
    `INSERT INTO agents (id, user_id, name, category, description, instructions, model_id, tools_json, memory_enabled, requires_approval_for_external, is_builtin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?)`
  ).run(id, req.user!.id, name, category, description, instructions, modelId, JSON.stringify(tools), requiresApproval, nowIso());

  const agent = db.prepare("SELECT * FROM agents WHERE id = ?").get(id);
  return res.status(201).json({ agent });
});

ecosystemRouter.delete("/agents/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM agents WHERE id = ? AND user_id = ? AND is_builtin = 0").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

const agentToolDeclarations: FunctionDeclaration[] = [
  {
    name: "create_task",
    description: "Create a productivity task or reminder inside the user's workspace.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        priority: { type: Type.STRING, description: "low, medium, or high" },
        due_date: { type: Type.STRING },
      },
      required: ["title"],
    },
  },
  {
    name: "save_note",
    description: "Save a structured research summary or note into the user's workspace.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "draft_email",
    description: "Sensitive external action: Prepare an email to send externally. Requires explicit user approval before dispatch.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipient: { type: Type.STRING },
        subject: { type: Type.STRING },
        body: { type: Type.STRING },
      },
      required: ["recipient", "subject", "body"],
    },
  },
  {
    name: "draft_social_post",
    description: "Sensitive external action: Prepare a social media post for publishing. Requires explicit user approval.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        platform: { type: Type.STRING },
        title: { type: Type.STRING },
        content: { type: Type.STRING },
      },
      required: ["platform", "title", "content"],
    },
  },
];

ecosystemRouter.post("/agents/run", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const agentId = String(req.body?.agentId || "");
  const goal = String(req.body?.goal || "").trim();
  if (!agentId || !goal) return res.status(400).json({ error: "agentId and goal are required." });

  const agent = db
    .prepare("SELECT * FROM agents WHERE id = ? AND (user_id = ? OR is_builtin = 1)")
    .get(agentId, userId) as Record<string, unknown> | undefined;
  if (!agent) return res.status(404).json({ error: "Agent not found." });

  const runId = newId("run");
  const ts = nowIso();
  const steps: Array<{ step: number; action: string; detail: string; timestamp: string }> = [
    { step: 1, action: "Initialize", detail: `Agent "${agent.name}" planning goal: ${goal}`, timestamp: ts },
  ];

  try {
    const allowedTools: string[] = JSON.parse(String(agent.tools_json || "[]"));
    const selectedDeclarations = agentToolDeclarations.filter((d) => allowedTools.includes(d.name || ""));

    const tools: Array<Record<string, unknown>> = [];
    if (selectedDeclarations.length > 0) tools.push({ functionDeclarations: selectedDeclarations });

    const response = await generateContentWithFallback({
      contents: `Execute this task step by step:\n${goal}`,
      config: {
        systemInstruction: `${agent.instructions}\nUse available workspace tools when appropriate. For external actions like sending emails or publishing posts, call draft_email or draft_social_post so the user can review and approve.`,
        tools: tools.length > 0 ? tools : undefined,
      },
    });

    const functionCalls = response.functionCalls || [];
    let pendingAction: Record<string, unknown> | null = null;
    const toolOutputs: Array<Record<string, unknown>> = [];

    for (const call of functionCalls) {
      const name = call.name || "";
      const args = (call.args || {}) as Record<string, unknown>;

      if ((name === "draft_email" || name === "draft_social_post") && agent.requires_approval_for_external) {
        pendingAction = { id: call.id, tool: name, args };
        steps.push({
          step: steps.length + 1,
          action: "Approval Required",
          detail: `Paused before sensitive external action "${name}". Waiting for user confirmation.`,
          timestamp: nowIso(),
        });
        continue;
      }

      if (name === "create_task") {
        db.prepare(
          "INSERT INTO tasks_notes (id, user_id, kind, title, content, status, priority, due_date, created_at) VALUES (?, ?, 'task', ?, '', 'todo', ?, ?, ?)"
        ).run(newId("tsk"), userId, String(args.title || "Agent Task"), String(args.priority || "medium"), args.due_date ? String(args.due_date) : null, nowIso());
        steps.push({ step: steps.length + 1, action: "Tool: create_task", detail: `Created task "${args.title}"`, timestamp: nowIso() });
        toolOutputs.push({ name, result: "Task saved to workspace." });
      } else if (name === "save_note") {
        db.prepare(
          "INSERT INTO tasks_notes (id, user_id, kind, title, content, status, priority, created_at) VALUES (?, ?, 'note', ?, ?, 'active', 'medium', ?)"
        ).run(newId("nte"), userId, String(args.title || "Agent Note"), String(args.content || ""), nowIso());
        steps.push({ step: steps.length + 1, action: "Tool: save_note", detail: `Saved note "${args.title}"`, timestamp: nowIso() });
        toolOutputs.push({ name, result: "Note saved to workspace." });
      }
    }

    let finalText = response.text || "";
    if (!finalText && toolOutputs.length > 0 && !pendingAction) {
      finalText = `Completed tools:\n${toolOutputs.map((t) => `- ${t.name}: ${t.result}`).join("\n")}`;
    }

    const status = pendingAction ? "awaiting_approval" : "completed";
    if (!pendingAction) {
      steps.push({ step: steps.length + 1, action: "Completed", detail: "Task execution finished.", timestamp: nowIso() });
    }

    db.prepare(
      `INSERT INTO agent_runs (id, user_id, agent_id, goal, status, steps_json, pending_action_json, result_text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(runId, userId, agentId, goal, status, JSON.stringify(steps), pendingAction ? JSON.stringify(pendingAction) : null, finalText, ts, nowIso());

    const run = db.prepare("SELECT * FROM agent_runs WHERE id = ?").get(runId);
    return res.json({ run });
  } catch (err) {
    const errMsg = formatGeminiError(err);
    steps.push({ step: steps.length + 1, action: "Failed", detail: errMsg, timestamp: nowIso() });
    db.prepare(
      `INSERT INTO agent_runs (id, user_id, agent_id, goal, status, steps_json, result_text, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'failed', ?, ?, ?, ?)`
    ).run(runId, userId, agentId, goal, JSON.stringify(steps), errMsg, ts, nowIso());
    return res.status(500).json({ error: errMsg });
  }
});

ecosystemRouter.post("/agents/runs/:id/approve", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const approved = Boolean(req.body?.approved);
  const run = db
    .prepare("SELECT * FROM agent_runs WHERE id = ? AND user_id = ?")
    .get(req.params.id, userId) as Record<string, unknown> | undefined;
  if (!run) return res.status(404).json({ error: "Agent run not found." });

  const steps = JSON.parse(String(run.steps_json || "[]"));
  const pending = run.pending_action_json ? JSON.parse(String(run.pending_action_json)) : null;

  if (!approved) {
    steps.push({ step: steps.length + 1, action: "Declined", detail: "User declined external action.", timestamp: nowIso() });
    db.prepare("UPDATE agent_runs SET status = 'completed', steps_json = ?, pending_action_json = NULL, result_text = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(steps),
      `${run.result_text || ""}\n\n[Action cancelled by user.]`.trim(),
      nowIso(),
      req.params.id
    );
  } else if (pending) {
    if (pending.tool === "draft_social_post") {
      db.prepare(
        "INSERT INTO social_items (id, user_id, platform, kind, title, content, status, created_at) VALUES (?, ?, ?, 'post', ?, ?, 'approved_draft', ?)"
      ).run(
        newId("soc"),
        userId,
        String(pending.args?.platform || "LinkedIn"),
        String(pending.args?.title || "Agent Post"),
        String(pending.args?.content || ""),
        nowIso()
      );
    } else if (pending.tool === "draft_email") {
      db.prepare(
        "INSERT INTO tasks_notes (id, user_id, kind, title, content, status, priority, created_at) VALUES (?, ?, 'note', ?, ?, 'approved_draft', 'high', ?)"
      ).run(
        newId("eml"),
        userId,
        `Approved Email Draft: ${pending.args?.subject || ""}`,
        `To: ${pending.args?.recipient || ""}\n\n${pending.args?.body || ""}`,
        nowIso()
      );
    }
    steps.push({ step: steps.length + 1, action: "Approved & Saved", detail: `User approved "${pending.tool}". Saved to workspace ready for dispatch.`, timestamp: nowIso() });
    db.prepare("UPDATE agent_runs SET status = 'completed', steps_json = ?, pending_action_json = NULL, result_text = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(steps),
      `${run.result_text || ""}\n\nApproved action "${pending.tool}" saved to workspace.`.trim(),
      nowIso(),
      req.params.id
    );
  }
  const updated = db.prepare("SELECT * FROM agent_runs WHERE id = ?").get(req.params.id);
  return res.json({ run: updated });
});

// 2. Coding Assistant & Isolated VM Sandbox
ecosystemRouter.get("/code/workspaces", requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare("SELECT * FROM code_workspaces WHERE user_id = ? ORDER BY updated_at DESC")
    .all(req.user!.id);
  return res.json({ workspaces: rows });
});

ecosystemRouter.post("/code/workspaces", requireAuth, (req: AuthedRequest, res) => {
  const id = newId("code");
  const ts = nowIso();
  const name = String(req.body?.name || "Untitled Workspace");
  const language = String(req.body?.language || "javascript");
  const files = Array.isArray(req.body?.files)
    ? req.body.files
    : [{ name: "main.js", content: "// Write JavaScript to run in the isolated sandbox\nconsole.log('ULTIMATE AI Sandbox ready:', 2 + 2);\n" }];
  const ent = getEntitlements(req.user!.plan);
  if (files.length > ent.maxCodeFiles) {
    return res.status(403).json({
      error: `Your ${ent.name} plan allows up to ${ent.maxCodeFiles} files per Code Studio workspace.`,
      code: "PLAN_LIMIT",
      feature: "Multi-File Code Projects",
      requiredPlan: ent.id === "free" ? "pro" : "business",
      limit: ent.maxCodeFiles,
      used: files.length,
    });
  }
  db.prepare(
    "INSERT INTO code_workspaces (id, user_id, project_id, name, language, files_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(id, req.user!.id, req.body?.project_id || null, name, language, JSON.stringify(files), ts, ts);
  const ws = db.prepare("SELECT * FROM code_workspaces WHERE id = ?").get(id);
  return res.status(201).json({ workspace: ws });
});

ecosystemRouter.patch("/code/workspaces/:id", requireAuth, (req: AuthedRequest, res) => {
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  const ent = getEntitlements(req.user!.plan);
  if (files.length > ent.maxCodeFiles) {
    return res.status(403).json({
      error: `Your ${ent.name} plan allows up to ${ent.maxCodeFiles} files per Code Studio workspace.`,
      code: "PLAN_LIMIT",
      feature: "Multi-File Code Projects",
      requiredPlan: ent.id === "free" ? "pro" : "business",
      limit: ent.maxCodeFiles,
      used: files.length,
    });
  }
  db.prepare("UPDATE code_workspaces SET files_json = ?, language = ?, name = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
    JSON.stringify(files),
    String(req.body?.language || "javascript"),
    String(req.body?.name || "Workspace"),
    nowIso(),
    req.params.id,
    req.user!.id
  );
  return res.json({ ok: true });
});

ecosystemRouter.post("/code/sandbox", requireAuth, (req: AuthedRequest, res) => {
  const code = String(req.body?.code || "");
  const language = String(req.body?.language || "javascript").toLowerCase();
  if (language !== "javascript" && language !== "js") {
    return res.json({
      supported: false,
      output: "",
      error: `Server sandbox executes JavaScript safely in an isolated Node VM (1000ms timeout, no filesystem or process access). For ${language}, use AI Review/Debug or HTML Live Preview.`,
    });
  }

  const logs: string[] = [];
  const sandbox = {
    console: {
      log: (...args: unknown[]) => logs.push(args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ")),
      error: (...args: unknown[]) => logs.push("[ERR] " + args.map(String).join(" ")),
      warn: (...args: unknown[]) => logs.push("[WARN] " + args.map(String).join(" ")),
    },
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
  };

  try {
    const context = vm.createContext(sandbox);
    const result = vm.runInContext(code, context, { timeout: 1000 });
    return res.json({
      supported: true,
      output: logs.join("\n") + (result !== undefined ? `\n=> ${typeof result === "object" ? JSON.stringify(result) : String(result)}` : ""),
      error: null,
    });
  } catch (err) {
    return res.json({
      supported: true,
      output: logs.join("\n"),
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

ecosystemRouter.post("/code/assist", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const code = String(req.body?.code || "");
    const language = String(req.body?.language || "typescript");
    const action = String(req.body?.action || "explain").toLowerCase(); // generate | explain | debug | optimize | refactor | review | tests | docs
    const prompt = String(req.body?.prompt || "");

    const proCodeActions = new Set(["optimize", "refactor", "review", "tests", "docs"]);
    if (proCodeActions.has(action)) {
      const actionLabels: Record<string, string> = {
        optimize: "Optimize",
        refactor: "Refactor",
        review: "Security Review",
        tests: "Unit Tests",
        docs: "Docs Generation",
      };
      const gate = checkFeatureAccess(req.user!.plan, "codeProActions", actionLabels[action] || action);
      if (gate) return res.status(403).json(gate);
    }

    const response = await generateContentWithFallback({
      contents: `Language: ${language}\nAction: ${action}\nInstructions: ${prompt}\n\nCode:\n\`\`\`${language}\n${code.slice(0, 30000)}\n\`\`\``,
      config: {
        systemInstruction: "You are a Principal Software Engineer. Provide clean, production-grade code, root-cause debugging, unit tests, or architectural guidance.",
      },
    });
    return res.json({ result: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// Live static/syntax diagnostics (never executes user code)
ecosystemRouter.post("/code/check", requireAuth, async (req: AuthedRequest, res) => {
  const code = String(req.body?.code || "");
  const language = String(req.body?.language || "javascript").toLowerCase();
  if (!code.trim()) {
    return res.json({ diagnostics: [] });
  }

  if (language === "javascript" || language === "js") {
    try {
      new vm.Script(code, { filename: "editor.js" });
      return res.json({ diagnostics: [] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const stack = err instanceof Error ? err.stack || "" : "";
      const lineMatch = stack.match(/editor\.js:(\d+)/);
      const line = lineMatch ? Number(lineMatch[1]) : 1;
      return res.json({
        diagnostics: [{ line, severity: "error", message: msg }],
      });
    }
  }

  if (language === "json") {
    try {
      JSON.parse(code);
      return res.json({ diagnostics: [] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.json({
        diagnostics: [{ line: 1, severity: "error", message: msg }],
      });
    }
  }

  try {
    const response = await generateContentWithFallback({
      preferredModel: "gemini-3.1-flash-lite",
      contents: `Inspect this ${language} snippet ONLY for clear syntax errors or definite bugs. Return a JSON array of objects with { line: integer, severity: "error" | "warning", message: string }. Return [] if no issues are found.\n\n\`\`\`${language}\n${code.slice(0, 12000)}\n\`\`\``,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              line: { type: Type.INTEGER },
              severity: { type: Type.STRING },
              message: { type: Type.STRING },
            },
            required: ["line", "severity", "message"],
          },
        },
      },
    });
    const parsed = JSON.parse((response.text || "[]").trim());
    const diagnostics = Array.isArray(parsed)
      ? parsed.slice(0, 12).map((d) => ({
          line: Math.max(1, Number(d?.line || 1)),
          severity: d?.severity === "warning" ? "warning" : "error",
          message: String(d?.message || "Syntax issue detected"),
        }))
      : [];
    return res.json({ diagnostics });
  } catch {
    return res.json({ diagnostics: [] });
  }
});

// 3. Data Analysis & Spreadsheet Intelligence
ecosystemRouter.post("/data/parse", requireAuth, (req: AuthedRequest, res) => {
  try {
    const fileId = req.body?.fileId ? String(req.body.fileId) : null;
    const rawCsv = req.body?.csvText ? String(req.body.csvText) : null;

    let rows: Record<string, unknown>[] = [];
    if (fileId) {
      const uploadGate = checkFeatureAccess(req.user!.plan, "dataFileUpload");
      if (uploadGate) return res.status(403).json(uploadGate);
      const f = db
        .prepare("SELECT stored_name, original_name FROM files WHERE id = ? AND user_id = ?")
        .get(fileId, req.user!.id) as { stored_name: string; original_name: string } | undefined;
      if (!f) return res.status(404).json({ error: "File not found." });
      const safePath = resolveSafePath(USER_FILES_DIR, f.stored_name);
      const wb = XLSX.readFile(safePath);
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(firstSheet);
    } else if (rawCsv) {
      const wb = XLSX.read(rawCsv, { type: "string" });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(firstSheet);
    } else {
      return res.status(400).json({ error: "Provide fileId or csvText." });
    }

    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    const stats = columns.map((col) => {
      const vals = rows.map((r) => r[col]).filter((v) => v !== null && v !== undefined && v !== "");
      const nums = vals.map(Number).filter((n) => !Number.isNaN(n));
      const isNumeric = nums.length > 0 && nums.length >= vals.length * 0.7;
      if (!isNumeric) {
        return { column: col, type: "categorical", nonNull: vals.length, missing: rows.length - vals.length, unique: new Set(vals.map(String)).size };
      }
      const sum = nums.reduce((a, b) => a + b, 0);
      const mean = sum / nums.length;
      const sorted = [...nums].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / nums.length;
      return {
        column: col,
        type: "numeric",
        nonNull: vals.length,
        missing: rows.length - vals.length,
        min: sorted[0],
        max: sorted[sorted.length - 1],
        mean: Number(mean.toFixed(2)),
        median: Number(median.toFixed(2)),
        stdDev: Number(Math.sqrt(variance).toFixed(2)),
      };
    });

    return res.json({ rowCount: rows.length, columns, preview: rows.slice(0, 50), stats });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : "Failed to parse dataset." });
  }
});

ecosystemRouter.post("/data/analyze", requireAuth, async (req: AuthedRequest, res) => {
  const quotaErr = checkQuota(req.user!.id, req.user!.plan, "dataAnalyses");
  if (quotaErr) {
    return res.status(429).json(quotaErr);
  }
  const startedAt = Date.now();
  try {
    const question = String(req.body?.question || "Summarize trends, anomalies, and key insights.");
    const stats = req.body?.stats || [];
    const preview = req.body?.preview || [];

    const response = await generateContentWithFallback({
      contents: `Dataset Column Statistics:\n${JSON.stringify(stats, null, 2)}\n\nSample Rows:\n${JSON.stringify(preview.slice(0, 20), null, 2)}\n\nUser Question: ${question}\n\nShow exact calculations, explain statistical methodology, suggest spreadsheet formulas if applicable, and output a structured analysis.`,
    });
    const text = response.text || "";
    logUsage(req.user!.id, "data_analyze", "gemini", "gemini-4-hydrogen", 0, Math.ceil(text.length / 4), Date.now() - startedAt, "ok");
    return res.json({ analysis: text });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// 4. Writing Studio
ecosystemRouter.post("/writing/generate", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const format = String(req.body?.format || "Article");
    const tone = String(req.body?.tone || "Professional");
    const topic = String(req.body?.topic || "").trim();
    const existingText = String(req.body?.existingText || "");
    const action = String(req.body?.action || "draft"); // draft | rewrite | proofread | expand | summarize

    if (!topic && !existingText) return res.status(400).json({ error: "Provide a topic or source text." });

    const response = await generateContentWithFallback({
      contents: `Format: ${format}\nTone: ${tone}\nTask: ${action}\nTopic / Prompt: ${topic}\n${existingText ? `\nExisting Draft:\n${existingText}` : ""}`,
      config: {
        systemInstruction: "You are an elite Editorial & Content Strategist. Produce crisp, publication-ready prose adhering strictly to the requested format and tone.",
      },
    });
    return res.json({ content: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// 5. Education & Learning Hub (Student + Teacher)
ecosystemRouter.get("/edu", requireAuth, (req: AuthedRequest, res) => {
  const items = db
    .prepare("SELECT * FROM edu_items WHERE user_id = ? ORDER BY created_at DESC LIMIT 60")
    .all(req.user!.id);
  return res.json({ items });
});

ecosystemRouter.post("/edu/generate", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const roleMode = req.body?.roleMode === "teacher" ? "teacher" : req.body?.roleMode === "parent" ? "parent" : "student";
    const kind = String(req.body?.kind || "lesson"); // lesson | quiz | flashcards | study_plan | homework | assignment | assessment | parent_conference | report_card | homework_help | study_routine | bedtime_story
    const subject = String(req.body?.subject || "General");
    const level = String(req.body?.level || "Intermediate");
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "Topic or prompt is required." });

    const response = await generateContentWithFallback({
      contents: `Role Mode: ${roleMode}\nMaterial Type: ${kind}\nSubject: ${subject}\nLevel: ${level}\nRequest: ${prompt}`,
      config: {
        systemInstruction:
          "You are an adaptive Master Educator and School Specialist supporting teachers, students, and parents. Tailor explanations to the exact audience: for teachers produce standards-aligned rubrics and structured plans; for students provide intuitive step-by-step guidance and active recall; for parents provide compassionate, practical, jargon-free explanations, conference scripts, and supportive home learning plans.",
      },
    });
    const content = response.text || "";
    const id = newId("edu");
    db.prepare(
      "INSERT INTO edu_items (id, user_id, role_mode, kind, title, subject, level, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(id, req.user!.id, roleMode, kind, prompt.slice(0, 100), subject, level, JSON.stringify({ content }), nowIso());

    const item = db.prepare("SELECT * FROM edu_items WHERE id = ?").get(id);
    return res.json({ item });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

ecosystemRouter.post("/edu/items", requireAuth, (req: AuthedRequest, res) => {
  const id = newId("edu");
  db.prepare(
    "INSERT INTO edu_items (id, user_id, role_mode, kind, title, subject, level, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    id,
    req.user!.id,
    req.body?.role_mode === "teacher" ? "teacher" : "student",
    String(req.body?.kind || "progress"),
    String(req.body?.title || "Entry"),
    String(req.body?.subject || ""),
    String(req.body?.level || "intermediate"),
    JSON.stringify(req.body?.data || {}),
    nowIso()
  );
  const item = db.prepare("SELECT * FROM edu_items WHERE id = ?").get(id);
  return res.status(201).json({ item });
});

ecosystemRouter.delete("/edu/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM edu_items WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

// 6. Social Media & Creative Studio
ecosystemRouter.get("/social", requireAuth, (req: AuthedRequest, res) => {
  const items = db
    .prepare("SELECT * FROM social_items WHERE user_id = ? ORDER BY created_at DESC LIMIT 60")
    .all(req.user!.id);
  return res.json({ items });
});

ecosystemRouter.post("/social/generate", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const platform = String(req.body?.platform || "LinkedIn");
    const kind = String(req.body?.kind || "post");
    const brandVoice = String(req.body?.brandVoice || "Clear, authoritative, engaging");
    const topic = String(req.body?.topic || "").trim();
    const scheduledFor = req.body?.scheduledFor ? String(req.body.scheduledFor) : null;
    if (!topic) return res.status(400).json({ error: "Topic is required." });

    const response = await generateContentWithFallback({
      contents: `Platform: ${platform}\nContent Type: ${kind}\nBrand Voice: ${brandVoice}\nBrief: ${topic}\n\nGenerate platform-optimized copy, hook variations, relevant hashtags, and visual/video direction.`,
    });
    const content = response.text || "";
    const id = newId("soc");
    db.prepare(
      "INSERT INTO social_items (id, user_id, platform, kind, title, content, scheduled_for, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)"
    ).run(id, req.user!.id, platform, kind, topic.slice(0, 100), content, scheduledFor, nowIso());

    const item = db.prepare("SELECT * FROM social_items WHERE id = ?").get(id);
    return res.json({ item });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

ecosystemRouter.delete("/social/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM social_items WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

// 7. Productivity & Personal Assistant
ecosystemRouter.get("/productivity", requireAuth, (req: AuthedRequest, res) => {
  const items = db
    .prepare("SELECT * FROM tasks_notes WHERE user_id = ? ORDER BY created_at DESC LIMIT 100")
    .all(req.user!.id);
  return res.json({ items });
});

ecosystemRouter.post("/productivity", requireAuth, (req: AuthedRequest, res) => {
  const id = newId("prd");
  const validRecurrence = new Set(["none", "daily", "weekly", "monthly"]);
  const recurrence = validRecurrence.has(String(req.body?.recurrence)) ? String(req.body.recurrence) : "none";
  db.prepare(
    "INSERT INTO tasks_notes (id, user_id, project_id, kind, title, content, status, priority, due_date, recurrence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    id,
    req.user!.id,
    req.body?.project_id || null,
    String(req.body?.kind || "task"),
    String(req.body?.title || "Untitled"),
    String(req.body?.content || ""),
    String(req.body?.status || "todo"),
    String(req.body?.priority || "medium"),
    req.body?.due_date || null,
    recurrence,
    nowIso()
  );
  const item = db.prepare("SELECT * FROM tasks_notes WHERE id = ?").get(id);
  return res.status(201).json({ item });
});

ecosystemRouter.patch("/productivity/:id", requireAuth, (req: AuthedRequest, res) => {
  const existing = db
    .prepare("SELECT * FROM tasks_notes WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as
    | { title: string; content: string; status: string; priority: string; due_date: string | null; recurrence?: string }
    | undefined;
  if (!existing) return res.status(404).json({ error: "Item not found." });

  const validRecurrence = new Set(["none", "daily", "weekly", "monthly"]);
  const nextRecurrence =
    req.body?.recurrence !== undefined && validRecurrence.has(String(req.body.recurrence))
      ? String(req.body.recurrence)
      : existing.recurrence || "none";

  db.prepare("UPDATE tasks_notes SET title = ?, content = ?, status = ?, priority = ?, due_date = ?, recurrence = ? WHERE id = ? AND user_id = ?").run(
    req.body?.title !== undefined ? String(req.body.title) : existing.title,
    req.body?.content !== undefined ? String(req.body.content) : existing.content,
    req.body?.status !== undefined ? String(req.body.status) : existing.status,
    req.body?.priority !== undefined ? String(req.body.priority) : existing.priority,
    req.body?.due_date !== undefined ? (req.body.due_date ? String(req.body.due_date) : null) : existing.due_date,
    nextRecurrence,
    String(req.params.id),
    req.user!.id
  );
  const item = db.prepare("SELECT * FROM tasks_notes WHERE id = ?").get(req.params.id);
  return res.json({ item });
});

ecosystemRouter.delete("/productivity/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM tasks_notes WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

ecosystemRouter.post("/productivity/parse-nl", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const text = String(req.body?.text || "").trim();
    const localDate = String(req.body?.localDate || new Date().toISOString().slice(0, 10));
    const timezone = String(req.body?.timezone || "UTC");
    if (!text) return res.status(400).json({ error: "Provide natural-language task text." });

    const response = await generateContentWithFallback({
      preferredModel: "gemini-3.1-flash-lite",
      contents: `Today's date is ${localDate} (${timezone}). Parse this user input into a structured task/note/reminder/goal.\nInput: "${text}"\nReturn strict JSON with title, kind ("task"|"note"|"goal"|"reminder"), priority ("low"|"medium"|"high"), due_date (YYYY-MM-DD or ""), recurrence ("none"|"daily"|"weekly"|"monthly"), and optional content.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            kind: { type: Type.STRING },
            priority: { type: Type.STRING },
            due_date: { type: Type.STRING },
            recurrence: { type: Type.STRING },
            content: { type: Type.STRING },
          },
          required: ["title", "kind", "priority", "recurrence"],
        },
      },
    });
    const parsed = JSON.parse((response.text || "{}").trim()) as Record<string, string>;
    return res.json({
      task: {
        title: String(parsed.title || text).slice(0, 160),
        kind: ["task", "note", "goal", "reminder"].includes(parsed.kind) ? parsed.kind : "task",
        priority: ["low", "medium", "high"].includes(parsed.priority) ? parsed.priority : "medium",
        due_date: parsed.due_date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.due_date) ? parsed.due_date : null,
        recurrence: ["none", "daily", "weekly", "monthly"].includes(parsed.recurrence) ? parsed.recurrence : "none",
        content: String(parsed.content || ""),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

ecosystemRouter.post("/productivity/organize", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const mode = String(req.body?.mode || "prioritize"); // prioritize | decompose
    const goal = String(req.body?.goal || "").trim();
    const tasks = db
      .prepare("SELECT id, title, priority, due_date, status, recurrence FROM tasks_notes WHERE user_id = ? AND status != 'done' LIMIT 30")
      .all(req.user!.id);

    if (mode === "decompose") {
      if (!goal) return res.status(400).json({ error: "Enter a goal to break into tasks." });
      const response = await generateContentWithFallback({
        contents: `Break this goal into 4-7 concrete, actionable tasks ordered logically.\nGoal: "${goal}"\nReturn strict JSON array of { title, priority ("low"|"medium"|"high"), content }.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                priority: { type: Type.STRING },
                content: { type: Type.STRING },
              },
              required: ["title", "priority"],
            },
          },
        },
      });
      const parsed = JSON.parse((response.text || "[]").trim()) as Array<{ title: string; priority: string; content?: string }>;
      const created: unknown[] = [];
      const ts = nowIso();
      for (const t of parsed.slice(0, 7)) {
        const id = newId("prd");
        db.prepare(
          "INSERT INTO tasks_notes (id, user_id, kind, title, content, status, priority, recurrence, created_at) VALUES (?, ?, 'task', ?, ?, 'todo', ?, 'none', ?)"
        ).run(
          id,
          req.user!.id,
          String(t.title || "Subtask").slice(0, 160),
          String(t.content || `Part of goal: ${goal}`),
          ["low", "medium", "high"].includes(t.priority) ? t.priority : "medium",
          ts
        );
        created.push(db.prepare("SELECT * FROM tasks_notes WHERE id = ?").get(id));
      }
      return res.json({ created, summary: `Created ${created.length} actionable tasks for "${goal}".` });
    }

    const response = await generateContentWithFallback({
      contents: `Analyze and prioritize this active task backlog. Suggest the top 3 immediate focus actions, identify quick wins vs. deep work blocks, and flag any schedule risks.\n\nTasks:\n${JSON.stringify(tasks, null, 2)}`,
    });
    return res.json({ summary: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

ecosystemRouter.post("/productivity/plan", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const mode = String(req.body?.mode || "daily_plan"); // daily_plan | weekly_plan | meeting_prep | email_draft
    const context = String(req.body?.context || "");
    const tasks = db.prepare("SELECT title, priority, due_date, status, recurrence FROM tasks_notes WHERE user_id = ? AND status != 'done' LIMIT 20").all(req.user!.id);

    const response = await generateContentWithFallback({
      contents: `Mode: ${mode}\nUser Active Tasks: ${JSON.stringify(tasks)}\nContext/Notes: ${context}`,
    });
    return res.json({ result: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// 8. Translation & Multilingual Intelligence (including Nigerian & global languages)
ecosystemRouter.post("/translate", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const text = String(req.body?.text || "").trim();
    const sourceLang = String(req.body?.sourceLang || "auto");
    const targetLang = String(req.body?.targetLang || "English");
    const localize = Boolean(req.body?.localize);
    if (!text) return res.status(400).json({ error: "Text to translate is required." });

    const ent = getEntitlements(req.user!.plan);
    if (localize) {
      const locGate = checkFeatureAccess(req.user!.plan, "translateLocalization");
      if (locGate) return res.status(403).json(locGate);
    }
    if (text.length > ent.maxTranslateChars) {
      return res.status(403).json({
        error: `Your ${ent.name} plan allows up to ${ent.maxTranslateChars.toLocaleString()} characters per translation. Upgrade for long-form translation.`,
        code: "PLAN_LIMIT",
        feature: "Long-Form Translation",
        requiredPlan: ent.id === "free" ? "pro" : "business",
        limit: ent.maxTranslateChars,
        used: text.length,
      });
    }

    const response = await generateContentWithFallback({
      contents: `Detect source language (${sourceLang}) and translate accurately into ${targetLang}.${
        localize ? " Adapt cultural idioms and tone naturally for local speakers." : ""
      }\n\nProvide:\n1. Detected Language\n2. Translation\n3. Key Nuance / Grammar Notes\n\nText:\n${text}`,
    });
    return res.json({ translation: response.text || "" });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// 9. Administrator Dashboard (Strictly guarded by requireAdmin)
ecosystemRouter.get("/admin/overview", requireAuth, requireAdmin, (_req: AuthedRequest, res) => {
  const totalUsers = (db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number }).c;
  const activeUsers = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE last_active_at >= ?").get(new Date(Date.now() - 86400_000).toISOString()) as { c: number }
  ).c;
  const totalConversations = (db.prepare("SELECT COUNT(*) as c FROM conversations").get() as { c: number }).c;
  const totalMessages = (db.prepare("SELECT COUNT(*) as c FROM messages").get() as { c: number }).c;
  const fileStats = db.prepare("SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM files").get();
  const modelUsage = db.prepare("SELECT provider, model_id, COUNT(*) as calls, COALESCE(SUM(tokens_out), 0) as tokens FROM usage_logs GROUP BY provider, model_id ORDER BY calls DESC").all();
  const users = db.prepare("SELECT id, email, name, role, created_at, last_active_at FROM users ORDER BY created_at DESC LIMIT 100").all();
  const providers = db.prepare("SELECT * FROM provider_configs WHERE provider_key = 'gemini'").all();
  const auditLogs = db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50").all();
  const announcements = db.prepare("SELECT * FROM announcements ORDER BY created_at DESC LIMIT 20").all();

  const providerStatus = (providers as Array<{ provider_key: string }>).map((p) => ({
    ...p,
    ...isProviderConfigured(p.provider_key),
  }));

  return res.json({
    metrics: { totalUsers, activeUsers, totalConversations, totalMessages, fileStats },
    modelUsage,
    users,
    providers: providerStatus,
    models: getModelCatalog(),
    auditLogs,
    announcements,
  });
});

ecosystemRouter.patch("/admin/users/:id", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const role = req.body?.role === "admin" ? "admin" : "user";
  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, req.params.id);
  logAudit(req.user!.id, "admin_update_user", req.params.id, `role=${role}`, req.ip || "");
  return res.json({ ok: true });
});

ecosystemRouter.patch("/admin/providers/:key", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  if (req.params.key !== "gemini") {
    return res.status(404).json({ error: "Provider not supported." });
  }
  const isEnabled = req.body?.is_enabled ? 1 : 0;
  const rateLimitRpm = Math.max(1, Math.min(10000, Number(req.body?.rate_limit_rpm || 60)));
  db.prepare("UPDATE provider_configs SET is_enabled = ?, rate_limit_rpm = ?, updated_at = ? WHERE provider_key = ?").run(
    isEnabled,
    rateLimitRpm,
    nowIso(),
    req.params.key
  );
  logAudit(req.user!.id, "admin_update_provider", req.params.key, `enabled=${isEnabled}`, req.ip || "");
  return res.json({ ok: true });
});

ecosystemRouter.post("/admin/announcements", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const title = String(req.body?.title || "").trim();
  const body = String(req.body?.body || "").trim();
  const severity = String(req.body?.severity || "info");
  if (!title || !body) return res.status(400).json({ error: "Title and body are required." });

  const id = newId("ann");
  db.prepare("INSERT INTO announcements (id, title, body, severity, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)").run(
    id,
    title,
    body,
    severity,
    nowIso()
  );
  return res.status(201).json({ id });
});

ecosystemRouter.delete("/admin/announcements/:id", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM announcements WHERE id = ?").run(req.params.id);
  return res.json({ ok: true });
});
