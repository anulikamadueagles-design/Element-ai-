import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type { Agent, AgentRun, CodeDiagnostic, FileRecord, Project, StudyQuizAttempt, StudyQuizQuestion, TaskNote } from "../types";
import { MarkdownRenderer } from "./MarkdownRenderer";
import {
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Code2,
  Download,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  Languages,
  Loader2,
  Lock,
  PenTool,
  Play,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  Smartphone,
  Monitor,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";

// 1. CODING ASSISTANT & IDE
export const CodingStudio: React.FC<{ userPlan?: string }> = ({ userPlan = "free" }) => {
  const [language, setLanguage] = useState("javascript");
  const [files, setFiles] = useState<Array<{ name: string; content: string }>>([
    {
      name: "main.js",
      content: `// Isolated JavaScript Sandbox\nfunction fibonacci(n) {\n  if (n <= 1) return n;\n  return fibonacci(n - 1) + fibonacci(n - 2);\n}\nconsole.log("Fib(10):", fibonacci(10));\n`,
    },
  ]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [action, setAction] = useState("explain");
  const [prompt, setPrompt] = useState("");
  const [aiOutput, setAiOutput] = useState("");
  const [sandboxOut, setSandboxOut] = useState("");
  const [sandboxErr, setSandboxErr] = useState<string | null>(null);
  const [sandboxDuration, setSandboxDuration] = useState<number | null>(null);
  const [previewMode, setPreviewMode] = useState<"console" | "live">("console");
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");
  const [previewKey, setPreviewKey] = useState(0);
  const [liveLogs, setLiveLogs] = useState<Array<{ level: string; text: string }>>([]);
  const [diagnostics, setDiagnostics] = useState<CodeDiagnostic[]>([]);
  const [checkingCode, setCheckingCode] = useState(false);
  const [loading, setLoading] = useState(false);

  const activeFile = files[activeIdx] || files[0];

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.__uaiSandboxLog) {
        setLiveLogs((prev) => [...prev.slice(-49), { level: String(e.data.level || "log"), text: String(e.data.text || "") }]);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const code = activeFile?.content || "";
    if (!code.trim()) {
      setDiagnostics([]);
      return;
    }
    const timer = setTimeout(() => {
      setCheckingCode(true);
      apiFetch<{ diagnostics: CodeDiagnostic[] }>("/api/code/check", {
        method: "POST",
        body: JSON.stringify({ code, language }),
      })
        .then((res) => setDiagnostics(res.diagnostics || []))
        .catch(() => {})
        .finally(() => setCheckingCode(false));
    }, 700);
    return () => clearTimeout(timer);
  }, [activeFile?.content, language]);

  const updateActiveContent = (content: string) => {
    setFiles((prev) => prev.map((f, i) => (i === activeIdx ? { ...f, content } : f)));
  };

  const buildSandboxDoc = () => {
    const htmlFile = files.find((f) => f.name.toLowerCase().endsWith(".html"));
    const cssFiles = files.filter((f) => f.name.toLowerCase().endsWith(".css")).map((f) => f.content).join("\n");
    const jsFiles = files.filter((f) => f.name.toLowerCase().endsWith(".js")).map((f) => f.content).join("\n");
    const baseHtml =
      language === "html"
        ? activeFile.content
        : htmlFile?.content ||
          `<div style="font-family:system-ui,sans-serif;padding:24px;color:#1f2937"><h2 style="margin:0 0 8px">Live Web Sandbox</h2><p style="color:#6b7280;font-size:14px">Edit HTML, CSS, or JavaScript files and see changes render here immediately.</p><div id="app"></div></div>`;
    const consoleBridge = `<script>(function(){const send=(level,args)=>{try{parent.postMessage({__uaiSandboxLog:true,level,text:args.map(a=>typeof a==="object"?JSON.stringify(a):String(a)).join(" ")},"*")}catch(e){}};["log","warn","error"].forEach(l=>{const orig=console[l];console[l]=(...a)=>{send(l,a);orig&&orig.apply(console,a)}});window.onerror=(m,_s,ln)=>{send("error",["Line "+ln+": "+m])};})();</script>`;
    const styleBlock = cssFiles ? `<style>${cssFiles}</style>` : "";
    const scriptBlock = language !== "html" && jsFiles ? `<script>${jsFiles}<\/script>` : "";
    return `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />${consoleBridge}${styleBlock}</head><body>${baseHtml}${scriptBlock}</body></html>`;
  };

  const runSandbox = async () => {
    if (language === "html" || language === "css") {
      setPreviewMode("live");
      setLiveLogs([]);
      setPreviewKey((k) => k + 1);
      return;
    }
    setPreviewMode("console");
    setSandboxErr(null);
    setSandboxDuration(null);
    setSandboxOut("Running...");
    try {
      if (language === "python") {
        const res = await apiFetch<{
          stdout: string;
          stderr: string;
          exitCode: number;
          durationMs: number;
          diagnostics?: CodeDiagnostic[];
        }>("/api/code/execute", {
          method: "POST",
          body: JSON.stringify({ code: activeFile.content, language: "python" }),
        });
        setSandboxDuration(res.durationMs);
        setSandboxOut(res.stdout || "(no stdout)");
        setSandboxErr(res.stderr || null);
        if (Array.isArray(res.diagnostics) && res.diagnostics.length > 0) setDiagnostics(res.diagnostics);
        return;
      }
      const res = await apiFetch<{ supported: boolean; output: string; error: string | null }>("/api/code/sandbox", {
        method: "POST",
        body: JSON.stringify({ code: activeFile.content, language }),
      });
      setSandboxOut(res.output || "(no stdout)");
      setSandboxErr(res.error);
    } catch (err) {
      setSandboxErr(err instanceof Error ? err.message : "Sandbox error");
    }
  };

  const runAiAssist = async () => {
    setLoading(true);
    setAiOutput("");
    try {
      const res = await apiFetch<{ result: string }>("/api/code/assist", {
        method: "POST",
        body: JSON.stringify({ code: activeFile.content, language, action, prompt }),
      });
      setAiOutput(res.result);
    } catch (err) {
      setAiOutput(err instanceof Error ? err.message : "AI coding error");
    } finally {
      setLoading(false);
    }
  };

  const isFree = userPlan === "free";
  const openUpgrade = (feature: string, errorText: string) => {
    window.dispatchEvent(
      new CustomEvent("ultimate:plan-limit", {
        detail: { code: "PLAN_LIMIT", feature, requiredPlan: "pro", error: errorText },
      })
    );
  };

  const addFile = () => {
    if (isFree && files.length >= 3) {
      openUpgrade("Multi-File Code Projects", "Your Free plan allows up to 3 files per Code Studio workspace.");
      return;
    }
    const extMap: Record<string, string> = { javascript: "js", typescript: "ts", python: "py", html: "html", sql: "sql", go: "go", rust: "rs" };
    const ext = extMap[language] || "txt";
    setFiles((prev) => [...prev, { name: `module_${prev.length + 1}.${ext}`, content: "" }]);
    setActiveIdx(files.length);
  };

  const exportProject = () => {
    const blob = new Blob([JSON.stringify({ language, files }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "code-project.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">AI Coding Environment & Sandbox</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Multi-language IDE, isolated JS VM execution, HTML live preview, debugging, unit tests, and refactoring.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-white dark:bg-[#12141c] px-3 py-2 text-xs"
            >
              {["javascript", "typescript", "python", "html", "css", "sql", "java", "kotlin", "swift", "cpp", "csharp", "php", "go", "rust", "ruby", "dart"].map((l) => (
                <option key={l} value={l}>{l.toUpperCase()}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                if (language === "python" && userPlan === "free") {
                  window.dispatchEvent(
                    new CustomEvent("ultimate:plan-limit", {
                      detail: {
                        code: "PLAN_LIMIT",
                        feature: "Python 3 Code Execution",
                        requiredPlan: "pro",
                        error: "Isolated Python 3 execution requires ULTIMATE Pro.",
                      },
                    })
                  );
                  return;
                }
                runSandbox();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{language === "python" && userPlan === "free" ? "Run Python (Pro)" : "Run Sandbox"}</span>
            </button>
            <button type="button" onClick={exportProject} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/[0.1] px-3 py-2 text-xs font-medium">
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* File Explorer */}
          <div className="lg:col-span-2 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              <span>Explorer</span>
              <button type="button" onClick={addFile} className="hover:text-neutral-900 dark:hover:text-white"><Plus className="h-4 w-4" /></button>
            </div>
            {files.map((f, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-mono truncate ${
                  idx === activeIdx ? "bg-amber-600 hover:bg-amber-500 text-white" : "hover:bg-neutral-100 dark:hover:bg-white/[0.06]"
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>

          {/* Code Editor & Console */}
          <div className="lg:col-span-5 space-y-3">
            <textarea
              value={activeFile.content}
              onChange={(e) => updateActiveContent(e.target.value)}
              rows={16}
              spellCheck={false}
              className="w-full rounded-2xl border border-neutral-300 dark:border-white/[0.1] bg-[#08090d] text-neutral-100 p-4 font-mono text-xs leading-relaxed focus:border-amber-500/50 focus:outline-none"
            />
            <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] px-3.5 py-2.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-neutral-600 dark:text-neutral-300">Live Diagnostics</span>
                <span className="text-[11px] text-neutral-500">
                  {checkingCode ? "Checking..." : diagnostics.length === 0 ? "No issues" : `${diagnostics.length} found`}
                </span>
              </div>
              {diagnostics.map((d, i) => (
                <div
                  key={i}
                  className={`flex items-start gap-2 rounded-lg px-2.5 py-1.5 ${
                    d.severity === "error"
                      ? "bg-red-500/10 text-red-600 dark:text-amber-400"
                      : "bg-neutral-100 dark:bg-[#0d0e14] text-neutral-700 dark:text-neutral-300"
                  }`}
                >
                  <span className="font-mono font-semibold shrink-0 tabular-nums">L{d.line}</span>
                  <span>{d.message}</span>
                </div>
              ))}
            </div>
            <div className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-[#08090d] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/10 text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewMode("console")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      previewMode === "console" ? "bg-accent-solid text-white" : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    Console{sandboxDuration !== null ? ` · ${sandboxDuration}ms` : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode("live");
                      setLiveLogs([]);
                      setPreviewKey((k) => k + 1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      previewMode === "live" ? "bg-accent-solid text-white" : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    Live Preview
                  </button>
                </div>
                {previewMode === "live" && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewViewport("desktop")}
                      title="Desktop preview"
                      className={`p-1 rounded ${previewViewport === "desktop" ? "text-amber-400 bg-white/10" : "text-neutral-400"}`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewport("mobile")}
                      title="Mobile preview"
                      className={`p-1 rounded ${previewViewport === "mobile" ? "text-amber-400 bg-white/10" : "text-neutral-400"}`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLiveLogs([]);
                        setPreviewKey((k) => k + 1);
                      }}
                      title="Reload sandbox"
                      className="p-1 rounded text-neutral-400 hover:text-white"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
              {previewMode === "live" ? (
                <div className="bg-neutral-900 p-2 flex flex-col items-center gap-2">
                  <div className={previewViewport === "mobile" ? "w-[320px] max-w-full rounded-xl overflow-hidden border border-white/15" : "w-full rounded-lg overflow-hidden border border-white/10"}>
                    <iframe
                      key={previewKey}
                      title="Live HTML/CSS/JS Sandbox"
                      sandbox="allow-scripts"
                      srcDoc={buildSandboxDoc()}
                      className="w-full h-56 bg-white"
                    />
                  </div>
                  {liveLogs.length > 0 && (
                    <div className="w-full rounded-lg bg-[#0a0b10] px-2.5 py-2 font-mono text-[11px] max-h-24 overflow-y-auto space-y-0.5">
                      {liveLogs.map((entry, idx) => (
                        <div key={idx} className={entry.level === "error" ? "text-red-400" : entry.level === "warn" ? "text-amber-400" : "text-emerald-400"}>
                          {entry.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3.5 text-xs font-mono text-neutral-200 min-h-[112px]">
                  <div className="text-neutral-500 mb-1">
                    {language === "python" ? "Isolated Python 3 Sandbox Output" : "Sandbox Terminal Output"}
                  </div>
                  {sandboxOut && <pre className="whitespace-pre-wrap text-emerald-400">{sandboxOut}</pre>}
                  {sandboxErr && <pre className="whitespace-pre-wrap text-red-400 mt-1">{sandboxErr}</pre>}
                </div>
              )}
            </div>
          </div>

          {/* AI Engineering Assistant */}
          <div className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "explain", label: "Explain", pro: false },
                { id: "debug", label: "Debug", pro: false },
                { id: "generate", label: "Generate", pro: false },
                { id: "optimize", label: "Optimize", pro: true },
                { id: "refactor", label: "Refactor", pro: true },
                { id: "review", label: "Security Review", pro: true },
                { id: "tests", label: "Unit Tests", pro: true },
              ].map((a) => {
                const locked = a.pro && isFree;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        openUpgrade("Code Studio Pro Actions", `${a.label} in Code Studio requires ULTIMATE Pro.`);
                        return;
                      }
                      setAction(a.id);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                      action === a.id
                        ? "bg-amber-600 hover:bg-amber-500 text-white"
                        : locked
                        ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30"
                        : "bg-neutral-100 dark:bg-[#08090d] text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    {locked && <Lock className="h-3 w-3 shrink-0" />}
                    <span>{a.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Optional instructions (e.g. convert to REST API with Vitest tests)..."
                className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={runAiAssist}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Code2 className="h-3.5 w-3.5" />}
                <span>Run</span>
              </button>
            </div>
            <div className="max-h-[420px] overflow-y-auto pt-2 border-t border-neutral-200 dark:border-white/[0.08]">
              {aiOutput ? <MarkdownRenderer content={aiOutput} /> : <p className="text-xs text-neutral-500 dark:text-neutral-400">AI review, generated code, or unit tests will appear here.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// 2. DATA ANALYSIS & SPREADSHEET INTELLIGENCE
export const DataStudio: React.FC<{ userPlan?: string }> = ({ userPlan = "free" }) => {
  const isFree = userPlan === "free";
  const openUpgrade = (feature: string, errorText: string) => {
    window.dispatchEvent(
      new CustomEvent("ultimate:plan-limit", {
        detail: { code: "PLAN_LIMIT", feature, requiredPlan: "pro", error: errorText },
      })
    );
  };
  const [csvText, setCsvText] = useState(
    "Month,Revenue,Expenses,ActiveUsers\nJan,42000,28000,1200\nFeb,48500,29500,1450\nMar,53200,31000,1690\nApr,61000,33200,2040\nMay,67400,35100,2420\nJun,75800,37800,2890"
  );
  const [parsed, setParsed] = useState<{
    rowCount: number;
    columns: string[];
    preview: Record<string, unknown>[];
    stats: Array<{ column: string; type: string; min?: number; max?: number; mean?: number; median?: number; stdDev?: number; missing: number }>;
  } | null>(null);
  const [question, setQuestion] = useState("Calculate monthly profit margins, growth rate, and forecast next quarter.");
  const [analysis, setAnalysis] = useState("");
  const [dataError, setDataError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const parseCsv = async (fileId?: string) => {
    setDataError(null);
    const res = await apiFetch<NonNullable<typeof parsed>>("/api/data/parse", {
      method: "POST",
      body: JSON.stringify(fileId ? { fileId } : { csvText }),
    });
    setParsed(res);
  };

  useEffect(() => {
    parseCsv().catch(() => {});
  }, []);

  const handleUploadDataset = async (file: File | undefined) => {
    if (!file) return;
    if (isFree) {
      openUpgrade("Data Lab File Upload", "Uploading CSV / Excel files to Data Lab requires ULTIMATE Pro.");
      return;
    }
    setDataError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const up = await apiFetch<{ file: FileRecord }>("/api/files/upload", { method: "POST", body: fd });
      await parseCsv(up.file.id);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : "Upload failed");
    }
  };

  const runAnalysis = async () => {
    if (!parsed) return;
    setLoading(true);
    setDataError(null);
    try {
      const res = await apiFetch<{ analysis: string }>("/api/data/analyze", {
        method: "POST",
        body: JSON.stringify({ question, stats: parsed.stats, preview: parsed.preview }),
      });
      setAnalysis(res.analysis);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setLoading(false);
    }
  };

  const numericCol = parsed?.stats.find((s) => s.type === "numeric")?.column;
  const chartValues = parsed && numericCol ? parsed.preview.slice(0, 12).map((r) => Number(r[numericCol] || 0)) : [];
  const maxVal = Math.max(1, ...chartValues);

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Data Analysis & Spreadsheet Lab</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Upload CSV or Excel datasets for statistical diagnostics, chart visualization, formulas, and natural-language querying.
            </p>
          </div>
          {isFree ? (
            <button
              type="button"
              onClick={() => openUpgrade("Data Lab File Upload", "Uploading CSV / Excel files to Data Lab requires ULTIMATE Pro.")}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Upload CSV / XLSX (Pro)</span>
            </button>
          ) : (
            <label className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer">
              <FileSpreadsheet className="h-4 w-4" />
              <span>Upload CSV / XLSX</span>
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => handleUploadDataset(e.target.files?.[0])} />
            </label>
          )}
        </div>
        {dataError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300">
            {dataError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 space-y-3">
            <label className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Paste CSV Data</label>
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 font-mono text-xs"
            />
            <button type="button" onClick={() => parseCsv()} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-100 hover:bg-neutral-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-2 text-xs font-semibold text-neutral-900 dark:text-white">
              Parse Dataset
            </button>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 space-y-3">
            <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Visual Distribution {numericCol ? `(${numericCol})` : ""}
            </h2>
            {chartValues.length > 0 ? (
              <div className="h-44 flex items-end gap-2 pt-4 px-2 border-b border-neutral-200 dark:border-white/[0.08]">
                {chartValues.map((v, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">{v}</span>
                    <div
                      style={{ height: `${Math.max(8, (v / maxVal) * 120)}px` }}
                      className="w-full rounded-t bg-amber-600 dark:bg-red-500"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Parse a dataset with numeric columns to render charts.</p>
            )}
          </div>
        </div>

        {parsed && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4 overflow-x-auto">
            <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Statistical Summary ({parsed.rowCount} rows)</h2>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-white/[0.08] text-left text-neutral-500 dark:text-neutral-400">
                  <th className="py-2 pr-4">Column</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4 text-right">Min</th>
                  <th className="py-2 pr-4 text-right">Max</th>
                  <th className="py-2 pr-4 text-right">Mean</th>
                  <th className="py-2 pr-4 text-right">Median</th>
                  <th className="py-2 text-right">Std Dev</th>
                </tr>
              </thead>
              <tbody>
                {parsed.stats.map((s) => (
                  <tr key={s.column} className="border-b border-neutral-200/70 dark:border-white/[0.06]">
                    <td className="py-2 pr-4 font-medium">{s.column}</td>
                    <td className="py-2 pr-4 text-neutral-500 dark:text-neutral-400">{s.type}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{s.min ?? "-"}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{s.max ?? "-"}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{s.mean ?? "-"}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{s.median ?? "-"}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{s.stdDev ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Overview & Chart", q: "Give an executive overview of trends, anomalies, and chart recommendations." },
                { label: "Clean Data", q: "Identify missing values, outliers, formatting issues, and provide cleaning steps." },
                { label: "Compare Columns", q: "Compare correlations, growth rates, and ratios across all numeric columns." },
              ].map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => setQuestion(tpl.q)}
                  className="rounded-lg border border-[#e8decb] dark:border-white/10 px-2.5 py-1 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:border-accent whitespace-nowrap shrink-0"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
            {parsed && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(["csv", "xlsx", "md"] as const).map((fmt) => {
                  const locked = fmt === "xlsx" && isFree;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={async () => {
                        if (locked) {
                          openUpgrade("Data Lab Excel Export", "Excel (.xlsx) export in Data Lab requires ULTIMATE Pro.");
                          return;
                        }
                        try {
                          const res = await apiFetch<{ downloadUrl: string; filename: string }>("/api/data/export", {
                            method: "POST",
                            body: JSON.stringify({
                              filename: "dataset-report",
                              format: fmt,
                              rows: parsed.preview,
                              narrative: analysis,
                            }),
                          });
                          const a = document.createElement("a");
                          a.href = res.downloadUrl;
                          a.download = res.filename;
                          a.click();
                        } catch (err) {
                          setDataError(err instanceof Error ? err.message : "Export failed");
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                        locked
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                          : "bg-accent-soft border-accent text-accent"
                      }`}
                    >
                      {locked ? <Lock className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                      {fmt === "md" ? "Report (.md)" : locked ? "XLSX (Pro)" : `Export ${fmt.toUpperCase()}`}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="flex-1 rounded-lg border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#0d0e14] px-4 py-2 text-sm"
            />
            <button type="button" onClick={runAnalysis} disabled={loading} className="rounded-lg bg-accent-solid px-5 py-2 text-sm font-semibold whitespace-nowrap shrink-0">
              {loading ? "Analyzing..." : "Ask AI Analyst"}
            </button>
          </div>
          {analysis && <MarkdownRenderer content={analysis} />}
        </div>
      </div>
    </div>
  );
};

// 3. AI AGENTS & AUTOMATION ECOSYSTEM
export const AgentsStudio: React.FC<{ focusId?: string | null }> = ({ focusId }) => {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
  const [goal, setGoal] = useState("");
  const [running, setRunning] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newAgent, setNewAgent] = useState({ name: "", category: "Custom", description: "", instructions: "" });

  const load = () => {
    apiFetch<{ agents: Agent[]; runs: AgentRun[] }>("/api/agents")
      .then((d) => {
        setAgents(d.agents);
        setRuns(d.runs);
        if (focusId) {
          const matched = d.agents.find((a) => a.id === focusId);
          if (matched) {
            setSelectedAgent(matched);
            return;
          }
        }
        if (!selectedAgent && d.agents.length > 0) setSelectedAgent(d.agents[0]);
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!focusId || agents.length === 0) return;
    const matched = agents.find((a) => a.id === focusId);
    if (matched) setSelectedAgent(matched);
  }, [focusId, agents]);

  const executeAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !goal.trim()) return;
    setRunning(true);
    try {
      const res = await apiFetch<{ run: AgentRun }>("/api/agents/run", {
        method: "POST",
        body: JSON.stringify({ agentId: selectedAgent.id, goal }),
      });
      setRuns((prev) => [res.run, ...prev]);
      setGoal("");
    } finally {
      setRunning(false);
    }
  };

  const handleApproval = async (runId: string, approved: boolean) => {
    const res = await apiFetch<{ run: AgentRun }>(`/api/agents/runs/${runId}/approve`, {
      method: "POST",
      body: JSON.stringify({ approved }),
    });
    setRuns((prev) => prev.map((r) => (r.id === runId ? res.run : r)));
  };

  const createCustomAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ agent: Agent }>("/api/agents", {
      method: "POST",
      body: JSON.stringify(newAgent),
    });
    setAgents((prev) => [...prev, res.agent]);
    setSelectedAgent(res.agent);
    setShowCreate(false);
    setNewAgent({ name: "", category: "Custom", description: "", instructions: "" });
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">AI Agents & Workflow Automation</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              15 specialized built-in agents + custom agent builder with multi-step tool execution and human-in-the-loop approval gates.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate(!showCreate)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create Custom Agent</span>
          </button>
        </div>

        {showCreate && (
          <form onSubmit={createCustomAgent} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Agent Name"
                value={newAgent.name}
                onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })}
                className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
              />
              <input
                placeholder="Category"
                value={newAgent.category}
                onChange={(e) => setNewAgent({ ...newAgent, category: e.target.value })}
                className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Short description"
              value={newAgent.description}
              onChange={(e) => setNewAgent({ ...newAgent, description: e.target.value })}
              className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              placeholder="Agent system instructions and rules..."
              value={newAgent.instructions}
              onChange={(e) => setNewAgent({ ...newAgent, instructions: e.target.value })}
              className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm"
            />
            <button type="submit" className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white">Save Agent</button>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {agents.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setSelectedAgent(a)}
                className={`w-full text-left rounded-2xl border p-3.5 transition-colors ${
                  selectedAgent?.id === a.id
                    ? "border-amber-500 bg-amber-50 dark:border-red-500/50 dark:bg-amber-950/30"
                    : "border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c]"
                }`}
              >
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span>{a.category}</span>
                  <span>{a.is_builtin ? "Built-in" : "Custom"}</span>
                </div>
                <p className="font-semibold text-sm mt-0.5">{a.name}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2 mt-1">{a.description}</p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 space-y-6">
            {selectedAgent && (
              <form onSubmit={executeAgent} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Bot className="h-5 w-5 text-red-600 dark:text-amber-400" />
                  <h2 className="font-display text-lg font-bold">{selectedAgent.name}</h2>
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{selectedAgent.description}</p>
                <textarea
                  rows={3}
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder={`Assign a multi-step task to ${selectedAgent.name}...`}
                  className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm"
                />
                <button type="submit" disabled={running || !goal.trim()} className="rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white">
                  {running ? "Executing Agent Plan..." : "Run Agent Task"}
                </button>
              </form>
            )}

            <div className="space-y-4">
              <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Execution Logs</h3>
              {runs.map((run) => {
                const steps: Array<{ step: number; action: string; detail: string }> = JSON.parse(run.steps_json || "[]");
                const pending = run.pending_action_json ? JSON.parse(run.pending_action_json) : null;
                return (
                  <div key={run.id} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">{run.goal}</span>
                      <span className={run.status === "awaiting_approval" ? "text-amber-400 font-semibold" : "text-neutral-500 dark:text-neutral-400"}>
                        {run.status}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                      {steps.map((s) => (
                        <div key={s.step}>
                          <span className="font-semibold text-neutral-800 dark:text-neutral-200">{s.step}. {s.action}: </span>
                          <span>{s.detail}</span>
                        </div>
                      ))}
                    </div>

                    {pending && run.status === "awaiting_approval" && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-amber-500">
                          <ShieldAlert className="h-4 w-4" />
                          <span>Approval Required for External Action: {pending.tool}</span>
                        </div>
                        <pre className="text-xs font-mono whitespace-pre-wrap text-neutral-700 dark:text-neutral-300">{JSON.stringify(pending.args, null, 2)}</pre>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => handleApproval(run.id, true)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                            <Check className="h-3.5 w-3.5" />
                            <span>Approve & Save</span>
                          </button>
                          <button type="button" onClick={() => handleApproval(run.id, false)} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Decline</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {run.result_text && (
                      <div className="pt-2 border-t border-neutral-200 dark:border-white/[0.08]">
                        <MarkdownRenderer content={run.result_text} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// 4. PROJECTS & KNOWLEDGE WORKSPACES
export const ProjectsStudio: React.FC<{ onOpenProjectChat: (projectId: string) => void }> = ({ onOpenProjectChat }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");

  useEffect(() => {
    apiFetch<{ projects: Project[] }>("/api/projects").then((d) => setProjects(d.projects)).catch(() => {});
  }, []);

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await apiFetch<{ project: Project }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name, description, instructions }),
    });
    setProjects((prev) => [res.project, ...prev]);
    setName("");
    setDescription("");
    setInstructions("");
  };

  const exportProject = async (id: string) => {
    const data = await apiFetch<object>(`/api/projects/${id}/export`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `project-${id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Projects & Knowledge Workspaces</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Isolate conversations, system instructions, project documents, and memory per initiative.
          </p>
        </div>

        <form onSubmit={createProject} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required placeholder="Project Name" value={name} onChange={(e) => setName(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm" />
            <input placeholder="Short Description" value={description} onChange={(e) => setDescription(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-sm" />
          </div>
          <textarea rows={2} placeholder="Custom Project Instructions (applied to every conversation in this project)" value={instructions} onChange={(e) => setInstructions(e.target.value)} className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm" />
          <button type="submit" className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white">Create Project</button>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <div key={p.id} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <FolderKanban className="h-5 w-5 text-red-600 dark:text-amber-400" />
                <button type="button" onClick={() => apiFetch(`/api/projects/${p.id}`, { method: "DELETE" }).then(() => setProjects((prev) => prev.filter((x) => x.id !== p.id)))} className="text-neutral-400 hover:text-red-400">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <h3 className="font-display font-bold text-base">{p.name}</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">{p.description || "No description"}</p>
              <div className="flex items-center gap-2 pt-2">
                <button type="button" onClick={() => onOpenProjectChat(p.id)} className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white">
                  Open Chat
                </button>
                <button type="button" onClick={() => exportProject(p.id)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] px-3 py-1.5 text-xs">
                  Export
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// 5. WRITING STUDIO
export const WritingStudio: React.FC = () => {
  const [format, setFormat] = useState("Article");
  const [tone, setTone] = useState("Professional");
  const [action, setAction] = useState("draft");
  const [topic, setTopic] = useState("");
  const [existingText, setExistingText] = useState("");
  const [output, setOutput] = useState("");
  const [loading, setLoading] = useState(false);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ content: string }>("/api/writing/generate", {
        method: "POST",
        body: JSON.stringify({ format, tone, action, topic, existingText }),
      });
      setOutput(res.content);
    } finally {
      setLoading(false);
    }
  };

  const downloadDoc = () => {
    const blob = new Blob([output], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${format.toLowerCase().replace(/\s+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">AI Writing & Editorial Studio</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Draft, rewrite, proofread, and localize articles, proposals, books, CVs, scripts, and marketing copy across 10 tones.
          </p>
        </div>

        <form onSubmit={handleGenerate} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={format} onChange={(e) => setFormat(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
              {["Article", "Blog Post", "Book Chapter", "Business Proposal", "Business Plan", "Executive Report", "Email / Letter", "CV / Resume", "Cover Letter", "Sales Copy", "Speech / Script"].map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            <select value={tone} onChange={(e) => setTone(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
              {["Professional", "Conversational", "Friendly", "Persuasive", "Academic", "Creative", "Concise", "Detailed", "Formal", "Human and Natural"].map((t) => (
                <option key={t} value={t}>Tone: {t}</option>
              ))}
            </select>
            <select value={action} onChange={(e) => setAction(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
              <option value="draft">Draft New Content</option>
              <option value="rewrite">Rewrite / Paraphrase</option>
              <option value="proofread">Proofread & Grammar Fix</option>
              <option value="expand">Expand & Enrich</option>
              <option value="summarize">Condense & Summarize</option>
            </select>
          </div>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic, target audience, or brief..." className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2.5 text-sm" />
          <textarea rows={4} value={existingText} onChange={(e) => setExistingText(e.target.value)} placeholder="Optional existing draft to edit, rewrite, or proofread..." className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm" />
          <div className="flex items-center gap-3">
            <button type="submit" disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white">
              <PenTool className="h-4 w-4" />
              <span>{loading ? "Composing..." : "Generate Content"}</span>
            </button>
            {output && (
              <button type="button" onClick={downloadDoc} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/[0.1] px-4 py-2 text-xs">
                <Download className="h-3.5 w-3.5" />
                <span>Download Markdown</span>
              </button>
            )}
          </div>
        </form>

        {output && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6">
            <MarkdownRenderer content={output} />
          </div>
        )}
      </div>
    </div>
  );
};

// 6. EDUCATION & LEARNING HUB (Student + Teacher + Interactive Quiz & Grader + Revision Planner)
export const EducationStudio: React.FC = () => {
  const [roleMode, setRoleMode] = useState<"student" | "teacher" | "parent" | "quiz" | "revision">("student");
  const [kind, setKind] = useState("lesson");
  const [subject, setSubject] = useState("Mathematics");
  const [level, setLevel] = useState("Undergraduate");
  const [prompt, setPrompt] = useState("");
  const [items, setItems] = useState<Array<{ id: string; title: string; kind: string; subject: string; level: string; data_json: string }>>([]);
  const [activeContent, setActiveContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Interactive Quiz state
  const [quizTopic, setQuizTopic] = useState("");
  const [quizCount, setQuizCount] = useState(6);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [quizTitle, setQuizTitle] = useState("");
  const [quizQuestions, setQuizQuestions] = useState<StudyQuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string | number>>({});
  const [quizAttempt, setQuizAttempt] = useState<StudyQuizAttempt | null>(null);
  const [grading, setGrading] = useState(false);

  // Revision Planner state
  const [revTopics, setRevTopics] = useState("");
  const [revExamDate, setRevExamDate] = useState("");
  const [revHours, setRevHours] = useState(2);

  useEffect(() => {
    apiFetch<{ items: typeof items }>("/api/edu").then((d) => setItems(d.items)).catch(() => {});
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ item: (typeof items)[0] }>("/api/edu/generate", {
        method: "POST",
        body: JSON.stringify({ roleMode, kind, subject, level, prompt }),
      });
      setItems((prev) => [res.item, ...prev]);
      setActiveContent(JSON.parse(res.item.data_json).content || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate material");
    } finally {
      setLoading(false);
    }
  };

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizTopic.trim()) return;
    setLoading(true);
    setError(null);
    setQuizAttempt(null);
    setQuizAnswers({});
    try {
      const res = await apiFetch<{
        item: (typeof items)[0];
        quiz: { title: string; questions: StudyQuizQuestion[] };
      }>("/api/study/quiz", {
        method: "POST",
        body: JSON.stringify({ subject, topic: quizTopic.trim(), level, count: quizCount }),
      });
      setItems((prev) => [res.item, ...prev]);
      setActiveQuizId(res.item.id);
      setQuizTitle(res.quiz.title);
      setQuizQuestions(res.quiz.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quiz generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGradeQuiz = async () => {
    if (quizQuestions.length === 0) return;
    setGrading(true);
    setError(null);
    try {
      const res = await apiFetch<{ attempt: StudyQuizAttempt }>("/api/study/grade", {
        method: "POST",
        body: JSON.stringify({
          eduItemId: activeQuizId,
          questions: quizQuestions,
          answers: quizAnswers,
        }),
      });
      setQuizAttempt(res.attempt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Grading failed");
    } finally {
      setGrading(false);
    }
  };

  const handleCreateRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTopics.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ item: (typeof items)[0] }>("/api/study/revision", {
        method: "POST",
        body: JSON.stringify({ subject, topics: revTopics.trim(), examDate: revExamDate, hoursPerDay: revHours }),
      });
      setItems((prev) => [res.item, ...prev]);
      setActiveContent(JSON.parse(res.item.data_json).content || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revision plan failed");
    } finally {
      setLoading(false);
    }
  };

  const selectSavedItem = (it: (typeof items)[0]) => {
    try {
      const parsed = JSON.parse(it.data_json || "{}");
      if (it.kind === "interactive_quiz" && Array.isArray(parsed.questions)) {
        setRoleMode("quiz");
        setActiveQuizId(it.id);
        setQuizTitle(parsed.title || it.title);
        setQuizQuestions(parsed.questions);
        setQuizAnswers({});
        setQuizAttempt(parsed.attempts?.[0] || null);
      } else {
        if (roleMode === "quiz") setRoleMode("student");
        setActiveContent(parsed.content || "");
      }
    } catch {
      setActiveContent("");
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Education & Learning Workspace</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Adaptive tutoring, interactive auto-graded quizzes, exam revision schedules, teacher rubrics, and parent advocacy tools.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-neutral-100 dark:bg-[#08090d] p-1">
            {[
              { id: "student", label: "Student" },
              { id: "teacher", label: "Teacher" },
              { id: "parent", label: "Parent Hub" },
              { id: "quiz", label: "Interactive Quiz" },
              { id: "revision", label: "Revision Plan" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setRoleMode(m.id as typeof roleMode);
                  if (m.id === "student") setKind("lesson");
                  if (m.id === "teacher") setKind("assignment");
                  if (m.id === "parent") setKind("parent_conference");
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  roleMode === m.id ? "bg-amber-600 text-white" : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">{error}</div>}

        {(roleMode === "student" || roleMode === "teacher" || roleMode === "parent") && (
          <form onSubmit={handleGenerate} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
                {(roleMode === "student"
                  ? [
                      { id: "lesson", label: "Interactive Tutor Lesson" },
                      { id: "quiz", label: "Practice Quiz + Key" },
                      { id: "flashcards", label: "Flashcards" },
                      { id: "study_plan", label: "Exam Study Plan" },
                      { id: "homework", label: "Homework Step-by-Step Guide" },
                    ]
                  : roleMode === "teacher"
                  ? [
                      { id: "assignment", label: "Create Class Assignment" },
                      { id: "assessment", label: "Assessment & Rubric" },
                      { id: "lesson_plan", label: "Lesson Plan & Slides Outline" },
                      { id: "progress_report", label: "Class Progress Report Template" },
                    ]
                  : [
                      { id: "parent_conference", label: "Parent-Teacher Conference Prep" },
                      { id: "report_card", label: "Report Card & Comment Decoder" },
                      { id: "homework_help", label: "Common Core & Homework Explainer" },
                      { id: "study_routine", label: "Home Study Routine & Habit Chart" },
                      { id: "bedtime_story", label: "Educational Calming Bedtime Story" },
                    ]
                ).map((k) => (
                  <option key={k.id} value={k.id}>{k.label}</option>
                ))}
              </select>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={roleMode === "parent" ? "Child's Grade / Subject" : "Subject"} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
              <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
                {["Primary / Elementary", "Middle School", "High School", "Undergraduate", "Graduate", "Professional"].map((l) => (
                  <option key={l} value={l}>Level: {l}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  roleMode === "parent"
                    ? "e.g., 4th Grade math fractions frustration, or preparing for annual IEP review..."
                    : "Topic (e.g. Eigenvalues and eigenvectors with geometric intuition)..."
                }
                className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-4 py-2 text-sm"
              />
              <button type="submit" disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0">
                <GraduationCap className="h-4 w-4" />
                <span>{loading ? "Preparing..." : "Generate"}</span>
              </button>
            </div>
          </form>
        )}

        {roleMode === "quiz" && (
          <form onSubmit={handleCreateQuiz} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
              <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
                {["Primary", "High School", "Undergraduate", "Graduate", "Professional"].map((l) => (
                  <option key={l} value={l}>Level: {l}</option>
                ))}
              </select>
              <select value={quizCount} onChange={(e) => setQuizCount(Number(e.target.value))} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
                {[4, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>{n} Questions</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input value={quizTopic} onChange={(e) => setQuizTopic(e.target.value)} placeholder="Quiz topic (e.g. Organic chemistry reactions, REST API security)..." className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-4 py-2 text-sm" />
              <button type="submit" disabled={loading || !quizTopic.trim()} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>Build Interactive Quiz</span>
              </button>
            </div>
          </form>
        )}

        {roleMode === "revision" && (
          <form onSubmit={handleCreateRevision} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
              <input type="date" value={revExamDate} onChange={(e) => setRevExamDate(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
              <input type="number" min={0.5} max={12} step={0.5} value={revHours} onChange={(e) => setRevHours(Number(e.target.value) || 2)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs tabular-nums" />
            </div>
            <textarea rows={2} value={revTopics} onChange={(e) => setRevTopics(e.target.value)} placeholder="List chapters or syllabus topics to schedule..." className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm" />
            <button type="submit" disabled={loading || !revTopics.trim()} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calendar className="h-4 w-4" />}
              <span>Generate Revision Schedule</span>
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-2">
            {items.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => selectSavedItem(it)}
                className="w-full text-left rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-3.5 hover:border-red-400 dark:hover:border-red-500/40"
              >
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{it.subject} · {it.kind.replace(/_/g, " ")}</p>
                <p className="text-sm font-medium truncate">{it.title}</p>
              </button>
            ))}
          </div>
          <div className="lg:col-span-8 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6">
            {roleMode === "quiz" && quizQuestions.length > 0 ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/[0.08] pb-3">
                  <h2 className="font-display text-lg font-bold">{quizTitle}</h2>
                  {quizAttempt && (
                    <span className="font-mono text-sm font-bold text-red-600 dark:text-amber-400 tabular-nums">
                      Score: {quizAttempt.overallScore}% ({quizAttempt.correctCount}/{quizAttempt.totalQuestions})
                    </span>
                  )}
                </div>
                {quizQuestions.map((q, idx) => {
                  const resItem = quizAttempt?.results.find((r) => r.id === q.id);
                  return (
                    <div key={q.id} className="space-y-2.5 border-b border-neutral-100 dark:border-white/[0.06] pb-4 last:border-b-0">
                      <p className="text-sm font-medium">
                        {idx + 1}. {q.prompt}
                      </p>
                      {q.type === "mcq" && Array.isArray(q.options) ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, optIdx) => {
                            const selected = quizAnswers[q.id] === optIdx;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                                className={`text-left rounded-lg border px-3 py-2 text-xs transition-colors ${
                                  selected
                                    ? "border-amber-500 bg-amber-50 dark:border-red-500 dark:bg-amber-950/30 font-medium"
                                    : "border-neutral-200 dark:border-white/10 hover:bg-neutral-50 dark:hover:bg-[#0d0e14]"
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <textarea
                          rows={2}
                          value={String(quizAnswers[q.id] || "")}
                          onChange={(e) => setQuizAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder="Write your short answer..."
                          className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-2.5 text-xs"
                        />
                      )}
                      {resItem && (
                        <div
                          className={`rounded-lg px-3 py-2 text-xs ${
                            resItem.isCorrect
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "bg-red-500/10 text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          <strong className="tabular-nums">{resItem.score}%:</strong> {resItem.feedback}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={handleGradeQuiz}
                  disabled={grading}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {grading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  <span>{grading ? "Grading Answers..." : "Submit & Grade Quiz"}</span>
                </button>
              </div>
            ) : activeContent ? (
              <MarkdownRenderer content={activeContent} />
            ) : (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Select or generate a lesson, interactive quiz, or exam revision schedule.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// 7. SOCIAL MEDIA STUDIO
export const SocialStudio: React.FC = () => {
  const [platform, setPlatform] = useState("LinkedIn");
  const [kind, setKind] = useState("post");
  const [brandVoice, setBrandVoice] = useState("Insightful, crisp, founder-led");
  const [topic, setTopic] = useState("");
  const [items, setItems] = useState<Array<{ id: string; platform: string; kind: string; title: string; content: string; status: string }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ items: typeof items }>("/api/social").then((d) => {
      setItems(d.items);
    }).catch(() => {});
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ item: (typeof items)[0] }>("/api/social/generate", {
        method: "POST",
        body: JSON.stringify({ platform, kind, brandVoice, topic }),
      });
      setItems((prev) => [res.item, ...prev]);
      setTopic("");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Social Media & Creative Studio</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Platform-native hooks, captions, hashtags, video scripts, and campaign calendars across 8 networks.
          </p>
        </div>

        <form onSubmit={handleGenerate} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
              {["LinkedIn", "Instagram", "TikTok", "YouTube", "X", "Facebook", "Pinterest", "WhatsApp"].map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
              <option value="post">Post & Hashtags</option>
              <option value="video_script">Short Video Script</option>
              <option value="calendar">7-Day Content Calendar</option>
              <option value="ad_copy">Ad Campaign Copy</option>
            </select>
            <input value={brandVoice} onChange={(e) => setBrandVoice(e.target.value)} placeholder="Brand voice" className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Campaign goal or product announcement..." className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-4 py-2 text-sm" />
            <button type="submit" disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white">
              <Share2 className="h-4 w-4" />
              <span>{loading ? "Generating..." : "Create Content"}</span>
            </button>
          </div>
        </form>

        <div className="space-y-4">
          {items.map((it) => (
            <div key={it.id} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <span>{it.platform} · {it.kind} · {it.status}</span>
                <button type="button" onClick={() => apiFetch(`/api/social/${it.id}`, { method: "DELETE" }).then(() => setItems((prev) => prev.filter((x) => x.id !== it.id)))} className="hover:text-red-400">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <MarkdownRenderer content={it.content} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// 8. PRODUCTIVITY & PERSONAL ASSISTANT
export const ProductivityStudio: React.FC = () => {
  const [items, setItems] = useState<TaskNote[]>([]);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"task" | "note" | "goal" | "reminder">("task");
  const [priority, setPriority] = useState("medium");
  const [dueDate, setDueDate] = useState("");
  const [recurrence, setRecurrence] = useState<"none" | "daily" | "weekly" | "monthly">("none");
  const [nlInput, setNlInput] = useState("");
  const [parsingNl, setParsingNl] = useState(false);
  const [goalInput, setGoalInput] = useState("");
  const [planOutput, setPlanOutput] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ items: TaskNote[] }>("/api/productivity").then((d) => setItems(d.items)).catch(() => {});
  }, []);

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await apiFetch<{ item: TaskNote }>("/api/productivity", {
      method: "POST",
      body: JSON.stringify({ title, kind, priority, due_date: dueDate || null, recurrence }),
    });
    setItems((prev) => [res.item, ...prev]);
    setTitle("");
    setRecurrence("none");
  };

  const handleParseNl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlInput.trim()) return;
    setParsingNl(true);
    try {
      const localDate = new Date().toISOString().slice(0, 10);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await apiFetch<{
        task: { title: string; kind: "task" | "note" | "goal" | "reminder"; priority: string; due_date: string | null; recurrence: "none" | "daily" | "weekly" | "monthly"; content: string };
      }>("/api/productivity/parse-nl", {
        method: "POST",
        body: JSON.stringify({ text: nlInput.trim(), localDate, timezone }),
      });
      const created = await apiFetch<{ item: TaskNote }>("/api/productivity", {
        method: "POST",
        body: JSON.stringify(res.task),
      });
      setItems((prev) => [created.item, ...prev]);
      setNlInput("");
    } finally {
      setParsingNl(false);
    }
  };

  const handleOrganize = async (mode: "prioritize" | "decompose") => {
    if (mode === "decompose" && !goalInput.trim()) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ summary: string; created?: TaskNote[] }>("/api/productivity/organize", {
        method: "POST",
        body: JSON.stringify({ mode, goal: goalInput.trim() }),
      });
      if (res.created && res.created.length > 0) {
        setItems((prev) => [...res.created!, ...prev]);
        setGoalInput("");
      }
      setPlanOutput(res.summary);
    } finally {
      setLoading(false);
    }
  };

  const toggleDone = async (item: TaskNote) => {
    const nextStatus = item.status === "done" ? "todo" : "done";
    const res = await apiFetch<{ item: TaskNote }>(`/api/productivity/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    setItems((prev) => prev.map((x) => (x.id === item.id ? res.item : x)));
  };

  const generatePlan = async (mode: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ result: string }>("/api/productivity/plan", {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
      setPlanOutput(res.result);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Productivity & Personal Assistant</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Natural-language task capture, recurring schedules, goal breakdown, and AI prioritization.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => handleOrganize("prioritize")} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/[0.1] px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Prioritize Backlog</span>
            </button>
            <button type="button" onClick={() => generatePlan("daily_plan")} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0">
              <Calendar className="h-3.5 w-3.5" />
              <span>AI Daily Plan</span>
            </button>
            <button type="button" onClick={() => generatePlan("weekly_plan")} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0">
              Weekly Plan
            </button>
          </div>
        </div>

        <form onSubmit={handleParseNl} className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-4 flex flex-col sm:flex-row gap-2.5">
          <input
            value={nlInput}
            onChange={(e) => setNlInput(e.target.value)}
            placeholder='Smart quick-add (e.g. "Submit Q2 report next Friday high priority weekly")...'
            className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-white dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={parsingNl || !nlInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {parsingNl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>Parse & Add</span>
          </button>
        </form>

        <form onSubmit={addItem} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-4 flex flex-wrap gap-3">
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
            <option value="task">Task</option>
            <option value="reminder">Reminder</option>
            <option value="goal">Goal</option>
            <option value="note">Note</option>
          </select>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add task, goal, reminder, or note..." className="flex-1 min-w-[200px] rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm" />
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <select value={recurrence} onChange={(e) => setRecurrence(e.target.value as typeof recurrence)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
            <option value="none">One-time</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs" />
          <button type="submit" className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white">Add</button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            <div className="flex gap-2">
              <input
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                placeholder="Break a big goal into subtasks..."
                className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-white dark:bg-[#12141c] px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => handleOrganize("decompose")}
                disabled={loading || !goalInput.trim()}
                className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-white dark:bg-[#12141c] px-3 py-2 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-white/[0.06] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Break Down
              </button>
            </div>
            <div className="space-y-2">
              {items.map((it) => (
                <div key={it.id} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-3.5 flex items-center justify-between gap-3">
                  <button type="button" onClick={() => toggleDone(it)} className="flex items-center gap-3 text-left flex-1 min-w-0">
                    <CheckCircle2 className={`h-4 w-4 shrink-0 ${it.status === "done" ? "text-emerald-500" : "text-neutral-400"}`} />
                    <div className="min-w-0">
                      <p className={`text-sm truncate ${it.status === "done" ? "line-through text-neutral-400" : ""}`}>{it.title}</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {it.kind} · {it.priority}
                        {it.recurrence && it.recurrence !== "none" ? ` · ${it.recurrence}` : ""}
                        {it.due_date ? ` · Due ${it.due_date}` : ""}
                      </p>
                    </div>
                  </button>
                  <button type="button" onClick={() => apiFetch(`/api/productivity/${it.id}`, { method: "DELETE" }).then(() => setItems((prev) => prev.filter((x) => x.id !== it.id)))} className="text-neutral-400 hover:text-red-400">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5">
            {loading ? <p className="text-sm text-neutral-500 dark:text-neutral-400">Organizing your schedule...</p> : planOutput ? <MarkdownRenderer content={planOutput} /> : <p className="text-sm text-neutral-500 dark:text-neutral-400">Use Smart Quick-Add, Prioritize Backlog, or AI Daily Plan to organize your work.</p>}
          </div>
        </div>
      </div>
    </div>
  );
};

// 9. MULTILINGUAL TRANSLATION STUDIO
export const TranslationStudio: React.FC<{ userPlan?: string }> = ({ userPlan = "free" }) => {
  const isFree = userPlan === "free";
  const maxChars = userPlan === "enterprise" ? 50000 : userPlan === "business" ? 25000 : userPlan === "pro" ? 10000 : 1500;
  const openUpgrade = (feature: string, errorText: string) => {
    window.dispatchEvent(
      new CustomEvent("ultimate:plan-limit", {
        detail: { code: "PLAN_LIMIT", feature, requiredPlan: "pro", error: errorText },
      })
    );
  };
  const [text, setText] = useState("");
  const [targetLang, setTargetLang] = useState("Yoruba");
  const [localize, setLocalize] = useState(!isFree);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const runTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (text.length > maxChars) {
      openUpgrade("Long-Form Translation", `Your plan allows up to ${maxChars.toLocaleString()} characters per translation. Upgrade for long-form translation.`);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ translation: string }>("/api/translate", {
        method: "POST",
        body: JSON.stringify({ text, targetLang, localize: isFree ? false : localize }),
      });
      setOutput(res.translation);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Multilingual Translation &amp; Localization</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Language detection, natural localization, and translation across global and Nigerian languages.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={runTranslate} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs">
              {["English", "Yoruba", "Igbo", "Hausa", "Nigerian Pidgin", "French", "Spanish", "Arabic", "Mandarin Chinese", "German", "Portuguese", "Swahili", "Japanese", "Hindi"].map((l) => (
                <option key={l} value={l}>Target: {l}</option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isFree ? false : localize}
                onChange={(e) => {
                  if (isFree) {
                    openUpgrade("Cultural Localization", "Natural cultural localization requires ULTIMATE Pro.");
                    return;
                  }
                  setLocalize(e.target.checked);
                }}
                className="accent-amber-600"
              />
              <span className="inline-flex items-center gap-1">
                {isFree && <Lock className="h-3 w-3 text-amber-600 dark:text-amber-400" />}
                <span>Natural cultural localization{isFree ? " (Pro)" : ""}</span>
              </span>
            </label>
          </div>
          <div className="space-y-1">
            <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Enter text, website copy, or conversation transcript to translate..." className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm" />
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <span className={text.length > maxChars ? "text-red-500 font-medium" : "text-neutral-500"}>
                {text.length.toLocaleString()} / {maxChars.toLocaleString()} chars
              </span>
              {isFree && (
                <button
                  type="button"
                  onClick={() => openUpgrade("Long-Form Translation", "Upgrade to Pro for up to 10,000 characters per translation and natural cultural localization.")}
                  className="text-amber-700 dark:text-amber-400 hover:underline font-medium"
                >
                  Unlock 10,000 chars + localization
                </button>
              )}
            </div>
          </div>
          <button type="submit" disabled={loading || !text.trim()} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white">
            <Languages className="h-4 w-4" />
            <span>{loading ? "Translating..." : "Translate"}</span>
          </button>
        </form>

        {output && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6">
            <MarkdownRenderer content={output} />
          </div>
        )}
      </div>
    </div>
  );
};
