import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { db, newId, nowIso } from "../db.ts";
import type { AuthedRequest } from "../auth.ts";
import {
  clearSessionCookie,
  createSession,
  hashPassword,
  hashToken,
  logAudit,
  rateLimit,
  requireAuth,
  setSessionCookie,
  verifyPassword,
} from "../auth.ts";
import { Type } from "@google/genai";
import { cosineSimilarity, embedText, generateContentWithFallback, getModelCatalog } from "../providers.ts";

export const authRouter = Router();

function getFirebaseAdminAuth() {
  const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  if (!fs.existsSync(cfgPath)) {
    throw new Error("Google sign-in is not configured on this server.");
  }
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as { projectId?: string };
  if (!cfg.projectId || cfg.projectId === "remixed-project-id") {
    throw new Error("Firebase project ID is not configured.");
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  return getAuth(app);
}

// Registration: first account automatically receives admin role if no admin exists yet
authRouter.post("/auth/register", rateLimit(15, 60_000), (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim();
    const password = String(req.body?.password || "");

    if (!email || !email.includes("@") || email.length > 180) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (!name || name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: "Name must be between 2 and 80 characters." });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: "Password must be at least 8 characters." });
    }

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }

    const adminCount = db
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
      .get() as { cnt: number };
    const role = adminCount.cnt === 0 ? "admin" : "user";

    const id = newId("usr");
    const passwordHash = hashPassword(password);
    const ts = nowIso();

    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, plan, email_verified, preferred_model, theme, memory_enabled, memory_consent, language, created_at, last_active_at)
       VALUES (?, ?, ?, ?, ?, 'free', 1, 'auto', 'dark', 1, 1, 'en', ?, ?)`
    ).run(id, email, name, passwordHash, role, ts, ts);

    const { token } = createSession(id);
    setSessionCookie(res, token);
    logAudit(id, "register", "user", `role=${role}`, req.ip || "");

    const user = db
      .prepare(
        "SELECT id, email, name, role, plan, email_verified, preferred_model, theme, memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at FROM users WHERE id = ?"
      )
      .get(id);

    return res.status(201).json({ user, token });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : "Registration failed." });
  }
});

authRouter.post("/auth/login", rateLimit(20, 60_000), (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    const row = db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email) as (Record<string, unknown> & { id: string; password_hash: string }) | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const { token } = createSession(row.id);
    setSessionCookie(res, token);
    db.prepare("UPDATE users SET last_active_at = ? WHERE id = ?").run(nowIso(), row.id);
    logAudit(row.id, "login", "session", "", req.ip || "");

    const { password_hash: _, ...safeUser } = row;
    return res.json({ user: safeUser, token });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : "Login failed." });
  }
});

authRouter.post("/auth/google", rateLimit(20, 60_000), async (req, res) => {
  const idToken = String(req.body?.idToken || "").trim();
  if (!idToken) {
    return res.status(400).json({ error: "Google sign-in token is required." });
  }

  let adminAuth;
  try {
    adminAuth = getFirebaseAdminAuth();
  } catch (cfgErr) {
    return res.status(500).json({
      error: cfgErr instanceof Error ? cfgErr.message : "Google sign-in is not configured on this server.",
    });
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    return res.status(401).json({ error: "Invalid or expired Google sign-in token." });
  }

  try {
    const email = String(decoded.email || "").trim().toLowerCase();
    if (!email || decoded.email_verified === false) {
      return res.status(403).json({ error: "A verified Google email address is required." });
    }

    const picture =
      typeof decoded.picture === "string" && decoded.picture.startsWith("https://")
        ? decoded.picture
        : "/src/assets/images/default_user_avatar_1795639754409.jpg";
    const displayName = String(decoded.name || email.split("@")[0] || "Google User").trim().slice(0, 80);

    const existing = db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email) as (Record<string, unknown> & { id: string; avatar_url?: string }) | undefined;

    let userId: string;
    const ts = nowIso();

    if (existing) {
      userId = existing.id;
      const shouldUpdateAvatar =
        picture.startsWith("https://") &&
        (!existing.avatar_url || existing.avatar_url.startsWith("/src/assets/images/default_user_avatar"));
      db.prepare(
        "UPDATE users SET last_active_at = ?, email_verified = 1, avatar_url = ? WHERE id = ?"
      ).run(ts, shouldUpdateAvatar ? picture : existing.avatar_url || picture, userId);
    } else {
      const adminCount = db
        .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
        .get() as { cnt: number };
      const role = adminCount.cnt === 0 ? "admin" : "user";
      userId = newId("usr");
      const randomSecretHash = hashPassword(crypto.randomBytes(32).toString("hex"));

      db.prepare(
        `INSERT INTO users (id, email, name, password_hash, role, plan, email_verified, preferred_model, theme, memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at)
         VALUES (?, ?, ?, ?, ?, 'free', 1, 'auto', 'dark', 1, 1, 'en', ?, ?, ?)`
      ).run(userId, email, displayName.length >= 2 ? displayName : "Google User", randomSecretHash, role, picture, ts, ts);
    }

    const { token } = createSession(userId);
    setSessionCookie(res, token);
    logAudit(userId, "google_login", "session", `email=${email}`, req.ip || "");

    const safeUser = db
      .prepare(
        "SELECT id, email, name, role, plan, email_verified, preferred_model, theme, memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at FROM users WHERE id = ?"
      )
      .get(userId);

    return res.json({ user: safeUser, token });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : "Google authentication failed." });
  }
});

authRouter.post("/auth/logout", requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionTokenHash) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(req.sessionTokenHash);
  }
  clearSessionCookie(res);
  logAudit(req.user?.id || null, "logout", "session", "", req.ip || "");
  return res.json({ ok: true });
});

authRouter.get("/auth/status", (req, res) => {
  const adminCount = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
    .get() as { cnt: number };
  return res.json({ hasAdmin: adminCount.cnt > 0 });
});

authRouter.get("/auth/me", requireAuth, (req: AuthedRequest, res) => {
  const announcements = db
    .prepare("SELECT id, title, body, severity, created_at FROM announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 5")
    .all();
  return res.json({ user: req.user, announcements });
});

authRouter.patch("/auth/profile", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : req.user!.name;
  const preferred_model =
    req.body?.preferred_model !== undefined ? String(req.body.preferred_model) : req.user!.preferred_model;
  const theme = req.body?.theme === "light" || req.body?.theme === "dark" ? req.body.theme : req.user!.theme;
  const allowedAccents = new Set(["amber", "emerald", "sky", "violet", "crimson"]);
  const accent_color =
    req.body?.accent_color && allowedAccents.has(String(req.body.accent_color))
      ? String(req.body.accent_color)
      : req.user!.accent_color || "amber";
  const memory_enabled =
    req.body?.memory_enabled !== undefined ? (req.body.memory_enabled ? 1 : 0) : req.user!.memory_enabled;
  const memory_consent =
    req.body?.memory_consent !== undefined ? (req.body.memory_consent ? 1 : 0) : req.user!.memory_consent;
  const language = req.body?.language !== undefined ? String(req.body.language).slice(0, 20) : req.user!.language;

  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ error: "Name must be between 2 and 80 characters." });
  }

  db.prepare(
    `UPDATE users
     SET name = ?, preferred_model = ?, theme = ?, accent_color = ?, memory_enabled = ?, memory_consent = ?, language = ?
     WHERE id = ?`
  ).run(name, preferred_model, theme, accent_color, memory_enabled, memory_consent, language, userId);

  const updated = db
    .prepare(
      "SELECT id, email, name, role, plan, email_verified, preferred_model, theme, accent_color, memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at FROM users WHERE id = ?"
    )
    .get(userId);
  return res.json({ user: updated });
});

authRouter.get("/auth/sessions", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      "SELECT token_hash, expires_at, created_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC"
    )
    .all(userId) as Array<{ token_hash: string; expires_at: string; created_at: string }>;
  const sessions = rows.map((s) => ({
    id: s.token_hash.slice(0, 16),
    isCurrent: s.token_hash === req.sessionTokenHash,
    created_at: s.created_at,
    expires_at: s.expires_at,
  }));
  return res.json({ sessions });
});

authRouter.delete("/auth/sessions/:sessionPrefix", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const prefix = String(req.params.sessionPrefix || "");
  if (!/^[a-f0-9]{8,64}$/i.test(prefix)) {
    return res.status(400).json({ error: "Invalid session identifier." });
  }
  const rows = db
    .prepare("SELECT token_hash FROM sessions WHERE user_id = ?")
    .all(userId) as Array<{ token_hash: string }>;
  const match = rows.find((r) => r.token_hash.startsWith(prefix));
  if (!match) {
    return res.status(404).json({ error: "Session not found." });
  }
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash = ?").run(userId, match.token_hash);
  return res.json({ ok: true, revokedCurrent: match.token_hash === req.sessionTokenHash });
});

authRouter.post("/auth/password-reset/request", rateLimit(5, 60_000), (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  if (!user) {
    return res.json({
      message: "If an account exists for that email, a reset token has been generated.",
    });
  }
  const resetToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  db.prepare(
    "INSERT INTO password_resets (token_hash, user_id, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)"
  ).run(hashToken(resetToken), user.id, expiresAt, nowIso());

  return res.json({
    message: "Password reset token issued. (No SMTP relay configured; use this verification token within 30 minutes.)",
    verificationToken: resetToken,
  });
});

authRouter.post("/auth/password-reset/confirm", rateLimit(10, 60_000), (req, res) => {
  const token = String(req.body?.token || "").trim();
  const newPassword = String(req.body?.newPassword || "");
  if (newPassword.length < 8) {
    return res.status(400).json({ error: "New password must be at least 8 characters." });
  }
  const row = db
    .prepare("SELECT token_hash, user_id, expires_at, used FROM password_resets WHERE token_hash = ?")
    .get(hashToken(token)) as { token_hash: string; user_id: string; expires_at: string; used: number } | undefined;

  if (!row || row.used === 1 || new Date(row.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: "Invalid or expired reset token." });
  }

  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(newPassword), row.user_id);
  db.prepare("UPDATE password_resets SET used = 1 WHERE token_hash = ?").run(row.token_hash);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
  logAudit(row.user_id, "password_reset", "user", "", req.ip || "");
  return res.json({ ok: true });
});

authRouter.get("/auth/export", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const exportPayload = {
    exportedAt: nowIso(),
    user: req.user,
    projects: db.prepare("SELECT * FROM projects WHERE user_id = ?").all(userId),
    conversations: db.prepare("SELECT * FROM conversations WHERE user_id = ?").all(userId),
    messages: db.prepare("SELECT * FROM messages WHERE user_id = ?").all(userId),
    memories: db.prepare("SELECT id, category, content, importance, created_at FROM memories WHERE user_id = ?").all(userId),
    tasksAndNotes: db.prepare("SELECT * FROM tasks_notes WHERE user_id = ?").all(userId),
    researchReports: db.prepare("SELECT * FROM research_reports WHERE user_id = ?").all(userId),
  };
  res.setHeader("Content-Disposition", `attachment; filename="ultimate-ai-export-${userId}.json"`);
  return res.json(exportPayload);
});

authRouter.delete("/auth/account", requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  logAudit(userId, "delete_account", "user", "", req.ip || "");
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  clearSessionCookie(res);
  return res.json({ ok: true });
});

// Models & Providers
authRouter.get("/models", requireAuth, (_req, res) => {
  const models = getModelCatalog().filter((m) => m.connected);
  const providers = db.prepare("SELECT provider_key, display_name, endpoint, env_var_name, is_enabled, rate_limit_rpm FROM provider_configs").all();
  return res.json({ models, providers });
});

// Memory System (Private per account + RAG vector similarity)
authRouter.get("/memory", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const q = String(req.query.q || "").trim();
  const rows = db
    .prepare(
      "SELECT id, project_id, category, content, embedding_json, importance, created_at, updated_at FROM memories WHERE user_id = ? ORDER BY updated_at DESC"
    )
    .all(userId) as Array<{
    id: string;
    project_id: string | null;
    category: string;
    content: string;
    embedding_json: string | null;
    importance: number;
    created_at: string;
    updated_at: string;
  }>;

  if (!q) {
    return res.json({
      memories: rows.map(({ embedding_json: _, ...rest }) => rest),
    });
  }

  const queryVec = await embedText(q);
  const scored = rows.map((r) => {
    let score = r.content.toLowerCase().includes(q.toLowerCase()) ? 0.6 : 0;
    if (queryVec && r.embedding_json) {
      try {
        const vec = JSON.parse(r.embedding_json) as number[];
        score = Math.max(score, cosineSimilarity(queryVec, vec));
      } catch {
        // ignore
      }
    }
    const { embedding_json: _, ...clean } = r;
    return { ...clean, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return res.json({ memories: scored.filter((m) => m.score > 0.15) });
});

authRouter.post("/memory", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  if (!req.user!.memory_enabled || !req.user!.memory_consent) {
    return res.status(400).json({ error: "AI Memory is disabled in your privacy settings." });
  }
  const content = String(req.body?.content || "").trim();
  const category = String(req.body?.category || "preference").slice(0, 40);
  const projectId = req.body?.project_id ? String(req.body.project_id) : null;
  const importance = Math.min(5, Math.max(1, Number(req.body?.importance || 3)));
  if (!content) return res.status(400).json({ error: "Memory content is required." });

  const vec = await embedText(content);
  const id = newId("mem");
  const ts = nowIso();
  db.prepare(
    `INSERT INTO memories (id, user_id, project_id, category, content, embedding_json, importance, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, projectId, category, content, vec ? JSON.stringify(vec) : null, importance, ts, ts);

  return res.status(201).json({
    memory: { id, project_id: projectId, category, content, importance, created_at: ts, updated_at: ts },
  });
});

authRouter.patch("/memory/:id", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const existing = db
    .prepare("SELECT id FROM memories WHERE id = ? AND user_id = ?")
    .get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: "Memory not found." });

  const content = String(req.body?.content || "").trim();
  const category = String(req.body?.category || "preference");
  const importance = Math.min(5, Math.max(1, Number(req.body?.importance || 3)));
  if (!content) return res.status(400).json({ error: "Content cannot be empty." });

  const vec = await embedText(content);
  db.prepare(
    "UPDATE memories SET content = ?, category = ?, importance = ?, embedding_json = ?, updated_at = ? WHERE id = ? AND user_id = ?"
  ).run(content, category, importance, vec ? JSON.stringify(vec) : null, nowIso(), req.params.id, userId);

  return res.json({ ok: true });
});

authRouter.delete("/memory/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM memories WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

authRouter.delete("/memory", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM memories WHERE user_id = ?").run(req.user!.id);
  return res.json({ ok: true });
});

authRouter.post("/memory/extract", requireAuth, async (req: AuthedRequest, res) => {
  try {
    if (!req.user!.memory_enabled || !req.user!.memory_consent) {
      return res.json({ extracted: [] });
    }
    const userMessage = String(req.body?.userMessage || "").trim();
    const assistantReply = String(req.body?.assistantReply || "").trim();
    const projectId = req.body?.projectId ? String(req.body.projectId) : null;
    if (userMessage.length < 12) {
      return res.json({ extracted: [] });
    }

    const existingRows = db
      .prepare("SELECT content FROM memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40")
      .all(req.user!.id) as Array<{ content: string }>;
    const existingSet = new Set(existingRows.map((r) => r.content.toLowerCase().trim()));

    const response = await generateContentWithFallback({
      preferredModel: "gemini-3.1-flash-lite",
      contents: `Extract 0-2 durable, long-term personal facts or preferences strictly stated by the USER (name, profession, tech stack, communication preferences, ongoing goals). Do NOT extract temporary questions, sensitive secrets/passwords/API keys, or assistant guesses. Return [] if nothing durable is present.\n\nUser: ${userMessage.slice(0, 2000)}\nAssistant: ${assistantReply.slice(0, 1000)}\n\nExisting memories to skip duplicating:\n${existingRows.slice(0, 15).map((e) => `- ${e.content}`).join("\n")}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              content: { type: Type.STRING },
              importance: { type: Type.INTEGER },
            },
            required: ["category", "content"],
          },
        },
      },
    });

    const parsed = JSON.parse((response.text || "[]").trim()) as Array<{
      category?: string;
      content?: string;
      importance?: number;
    }>;

    const saved: Array<Record<string, unknown>> = [];
    for (const item of Array.isArray(parsed) ? parsed.slice(0, 2) : []) {
      const content = String(item?.content || "").trim().slice(0, 260);
      if (!content || content.length < 8) continue;
      if (existingSet.has(content.toLowerCase())) continue;
      if (/(sk-|aiza|bearer\s+[a-z0-9._-]{12,}|password\s*[:=])/i.test(content)) continue;

      const category = ["preference", "profile", "goal", "project", "fact"].includes(String(item.category))
        ? String(item.category)
        : "preference";
      const importance = Math.min(5, Math.max(2, Number(item.importance || 3)));
      const vec = await embedText(content);
      const id = newId("mem");
      const ts = nowIso();
      db.prepare(
        `INSERT INTO memories (id, user_id, project_id, category, content, embedding_json, importance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, req.user!.id, projectId, category, content, vec ? JSON.stringify(vec) : null, importance, ts, ts);
      existingSet.add(content.toLowerCase());
      saved.push({ id, category, content, importance, created_at: ts });
    }

    return res.json({ extracted: saved });
  } catch {
    return res.json({ extracted: [] });
  }
});

// Projects & Knowledge Workspaces
authRouter.get("/projects", requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare("SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC")
    .all(req.user!.id);
  return res.json({ projects: rows });
});

authRouter.post("/projects", requireAuth, (req: AuthedRequest, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Project name is required." });
  const id = newId("proj");
  const ts = nowIso();
  db.prepare(
    "INSERT INTO projects (id, user_id, name, description, instructions, agent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    id,
    req.user!.id,
    name,
    String(req.body?.description || ""),
    String(req.body?.instructions || ""),
    req.body?.agent_id ? String(req.body.agent_id) : null,
    ts,
    ts
  );
  const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  return res.status(201).json({ project });
});

authRouter.patch("/projects/:id", requireAuth, (req: AuthedRequest, res) => {
  const existing = db
    .prepare("SELECT * FROM projects WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as { name: string; description: string; instructions: string; agent_id: string | null } | undefined;
  if (!existing) return res.status(404).json({ error: "Project not found." });

  db.prepare(
    "UPDATE projects SET name = ?, description = ?, instructions = ?, agent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?"
  ).run(
    req.body?.name !== undefined ? String(req.body.name) : existing.name,
    req.body?.description !== undefined ? String(req.body.description) : existing.description,
    req.body?.instructions !== undefined ? String(req.body.instructions) : existing.instructions,
    req.body?.agent_id !== undefined ? (req.body.agent_id ? String(req.body.agent_id) : null) : existing.agent_id,
    nowIso(),
    String(req.params.id),
    req.user!.id
  );
  const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(req.params.id);
  return res.json({ project });
});

authRouter.delete("/projects/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM projects WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

authRouter.get("/projects/:id/export", requireAuth, (req: AuthedRequest, res) => {
  const project = db
    .prepare("SELECT * FROM projects WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id);
  if (!project) return res.status(404).json({ error: "Project not found." });
  const conversations = db
    .prepare("SELECT * FROM conversations WHERE project_id = ? AND user_id = ?")
    .all(req.params.id, req.user!.id);
  const files = db
    .prepare("SELECT id, original_name, mime_type, size_bytes, created_at FROM files WHERE project_id = ? AND user_id = ?")
    .all(req.params.id, req.user!.id);
  const memories = db
    .prepare("SELECT id, category, content, created_at FROM memories WHERE project_id = ? AND user_id = ?")
    .all(req.params.id, req.user!.id);
  return res.json({ project, conversations, files, memories, exportedAt: nowIso() });
});

// Global Search across user's private workspace
authRouter.get("/search", requireAuth, (req: AuthedRequest, res) => {
  const q = String(req.query.q || "").trim();
  const userId = req.user!.id;
  if (!q) return res.json({ results: [] });

  const like = `%${q}%`;
  const convs = db
    .prepare("SELECT id, title, updated_at, 'conversation' as type FROM conversations WHERE user_id = ? AND title LIKE ? LIMIT 10")
    .all(userId, like);
  const projects = db
    .prepare("SELECT id, name as title, updated_at, 'project' as type FROM projects WHERE user_id = ? AND (name LIKE ? OR description LIKE ?) LIMIT 8")
    .all(userId, like, like);
  const files = db
    .prepare("SELECT id, original_name as title, created_at as updated_at, 'file' as type FROM files WHERE user_id = ? AND (original_name LIKE ? OR extracted_text LIKE ?) LIMIT 8")
    .all(userId, like, like);
  const research = db
    .prepare("SELECT id, query as title, created_at as updated_at, 'research' as type FROM research_reports WHERE user_id = ? AND (query LIKE ? OR report_markdown LIKE ?) LIMIT 8")
    .all(userId, like, like);
  const notes = db
    .prepare("SELECT id, title, created_at as updated_at, kind as type FROM tasks_notes WHERE user_id = ? AND (title LIKE ? OR content LIKE ?) LIMIT 8")
    .all(userId, like, like);
  const agents = db
    .prepare("SELECT id, name as title, created_at as updated_at, 'agent' as type FROM agents WHERE (user_id = ? OR is_builtin = 1) AND (name LIKE ? OR description LIKE ?) LIMIT 8")
    .all(userId, like, like);
  const images = db
    .prepare("SELECT id, prompt as title, created_at as updated_at, 'image' as type FROM media_jobs WHERE user_id = ? AND kind = 'image' AND prompt LIKE ? LIMIT 8")
    .all(userId, like);
  const books = db
    .prepare("SELECT id, title, updated_at, 'book' as type FROM books WHERE user_id = ? AND (title LIKE ? OR synopsis LIKE ? OR genre LIKE ?) LIMIT 8")
    .all(userId, like, like, like);

  return res.json({
    results: [...convs, ...books, ...projects, ...files, ...research, ...notes, ...agents, ...images],
  });
});
