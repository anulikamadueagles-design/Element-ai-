import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db, newId, nowIso } from "./db.ts";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin";
  plan: "free" | "pro" | "business" | "enterprise";
  email_verified: number;
  preferred_model: string;
  theme: "dark" | "light";
  accent_color?: "amber" | "emerald" | "sky" | "violet" | "crimson";
  memory_enabled: number;
  memory_consent: number;
  language: string;
  avatar_url: string;
  created_at: string;
  last_active_at: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

const SESSION_COOKIE = "ultimate_ai_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const EPHEMERAL_PEPPER = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHmac("sha256", EPHEMERAL_PEPPER).update(token).digest("hex");
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, userId, expiresAt, nowIso());
  return { token, expiresAt };
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    partitioned: true,
    maxAge: SESSION_TTL_MS,
    path: "/",
  } as Record<string, unknown>);
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    partitioned: true,
    path: "/",
  } as Record<string, unknown>);
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

export function extractTokenFromRequest(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE]) {
    return { token: cookies[SESSION_COOKIE], viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function verifyCsrfForCookie(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  if (req.headers["x-requested-with"] === "XMLHttpRequest") return true;
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "") as string;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host.split(",")[0].trim();
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const { token, viaCookie } = extractTokenFromRequest(req);
  if (!token) {
    return res.status(401).json({ error: "Authentication required." });
  }
  if (viaCookie && !verifyCsrfForCookie(req)) {
    return res.status(403).json({ error: "CSRF validation failed." });
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.plan, u.email_verified, u.preferred_model, u.theme,
              u.accent_color, u.memory_enabled, u.memory_consent, u.language, u.avatar_url, u.created_at, u.last_active_at,
              s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { expires_at: string }) | undefined;

  if (!row) {
    return res.status(401).json({ error: "Invalid or expired session." });
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return res.status(401).json({ error: "Session expired. Please sign in again." });
  }

  db.prepare("UPDATE users SET last_active_at = ? WHERE id = ?").run(nowIso(), row.id);
  const { expires_at: _, ...user } = row;
  req.user = user;
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required." });
  }
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Administrator privileges required." });
  }
  next();
}

export function logAudit(userId: string | null, action: string, resource: string, details = "", ip = "") {
  try {
    db.prepare(
      "INSERT INTO audit_logs (id, user_id, action, resource, details, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(newId("audit"), userId, action, resource, details.slice(0, 500), ip, nowIso());
  } catch {
    // Non-fatal
  }
}

// Simple sliding-window in-memory rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || "unknown"}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: "Rate limit exceeded. Please wait a moment and try again." });
    }
    bucket.count += 1;
    next();
  };
}
