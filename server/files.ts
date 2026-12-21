import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import * as XLSX from "xlsx";
import mammoth from "mammoth";

const STORAGE_ROOT = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.resolve(process.env.RAILWAY_VOLUME_MOUNT_PATH)
  : process.cwd();

export const UPLOADS_ROOT = path.join(STORAGE_ROOT, "uploads");
export const USER_FILES_DIR = path.join(UPLOADS_ROOT, "user_files");
export const GENERATED_MEDIA_DIR = path.join(UPLOADS_ROOT, "generated");

for (const dir of [UPLOADS_ROOT, USER_FILES_DIR, GENERATED_MEDIA_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function resolveSafePath(baseDir: string, filename: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(resolvedBase, filename);
  if (!resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error("Invalid file path.");
  }
  return resolved;
}

const ALLOWED_EXTENSIONS = new Set([
  ".pdf", ".docx", ".doc", ".txt", ".md", ".csv", ".xlsx", ".xls",
  ".pptx", ".ppt", ".json", ".xml", ".js", ".ts", ".tsx", ".jsx",
  ".py", ".java", ".kt", ".swift", ".c", ".cpp", ".cs", ".php",
  ".go", ".rs", ".rb", ".html", ".css", ".sql", ".dart", ".yaml", ".yml",
  ".png", ".jpg", ".jpeg", ".webp", ".gif",
  ".mp3", ".wav", ".webm", ".ogg", ".m4a",
  ".mp4", ".mov",
]);

export const uploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, USER_FILES_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : ".bin";
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB limit
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error(`Unsupported file extension: ${ext || "unknown"}`));
      return;
    }
    cb(null, true);
  },
});

export async function extractFileText(filePath: string, mimeType: string, originalName: string): Promise<string> {
  const ext = path.extname(originalName).toLowerCase();
  try {
    if ([".txt", ".md", ".json", ".xml", ".yaml", ".yml", ".js", ".ts", ".tsx", ".jsx", ".py", ".java", ".kt", ".swift", ".c", ".cpp", ".cs", ".php", ".go", ".rs", ".rb", ".html", ".css", ".sql", ".dart", ".csv"].includes(ext) || mimeType.startsWith("text/")) {
      const raw = fs.readFileSync(filePath, "utf8");
      return raw.slice(0, 200000);
    }

    if (ext === ".xlsx" || ext === ".xls") {
      const wb = XLSX.readFile(filePath);
      const chunks: string[] = [];
      for (const sheetName of wb.SheetNames.slice(0, 5)) {
        const sheet = wb.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        chunks.push(`### Sheet: ${sheetName}\n${csv.slice(0, 40000)}`);
      }
      return chunks.join("\n\n");
    }

    if (ext === ".docx") {
      const result = await mammoth.extractRawText({ path: filePath });
      return (result.value || "").slice(0, 200000);
    }

    return "";
  } catch {
    return "";
  }
}

export function isSafePublicHttpUrl(input: string): boolean {
  try {
    const u = new URL(input);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
