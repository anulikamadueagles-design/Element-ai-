import React, { useEffect, useRef, useState } from "react";
import { apiFetch, getAuthToken, streamStudioImage, streamStudioImageEdit } from "../lib/api";
import { VOICE_PERSONAS, type ChatArtifact, type FileRecord, type ImagePreviewState, type MediaJob, type ResearchReport } from "../types";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { HolographicAIFace } from "./HolographicAIFace";
import {
  ArtifactList,
  ImageLightboxModal,
  LightboxImageData,
  downloadArtifactAsPng,
  formatBytes,
} from "./ChatArtifacts";
import {
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  PhoneOff,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";

// 1. DEEP RESEARCH & SYNTHESIS STUDIO
export const ResearchStudio: React.FC<{ focusId?: string | null }> = ({ focusId }) => {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("deep");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [activeReport, setActiveReport] = useState<ResearchReport | null>(null);

  useEffect(() => {
    apiFetch<{ reports: ResearchReport[] }>("/api/research")
      .then((d) => {
        setReports(d.reports);
        if (focusId) {
          const matched = d.reports.find((r) => r.id === focusId);
          if (matched) {
            setActiveReport(matched);
            return;
          }
        }
        if (d.reports.length > 0) setActiveReport(d.reports[0]);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!focusId || reports.length === 0) return;
    const matched = reports.find((r) => r.id === focusId);
    if (matched) setActiveReport(matched);
  }, [focusId, reports]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{ report: ResearchReport & { plan?: string[] } }>(
        "/api/research/run",
        {
          method: "POST",
          body: JSON.stringify({ query, mode }),
        }
      );
      const normalized: ResearchReport = {
        ...res.report,
        plan_json: JSON.stringify(res.report.plan || []),
        sources_json: res.report.sources_json || "[]",
      };
      setReports((prev) => [normalized, ...prev]);
      setActiveReport(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Research failed");
    } finally {
      setRunning(false);
    }
  };

  const downloadReport = (r: ResearchReport) => {
    const blob = new Blob([`# ${r.query}\n\n${r.report_markdown}`], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `research-${r.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const parsedPlan: string[] = (() => {
    try {
      return JSON.parse(activeReport?.plan_json || "[]");
    } catch {
      return [];
    }
  })();

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight">Deep Research & Synthesis Engine</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Structured multi-step topic decomposition, comparative analysis, technical briefs, and synthesis reports.
          </p>
        </div>

        <form onSubmit={handleRun} className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-5 space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "deep", label: "Deep Research" },
              { id: "quick", label: "Quick Answer" },
              { id: "academic", label: "Academic" },
              { id: "market", label: "Market & Competitor" },
              { id: "technical", label: "Technical Specs" },
              { id: "comparison", label: "Comparison Matrix" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === m.id
                    ? "bg-amber-600 text-white"
                    : "bg-neutral-100 dark:bg-[#08090d] text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter your research question or market analysis prompt..."
              className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-4 py-2.5 text-sm focus:border-neutral-400 dark:focus:border-white/30 focus:outline-none"
            />
            <button
              type="submit"
              disabled={running || !query.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 px-5 py-2.5 text-sm font-semibold whitespace-nowrap"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span>{running ? "Investigating..." : "Run Research"}</span>
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-2">
            <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Research History</h2>
            {reports.length === 0 ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 py-4">No reports generated yet.</p>
            ) : (
              <div className="space-y-2">
                {reports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveReport(r)}
                    className={`w-full text-left rounded-2xl border p-3.5 transition-colors ${
                      activeReport?.id === r.id
                        ? "border-amber-500 bg-amber-50 dark:border-red-500/50 dark:bg-amber-950/30"
                        : "border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] hover:border-neutral-300 dark:hover:border-white/20"
                    }`}
                  >
                    <p className="text-sm font-medium line-clamp-2">{r.query}</p>
                    <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                      <span>{r.mode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{new Date(r.created_at).toLocaleDateString()}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8">
            {activeReport ? (
              <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-5">
                <div className="flex items-start justify-between gap-4 border-b border-neutral-200 dark:border-white/[0.08] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold">{activeReport.query}</h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                      Mode: {activeReport.mode} · {new Date(activeReport.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadReport(activeReport)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/[0.1] px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-white/[0.06] whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export MD</span>
                  </button>
                </div>

                {parsedPlan.length > 0 && (
                  <div className="rounded-lg bg-neutral-50 dark:bg-[#0d0e14] border border-neutral-200 dark:border-white/[0.08] p-4 space-y-2">
                    <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Research Plan Executed</p>
                    <ol className="list-decimal list-inside text-xs space-y-1 text-neutral-700 dark:text-neutral-300">
                      {parsedPlan.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                <MarkdownRenderer content={activeReport.report_markdown} />
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/[0.1] p-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
                Run a query to view a structured research report.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// 2. VISUAL INTELLIGENCE, GENERATION & OCR STUDIO
export const ImageStudio: React.FC<{ focusId?: string | null }> = ({ focusId }) => {
  const [tab, setTab] = useState<"generate" | "edit" | "analyze">("generate");
  const [genPrompt, setGenPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("1:1");
  const [style, setStyle] = useState("photorealistic");
  const [genMode, setGenMode] = useState<"raster" | "vector">("raster");
  const [generating, setGenerating] = useState(false);
  const [previewState, setPreviewState] = useState<ImagePreviewState | null>(null);
  const [latestArtifact, setLatestArtifact] = useState<ChatArtifact | null>(null);
  const [gallery, setGallery] = useState<MediaJob[]>([]);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageData | null>(null);

  // Edit / Remix state
  const [editPrompt, setEditPrompt] = useState("");
  const [editSourceJobId, setEditSourceJobId] = useState<string | null>(null);
  const [editUpload, setEditUpload] = useState<{ base64: string; mimeType: string; name: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editResult, setEditResult] = useState<{ artifact: ChatArtifact; synthesizedPrompt?: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analyzeImages, setAnalyzeImages] = useState<Array<{ base64: string; mimeType: string; name: string }>>([]);
  const [analyzePrompt, setAnalyzePrompt] = useState("Describe objects, extract all visible text, and analyze diagrams or UI layouts.");
  const [analysisOutput, setAnalysisOutput] = useState("");

  useEffect(() => {
    apiFetch<{ images: MediaJob[] }>("/api/media/images")
      .then((d) => setGallery(d.images || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!focusId || gallery.length === 0) return;
    const match = gallery.find((g) => g.id === focusId);
    if (match) {
      setTab("generate");
      try {
        const parsed = JSON.parse(match.output_meta_json || "{}") as { artifact?: ChatArtifact };
        if (parsed.artifact) {
          setLatestArtifact(parsed.artifact);
          setGenPrompt(match.prompt);
        }
      } catch {
        // ignore parse failure
      }
    }
  }, [focusId, gallery]);

  const parseJobArtifact = (job: MediaJob): ChatArtifact | null => {
    try {
      const meta = JSON.parse(job.output_meta_json || "{}") as { artifact?: ChatArtifact };
      return meta.artifact || null;
    } catch {
      return null;
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genPrompt.trim() || generating) return;
    setGenerating(true);
    setError(null);
    setPreviewState({
      kind: "image",
      status: "generating",
      title: genPrompt.trim().slice(0, 80),
      statusText: genMode === "vector" ? "Composing crisp vector artwork..." : "Submitting image job...",
      progressPct: 10,
    });

    try {
      await streamStudioImage(
        { prompt: genPrompt.trim(), aspectRatio, style, mode: genMode },
        {
          onPreview: (p) => setPreviewState(p),
          onDone: ({ job, artifact }) => {
            setLatestArtifact(artifact);
            setGallery((prev) => [job, ...prev]);
            setPreviewState(null);
            setGenerating(false);
          },
          onError: (msg) => {
            setError(msg);
            setPreviewState(null);
            setGenerating(false);
          },
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image generation failed");
      setPreviewState(null);
      setGenerating(false);
    }
  };

  const handleDeleteGalleryItem = async (id: string) => {
    await apiFetch(`/api/media/images/${id}`, { method: "DELETE" }).catch(() => {});
    setGallery((prev) => prev.filter((item) => item.id !== id));
  };

  const readFileAsBase64 = (file: File): Promise<{ base64: string; mimeType: string }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        resolve({ base64: res.split(",")[1] || "", mimeType: file.type || "image/png" });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (analyzeImages.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ analysis: string }>("/api/media/image/analyze", {
        method: "POST",
        body: JSON.stringify({ images: analyzeImages, prompt: analyzePrompt }),
      });
      setAnalysisOutput(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image analysis failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight [text-wrap:balance]">Visual Studio</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Generate photorealistic AI images or crisp SVGs, manage your visual gallery, and run multi-image OCR analysis.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-neutral-100 dark:bg-[#08090d] p-1 border border-neutral-200 dark:border-white/[0.08]">
            {[
              { id: "generate", label: "Generate Image" },
              { id: "edit", label: "Edit / Remix" },
              { id: "analyze", label: "Analyze & OCR" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  tab === t.id
                    ? "bg-amber-600 text-white"
                    : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>}

        {tab === "generate" && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <form
                onSubmit={handleGenerate}
                className="lg:col-span-6 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Image Prompt</label>
                  <textarea
                    rows={4}
                    value={genPrompt}
                    onChange={(e) => setGenPrompt(e.target.value)}
                    placeholder="Describe the subject, lighting, mood, materials, and camera angle..."
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm focus:outline-none focus:border-neutral-400 dark:focus:border-white/25"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">Aspect Ratio</label>
                    <select
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value)}
                      className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                    >
                      <option value="1:1">1:1 Square</option>
                      <option value="16:9">16:9 Landscape</option>
                      <option value="4:3">4:3 Standard</option>
                      <option value="3:4">3:4 Portrait</option>
                      <option value="9:16">9:16 Tall</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">Visual Style</label>
                    <select
                      value={style}
                      onChange={(e) => setStyle(e.target.value)}
                      className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                    >
                      <option value="photorealistic">Photorealistic</option>
                      <option value="cinematic film still">Cinematic</option>
                      <option value="digital illustration">Digital Art</option>
                      <option value="studio product photography">Studio Product</option>
                      <option value="architectural visualization">Architectural</option>
                      <option value="clean technical diagram">Technical Diagram</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">Output Mode</label>
                    <select
                      value={genMode}
                      onChange={(e) => setGenMode(e.target.value as "raster" | "vector")}
                      className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                    >
                      <option value="raster">AI Raster Image</option>
                      <option value="vector">SVG Vector Art</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setGenPrompt(
                        "Matte black hypercar parked on wet Tokyo asphalt under warm neon reflections, 35mm automotive photography"
                      )
                    }
                    className="text-xs text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white underline-offset-4 hover:underline"
                  >
                    Try sample prompt
                  </button>
                  <button
                    type="submit"
                    disabled={generating || !genPrompt.trim()}
                    className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 px-5 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0"
                  >
                    {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
                    <span>{generating ? "Generating..." : "Generate Image"}</span>
                  </button>
                </div>
              </form>

              <div className="lg:col-span-6 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 min-h-[300px] flex flex-col justify-center">
                {previewState ? (
                  <div className="space-y-3">
                    {previewState.svgDataUrl ? (
                      <div className="overflow-hidden rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-white p-2">
                        <img
                          src={previewState.svgDataUrl}
                          alt={previewState.title || "Live preview"}
                          className="w-full max-h-[320px] object-contain mx-auto"
                        />
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-neutral-300 dark:border-white/15 bg-neutral-50 dark:bg-[#0d0e14] p-8 flex flex-col items-center justify-center gap-3 text-center">
                        <Sparkles className="h-6 w-6 animate-pulse text-red-500" />
                        <p className="text-sm font-medium text-neutral-700 dark:text-neutral-200">
                          {previewState.statusText || "Rendering image..."}
                        </p>
                        {typeof previewState.progressPct === "number" && (
                          <div className="w-full max-w-xs h-1.5 rounded-full bg-red-200/60 dark:bg-amber-950/50 overflow-hidden">
                            <div
                              className="h-full bg-red-500 transition-all duration-500"
                              style={{ width: `${Math.max(8, Math.min(100, previewState.progressPct))}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">{previewState.title || "Live Preview"}</span>
                      <span className="tabular-nums">{previewState.progressPct ? `${previewState.progressPct}%` : "Rendering"}</span>
                    </div>
                  </div>
                ) : latestArtifact ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Latest Output</p>
                    <ArtifactList
                      artifacts={[latestArtifact]}
                      onExpandImage={setLightboxImage}
                      onError={setError}
                    />
                  </div>
                ) : (
                  <div className="text-center space-y-2 py-8">
                    <ImageIcon className="h-8 w-8 mx-auto text-neutral-400" />
                    <p className="text-sm font-medium text-neutral-700 dark:text-neutral-200">Ready to render</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
                      Enter a prompt and choose your aspect ratio to generate a downloadable image directly to your gallery.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Saved Gallery */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold">Saved Image Gallery</h2>
                <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                  {gallery.length} image{gallery.length === 1 ? "" : "s"}
                </span>
              </div>

              {gallery.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/[0.1] p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
                  Your generated Visual Studio images will appear here for instant download and reuse.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {gallery.map((job) => {
                    const art = parseJobArtifact(job);
                    const cfg = (() => {
                      try {
                        return JSON.parse(job.config_json || "{}") as { aspectRatio?: string; style?: string };
                      } catch {
                        return {};
                      }
                    })();
                    const imageUrl = art?.fileUrl || job.output_url || "";
                    return (
                      <div
                        key={job.id}
                        className={`rounded-2xl border bg-white dark:bg-[#12141c] overflow-hidden flex flex-col ${
                          focusId === job.id
                            ? "border-amber-500 dark:border-red-500 ring-1 ring-amber-500/30"
                            : "border-neutral-200 dark:border-white/[0.08]"
                        }`}
                      >
                        <div className="relative group/gal aspect-[4/3] bg-neutral-100 dark:bg-[#08090d] flex items-center justify-center overflow-hidden">
                          {imageUrl && (
                            <img
                              src={imageUrl}
                              alt={job.prompt}
                              referrerPolicy="no-referrer"
                              onClick={() =>
                                setLightboxImage({
                                  url: imageUrl,
                                  title: job.prompt,
                                  subtitle: `${job.model_id} · ${new Date(job.created_at).toLocaleDateString()}`,
                                })
                              }
                              className="w-full h-full object-contain cursor-zoom-in"
                            />
                          )}
                          {imageUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  url: imageUrl,
                                  title: job.prompt,
                                  subtitle: `${job.model_id} · ${new Date(job.created_at).toLocaleDateString()}`,
                                })
                              }
                              aria-label="Expand gallery image"
                              className="absolute top-2 right-2 rounded-lg bg-black/60 text-white p-1.5 opacity-0 group-hover/gal:opacity-100 focus:opacity-100 transition-opacity"
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 line-clamp-2">
                              {job.prompt}
                            </p>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
                              {cfg.aspectRatio || "1:1"} · {job.model_id}
                              {art ? ` · ${formatBytes(art.sizeBytes)}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-200/70 dark:border-white/[0.06] text-xs">
                            <div className="flex items-center gap-1.5">
                              {art && (
                                <button
                                  type="button"
                                  onClick={() => downloadArtifactAsPng(art, setError)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1.5 font-medium transition-colors"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>PNG</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setGenPrompt(job.prompt)}
                                className="rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 py-1.5 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/[0.06]"
                              >
                                Reuse
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteGalleryItem(job.id)}
                              aria-label="Delete image"
                              className="p-1.5 text-neutral-400 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "edit" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editPrompt.trim() || editing) return;
                setEditing(true);
                setError(null);
                setEditResult(null);
                setPreviewState({
                  kind: "image",
                  status: "generating",
                  title: editPrompt.trim().slice(0, 72),
                  statusText: "Analyzing reference visual and composing remix...",
                  progressPct: 12,
                });
                await streamStudioImageEdit(
                  {
                    editPrompt: editPrompt.trim(),
                    aspectRatio,
                    style,
                    sourceJobId: editUpload ? null : editSourceJobId,
                    sourceImageBase64: editUpload?.base64,
                    sourceMimeType: editUpload?.mimeType,
                  },
                  {
                    onPreview: (p) => setPreviewState(p),
                    onDone: ({ job, artifact, synthesizedPrompt }) => {
                      setEditResult({ artifact, synthesizedPrompt });
                      setGallery((prev) => [job, ...prev]);
                      setPreviewState(null);
                      setEditing(false);
                    },
                    onError: (msg) => {
                      setError(msg);
                      setPreviewState(null);
                      setEditing(false);
                    },
                  }
                );
              }}
              className="lg:col-span-6 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4"
            >
              <div className="space-y-2">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  Reference Image (upload or select from your gallery)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const data = await readFileAsBase64(f);
                    setEditUpload({ ...data, name: f.name });
                    setEditSourceJobId(null);
                  }}
                  className="block w-full text-xs text-neutral-500 dark:text-neutral-400 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-600 hover:file:bg-red-700 file:text-white file:px-3.5 file:py-1.5 file:text-xs file:font-medium"
                />
                {editUpload && (
                  <div className="flex items-center gap-3 pt-1">
                    <img
                      src={`data:${editUpload.mimeType};base64,${editUpload.base64}`}
                      alt={editUpload.name}
                      referrerPolicy="no-referrer"
                      className="h-16 w-16 rounded-lg object-cover border border-neutral-200 dark:border-white/10"
                    />
                    <button
                      type="button"
                      onClick={() => setEditUpload(null)}
                      className="text-xs text-red-500 hover:underline"
                    >
                      Remove upload
                    </button>
                  </div>
                )}
                {!editUpload && gallery.length > 0 && (
                  <div className="grid grid-cols-5 gap-2 pt-1 max-h-32 overflow-y-auto">
                    {gallery.slice(0, 10).map((job) => {
                      const art = parseJobArtifact(job);
                      if (!art) return null;
                      return (
                        <button
                          key={job.id}
                          type="button"
                          onClick={() => setEditSourceJobId(editSourceJobId === job.id ? null : job.id)}
                          className={`rounded-lg overflow-hidden border-2 transition-colors ${
                            editSourceJobId === job.id
                              ? "border-amber-500"
                              : "border-transparent hover:border-neutral-300 dark:hover:border-white/25"
                          }`}
                        >
                          <img
                            src={art.fileUrl}
                            alt={job.prompt}
                            referrerPolicy="no-referrer"
                            className="h-12 w-full object-cover"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Edit / Remix Instructions</label>
                <textarea
                  rows={3}
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  placeholder="e.g. Change the lighting to golden sunset, add wet street reflections, switch car paint to metallic crimson..."
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                >
                  <option value="1:1">1:1 Square</option>
                  <option value="16:9">16:9 Landscape</option>
                  <option value="4:3">4:3 Standard</option>
                  <option value="3:4">3:4 Portrait</option>
                  <option value="9:16">9:16 Vertical</option>
                </select>
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-2 text-xs"
                >
                  <option value="photorealistic">Photorealistic</option>
                  <option value="cinematic">Cinematic</option>
                  <option value="studio-photography">Studio Photo</option>
                  <option value="digital-art">Digital Art</option>
                  <option value="cyberpunk">Cyberpunk</option>
                  <option value="minimal-vector">Minimal Illustration</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={editing || !editPrompt.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 px-5 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0"
              >
                {editing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>{editing ? "Remixing..." : "Generate Remix"}</span>
              </button>
            </form>

            <div className="lg:col-span-6 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4 min-h-[300px] flex flex-col items-center justify-center">
              {previewState ? (
                <div className="w-full space-y-3 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-red-500 mx-auto" />
                  <p className="text-xs text-neutral-600 dark:text-neutral-300">{previewState.statusText || "Generating remix..."}</p>
                  {typeof previewState.progressPct === "number" && (
                    <div className="w-full max-w-xs mx-auto h-1.5 rounded-full bg-red-200/60 dark:bg-amber-950/50 overflow-hidden">
                      <div className="h-full bg-amber-600 transition-all" style={{ width: `${Math.max(8, previewState.progressPct)}%` }} />
                    </div>
                  )}
                </div>
              ) : editResult ? (
                <div className="w-full space-y-3">
                  <img
                    src={editResult.artifact.fileUrl}
                    alt={editResult.artifact.title}
                    referrerPolicy="no-referrer"
                    onClick={() =>
                      setLightboxImage({
                        url: editResult.artifact.fileUrl,
                        title: editResult.artifact.title,
                        subtitle: editResult.artifact.filename,
                      })
                    }
                    className="w-full max-h-[360px] object-contain rounded-xl border border-neutral-200 dark:border-white/10 cursor-zoom-in"
                  />
                  {editResult.synthesizedPrompt && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Refined prompt: {editResult.synthesizedPrompt}
                    </p>
                  )}
                  <ArtifactList artifacts={[editResult.artifact]} />
                </div>
              ) : (
                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-center">
                  Select a reference image and describe your edits to generate a remixed visual.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === "analyze" && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
            <form onSubmit={handleAnalyze} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Upload 1–4 Images (Photos, Screenshots, Charts, Diagrams)</label>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []).slice(0, 4);
                    const loaded = await Promise.all(
                      files.map(async (f) => ({ ...(await readFileAsBase64(f)), name: f.name }))
                    );
                    setAnalyzeImages(loaded);
                  }}
                  className="block w-full text-xs text-neutral-500 dark:text-neutral-400 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-600 hover:file:bg-red-700 file:text-white file:px-4 file:py-2 file:text-xs file:font-medium"
                />
              </div>

              {analyzeImages.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {analyzeImages.map((img, i) => (
                    <img
                      key={i}
                      src={`data:${img.mimeType};base64,${img.base64}`}
                      alt={img.name}
                      referrerPolicy="no-referrer"
                      className="h-24 w-24 rounded-lg object-cover border border-neutral-200 dark:border-white/[0.1]"
                    />
                  ))}
                </div>
              )}

              <textarea
                rows={2}
                value={analyzePrompt}
                onChange={(e) => setAnalyzePrompt(e.target.value)}
                className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm"
              />

              <button
                type="submit"
                disabled={loading || analyzeImages.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 px-5 py-2 text-sm font-semibold"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Analyze Visuals</span>
              </button>
            </form>

            {analysisOutput && (
              <div className="pt-4 border-t border-neutral-200 dark:border-white/[0.08]">
                <MarkdownRenderer content={analysisOutput} />
              </div>
            )}
          </div>
        )}
      </div>

      <ImageLightboxModal image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
};

// 3. VIDEO SCRIPTING, ANALYSIS & TRANSLATION STUDIO
export const VideoStudio: React.FC<{ userPlan?: string }> = ({ userPlan = "free" }) => {
  const isFree = userPlan === "free";
  const openUpgrade = () => {
    window.dispatchEvent(
      new CustomEvent("ultimate:plan-limit", {
        detail: {
          code: "PLAN_LIMIT",
          feature: "Translate Video & Subtitles",
          requiredPlan: "pro",
          error: "Video Intelligence, transcription, and subtitle translation require ULTIMATE Pro.",
        },
      })
    );
  };
  const [tab, setTab] = useState<"storyboard" | "analyze">("storyboard");
  const [prompt, setPrompt] = useState("");
  const [targetLang, setTargetLang] = useState("English");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storyboardText, setStoryboardText] = useState("");
  const [videoAnalysis, setVideoAnalysis] = useState("");

  const handleStoryboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ storyboard: string }>("/api/media/video/storyboard", {
        method: "POST",
        body: JSON.stringify({ concept: prompt }),
      });
      setStoryboardText(res.storyboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Storyboard failed");
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeVideoFile = async (file: File | undefined) => {
    if (!file) return;
    if (isFree) {
      openUpgrade();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("video", file);
      fd.append("targetLang", targetLang);
      fd.append("task", "Summarize scenes, transcribe spoken audio, translate if non-English, and output timestamped SRT subtitles.");
      const res = await apiFetch<{ analysis: string }>("/api/media/video/analyze", {
        method: "POST",
        body: fd,
      });
      setVideoAnalysis(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Video analysis failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Video Script &amp; Translate Studio</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Shot-by-shot storyboarding, voiceover scripting, multimodal scene analysis, and translated SRT subtitles.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-neutral-100 dark:bg-[#08090d] p-1 border border-neutral-200 dark:border-white/[0.08]">
            {[
              { id: "storyboard", label: "Script & Storyboard", pro: false },
              { id: "analyze", label: "Translate Video & SRT", pro: true },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  tab === t.id ? "bg-amber-600 text-white" : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                {t.pro && isFree && <Lock className="h-3 w-3 shrink-0" />}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>}

        {tab === "storyboard" && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
            <form onSubmit={handleStoryboard} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe your product ad, explainer, or YouTube short concept..."
                className="flex-1 rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-4 py-2.5 text-sm"
              />
              <button type="submit" disabled={loading || !prompt.trim()} className="rounded-lg bg-amber-600 hover:bg-amber-500 px-5 py-2.5 text-sm font-semibold text-white">
                {loading ? "Planning..." : "Generate Storyboard & Script"}
              </button>
            </form>
            {storyboardText && <MarkdownRenderer content={storyboardText} />}
          </div>
        )}

        {tab === "analyze" && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
            {isFree ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-6 space-y-3 text-center">
                <Lock className="h-6 w-6 mx-auto text-amber-600 dark:text-amber-400" />
                <h2 className="font-display text-base font-bold">Video Translation &amp; Subtitle Intelligence is on Pro</h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 max-w-md mx-auto">
                  Upload videos up to 25 MB to summarize scenes, transcribe spoken audio, and export translated timestamped SRT subtitles in 14+ global and Nigerian languages.
                </p>
                <button
                  type="button"
                  onClick={openUpgrade}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 px-5 py-2 text-xs font-semibold"
                >
                  Upgrade to Unlock
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="block text-sm font-medium">
                    Upload Video for Transcription, Translation &amp; SRT Subtitles (up to 25 MB)
                  </label>
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-1.5 text-xs"
                  >
                    {["English", "Yoruba", "Igbo", "Hausa", "Nigerian Pidgin", "French", "Spanish", "Arabic", "Mandarin Chinese", "German", "Portuguese", "Swahili", "Japanese", "Hindi"].map((l) => (
                      <option key={l} value={l}>Subtitles: {l}</option>
                    ))}
                  </select>
                </div>
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => handleAnalyzeVideoFile(e.target.files?.[0])}
                  className="block text-xs text-neutral-500 dark:text-neutral-400 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-600 hover:file:bg-amber-500 file:text-white file:px-4 file:py-2 file:font-medium"
                />
                {loading && <p className="text-sm text-neutral-600 dark:text-neutral-300">Analyzing video frames, audio, and translating subtitles...</p>}
                {videoAnalysis && <MarkdownRenderer content={videoAnalysis} />}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// 4. REAL-TIME VOICE & LIVE TRANSLATION STUDIO
export const VoiceStudio: React.FC = () => {
  const [mode, setMode] = useState<"assistant" | "translate" | "transcribe">("assistant");
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>(VOICE_PERSONAS[1].id);
  const selectedPersona = VOICE_PERSONAS.find((p) => p.id === selectedPersonaId) || VOICE_PERSONAS[1];
  const voiceName = selectedPersona.voiceName;
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [targetLang, setTargetLang] = useState("es");
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [status, setStatus] = useState("Idle");
  const [error, setError] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<Array<{ speaker: string; text: string }>>([]);
  const [ttsInput, setTtsInput] = useState("");
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nextPlayTimeRef = useRef<number>(0);

  const stopSession = () => {
    wsRef.current?.close();
    wsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    inputCtxRef.current?.close();
    outputCtxRef.current?.close();
    setConnected(false);
    setIsAiSpeaking(false);
    setStatus("Disconnected");
  };

  useEffect(() => () => stopSession(), []);

  const playPcm24k = (base64: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime, nextPlayTimeRef.current);
    source.start(startAt);
    nextPlayTimeRef.current = startAt + buffer.duration;
    setIsAiSpeaking(true);
    source.onended = () => {
      if (!outputCtxRef.current || outputCtxRef.current.currentTime >= nextPlayTimeRef.current - 0.05) {
        setIsAiSpeaking(false);
      }
    };
  };

  const startLiveSession = async () => {
    setError(null);
    setStatus("Connecting microphone & Gemini Live...");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextPlayTimeRef.current = outputCtx.currentTime;

      const token = getAuthToken() || "";
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(
        `${proto}//${window.location.host}/ws/live?mode=${mode}&voice=${voiceName}&targetLang=${targetLang}&token=${encodeURIComponent(token)}`
      );
      wsRef.current = ws;

      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.ready) {
          setConnected(true);
          setStatus("Live — Speak naturally");
        }
        if (msg.error) {
          setError(msg.error);
          stopSession();
        }
        if (msg.inputTranscript) {
          setTranscripts((prev) => [...prev, { speaker: "You", text: msg.inputTranscript }]);
        }
        if (msg.outputTranscript) {
          setTranscripts((prev) => [...prev, { speaker: "ULTIMATE AI", text: msg.outputTranscript }]);
        }
        if (msg.audio) {
          playPcm24k(msg.audio);
        }
        if (msg.interrupted) {
          nextPlayTimeRef.current = outputCtx.currentTime;
        }
      };

      ws.onclose = () => {
        setConnected(false);
        setStatus("Session ended");
      };

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (ev) => {
        const channel = ev.inputBuffer.getChannelData(0);
        // Draw waveform visualization
        const canvas = canvasRef.current;
        if (canvas) {
          const c = canvas.getContext("2d");
          if (c) {
            c.clearRect(0, 0, canvas.width, canvas.height);
            c.strokeStyle = "#EF4444";
            c.lineWidth = 2;
            c.beginPath();
            const step = Math.ceil(channel.length / canvas.width);
            for (let x = 0; x < canvas.width; x++) {
              const v = channel[x * step] || 0;
              const y = canvas.height / 2 + v * (canvas.height / 2);
              if (x === 0) c.moveTo(x, y);
              else c.lineTo(x, y);
            }
            c.stroke();
          }
        }

        if (muted || ws.readyState !== WebSocket.OPEN) return;
        const pcm16 = new Int16Array(channel.length);
        for (let i = 0; i < channel.length; i++) {
          const s = Math.max(-1, Math.min(1, channel[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        const bytes = new Uint8Array(pcm16.buffer);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        ws.send(JSON.stringify({ audio: btoa(bin) }));
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : "Microphone permission required for real-time voice.");
      stopSession();
    }
  };

  const handleGenerateTTS = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsInput.trim()) return;
    setError(null);
    try {
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>("/api/voice/tts", {
        method: "POST",
        body: JSON.stringify({
          text: ttsInput,
          voiceName: selectedPersona.voiceName,
          style: selectedPersona.style,
        }),
      });
      setTtsAudioUrl(`data:${res.mimeType};base64,${res.audioBase64}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "TTS failed");
    }
  };

  const handlePreviewVoice = async (personaId: string) => {
    const persona = VOICE_PERSONAS.find((p) => p.id === personaId);
    if (!persona) return;
    setPreviewingId(personaId);
    setError(null);
    try {
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>("/api/voice/preview", {
        method: "POST",
        body: JSON.stringify({
          voiceName: persona.voiceName,
          label: persona.label,
          accent: persona.accent,
          style: persona.style,
        }),
      });
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      await audio.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice preview failed");
    } finally {
      setPreviewingId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Real-Time Voice & Speech Studio</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Hands-free bidirectional voice conversations, live speech translation, real-time transcription, and studio text-to-speech.
          </p>
        </div>

        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>}

        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-neutral-100 dark:bg-[#08090d] p-1">
              {[
                { id: "assistant", label: "Live Assistant" },
                { id: "translate", label: "Live Speech Translation" },
                { id: "transcribe", label: "Live Transcription" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={connected}
                  onClick={() => setMode(m.id as typeof mode)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    mode === m.id ? "bg-amber-600 text-white" : "text-neutral-600 dark:text-neutral-400"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-neutral-500 dark:text-neutral-400">
                Active voice: <strong className="text-neutral-900 dark:text-white">{selectedPersona.label}</strong> ({selectedPersona.accent})
              </span>

              {mode === "translate" && (
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  disabled={connected}
                  className="rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] px-3 py-1.5"
                >
                  <option value="es">Target: Spanish</option>
                  <option value="fr">Target: French</option>
                  <option value="de">Target: German</option>
                  <option value="ar">Target: Arabic</option>
                  <option value="zh">Target: Chinese</option>
                  <option value="pt">Target: Portuguese</option>
                </select>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {VOICE_PERSONAS.map((persona) => (
              <div
                key={persona.id}
                onClick={() => !connected && setSelectedPersonaId(persona.id)}
                className={`rounded-xl border p-3 transition-colors ${
                  connected ? "opacity-75 cursor-not-allowed" : "cursor-pointer"
                } ${
                  selectedPersonaId === persona.id
                    ? "border-amber-500 bg-amber-50 dark:border-red-500/50 dark:bg-amber-950/30"
                    : "border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#0d0e14] hover:border-neutral-300 dark:hover:border-white/20"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{persona.label}</p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {persona.accent} · {persona.gender}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={previewingId !== null}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreviewVoice(persona.id);
                    }}
                    title={`Preview ${persona.label}`}
                    className="p-1.5 rounded-lg border border-neutral-200 dark:border-white/10 hover:bg-amber-600 hover:text-white hover:border-amber-500 transition-colors shrink-0"
                  >
                    {previewingId === persona.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Volume2 className="h-3 w-3" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1.5 line-clamp-1">
                  {persona.description}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#0d0e14] p-6 flex flex-col items-center gap-4">
            <canvas ref={canvasRef} width={520} height={80} className="w-full max-w-lg h-20 rounded bg-neutral-900/90 dark:bg-black/40" />
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{status}</p>
            <div className="flex items-center gap-3">
              {!connected ? (
                <button
                  type="button"
                  onClick={startLiveSession}
                  className="inline-flex items-center gap-2 rounded-full bg-amber-600 hover:bg-amber-500 text-white px-6 py-3 text-sm font-semibold"
                >
                  <Mic className="h-4 w-4" />
                  <span>Start Live Voice</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setMuted(!muted)}
                    className={`inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold ${
                      muted ? "bg-amber-600 text-white" : "bg-neutral-800 text-white"
                    }`}
                  >
                    {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    <span>{muted ? "Unmute" : "Mute"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopSession}
                    className="inline-flex items-center gap-2 rounded-full bg-amber-600 hover:bg-red-500 px-5 py-3 text-sm font-semibold text-white"
                  >
                    <PhoneOff className="h-4 w-4" />
                    <span>End Call</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {transcripts.length > 0 && (
            <div className="space-y-2 max-h-60 overflow-y-auto border-t border-neutral-200 dark:border-white/[0.08] pt-4">
              {transcripts.map((t, i) => (
                <div key={i} className="text-sm">
                  <span className="font-semibold text-neutral-900 dark:text-white">{t.speaker}: </span>
                  <span>{t.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Standalone Studio Text-to-Speech */}
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Text-to-Speech Generator</h2>
            <div className="flex items-center gap-2 text-xs">
              <span>Speed: {ttsSpeed}x</span>
              <input
                type="range"
                min="0.75"
                max="1.5"
                step="0.25"
                value={ttsSpeed}
                onChange={(e) => setTtsSpeed(Number(e.target.value))}
              />
            </div>
          </div>
          <form onSubmit={handleGenerateTTS} className="space-y-3">
            <textarea
              rows={3}
              value={ttsInput}
              onChange={(e) => setTtsInput(e.target.value)}
              placeholder="Enter text to synthesize into natural spoken audio..."
              className="w-full rounded-lg border border-neutral-200 dark:border-white/[0.1] bg-neutral-50 dark:bg-[#0d0e14] p-3 text-sm"
            />
            <button type="submit" disabled={!ttsInput.trim()} className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-semibold text-white">
              <Volume2 className="h-4 w-4" />
              <span>Generate Speech Audio</span>
            </button>
          </form>
          {ttsAudioUrl && (
            <audio
              src={ttsAudioUrl}
              controls
              onLoadedMetadata={(e) => {
                e.currentTarget.playbackRate = ttsSpeed;
              }}
              className="w-full"
            />
          )}
        </div>
      </div>
    </div>
  );
};

// 5. DOCUMENT INTELLIGENCE WORKSPACE
export const DocumentsStudio: React.FC<{ focusId?: string | null }> = ({ focusId }) => {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileRecord | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [task, setTask] = useState("summarize");
  const [question, setQuestion] = useState("");
  const [targetLang, setTargetLang] = useState("English");
  const [analysis, setAnalysis] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runQuickAction = async (action: string) => {
    const ids = checkedIds.length > 0 ? checkedIds : selectedFile ? [selectedFile.id] : [];
    if (ids.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ resultMarkdown: string }>("/api/files/action", {
        method: "POST",
        body: JSON.stringify({ action, fileIds: ids }),
      });
      setAnalysis(res.resultMarkdown);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quick action failed");
    } finally {
      setLoading(false);
    }
  };

  const loadFiles = () => {
    apiFetch<{ files: FileRecord[] }>("/api/files")
      .then((d) => {
        setFiles(d.files);
        if (focusId) {
          const matched = d.files.find((f) => f.id === focusId);
          if (matched) setSelectedFile(matched);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadFiles();
  }, []);

  useEffect(() => {
    if (!focusId || files.length === 0) return;
    const matched = files.find((f) => f.id === focusId);
    if (matched) setSelectedFile(matched);
  }, [focusId, files]);

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList) return;
    setLoading(true);
    setError(null);
    try {
      for (const f of Array.from(fileList)) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await apiFetch<{ file: FileRecord }>("/api/files/upload", { method: "POST", body: fd });
        setFiles((prev) => [res.file, ...prev]);
        setSelectedFile(res.file);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ analysis: string }>(`/api/files/${selectedFile.id}/analyze`, {
        method: "POST",
        body: JSON.stringify({ task, question, targetLanguage: targetLang }),
      });
      setAnalysis(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Document analysis failed");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/files/${id}`, { method: "DELETE" });
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setCheckedIds((prev) => prev.filter((x) => x !== id));
    if (selectedFile?.id === id) setSelectedFile(null);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Document Intelligence &amp; File Hub</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Upload PDF, DOCX, CSV, XLSX, JSON, XML, source code, images, audio, or video (up to 25 MB) for multi-file comparison and AI Q&amp;A.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg bg-accent-solid px-4 py-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="h-4 w-4" />
            <span>Upload Document</span>
            <input type="file" multiple className="hidden" onChange={(e) => handleUpload(e.target.files)} />
          </label>
        </div>

        {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>}

        <div className="rounded-2xl border border-[#e8decb] dark:border-white/10 bg-white dark:bg-[#12141c] p-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            {checkedIds.length > 0 ? `${checkedIds.length} files selected for quick action:` : "Quick actions (active or checked files):"}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "compare", label: "Compare files" },
              { id: "summarise_all", label: "Summarise all" },
              { id: "dates_figures", label: "Dates & figures" },
              { id: "summarise", label: "Summarise" },
              { id: "explain_simply", label: "Explain simply" },
              { id: "study_notes", label: "Study notes" },
            ].map((qa) => (
              <button
                key={qa.id}
                type="button"
                disabled={loading || (checkedIds.length === 0 && !selectedFile)}
                onClick={() => runQuickAction(qa.id)}
                className="rounded-lg bg-accent-soft border border-accent px-2.5 py-1.5 text-xs font-medium text-accent disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {qa.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-2">
            <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Uploaded Documents ({files.length})</h2>
            {files.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#e8decb] dark:border-white/[0.1] p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                Upload documents to compare, summarize, extract dates &amp; figures, or generate study notes.
              </div>
            ) : (
              files.map((f) => (
                <div
                  key={f.id}
                  onClick={() => setSelectedFile(f)}
                  className={`cursor-pointer rounded-2xl border p-3.5 flex items-center justify-between gap-2 transition-colors ${
                    selectedFile?.id === f.id
                      ? "border-accent bg-accent-soft"
                      : "border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checkedIds.includes(f.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleCheck(f.id)}
                      aria-label={`Select ${f.original_name}`}
                      className="rounded accent-amber-500 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{f.original_name}</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">{(f.size_bytes / 1024).toFixed(1)} KB</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(f.id);
                    }}
                    className="p-1.5 text-neutral-400 hover:text-red-400"
                    title="Delete file"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-8">
            {selectedFile || analysis ? (
              <div className="rounded-2xl border border-[#e8decb] dark:border-white/[0.08] bg-white dark:bg-[#12141c] p-6 space-y-4">
                {selectedFile && (
                  <>
                    <div className="flex items-center gap-2 border-b border-[#e8decb] dark:border-white/[0.08] pb-3">
                      <FileText className="h-5 w-5 text-accent" />
                      <h2 className="font-display text-base font-bold truncate">{selectedFile.original_name}</h2>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {[
                        { id: "summarize", label: "Summarize" },
                        { id: "extract_tables", label: "Extract Tables" },
                        { id: "contract", label: "Contract Analysis" },
                        { id: "classify", label: "Classify" },
                        { id: "translate", label: "Translate" },
                        { id: "qa", label: "Custom Q&A" },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTask(t.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                            task === t.id ? "bg-accent-solid" : "bg-[#f0ece3] dark:bg-[#1a1d28] text-neutral-600 dark:text-neutral-300"
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    {task === "translate" && (
                      <input
                        type="text"
                        value={targetLang}
                        onChange={(e) => setTargetLang(e.target.value)}
                        placeholder="Target language (e.g. French, Yoruba, Spanish)"
                        className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
                      />
                    )}

                    {task === "qa" && (
                      <input
                        type="text"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder="Ask a specific question about this document..."
                        className="w-full rounded-lg border border-[#e8decb] dark:border-white/[0.1] bg-[#faf9f6] dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
                      />
                    )}

                    <button
                      type="button"
                      onClick={handleAnalyze}
                      disabled={loading}
                      className="inline-flex items-center gap-2 rounded-lg bg-accent-solid px-5 py-2 text-sm font-semibold"
                    >
                      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>Run Document Intelligence</span>
                    </button>
                  </>
                )}

                {analysis && (
                  <div className="pt-4 border-t border-[#e8decb] dark:border-white/[0.08]">
                    <MarkdownRenderer content={analysis} />
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#e8decb] dark:border-white/[0.1] p-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
                Select or upload a document to begin.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
