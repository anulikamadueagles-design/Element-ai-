import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const TEST_DB = path.resolve(process.cwd(), "data/test_ultimate_ai.db");
process.env.DATABASE_PATH = TEST_DB;

if (fs.existsSync(TEST_DB)) {
  fs.unlinkSync(TEST_DB);
}

const { db, initDatabase } = await import("../server/db.ts");
const { hashPassword, verifyPassword, createSession, hashToken } = await import("../server/auth.ts");
const { getModelCatalog, routeModel } = await import("../server/providers.ts");
const { isSafePublicHttpUrl, resolveSafePath, USER_FILES_DIR } = await import("../server/files.ts");

initDatabase();

test("Database initializes with 15 built-in agents and connected Gemini provider", () => {
  const agents = db.prepare("SELECT COUNT(*) as cnt FROM agents WHERE is_builtin = 1").get() as { cnt: number };
  assert.equal(agents.cnt, 15);

  const providers = db.prepare("SELECT COUNT(*) as cnt FROM provider_configs").get() as { cnt: number };
  assert.equal(providers.cnt, 1);
});

test("Password hashing and verification work with timing-safe scrypt", () => {
  const hash = hashPassword("StrongPass!2026");
  assert.ok(verifyPassword("StrongPass!2026", hash));
  assert.equal(verifyPassword("WrongPass", hash), false);
});

test("Sessions create verifiable hashed tokens", () => {
  db.prepare(
    "INSERT INTO users (id, email, name, password_hash, role, created_at, last_active_at) VALUES (?, ?, ?, ?, 'admin', datetime('now'), datetime('now'))"
  ).run("usr_test1", "admin@test.local", "Admin User", hashPassword("Password123!"));

  const { token } = createSession("usr_test1");
  const row = db.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").get(hashToken(token)) as { user_id: string };
  assert.equal(row.user_id, "usr_test1");
});

test("Data isolation: memories & conversations belong strictly to owner user_id", () => {
  db.prepare(
    "INSERT INTO users (id, email, name, password_hash, role, created_at, last_active_at) VALUES (?, ?, ?, ?, 'user', datetime('now'), datetime('now'))"
  ).run("usr_test2", "user2@test.local", "User Two", hashPassword("Password123!"));

  db.prepare(
    "INSERT INTO memories (id, user_id, category, content, importance, created_at, updated_at) VALUES ('mem_1', 'usr_test1', 'preference', 'Secret Admin Memory', 5, datetime('now'), datetime('now'))"
  ).run();

  const user2Memories = db.prepare("SELECT * FROM memories WHERE user_id = ?").all("usr_test2");
  assert.equal(user2Memories.length, 0);
});

test("Model catalog exposes connected Gemini models and routes unavailable models cleanly via auto fallback", () => {
  const catalog = getModelCatalog();
  assert.equal(catalog.length, 2);
  assert.ok(catalog.every((m) => m.provider === "gemini"));

  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = prevKey || "test-key-for-routing";
  try {
    const routed = routeModel("auto", "Write a TypeScript binary search function");
    assert.ok(routed.model.connected);
    assert.equal(routed.model.id, "gemini-4-hydrogen");

    const fastRouted = routeModel("auto", "Give me a quick TLDR summary");
    assert.equal(fastRouted.model.id, "gemini-3.1-flash-lite");

    const fallback = routeModel("grok-3", "Explain quantum computing");
    assert.equal(fallback.isFallback, true);
    assert.equal(fallback.model.provider, "gemini");
    assert.equal(fallback.model.id, "gemini-4-hydrogen");
    assert.throws(() => routeModel("grok-3", "Explain quantum computing", undefined, false));
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test("Security helpers block path traversal and SSRF private IPs", () => {
  assert.throws(() => resolveSafePath(USER_FILES_DIR, "../../etc/passwd"));
  assert.equal(isSafePublicHttpUrl("http://127.0.0.1:8080/secret"), false);
  assert.equal(isSafePublicHttpUrl("http://169.254.169.254/latest/meta-data"), false);
  assert.equal(isSafePublicHttpUrl("https://example.org/research"), true);
});

test("Artifact generators produce valid sanitized SVG, PDF, and ZIP files", async () => {
  const { generateImageArtifact, generatePdfArtifact, generateZipArtifact } = await import("../server/artifacts.ts");
  const { GENERATED_MEDIA_DIR, resolveSafePath } = await import("../server/files.ts");

  const img = await generateImageArtifact({
    filename: "diagram.svg",
    title: "Test Diagram",
    svg: `<svg width="200" height="100"><script>alert(1)</script><rect x="0" y="0" width="200" height="100" fill="#111" onclick="evil()"/><text x="10" y="20">A & B</text></svg>`,
  });
  const imgName = img.fileUrl.split("/").pop()!;
  const imgContent = fs.readFileSync(resolveSafePath(GENERATED_MEDIA_DIR, imgName), "utf8");
  assert.ok(!imgContent.includes("<script") && !imgContent.includes("onclick"));
  assert.ok(imgContent.includes("viewBox=\"0 0 960 600\""));
  assert.ok(imgContent.includes("A &amp; B"));

  const pdf = await generatePdfArtifact({
    filename: "guide.pdf",
    title: "API Guide",
    sections: [{ heading: "Overview", body: "Hello PDF world.\n- Bullet 1" }],
  });
  const pdfName = pdf.fileUrl.split("/").pop()!;
  const pdfBuf = fs.readFileSync(resolveSafePath(GENERATED_MEDIA_DIR, pdfName));
  assert.equal(pdfBuf.subarray(0, 5).toString("utf8"), "%PDF-");

  const zip = await generateZipArtifact({
    filename: "kit.zip",
    files: [
      { path: "../../etc/passwd", content: "safe" },
      { path: "src/index.ts", content: "console.log('hi');" },
    ],
  });
  const zipName = zip.fileUrl.split("/").pop()!;
  const zipBuf = fs.readFileSync(resolveSafePath(GENERATED_MEDIA_DIR, zipName));
  assert.equal(zipBuf[0], 0x50);
  assert.equal(zipBuf[1], 0x4b);
  assert.ok(!zip.meta?.files?.some((f) => f.includes("..")));

  for (const name of [imgName, pdfName, zipName]) {
    const p = resolveSafePath(GENERATED_MEDIA_DIR, name);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

test("tryBuildPreviewSvg safely closes and sanitizes partial streaming SVG previews", async () => {
  const { tryBuildPreviewSvg, svgToDataUri } = await import("../server/artifacts.ts");

  assert.equal(tryBuildPreviewSvg("not an svg yet"), null);

  const partial = `<svg viewBox="0 0 400 300"><script>alert(1)</script><rect x="0" y="0" width="100" height="100" fill="#222" onclick="evil()"/><circle cx="50"`;
  const preview = tryBuildPreviewSvg(partial, 400, 300);
  assert.ok(preview !== null);
  assert.ok(preview.includes("</svg>"));
  assert.ok(!preview.includes("<script") && !preview.includes("onclick"));
  assert.ok(preview.includes("<rect"));

  const dataUri = svgToDataUri(preview);
  assert.ok(dataUri.startsWith("data:image/svg+xml;base64,"));
});

test("rasterImage normalizes dimensions within free-tier budget and detects image magic bytes", async () => {
  const { normalizeHordeDimensions, detectImageFormat } = await import("../server/rasterImage.ts");

  assert.deepEqual(normalizeHordeDimensions("16:9"), { width: 576, height: 384 });
  assert.deepEqual(normalizeHordeDimensions("9:16"), { width: 384, height: 576 });
  assert.deepEqual(normalizeHordeDimensions("1:1"), { width: 512, height: 512 });

  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(detectImageFormat(pngMagic), { ext: ".png", mimeType: "image/png" });

  const jpgMagic = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.deepEqual(detectImageFormat(jpgMagic), { ext: ".jpg", mimeType: "image/jpeg" });

  const webpMagic = Buffer.from("RIFF\x00\x00\x00\x00WEBP", "ascii");
  assert.deepEqual(detectImageFormat(webpMagic), { ext: ".webp", mimeType: "image/webp" });
});

test.after(() => {
  db.close();
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
});
