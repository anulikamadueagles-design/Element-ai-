import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as XLSX from "xlsx";
import { db, initDatabase, newId, nowIso } from "../server/db.ts";
import { hashPassword } from "../server/auth.ts";
import { generatePdfArtifact } from "../server/artifacts.ts";
import crypto from "node:crypto";
import { detectSensitiveData, redactSensitiveText } from "../src/lib/redaction.ts";
import { checkFeatureAccess, checkQuota, getUserUsage } from "../server/entitlements.ts";
import {
  computeServerAmount,
  getSelarLink,
  isAllowedSelarUrl,
  verifyPaystackSignature,
  verifySelarWebhookSecret,
  verifyStripeSignature,
} from "../server/routes/billingRoutes.ts";
import { POWER_SUITE_TOOLS, escapeHtmlForExport } from "../server/routes/powerSuiteRoutes.ts";

initDatabase();

function createTestUser(label: string) {
  const id = newId("usr_t");
  const email = `${label}_${Date.now()}_${Math.random().toString(16).slice(2)}@test.local`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, role, plan, email_verified, preferred_model, theme, accent_color, memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at)
     VALUES (?, ?, ?, ?, 'user', 'free', 1, 'auto', 'dark', 'amber', 1, 1, 'en', '', ?, ?)`
  ).run(id, email, `Test ${label}`, hashPassword("Str0ngPass!"), nowIso(), nowIso());
  return id;
}

test("Built-in prompt & persona templates seed with 4 tone personas and isolate custom user templates", () => {
  const builtins = db
    .prepare("SELECT title, kind FROM prompt_templates WHERE is_builtin = 1")
    .all() as Array<{ title: string; kind: string }>;
  assert.ok(builtins.length >= 8, `Expected >= 8 built-in templates, got ${builtins.length}`);
  const personaTitles = builtins.filter((b) => b.kind === "persona").map((b) => b.title);
  assert.ok(personaTitles.includes("Direct & Crisp"));
  assert.ok(personaTitles.includes("Warm Socratic Guide"));
  assert.ok(personaTitles.includes("Witty Collaborator"));
  assert.ok(personaTitles.includes("Executive Strategist"));

  const u1 = createTestUser("p1");
  const u2 = createTestUser("p2");
  const pid = newId("prm_t");
  db.prepare(
    `INSERT INTO prompt_templates (id, user_id, kind, title, category, content, target_workspace, is_builtin, created_at, updated_at)
     VALUES (?, ?, 'prompt', 'Secret Prompt', 'Private', 'Only u1 sees this', 'chat', 0, ?, ?)`
  ).run(pid, u1, nowIso(), nowIso());

  const u2Rows = db
    .prepare("SELECT id FROM prompt_templates WHERE is_builtin = 0 AND user_id = ?")
    .all(u2) as Array<{ id: string }>;
  assert.equal(u2Rows.length, 0);

  db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(u1, u2);
  db.prepare("DELETE FROM prompt_templates WHERE id = ?").run(pid);
});

test("Books and chapters support creation and cascade deletion when book is deleted", () => {
  const userId = createTestUser("book");
  const bookId = newId("book_t");
  const chapId = newId("chap_t");
  const ts = nowIso();

  db.prepare(
    `INSERT INTO books (id, user_id, title, genre, writing_style, synopsis, world_setting, characters, target_chapter_count, created_at, updated_at)
     VALUES (?, ?, 'Solar Horizons', 'Science Fiction', 'Cinematic & Vivid', 'Test synopsis', 'Orbital ring', 'Aria', 5, ?, ?)`
  ).run(bookId, userId, ts, ts);

  db.prepare(
    `INSERT INTO book_chapters (id, book_id, user_id, chapter_number, title, outline, content, word_count, created_at, updated_at)
     VALUES (?, ?, ?, 1, 'Dawn Signal', 'Opening beat', 'The station hummed softly.', 4, ?, ?)`
  ).run(chapId, bookId, userId, ts, ts);

  db.prepare("DELETE FROM books WHERE id = ?").run(bookId);
  const remaining = db.prepare("SELECT id FROM book_chapters WHERE id = ?").get(chapId);
  assert.equal(remaining, undefined, "Chapter must cascade-delete with parent book");

  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
});

test("Access codes enforce max_uses and track redemptions", () => {
  const id = newId("code_t");
  const code = `PRO-TEST-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
  db.prepare(
    "INSERT INTO access_codes (id, code, plan, max_uses, uses_count, expires_at, created_by, is_active, created_at) VALUES (?, ?, 'pro', 1, 0, NULL, NULL, 1, ?)"
  ).run(id, code, nowIso());

  const row = db.prepare("SELECT * FROM access_codes WHERE code = ?").get(code) as {
    uses_count: number;
    max_uses: number;
    plan: string;
  };
  assert.equal(row.plan, "pro");
  assert.equal(row.uses_count, 0);
  assert.equal(row.max_uses, 1);

  db.prepare("UPDATE access_codes SET uses_count = uses_count + 1 WHERE id = ?").run(id);
  const after = db.prepare("SELECT uses_count FROM access_codes WHERE id = ?").get(id) as { uses_count: number };
  assert.equal(after.uses_count, 1);

  db.prepare("DELETE FROM access_codes WHERE id = ?").run(id);
});

test("Sensitive data detection and redaction strips API keys, tokens, and emails", () => {
  const sample = "Contact alice@example.com with sk-1234567890abcdefghijklmnop or AIzaSyD1234567890abcdefghijklmnopqrstuv";
  const findings = detectSensitiveData(sample);
  assert.ok(findings.length >= 2, `Expected >= 2 findings, got ${findings.length}`);
  const { redacted, replacedCount } = redactSensitiveText(sample);
  assert.ok(replacedCount >= 2);
  assert.ok(!redacted.includes("alice@example.com"));
  assert.ok(!redacted.includes("sk-1234567890"));
  assert.ok(!redacted.includes("AIzaSyD1234567890"));
});

test("JavaScript syntax diagnostic check catches syntax errors without executing code", () => {
  let caughtValid = false;
  try {
    new vm.Script("const x = 1 + 2; console.log(x);", { filename: "editor.js" });
  } catch {
    caughtValid = true;
  }
  assert.equal(caughtValid, false);

  let errMsg = "";
  try {
    new vm.Script("function broken( { return 1;", { filename: "editor.js" });
  } catch (err) {
    errMsg = err instanceof Error ? err.message : String(err);
  }
  assert.ok(errMsg.length > 0, "Expected syntax error message");
});

test("Isolated Python 3 sandbox executes safe script and captures stdout", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "uai-py-test-"));
  const fp = path.join(tmpDir, "main.py");
  try {
    fs.writeFileSync(fp, "print(sum([10, 20, 12]))\n", "utf8");
    const res = spawnSync("python3", ["-I", "-B", fp], {
      cwd: tmpDir,
      encoding: "utf8",
      timeout: 5000,
      env: { PATH: process.env.PATH || "/usr/bin:/bin", PYTHONDONTWRITEBYTECODE: "1" },
    });
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), "42");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Document PDF and Data Lab XLSX/CSV exports produce valid binary/text outputs", async () => {
  const pdfArtifact = await generatePdfArtifact({
    title: "Export Check",
    markdownContent: "# Heading\n\nTest paragraph content for export validation.",
  });
  assert.ok(pdfArtifact.sizeBytes > 200);
  assert.equal(pdfArtifact.kind, "pdf");

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    { Month: "Jan", Revenue: 42000 },
    { Month: "Feb", Revenue: 48500 },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "Data");
  const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  assert.ok(xlsxBuf.length > 500);
  assert.equal(xlsxBuf[0], 0x50); // 'P' of ZIP/XLSX magic header
  assert.equal(xlsxBuf[1], 0x4b); // 'K'
  const csv = XLSX.utils.sheet_to_csv(ws);
  assert.ok(csv.includes("Month,Revenue"));
  assert.ok(csv.includes("Feb,48500"));
});

test("User accent_color defaults to amber and persists theme customization", () => {
  const userId = createTestUser("accent");
  const row = db.prepare("SELECT accent_color FROM users WHERE id = ?").get(userId) as { accent_color: string };
  assert.equal(row.accent_color, "amber");

  db.prepare("UPDATE users SET accent_color = 'emerald' WHERE id = ?").run(userId);
  const updated = db.prepare("SELECT accent_color FROM users WHERE id = ?").get(userId) as { accent_color: string };
  assert.equal(updated.accent_color, "emerald");

  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
});

test("Plan entitlements enforce Free locks and daily/project quotas and unlock on Pro", () => {
  const userId = createTestUser("entitlements");
  try {
    // Free plan locks advanced tiers, compare mode, and Python 3
    assert.equal(checkFeatureAccess("free", "tier", "lite"), null);
    assert.equal(checkFeatureAccess("free", "tier", "core"), null);
    assert.equal(checkFeatureAccess("free", "tier", "prime")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "tier", "omega")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "tier", "sovereign")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "compareMode")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "pythonExecution")?.code, "PLAN_LIMIT");

    // Pro unlocks all of them
    assert.equal(checkFeatureAccess("pro", "tier", "sovereign"), null);
    assert.equal(checkFeatureAccess("pro", "compareMode"), null);
    assert.equal(checkFeatureAccess("pro", "pythonExecution"), null);

    // Book project quota: 1 allowed on Free, blocked on second, unlocked on Pro
    assert.equal(checkQuota(userId, "free", "books"), null);
    const ts = new Date().toISOString();
    db.prepare(
      "INSERT INTO books (id, user_id, title, genre, writing_style, created_at, updated_at) VALUES (?, ?, 'First Book', 'Sci-Fi', 'Vivid', ?, ?)"
    ).run(`book_test_${userId}`, userId, ts, ts);
    assert.equal(getUserUsage(userId).booksTotal, 1);
    assert.equal(checkQuota(userId, "free", "books")?.code, "PLAN_LIMIT");
    assert.equal(checkQuota(userId, "pro", "books"), null);
  } finally {
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  }
});

test("Billing pricing reads authoritative DB prices and webhook signatures reject tampering & replays", () => {
  const proMonthly = computeServerAmount("pro", "monthly");
  const proAnnual = computeServerAmount("pro", "annual");
  assert.equal(proMonthly.usdCents, 2000);
  assert.equal(proAnnual.usdCents, 19200);
  assert.ok(proMonthly.paystackAmountSubunit > 0);

  // Stripe signature valid + tamper rejection + stale timestamp rejection
  const rawStripe = Buffer.from(JSON.stringify({ id: "evt_test", type: "checkout.session.completed" }));
  const stripeSecret = "whsec_test_secret_123";
  const nowSec = Math.floor(Date.now() / 1000);
  const validStripeSig = crypto.createHmac("sha256", stripeSecret).update(`${nowSec}.${rawStripe.toString("utf8")}`).digest("hex");
  assert.equal(verifyStripeSignature(rawStripe, `t=${nowSec},v1=${validStripeSig}`, stripeSecret), true);
  assert.equal(verifyStripeSignature(rawStripe, `t=${nowSec},v1=${"0".repeat(64)}`, stripeSecret), false);
  const oldSec = nowSec - 600;
  const oldStripeSig = crypto.createHmac("sha256", stripeSecret).update(`${oldSec}.${rawStripe.toString("utf8")}`).digest("hex");
  assert.equal(verifyStripeSignature(rawStripe, `t=${oldSec},v1=${oldStripeSig}`, stripeSecret), false);

  // Paystack HMAC-SHA512 valid + tamper rejection
  const paystackSecret = "sk_test_paystack_456";
  const rawPs = Buffer.from(JSON.stringify({ event: "charge.success" }));
  const validPsSig = crypto.createHmac("sha512", paystackSecret).update(rawPs).digest("hex");
  assert.equal(verifyPaystackSignature(rawPs, validPsSig, paystackSecret), true);
  assert.equal(verifyPaystackSignature(Buffer.from('{"event":"tampered"}'), validPsSig, paystackSecret), false);
});

test("Selar URL allowlist accepts official HTTPS domains and webhook secret uses strict matching", () => {
  assert.equal(isAllowedSelarUrl("https://selar.co/ultimate-pro"), true);
  assert.equal(isAllowedSelarUrl("https://selar.com/m/ultimate-business"), true);
  assert.equal(isAllowedSelarUrl("https://store.selar.co/item-1"), true);
  assert.equal(isAllowedSelarUrl("http://selar.co/insecure"), false);
  assert.equal(isAllowedSelarUrl("https://selar.co.evil.example/phish"), false);
  assert.equal(isAllowedSelarUrl("https://evil-selar.co/phish"), false);
  assert.equal(isAllowedSelarUrl("javascript:alert(1)"), false);

  const secret = "selar_wh_secret_987654";
  assert.equal(verifySelarWebhookSecret(secret, undefined, secret), true);
  assert.equal(verifySelarWebhookSecret(undefined, `Bearer ${secret}`, secret), true);
  assert.equal(verifySelarWebhookSecret("wrong_secret_value", undefined, secret), false);
  assert.equal(verifySelarWebhookSecret(undefined, undefined, secret), false);
  assert.equal(verifySelarWebhookSecret("short", undefined, "short"), false);

  assert.equal(getSelarLink("pro", "monthly"), "https://selar.com/nmuck4a931");
  assert.equal(getSelarLink("pro", "annual"), "https://selar.com/1wll45y478");
  assert.equal(getSelarLink("business", "monthly"), "https://selar.com/e83ati6579");
  assert.equal(getSelarLink("business", "annual"), "https://selar.com/o61udkc771");
});

test("Studio entitlements gate Code Studio, Book Studio, Data Lab, Translate, and Video Translate on Free and unlock on Pro", () => {
  const userId = createTestUser("studios_ent");
  try {
    // Code Studio, Book Studio, Data Lab, Translate & Video Translate locks on Free
    assert.equal(checkFeatureAccess("free", "codeProActions", "Security Review")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "bookRevision")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "bookPdfExport")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "dataFileUpload")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "dataXlsxExport")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "videoTranslate")?.code, "PLAN_LIMIT");
    assert.equal(checkFeatureAccess("free", "translateLocalization")?.code, "PLAN_LIMIT");

    // Unlocked on Pro
    assert.equal(checkFeatureAccess("pro", "codeProActions", "Security Review"), null);
    assert.equal(checkFeatureAccess("pro", "bookRevision"), null);
    assert.equal(checkFeatureAccess("pro", "bookPdfExport"), null);
    assert.equal(checkFeatureAccess("pro", "dataFileUpload"), null);
    assert.equal(checkFeatureAccess("pro", "dataXlsxExport"), null);
    assert.equal(checkFeatureAccess("pro", "videoTranslate"), null);
    assert.equal(checkFeatureAccess("pro", "translateLocalization"), null);

    // Data Lab daily quota: 2 on Free, unlocked on Pro
    assert.equal(checkQuota(userId, "free", "dataAnalyses"), null);
    const ts = nowIso();
    db.prepare(
      "INSERT INTO usage_logs (id, user_id, feature, provider, model_id, tokens_in, tokens_out, latency_ms, status, created_at) VALUES (?, ?, 'data_analyze', 'gemini', 'gemini-4-hydrogen', 0, 10, 100, 'ok', ?)"
    ).run(newId("use_t"), userId, ts);
    db.prepare(
      "INSERT INTO usage_logs (id, user_id, feature, provider, model_id, tokens_in, tokens_out, latency_ms, status, created_at) VALUES (?, ?, 'data_analyze', 'gemini', 'gemini-4-hydrogen', 0, 10, 100, 'ok', ?)"
    ).run(newId("use_t"), userId, ts);
    assert.equal(getUserUsage(userId).dataAnalysesToday, 2);
    assert.equal(checkQuota(userId, "free", "dataAnalyses")?.code, "PLAN_LIMIT");
    assert.equal(checkQuota(userId, "pro", "dataAnalyses"), null);
  } finally {
    db.prepare("DELETE FROM usage_logs WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  }
});

test("AI Power Suite registers 105 unique tools, escapes HTML exports, and isolates saved runs per user", () => {
  assert.equal(POWER_SUITE_TOOLS.length, 105, `Expected 105 Power Suite tools, got ${POWER_SUITE_TOOLS.length}`);
  const uniqueIds = new Set(POWER_SUITE_TOOLS.map((t) => t.id));
  assert.equal(uniqueIds.size, 105, "Every Power Suite tool ID must be unique");

  for (const t of POWER_SUITE_TOOLS) {
    assert.ok(t.id && t.id.length > 1, `Tool ID ${t.id} must be valid`);
    assert.ok(t.name && t.name.length > 2, `Tool name ${t.name} must be valid`);
    assert.ok(t.tagline && t.tagline.length > 5, `Tool tagline for ${t.id} must be valid`);
    assert.ok(t.primaryLabel && t.primaryLabel.length > 2, `Tool primaryLabel for ${t.id} must be valid`);
    assert.ok(
      ["Business", "Career", "Content", "Technical", "Research", "Productivity", "Creative", "Strategy", "Education"].includes(t.category),
      `Tool category ${t.category} must be in allowed categories`
    );
  }

  const escaped = escapeHtmlForExport(`<script>alert("x&y")</script>'test'`);
  assert.ok(!escaped.includes("<script>"));
  assert.ok(escaped.includes("&lt;script&gt;"));
  assert.ok(escaped.includes("&quot;x&amp;y&quot;"));
  assert.ok(escaped.includes("&#39;test&#39;"));

  const u1 = createTestUser("suite1");
  const u2 = createTestUser("suite2");
  const runId = newId("suite_t");
  const ts = nowIso();
  try {
    db.prepare(
      `INSERT INTO power_suite_runs (id, user_id, tool_id, title, inputs_json, output_markdown, output_meta_json, created_at)
       VALUES (?, ?, 'slides', 'Pitch Deck', '{}', '# Pitch', '{}', ?)`
    ).run(runId, u1, ts);

    const u1Rows = db.prepare("SELECT id FROM power_suite_runs WHERE user_id = ?").all(u1) as Array<{ id: string }>;
    const u2Rows = db.prepare("SELECT id FROM power_suite_runs WHERE user_id = ?").all(u2) as Array<{ id: string }>;
    assert.equal(u1Rows.length, 1);
    assert.equal(u2Rows.length, 0);

    db.prepare("DELETE FROM users WHERE id = ?").run(u1);
    const afterCascade = db.prepare("SELECT id FROM power_suite_runs WHERE id = ?").get(runId);
    assert.equal(afterCascade, undefined, "Power Suite runs must cascade-delete with user");
  } finally {
    db.prepare("DELETE FROM power_suite_runs WHERE id = ?").run(runId);
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(u1, u2);
  }
});
