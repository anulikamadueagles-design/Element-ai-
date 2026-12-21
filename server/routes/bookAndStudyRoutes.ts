import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import { Type } from "@google/genai";
import { db, newId, nowIso } from "../db.ts";
import { logAudit, requireAdmin, requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import { generatePdfArtifact, sanitizeDisplayFilename } from "../artifacts.ts";
import { GENERATED_MEDIA_DIR, USER_FILES_DIR, resolveSafePath } from "../files.ts";
import { formatGeminiError, generateContentWithFallback, routeModel, streamModelResponse } from "../providers.ts";
import { checkFeatureAccess, checkQuota, getEntitlements } from "../entitlements.ts";

export const bookAndStudyRouter = Router();

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function markdownToSimpleHtml(title: string, markdown: string): string {
  const escapedLines = markdown.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return "<br/>";
    if (trimmed.startsWith("### ")) return `<h3>${escapeHtml(trimmed.slice(4))}</h3>`;
    if (trimmed.startsWith("## ")) return `<h2>${escapeHtml(trimmed.slice(3))}</h2>`;
    if (trimmed.startsWith("# ")) return `<h1>${escapeHtml(trimmed.slice(2))}</h1>`;
    if (/^[-*]\s+/.test(trimmed)) return `<li>${escapeHtml(trimmed.replace(/^[-*]\s+/, ""))}</li>`;
    if (trimmed === "---") return "<hr/>";
    return `<p>${escapeHtml(trimmed).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>")}</p>`;
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: Georgia, serif; max-width: 780px; margin: 40px auto; padding: 0 24px; color: #1c1214; line-height: 1.7; background: #fffbfb; }
  h1, h2, h3 { font-family: system-ui, -apple-system, sans-serif; color: #111; margin-top: 1.6em; }
  h1 { border-bottom: 2px solid #dc2626; padding-bottom: 8px; }
  code { background: #fdf2f2; padding: 2px 5px; border-radius: 4px; font-size: 0.9em; }
  hr { border: none; border-top: 1px solid #e5d5d5; margin: 28px 0; }
  li { margin: 4px 0 4px 18px; }
</style>
</head>
<body>
${escapedLines.join("\n")}
</body>
</html>`;
}

// =========================================================
// 1. BOOK & NOVEL STUDIO
// =========================================================

bookAndStudyRouter.get("/books", requireAuth, (req: AuthedRequest, res) => {
  const books = db
    .prepare("SELECT * FROM books WHERE user_id = ? ORDER BY updated_at DESC")
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const enriched = books.map((b) => {
    const chapters = db
      .prepare("SELECT * FROM book_chapters WHERE book_id = ? AND user_id = ? ORDER BY chapter_number ASC")
      .all(String(b.id), req.user!.id) as Array<{ word_count?: number }>;
    const totalWords = chapters.reduce((sum, c) => sum + Number(c.word_count || 0), 0);
    return { ...b, chapters, total_words: totalWords };
  });

  return res.json({ books: enriched });
});

bookAndStudyRouter.post("/books", requireAuth, (req: AuthedRequest, res) => {
  const bookLimit = checkQuota(req.user!.id, req.user!.plan, "books");
  if (bookLimit) {
    return res.status(403).json(bookLimit);
  }
  const title = String(req.body?.title || "").trim().slice(0, 160);
  if (!title) return res.status(400).json({ error: "Book title is required." });

  const id = newId("book");
  const ts = nowIso();
  const genre = String(req.body?.genre || "Science Fiction").slice(0, 80);
  const writingStyle = String(req.body?.writing_style || "Cinematic & Vivid").slice(0, 80);
  const synopsis = String(req.body?.synopsis || "").slice(0, 5000);
  const worldSetting = String(req.body?.world_setting || "").slice(0, 5000);
  const characters = String(req.body?.characters || "").slice(0, 5000);
  const targetChapterCount = Math.min(30, Math.max(1, Number(req.body?.target_chapter_count || 8)));

  db.prepare(
    `INSERT INTO books (id, user_id, title, genre, writing_style, synopsis, world_setting, characters, target_chapter_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.id, title, genre, writingStyle, synopsis, worldSetting, characters, targetChapterCount, ts, ts);

  const book = db.prepare("SELECT * FROM books WHERE id = ?").get(id) as Record<string, unknown>;
  return res.status(201).json({ book: { ...book, chapters: [], total_words: 0 } });
});

bookAndStudyRouter.patch("/books/:id", requireAuth, (req: AuthedRequest, res) => {
  const existing = db
    .prepare("SELECT * FROM books WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
  if (!existing) return res.status(404).json({ error: "Book not found." });

  const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 160) : String(existing.title);
  const genre = req.body?.genre !== undefined ? String(req.body.genre).slice(0, 80) : String(existing.genre);
  const writingStyle =
    req.body?.writing_style !== undefined ? String(req.body.writing_style).slice(0, 80) : String(existing.writing_style);
  const synopsis = req.body?.synopsis !== undefined ? String(req.body.synopsis).slice(0, 5000) : String(existing.synopsis || "");
  const worldSetting =
    req.body?.world_setting !== undefined ? String(req.body.world_setting).slice(0, 5000) : String(existing.world_setting || "");
  const characters =
    req.body?.characters !== undefined ? String(req.body.characters).slice(0, 5000) : String(existing.characters || "");
  const targetChapterCount =
    req.body?.target_chapter_count !== undefined
      ? Math.min(30, Math.max(1, Number(req.body.target_chapter_count || 8)))
      : Number(existing.target_chapter_count || 8);

  db.prepare(
    `UPDATE books SET title = ?, genre = ?, writing_style = ?, synopsis = ?, world_setting = ?, characters = ?, target_chapter_count = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(title, genre, writingStyle, synopsis, worldSetting, characters, targetChapterCount, nowIso(), req.params.id, req.user!.id);

  const updated = db.prepare("SELECT * FROM books WHERE id = ?").get(req.params.id) as Record<string, unknown>;
  const chapters = db
    .prepare("SELECT * FROM book_chapters WHERE book_id = ? AND user_id = ? ORDER BY chapter_number ASC")
    .all(req.params.id, req.user!.id) as Array<{ word_count?: number }>;
  const totalWords = chapters.reduce((sum, c) => sum + Number(c.word_count || 0), 0);

  return res.json({ book: { ...updated, chapters, total_words: totalWords } });
});

bookAndStudyRouter.delete("/books/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM books WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

bookAndStudyRouter.post("/books/:id/outline", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const book = db
      .prepare("SELECT * FROM books WHERE id = ? AND user_id = ?")
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!book) return res.status(404).json({ error: "Book not found." });

    const count = Math.min(24, Math.max(1, Number(req.body?.chapterCount || book.target_chapter_count || 8)));
    const replaceExisting = Boolean(req.body?.replaceExisting);

    const prompt = [
      `Create a compelling ${count}-chapter outline for the following novel:`,
      `Title: ${book.title}`,
      `Genre: ${book.genre}`,
      `Writing Style: ${book.writing_style}`,
      `Synopsis: ${book.synopsis || "Invent a tightly paced premise fitting the title and genre."}`,
      `World / Setting: ${book.world_setting || "Develop vivid, cohesive locations."}`,
      `Characters: ${book.characters || "Create memorable protagonists, allies, and antagonists."}`,
      `Return exactly ${count} chapters with escalating conflict, emotional turns, and a satisfying arc. Each chapter must have a concise evocative title and a 2-4 sentence beat outline.`,
    ].join("\n\n");

    const response = await generateContentWithFallback({
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              chapter_number: { type: Type.INTEGER },
              title: { type: Type.STRING },
              outline: { type: Type.STRING },
            },
            required: ["chapter_number", "title", "outline"],
          },
        },
      },
    });

    const parsed = JSON.parse((response.text || "[]").trim()) as Array<{
      chapter_number?: number;
      title?: string;
      outline?: string;
    }>;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error("Could not generate a valid chapter outline.");
    }

    if (replaceExisting) {
      db.prepare("DELETE FROM book_chapters WHERE book_id = ? AND user_id = ?").run(req.params.id, req.user!.id);
    }

    const existingCountRow = db
      .prepare("SELECT COALESCE(MAX(chapter_number), 0) as maxNum FROM book_chapters WHERE book_id = ? AND user_id = ?")
      .get(req.params.id, req.user!.id) as { maxNum: number };
    const baseNum = replaceExisting ? 0 : Number(existingCountRow.maxNum || 0);

    const ts = nowIso();
    const insert = db.prepare(
      `INSERT INTO book_chapters (id, book_id, user_id, chapter_number, title, outline, content, word_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?)`
    );

    parsed.slice(0, 24).forEach((ch, idx) => {
      insert.run(
        newId("chap"),
        req.params.id,
        req.user!.id,
        baseNum + idx + 1,
        String(ch.title || `Chapter ${baseNum + idx + 1}`).slice(0, 160),
        String(ch.outline || "").slice(0, 2000),
        ts,
        ts
      );
    });

    db.prepare("UPDATE books SET updated_at = ? WHERE id = ?").run(ts, req.params.id);
    const chapters = db
      .prepare("SELECT * FROM book_chapters WHERE book_id = ? AND user_id = ? ORDER BY chapter_number ASC")
      .all(req.params.id, req.user!.id);
    return res.json({ chapters });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

bookAndStudyRouter.post("/books/:id/chapters", requireAuth, (req: AuthedRequest, res) => {
  const book = db
    .prepare("SELECT id FROM books WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id);
  if (!book) return res.status(404).json({ error: "Book not found." });

  const maxRow = db
    .prepare("SELECT COALESCE(MAX(chapter_number), 0) as maxNum FROM book_chapters WHERE book_id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as { maxNum: number };
  const nextNum = Number(maxRow.maxNum || 0) + 1;
  const id = newId("chap");
  const ts = nowIso();
  const title = String(req.body?.title || `Chapter ${nextNum}`).slice(0, 160);
  const outline = String(req.body?.outline || "").slice(0, 2000);

  db.prepare(
    `INSERT INTO book_chapters (id, book_id, user_id, chapter_number, title, outline, content, word_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?)`
  ).run(id, req.params.id, req.user!.id, nextNum, title, outline, ts, ts);
  db.prepare("UPDATE books SET updated_at = ? WHERE id = ?").run(ts, req.params.id);

  const chapter = db.prepare("SELECT * FROM book_chapters WHERE id = ?").get(id);
  return res.status(201).json({ chapter });
});

bookAndStudyRouter.patch("/books/:id/chapters/:chapterId", requireAuth, (req: AuthedRequest, res) => {
  const chap = db
    .prepare("SELECT * FROM book_chapters WHERE id = ? AND book_id = ? AND user_id = ?")
    .get(req.params.chapterId, req.params.id, req.user!.id) as Record<string, unknown> | undefined;
  if (!chap) return res.status(404).json({ error: "Chapter not found." });

  const title = req.body?.title !== undefined ? String(req.body.title).slice(0, 160) : String(chap.title);
  const outline = req.body?.outline !== undefined ? String(req.body.outline).slice(0, 2000) : String(chap.outline || "");
  const content = req.body?.content !== undefined ? String(req.body.content) : String(chap.content || "");
  const wc = countWords(content);
  const ts = nowIso();

  db.prepare(
    "UPDATE book_chapters SET title = ?, outline = ?, content = ?, word_count = ?, updated_at = ? WHERE id = ? AND book_id = ? AND user_id = ?"
  ).run(title, outline, content, wc, ts, req.params.chapterId, req.params.id, req.user!.id);
  db.prepare("UPDATE books SET updated_at = ? WHERE id = ?").run(ts, req.params.id);

  const updated = db.prepare("SELECT * FROM book_chapters WHERE id = ?").get(req.params.chapterId);
  return res.json({ chapter: updated });
});

bookAndStudyRouter.delete("/books/:id/chapters/:chapterId", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM book_chapters WHERE id = ? AND book_id = ? AND user_id = ?").run(
    req.params.chapterId,
    req.params.id,
    req.user!.id
  );
  return res.json({ ok: true });
});

bookAndStudyRouter.post("/books/:id/chapters/:chapterId/stream", requireAuth, async (req: AuthedRequest, res) => {
  const book = db
    .prepare("SELECT * FROM books WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
  const chap = db
    .prepare("SELECT * FROM book_chapters WHERE id = ? AND book_id = ? AND user_id = ?")
    .get(req.params.chapterId, req.params.id, req.user!.id) as Record<string, unknown> | undefined;

  if (!book || !chap) {
    return res.status(404).json({ error: "Book or chapter not found." });
  }

  const prevChapters = db
    .prepare(
      "SELECT chapter_number, title, outline FROM book_chapters WHERE book_id = ? AND user_id = ? AND chapter_number < ? ORDER BY chapter_number ASC"
    )
    .all(req.params.id, req.user!.id, Number(chap.chapter_number)) as Array<{
    chapter_number: number;
    title: string;
    outline: string;
  }>;

  const requestedWords = Math.min(3500, Math.max(400, Number(req.body?.targetWords || 1200)));
  const ent = getEntitlements(req.user!.plan);
  if (requestedWords > ent.maxChapterWords) {
    return res.status(403).json({
      error: `Chapters up to ${requestedWords.toLocaleString()} words require ULTIMATE Pro (${ent.name} supports up to ${ent.maxChapterWords.toLocaleString()} words per chapter).`,
      code: "PLAN_LIMIT",
      feature: "Long-Form Chapters",
      requiredPlan: "pro",
      limit: ent.maxChapterWords,
      used: requestedWords,
    });
  }
  const targetWords = requestedWords;
  const extraDirection = String(req.body?.direction || "").trim();

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const { model } = routeModel("gemini-4-hydrogen", String(chap.title));
    const sysPrompt = `You are a bestselling novelist writing in the "${book.genre}" genre with a "${book.writing_style}" voice. Write rich, immersive narrative prose with sensory grounding, natural dialogue, strong pacing, and zero meta-commentary or preamble. Start straight into the chapter scenes.`;

    const contextLines = [
      `Book Title: ${book.title}`,
      `Synopsis: ${book.synopsis || "Follow the chapter beats smoothly."}`,
      `World / Setting: ${book.world_setting || "Stay consistent with the story world."}`,
      `Characters: ${book.characters || "Keep character voices distinct and consistent."}`,
      prevChapters.length > 0
        ? `Previous Chapters Recap:\n${prevChapters.map((p) => `- Ch ${p.chapter_number} "${p.title}": ${p.outline}`).join("\n")}`
        : "",
      `Current Chapter: Chapter ${chap.chapter_number} — ${chap.title}`,
      `Chapter Outline: ${chap.outline || "Advance the plot with tension and emotional resonance."}`,
      extraDirection ? `Author Direction: ${extraDirection}` : "",
      `Target Length: roughly ${targetWords} words.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    let fullContent = "";
    await streamModelResponse({
      model,
      messages: [{ role: "user", content: contextLines }],
      systemInstruction: sysPrompt,
      thinkingLevel: "medium",
      callbacks: {
        onChunk: (chunk) => {
          fullContent += chunk;
          sendEvent("delta", { text: chunk });
        },
        onDone: () => {
          const clean = fullContent.trim();
          const wc = countWords(clean);
          const ts = nowIso();
          db.prepare(
            "UPDATE book_chapters SET content = ?, word_count = ?, updated_at = ? WHERE id = ? AND book_id = ? AND user_id = ?"
          ).run(clean, wc, ts, req.params.chapterId, req.params.id, req.user!.id);
          db.prepare("UPDATE books SET updated_at = ? WHERE id = ?").run(ts, req.params.id);
          sendEvent("done", { content: clean, word_count: wc, updated_at: ts });
          res.end();
        },
      },
    });
  } catch (err) {
    sendEvent("error", { error: formatGeminiError(err) });
    res.end();
  }
});

bookAndStudyRouter.post("/books/:id/chapters/:chapterId/revise", requireAuth, async (req: AuthedRequest, res) => {
  const revGate = checkFeatureAccess(req.user!.plan, "bookRevision");
  if (revGate) {
    return res.status(403).json(revGate);
  }
  try {
    const book = db
      .prepare("SELECT * FROM books WHERE id = ? AND user_id = ?")
      .get(req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    const chap = db
      .prepare("SELECT * FROM book_chapters WHERE id = ? AND book_id = ? AND user_id = ?")
      .get(req.params.chapterId, req.params.id, req.user!.id) as Record<string, unknown> | undefined;
    if (!book || !chap) return res.status(404).json({ error: "Book or chapter not found." });

    const instruction = String(req.body?.instruction || "").trim();
    const currentText = String(req.body?.content ?? chap.content ?? "").trim();
    if (!instruction || !currentText) {
      return res.status(400).json({ error: "Both existing chapter prose and a revision instruction are required." });
    }

    const response = await generateContentWithFallback({
      contents: `Genre: ${book.genre}\nStyle: ${book.writing_style}\nRevision Instruction: ${instruction}\n\nOriginal Chapter:\n${currentText.slice(0, 30000)}\n\nReturn ONLY the revised chapter prose with no preamble or commentary.`,
      config: {
        systemInstruction: "You are a senior fiction editor. Preserve continuity while executing the revision instruction faithfully.",
      },
    });

    const revised = (response.text || "").trim();
    const wc = countWords(revised);
    const ts = nowIso();
    db.prepare(
      "UPDATE book_chapters SET content = ?, word_count = ?, updated_at = ? WHERE id = ? AND book_id = ? AND user_id = ?"
    ).run(revised, wc, ts, req.params.chapterId, req.params.id, req.user!.id);
    db.prepare("UPDATE books SET updated_at = ? WHERE id = ?").run(ts, req.params.id);

    const updated = db.prepare("SELECT * FROM book_chapters WHERE id = ?").get(req.params.chapterId);
    return res.json({ chapter: updated });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// =========================================================
// 2. INTERACTIVE STUDY QUIZ, GRADER & REVISION PLANNER
// =========================================================

bookAndStudyRouter.post("/study/quiz", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const subject = String(req.body?.subject || "General").trim();
    const topic = String(req.body?.topic || "").trim();
    const level = String(req.body?.level || "Intermediate");
    const count = Math.min(12, Math.max(3, Number(req.body?.count || 6)));
    if (!topic) return res.status(400).json({ error: "Topic is required to generate a quiz." });

    const response = await generateContentWithFallback({
      contents: `Create a ${count}-question interactive study quiz on "${topic}" (Subject: ${subject}, Level: ${level}). Mix multiple-choice questions (type: "mcq" with 4 distinct options and exact zero-based correctIndex) and 2 short-answer questions (type: "short" with sampleAnswer and rubricPoints). Return strict JSON.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  type: { type: Type.STRING },
                  prompt: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  sampleAnswer: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                },
                required: ["id", "type", "prompt", "explanation"],
              },
            },
          },
          required: ["title", "questions"],
        },
      },
    });

    const quiz = JSON.parse((response.text || "{}").trim()) as {
      title?: string;
      questions?: Array<Record<string, unknown>>;
    };
    if (!Array.isArray(quiz.questions) || quiz.questions.length === 0) {
      throw new Error("Could not generate quiz questions.");
    }

    const id = newId("edu");
    const ts = nowIso();
    const data = {
      interactive: true,
      title: quiz.title || topic,
      questions: quiz.questions.map((q, idx) => ({
        id: String(q.id || `q_${idx + 1}`),
        type: q.type === "short" ? "short" : "mcq",
        prompt: String(q.prompt || ""),
        options: Array.isArray(q.options) ? q.options.map(String) : undefined,
        correctIndex: typeof q.correctIndex === "number" ? q.correctIndex : 0,
        sampleAnswer: q.sampleAnswer ? String(q.sampleAnswer) : undefined,
        explanation: String(q.explanation || ""),
      })),
      attempts: [],
    };

    db.prepare(
      "INSERT INTO edu_items (id, user_id, role_mode, kind, title, subject, level, data_json, created_at) VALUES (?, ?, 'student', 'interactive_quiz', ?, ?, ?, ?, ?)"
    ).run(id, req.user!.id, data.title.slice(0, 120), subject, level, JSON.stringify(data), ts);

    const item = db.prepare("SELECT * FROM edu_items WHERE id = ?").get(id);
    return res.status(201).json({ item, quiz: data });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

bookAndStudyRouter.post("/study/grade", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const eduItemId = req.body?.eduItemId ? String(req.body.eduItemId) : null;
    const questions: Array<{
      id: string;
      type: "mcq" | "short";
      prompt: string;
      options?: string[];
      correctIndex?: number;
      sampleAnswer?: string;
      explanation?: string;
    }> = Array.isArray(req.body?.questions) ? req.body.questions : [];
    const answers: Record<string, string | number> = req.body?.answers || {};

    if (questions.length === 0) {
      return res.status(400).json({ error: "Quiz questions are required." });
    }

    const shortQuestions = questions.filter((q) => q.type === "short");
    const shortGrades: Record<string, { score: number; feedback: string }> = {};

    if (shortQuestions.length > 0) {
      const gradeRes = await generateContentWithFallback({
        contents: `Grade each student short-answer response fairly from 0 to 100 and give brief constructive feedback.\n\nItems:\n${JSON.stringify(
          shortQuestions.map((q) => ({
            id: q.id,
            prompt: q.prompt,
            expectedAnswer: q.sampleAnswer || q.explanation || "",
            studentAnswer: String(answers[q.id] || ""),
          }))
        )}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                score: { type: Type.NUMBER },
                feedback: { type: Type.STRING },
              },
              required: ["id", "score", "feedback"],
            },
          },
        },
      });
      const parsed = JSON.parse((gradeRes.text || "[]").trim()) as Array<{
        id: string;
        score: number;
        feedback: string;
      }>;
      for (const g of parsed) {
        shortGrades[g.id] = {
          score: Math.max(0, Math.min(100, Math.round(Number(g.score) || 0))),
          feedback: String(g.feedback || ""),
        };
      }
    }

    let totalPoints = 0;
    const results = questions.map((q) => {
      if (q.type === "mcq") {
        const picked = Number(answers[q.id]);
        const isCorrect = Number.isInteger(picked) && picked === q.correctIndex;
        const score = isCorrect ? 100 : 0;
        totalPoints += score;
        return {
          id: q.id,
          type: q.type,
          score,
          isCorrect,
          feedback: isCorrect ? `Correct. ${q.explanation || ""}`.trim() : q.explanation || "Review the concept and try again.",
        };
      } else {
        const g = shortGrades[q.id] || { score: 0, feedback: "No answer submitted." };
        totalPoints += g.score;
        return {
          id: q.id,
          type: q.type,
          score: g.score,
          isCorrect: g.score >= 70,
          feedback: g.feedback,
        };
      }
    });

    const overallScore = Math.round(totalPoints / questions.length);
    const attempt = {
      timestamp: nowIso(),
      overallScore,
      correctCount: results.filter((r) => r.isCorrect).length,
      totalQuestions: questions.length,
      results,
    };

    if (eduItemId) {
      const existing = db
        .prepare("SELECT data_json FROM edu_items WHERE id = ? AND user_id = ?")
        .get(eduItemId, req.user!.id) as { data_json: string } | undefined;
      if (existing) {
        try {
          const parsedData = JSON.parse(existing.data_json || "{}");
          parsedData.attempts = [attempt, ...(Array.isArray(parsedData.attempts) ? parsedData.attempts : [])].slice(0, 10);
          db.prepare("UPDATE edu_items SET data_json = ? WHERE id = ? AND user_id = ?").run(
            JSON.stringify(parsedData),
            eduItemId,
            req.user!.id
          );
        } catch {
          // ignore malformed prior json
        }
      }
    }

    return res.json({ attempt });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

bookAndStudyRouter.post("/study/revision", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const subject = String(req.body?.subject || "General").trim();
    const topics = String(req.body?.topics || "").trim();
    const examDate = String(req.body?.examDate || "").trim();
    const hoursPerDay = Math.min(12, Math.max(0.5, Number(req.body?.hoursPerDay || 2)));
    if (!topics) return res.status(400).json({ error: "Provide topics or syllabus notes." });

    const response = await generateContentWithFallback({
      contents: `Build a structured exam revision schedule for "${subject}".\nTopics to cover: ${topics}\nExam Date: ${examDate || "In 14 days"}\nDaily Study Time: ${hoursPerDay} hours/day\n\nInclude:\n1. Day-by-day spaced repetition blocks\n2. Active recall checkpoints & practice milestones\n3. Final 48-hour review strategy\n4. High-yield pitfall warnings.`,
    });

    const content = response.text || "";
    const id = newId("edu");
    db.prepare(
      "INSERT INTO edu_items (id, user_id, role_mode, kind, title, subject, level, data_json, created_at) VALUES (?, ?, 'student', 'revision_plan', ?, ?, 'all', ?, ?)"
    ).run(id, req.user!.id, `${subject} Revision Plan`.slice(0, 100), subject, JSON.stringify({ content, examDate, hoursPerDay }), nowIso());

    const item = db.prepare("SELECT * FROM edu_items WHERE id = ?").get(id);
    return res.status(201).json({ item });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});

// =========================================================
// 3. MULTI-FORMAT DOCUMENT EXPORT (with Save to Documents)
// =========================================================

bookAndStudyRouter.post("/export/document", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const title = String(req.body?.title || "ULTIMATE AI Document").trim().slice(0, 160);
    const content = String(req.body?.content || "").trim();
    const format = String(req.body?.format || "md").toLowerCase();
    const saveToMyFiles = Boolean(req.body?.saveToMyFiles);
    const projectId = req.body?.projectId ? String(req.body.projectId) : null;

    if (!content) {
      return res.status(400).json({ error: "Document content is required." });
    }

    if (format === "pdf") {
      if (String(req.body?.source || "") === "book") {
        const pdfGate = checkFeatureAccess(req.user!.plan, "bookPdfExport");
        if (pdfGate) return res.status(403).json(pdfGate);
      }
      const artifact = await generatePdfArtifact({
        title,
        filename: title,
        markdownContent: content,
      });

      let savedFile = null;
      if (saveToMyFiles) {
        const storedName = artifact.fileUrl.split("/").pop() || "";
        const srcPath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);
        if (fs.existsSync(srcPath)) {
          const destStored = `${crypto.randomUUID()}.pdf`;
          const destPath = resolveSafePath(USER_FILES_DIR, destStored);
          fs.copyFileSync(srcPath, destPath);
          const fid = newId("file");
          const ts = nowIso();
          db.prepare(
            "INSERT INTO files (id, user_id, project_id, original_name, stored_name, mime_type, size_bytes, extracted_text, created_at) VALUES (?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?)"
          ).run(fid, req.user!.id, projectId, artifact.filename, destStored, artifact.sizeBytes, content.slice(0, 40000), ts);
          savedFile = db
            .prepare("SELECT id, original_name, mime_type, size_bytes, created_at FROM files WHERE id = ?")
            .get(fid);
        }
      }

      return res.json({ format: "pdf", artifact, savedFile });
    }

    let outputText = content;
    let ext = ".md";
    let mimeType = "text/markdown; charset=utf-8";

    if (format === "txt") {
      outputText = content.replace(/^#{1,6}\s+/gm, "").replace(/\*\*(.*?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
      ext = ".txt";
      mimeType = "text/plain; charset=utf-8";
    } else if (format === "html") {
      outputText = markdownToSimpleHtml(title, content);
      ext = ".html";
      mimeType = "text/html; charset=utf-8";
    } else if (format === "json") {
      outputText = JSON.stringify({ title, exportedAt: nowIso(), content }, null, 2);
      ext = ".json";
      mimeType = "application/json; charset=utf-8";
    }

    const filename = sanitizeDisplayFilename(title, ext, "document");
    let savedFile = null;

    if (saveToMyFiles) {
      const destStored = `${crypto.randomUUID()}${ext}`;
      const destPath = resolveSafePath(USER_FILES_DIR, destStored);
      const buf = Buffer.from(outputText, "utf8");
      fs.writeFileSync(destPath, buf);
      const fid = newId("file");
      const ts = nowIso();
      db.prepare(
        "INSERT INTO files (id, user_id, project_id, original_name, stored_name, mime_type, size_bytes, extracted_text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(fid, req.user!.id, projectId, filename, destStored, mimeType.split(";")[0], buf.length, content.slice(0, 40000), ts);
      savedFile = db
        .prepare("SELECT id, original_name, mime_type, size_bytes, created_at FROM files WHERE id = ?")
        .get(fid);
    }

    return res.json({ format, filename, mimeType, content: outputText, savedFile });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : "Export failed." });
  }
});

// =========================================================
// 4. PLAN ACCESS CODES (User Redemption + Admin Management)
// =========================================================

bookAndStudyRouter.post("/pro/redeem", requireAuth, (req: AuthedRequest, res) => {
  const rawCode = String(req.body?.code || "").trim().toUpperCase();
  if (!rawCode) {
    return res.status(400).json({ error: "Enter an access code to redeem." });
  }

  const row = db
    .prepare("SELECT * FROM access_codes WHERE code = ? AND is_active = 1")
    .get(rawCode) as
    | {
        id: string;
        code: string;
        plan: string;
        max_uses: number;
        uses_count: number;
        expires_at: string | null;
      }
    | undefined;

  if (!row) {
    return res.status(404).json({ error: "Access code not found or inactive." });
  }
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: "This access code has expired." });
  }
  if (row.uses_count >= row.max_uses) {
    return res.status(400).json({ error: "This access code has reached its redemption limit." });
  }

  const nextPlan = ["pro", "business", "enterprise"].includes(row.plan) ? row.plan : "pro";
  db.prepare("UPDATE users SET plan = ? WHERE id = ?").run(nextPlan, req.user!.id);
  db.prepare("UPDATE access_codes SET uses_count = uses_count + 1 WHERE id = ?").run(row.id);
  logAudit(req.user!.id, "redeem_access_code", "user", `plan=${nextPlan}`, req.ip || "");

  const user = db
    .prepare(
      "SELECT id, email, name, role, plan, email_verified, preferred_model, theme, accent_color, memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at FROM users WHERE id = ?"
    )
    .get(req.user!.id);

  return res.json({ user, plan: nextPlan, message: `Plan upgraded to ${nextPlan.toUpperCase()}.` });
});

bookAndStudyRouter.get("/admin/pro/codes", requireAuth, requireAdmin, (_req: AuthedRequest, res) => {
  const codes = db.prepare("SELECT * FROM access_codes ORDER BY created_at DESC LIMIT 100").all();
  return res.json({ codes });
});

bookAndStudyRouter.post("/admin/pro/codes/generate", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const plan = ["pro", "business", "enterprise"].includes(String(req.body?.plan))
    ? String(req.body.plan)
    : "pro";
  const maxUses = Math.min(1000, Math.max(1, Number(req.body?.maxUses || 1)));
  const expiresDays = req.body?.expiresDays ? Math.min(365, Math.max(1, Number(req.body.expiresDays))) : null;
  const expiresAt = expiresDays ? new Date(Date.now() + expiresDays * 86400_000).toISOString() : null;
  const prefix = plan === "enterprise" ? "ENT" : plan === "business" ? "BIZ" : "PRO";
  const code = `${prefix}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const id = newId("code");
  const ts = nowIso();

  db.prepare(
    "INSERT INTO access_codes (id, code, plan, max_uses, uses_count, expires_at, created_by, is_active, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)"
  ).run(id, code, plan, maxUses, expiresAt, req.user!.id, ts);

  logAudit(req.user!.id, "admin_generate_access_code", id, `plan=${plan},maxUses=${maxUses}`, req.ip || "");
  const created = db.prepare("SELECT * FROM access_codes WHERE id = ?").get(id);
  return res.status(201).json({ code: created });
});

bookAndStudyRouter.delete("/admin/pro/codes/:id", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM access_codes WHERE id = ?").run(req.params.id);
  logAudit(req.user!.id, "admin_delete_access_code", req.params.id, "", req.ip || "");
  return res.json({ ok: true });
});
