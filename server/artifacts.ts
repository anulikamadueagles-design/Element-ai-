import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import PDFDocument from "pdfkit";
import JSZip from "jszip";
import { GENERATED_MEDIA_DIR, resolveSafePath } from "./files.ts";

export interface ChatArtifact {
  id: string;
  kind: "image" | "pdf" | "zip";
  filename: string;
  title: string;
  mimeType: string;
  fileUrl: string;
  downloadUrl: string;
  sizeBytes: number;
  meta?: {
    width?: number;
    height?: number;
    model?: string;
    pageCount?: number;
    fileCount?: number;
    files?: string[];
  };
}

export function sanitizeDisplayFilename(rawName: string | undefined, expectedExt: string, fallbackBase: string): string {
  const cleaned = String(rawName || "")
    .trim()
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);

  const base = cleaned
    ? cleaned
        .replace(new RegExp(`\\${expectedExt}$`, "i"), "")
        .replace(/\.(?:png|jpe?g|webp|gif|svg)$/i, "")
    : fallbackBase;

  return `${base || fallbackBase}${expectedExt}`;
}

export function sanitizeSvgMarkup(rawSvg: string, width = 960, height = 600): string {
  let svg = String(rawSvg || "").trim();
  const fenceMatch = svg.match(/```(?:svg|xml)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    svg = fenceMatch[1].trim();
  }
  const svgStart = svg.search(/<svg[\s>]/i);
  const svgEnd = svg.toLowerCase().lastIndexOf("</svg>");
  if (svgStart === -1 || svgEnd === -1) {
    throw new Error("Generated SVG markup is missing a valid <svg> root element.");
  }
  svg = svg.slice(svgStart, svgEnd + 6);

  // Strip potentially dangerous elements and attributes
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*(?:javascript:|data:text\/html|https?:\/\/|\/\/)[^"]*"|'\s*(?:javascript:|data:text\/html|https?:\/\/|\/\/)[^']*')/gi, "");

  // Normalize HTML-only entities and bare ampersands so strict image/svg+xml XML parsing never fails
  svg = svg
    .replace(/&nbsp;/gi, "&#160;")
    .replace(/&mdash;/gi, "&#8212;")
    .replace(/&ndash;/gi, "&#8211;")
    .replace(/&copy;/gi, "&#169;")
    .replace(/&reg;/gi, "&#174;")
    .replace(/&deg;/gi, "&#176;")
    .replace(/&times;/gi, "&#215;")
    .replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g, "&amp;");

  // Ensure xmlns, viewBox, width, and height on root <svg> tag
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    let nextAttrs = attrs;
    if (!/\bxmlns\s*=/i.test(nextAttrs)) {
      nextAttrs += ` xmlns="http://www.w3.org/2000/svg"`;
    }
    const vbMatch = nextAttrs.match(/\bviewBox\s*=\s*["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
    const vbW = vbMatch ? Math.round(Number(vbMatch[1])) || width : width;
    const vbH = vbMatch ? Math.round(Number(vbMatch[2])) || height : height;

    if (!vbMatch) {
      nextAttrs += ` viewBox="0 0 ${vbW} ${vbH}"`;
    }
    if (!/\bwidth\s*=/i.test(nextAttrs)) {
      nextAttrs += ` width="${vbW}"`;
    }
    if (!/\bheight\s*=/i.test(nextAttrs)) {
      nextAttrs += ` height="${vbH}"`;
    }
    return `<svg${nextAttrs}>`;
  });

  return svg;
}

export function extractSvgDimensions(svgMarkup: string, fallbackWidth = 960, fallbackHeight = 600): { width: number; height: number } {
  const vbMatch = svgMarkup.match(/<svg\b[^>]*\bviewBox\s*=\s*["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
  if (vbMatch) {
    const w = Math.round(Number(vbMatch[1]));
    const h = Math.round(Number(vbMatch[2]));
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return { width: fallbackWidth, height: fallbackHeight };
}

export function tryBuildPreviewSvg(rawPartialSvg: string, width = 960, height = 600): string | null {
  let svg = String(rawPartialSvg || "").trim();
  if (!svg) return null;

  // Strip optional opening/closing markdown code fences during streaming
  svg = svg.replace(/^```(?:svg|xml)?\s*/i, "").replace(/```$/i, "").trim();

  const svgStart = svg.search(/<svg[\s>]/i);
  if (svgStart === -1) return null;
  svg = svg.slice(svgStart);

  if (!/<\/svg>/i.test(svg)) {
    const lastCloseBracket = svg.lastIndexOf(">");
    if (lastCloseBracket === -1) return null;
    svg = `${svg.slice(0, lastCloseBracket + 1)}</svg>`;
  }

  try {
    return sanitizeSvgMarkup(svg, width, height);
  } catch {
    return null;
  }
}

export function svgToDataUri(svgMarkup: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svgMarkup, "utf8").toString("base64")}`;
}

export async function generateImageArtifact(args: {
  filename?: string;
  title?: string;
  width?: number;
  height?: number;
  svg: string;
}): Promise<ChatArtifact> {
  const width = Math.min(2048, Math.max(120, Number(args.width) || 960));
  const height = Math.min(2048, Math.max(120, Number(args.height) || 600));
  const title = String(args.title || "Generated Illustration").trim().slice(0, 140);
  const displayFilename = sanitizeDisplayFilename(args.filename || title, ".svg", "generated-image");
  const cleanSvg = sanitizeSvgMarkup(args.svg, width, height);
  const dims = extractSvgDimensions(cleanSvg, width, height);

  const storedName = `art_${crypto.randomUUID()}.svg`;
  const targetPath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);
  fs.writeFileSync(targetPath, cleanSvg, "utf8");
  const sizeBytes = Buffer.byteLength(cleanSvg, "utf8");

  return {
    id: `art_${crypto.randomUUID().slice(0, 12)}`,
    kind: "image",
    filename: displayFilename,
    title,
    mimeType: "image/svg+xml",
    fileUrl: `/uploads/generated/${storedName}`,
    downloadUrl: `/api/generated/${storedName}?name=${encodeURIComponent(displayFilename)}`,
    sizeBytes,
    meta: { width: dims.width, height: dims.height },
  };
}

export async function generatePdfArtifact(args: {
  filename?: string;
  title: string;
  subtitle?: string;
  sections?: Array<{ heading?: string; body: string }>;
  markdownContent?: string;
}): Promise<ChatArtifact> {
  const title = String(args.title || "Generated Document").trim().slice(0, 180);
  const subtitle = String(args.subtitle || "").trim().slice(0, 260);
  const displayFilename = sanitizeDisplayFilename(args.filename || title, ".pdf", "document");
  const storedName = `art_${crypto.randomUUID()}.pdf`;
  const targetPath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);

  const sections: Array<{ heading?: string; body: string }> =
    Array.isArray(args.sections) && args.sections.length > 0
      ? args.sections.map((s) => ({
          heading: s?.heading ? String(s.heading).trim() : undefined,
          body: String(s?.body || "").trim(),
        }))
      : [{ body: String(args.markdownContent || "").trim() || title }];

  let pageCount = 1;

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 56, bottom: 56, left: 56, right: 56 },
      bufferPages: true,
      info: {
        Title: title,
        Creator: "ULTIMATE AI",
      },
    });

    const stream = fs.createWriteStream(targetPath);
    stream.on("finish", () => resolve());
    stream.on("error", (err) => reject(err));
    doc.on("error", (err) => reject(err));

    doc.pipe(stream);

    // Header
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#111111").text(title, { align: "left" });
    if (subtitle) {
      doc.moveDown(0.35);
      doc.font("Helvetica").fontSize(11).fillColor("#555555").text(subtitle);
    }
    doc.moveDown(0.35);
    doc.font("Helvetica").fontSize(9).fillColor("#777777").text(`Generated ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}`);

    doc.moveDown(0.6);
    doc
      .strokeColor("#D4D4D8")
      .lineWidth(1)
      .moveTo(doc.page.margins.left, doc.y)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y)
      .stroke();
    doc.moveDown(1);

    for (const sec of sections) {
      if (sec.heading) {
        if (doc.y > doc.page.height - 120) doc.addPage();
        doc.font("Helvetica-Bold").fontSize(13).fillColor("#18181B").text(sec.heading);
        doc.moveDown(0.35);
      }

      const lines = sec.body.split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          doc.moveDown(0.4);
          continue;
        }
        if (line.startsWith("### ")) {
          doc.moveDown(0.2);
          doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#18181B").text(line.slice(4));
          doc.moveDown(0.2);
        } else if (line.startsWith("## ")) {
          doc.moveDown(0.3);
          doc.font("Helvetica-Bold").fontSize(12.5).fillColor("#18181B").text(line.slice(3));
          doc.moveDown(0.25);
        } else if (line.startsWith("# ")) {
          doc.moveDown(0.35);
          doc.font("Helvetica-Bold").fontSize(14).fillColor("#18181B").text(line.slice(2));
          doc.moveDown(0.3);
        } else if (/^[-*]\s+/.test(line.trim())) {
          const bulletText = line.trim().replace(/^[-*]\s+/, "").replace(/\*\*(.*?)\*\*/g, "$1");
          doc.font("Helvetica").fontSize(10.5).fillColor("#27272A").text(`•  ${bulletText}`, {
            indent: 12,
            lineGap: 3,
          });
        } else {
          const cleanText = line.replace(/\*\*(.*?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
          doc.font("Helvetica").fontSize(10.5).fillColor("#27272A").text(cleanText, {
            lineGap: 3,
          });
        }
      }
      doc.moveDown(0.8);
    }

    const range = doc.bufferedPageRange();
    pageCount = range.count;
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor("#888888")
        .text(
          `Page ${i + 1} of ${range.count}`,
          doc.page.margins.left,
          doc.page.height - 36,
          { align: "center", width: doc.page.width - doc.page.margins.left - doc.page.margins.right }
        );
    }

    doc.end();
  });

  const stats = fs.statSync(targetPath);

  return {
    id: `art_${crypto.randomUUID().slice(0, 12)}`,
    kind: "pdf",
    filename: displayFilename,
    title,
    mimeType: "application/pdf",
    fileUrl: `/uploads/generated/${storedName}`,
    downloadUrl: `/api/generated/${storedName}?name=${encodeURIComponent(displayFilename)}`,
    sizeBytes: stats.size,
    meta: { pageCount },
  };
}

export async function generateZipArtifact(args: {
  filename?: string;
  description?: string;
  files: Array<{ path: string; content: string }>;
}): Promise<ChatArtifact> {
  const inputFiles = Array.isArray(args.files) ? args.files.slice(0, 50) : [];
  if (inputFiles.length === 0) {
    throw new Error("ZIP archive requires at least one file entry.");
  }

  const zip = new JSZip();
  const includedPaths: string[] = [];
  let totalChars = 0;

  for (const entry of inputFiles) {
    const rawPath = String(entry?.path || "").replace(/\\/g, "/").replace(/\0/g, "").trim();
    const safeSegments = rawPath
      .split("/")
      .map((s) => s.trim())
      .filter((s) => s && s !== "." && s !== "..");

    if (safeSegments.length === 0) continue;
    const cleanPath = safeSegments.join("/");
    const content = String(entry?.content ?? "");
    totalChars += content.length;
    if (totalChars > 5_000_000) {
      throw new Error("ZIP archive exceeded maximum 5 MB text limit.");
    }
    zip.file(cleanPath, content);
    includedPaths.push(cleanPath);
  }

  if (includedPaths.length === 0) {
    throw new Error("No valid file paths were provided for the ZIP archive.");
  }

  const displayFilename = sanitizeDisplayFilename(args.filename || "bundle", ".zip", "bundle");
  const title = String(args.description || displayFilename).trim().slice(0, 140);
  const storedName = `art_${crypto.randomUUID()}.zip`;
  const targetPath = resolveSafePath(GENERATED_MEDIA_DIR, storedName);

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  fs.writeFileSync(targetPath, buffer);

  return {
    id: `art_${crypto.randomUUID().slice(0, 12)}`,
    kind: "zip",
    filename: displayFilename,
    title,
    mimeType: "application/zip",
    fileUrl: `/uploads/generated/${storedName}`,
    downloadUrl: `/api/generated/${storedName}?name=${encodeURIComponent(displayFilename)}`,
    sizeBytes: buffer.length,
    meta: {
      fileCount: includedPaths.length,
      files: includedPaths,
    },
  };
}
