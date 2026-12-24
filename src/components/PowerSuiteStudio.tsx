import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../lib/api";
import type { PowerSuiteRun, PowerSuiteTool } from "../types";
import { MarkdownRenderer } from "./MarkdownRenderer";
import {
  Activity,
  AlertTriangle,
  Award,
  Backpack,
  Banknote,
  BarChart3,
  Binary,
  BookMarked,
  BookOpen,
  Boxes,
  Braces,
  Brain,
  Briefcase,
  Building2,
  Calculator,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  ClipboardList,
  Clock,
  Code,
  Coins,
  Compass,
  Copy,
  Cpu,
  Crosshair,
  Database,
  Dices,
  DollarSign,
  Download,
  Dumbbell,
  Eye,
  Feather,
  FileCode,
  FileText,
  FileUser,
  Filter,
  Flag,
  Flame,
  FlaskConical,
  Gamepad2,
  Gauge,
  Gem,
  Gift,
  GitBranch,
  GitCompare,
  GitPullRequest,
  GraduationCap,
  Handshake,
  Headphones,
  Heart,
  HeartHandshake,
  HelpCircle,
  History,
  Hourglass,
  Languages,
  LifeBuoy,
  Lightbulb,
  ListChecks,
  Loader2,
  Magnet,
  Mail,
  Megaphone,
  MessagesSquare,
  Mic,
  Moon,
  Network,
  Newspaper,
  Orbit,
  Palette,
  Pause,
  PenTool,
  Play,
  Presentation,
  Radio,
  Rocket,
  Scale,
  School,
  ScrollText,
  Search,
  SearchCheck,
  Send,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sigma,
  Smile,
  Sparkles,
  Split,
  SunMedium,
  Swords,
  TableProperties,
  Tag,
  Terminal,
  Trash2,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from "lucide-react";

// Web Audio Ambient Synthesizer for live soundscape listening
class AmbientSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: Array<{ stop?: () => void; disconnect: () => void }> = [];
  public isRunning = false;

  private getAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }
    return this.ctx;
  }

  public start(mode: string, volume = 0.25) {
    this.stop();
    try {
      const ctx = this.getAudioContext();
      this.masterGain = ctx.createGain();
      this.masterGain.gain.setValueAtTime(Math.max(0.01, Math.min(1, volume)), ctx.currentTime);
      this.masterGain.connect(ctx.destination);

      if (mode.includes("Binaural") || mode.includes("Theta")) {
        // True Binaural Theta (200 Hz Left, 206 Hz Right)
        const oscL = ctx.createOscillator();
        const oscR = ctx.createOscillator();
        const pannerL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        const pannerR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;

        oscL.type = "sine";
        oscL.frequency.setValueAtTime(200, ctx.currentTime);
        oscR.type = "sine";
        oscR.frequency.setValueAtTime(206, ctx.currentTime);

        if (pannerL && pannerR) {
          pannerL.pan.setValueAtTime(-1, ctx.currentTime);
          pannerR.pan.setValueAtTime(1, ctx.currentTime);
          oscL.connect(pannerL);
          pannerL.connect(this.masterGain);
          oscR.connect(pannerR);
          pannerR.connect(this.masterGain);
        } else {
          oscL.connect(this.masterGain);
          oscR.connect(this.masterGain);
        }

        oscL.start();
        oscR.start();
        this.activeNodes.push(oscL, oscR);
      } else if (mode.includes("Cyberpunk") || mode.includes("Rain")) {
        // Rain Noise Generator via Buffer + Warm Drone
        const bufferSize = ctx.sampleRate * 2;
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        let lastOut = 0.0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          output[i] = (lastOut + 0.02 * white) / 1.02; // Brown noise approximation
          lastOut = output[i];
          output[i] *= 3.5;
        }

        const whiteNoise = ctx.createBufferSource();
        whiteNoise.buffer = noiseBuffer;
        whiteNoise.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(800, ctx.currentTime);

        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(144, ctx.currentTime); // 144 Hz base chord
        const oscGain = ctx.createGain();
        oscGain.gain.setValueAtTime(0.18, ctx.currentTime);

        whiteNoise.connect(filter);
        filter.connect(this.masterGain);
        osc.connect(oscGain);
        oscGain.connect(this.masterGain);

        whiteNoise.start();
        osc.start();
        this.activeNodes.push(whiteNoise, osc);
      } else {
        // Orbital Station Deep Drone / Zen Monastery (432 Hz + 108 Hz Sub)
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();

        osc1.type = "sine";
        osc1.frequency.setValueAtTime(108, ctx.currentTime);
        osc2.type = "triangle";
        osc2.frequency.setValueAtTime(216, ctx.currentTime);

        filter.type = "lowpass";
        filter.frequency.setValueAtTime(500, ctx.currentTime);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(this.masterGain);

        osc1.start();
        osc2.start();
        this.activeNodes.push(osc1, osc2);
      }

      this.isRunning = true;
    } catch {
      this.isRunning = false;
    }
  }

  public setVolume(vol: number) {
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setValueAtTime(Math.max(0.01, Math.min(1, vol)), this.ctx.currentTime);
    }
  }

  public stop() {
    for (const node of this.activeNodes) {
      try {
        if (node.stop) node.stop();
        node.disconnect();
      } catch {
        // ignore node teardown
      }
    }
    this.activeNodes = [];
    this.isRunning = false;
  }
}

const soundEngine = new AmbientSoundEngine();

const TOOL_ICONS: Record<string, React.ReactNode> = {
  // Original 10
  slides: <Presentation className="h-4 w-4 shrink-0" />,
  legal: <Scale className="h-4 w-4 shrink-0" />,
  resume: <FileUser className="h-4 w-4 shrink-0" />,
  interview: <MessagesSquare className="h-4 w-4 shrink-0" />,
  pitch: <Rocket className="h-4 w-4 shrink-0" />,
  repurpose: <Share2 className="h-4 w-4 shrink-0" />,
  meeting: <ClipboardList className="h-4 w-4 shrink-0" />,
  diagram: <GitBranch className="h-4 w-4 shrink-0" />,
  math: <Sigma className="h-4 w-4 shrink-0" />,
  seo: <SearchCheck className="h-4 w-4 shrink-0" />,

  // Tools 11-40
  competitor: <Crosshair className="h-4 w-4 shrink-0" />,
  email_campaign: <Mail className="h-4 w-4 shrink-0" />,
  policy: <ShieldCheck className="h-4 w-4 shrink-0" />,
  rfp: <Briefcase className="h-4 w-4 shrink-0" />,
  financial_model: <Coins className="h-4 w-4 shrink-0" />,
  customer_support: <Headphones className="h-4 w-4 shrink-0" />,
  podcast_script: <Mic className="h-4 w-4 shrink-0" />,
  ad_copy: <Megaphone className="h-4 w-4 shrink-0" />,
  press_release: <Newspaper className="h-4 w-4 shrink-0" />,
  course_creator: <GraduationCap className="h-4 w-4 shrink-0" />,
  newsletter: <Send className="h-4 w-4 shrink-0" />,
  brand_voice: <Palette className="h-4 w-4 shrink-0" />,
  regex: <Code className="h-4 w-4 shrink-0" />,
  sql_query: <Database className="h-4 w-4 shrink-0" />,
  api_docs: <FileCode className="h-4 w-4 shrink-0" />,
  docker_k8s: <Boxes className="h-4 w-4 shrink-0" />,
  security_audit: <ShieldAlert className="h-4 w-4 shrink-0" />,
  cron_worker: <Clock className="h-4 w-4 shrink-0" />,
  literature_review: <BookOpen className="h-4 w-4 shrink-0" />,
  survey_designer: <ListChecks className="h-4 w-4 shrink-0" />,
  grant_proposal: <Award className="h-4 w-4 shrink-0" />,
  data_cleaner: <Filter className="h-4 w-4 shrink-0" />,
  stat_analysis: <BarChart3 className="h-4 w-4 shrink-0" />,
  executive_brief: <Building2 className="h-4 w-4 shrink-0" />,
  negotiation: <Handshake className="h-4 w-4 shrink-0" />,
  habit_coach: <Activity className="h-4 w-4 shrink-0" />,
  recipe_chef: <Utensils className="h-4 w-4 shrink-0" />,
  travel_planner: <Compass className="h-4 w-4 shrink-0" />,
  language_tutor: <Languages className="h-4 w-4 shrink-0" />,
  decision_matrix: <GitCompare className="h-4 w-4 shrink-0" />,

  // Out-of-the-Box 50 New Tools (41-90)
  dream_decoder: <Moon className="h-4 w-4 shrink-0" />,
  sci_fi_world: <Orbit className="h-4 w-4 shrink-0" />,
  soundscape: <Volume2 className="h-4 w-4 shrink-0" />,
  time_traveler: <Hourglass className="h-4 w-4 shrink-0" />,
  socratic_adversary: <Swords className="h-4 w-4 shrink-0" />,
  cinematic_storyboard: <Clapperboard className="h-4 w-4 shrink-0" />,
  mythology_forge: <Flame className="h-4 w-4 shrink-0" />,
  comedy_roast: <Smile className="h-4 w-4 shrink-0" />,
  poetic_alchemist: <Feather className="h-4 w-4 shrink-0" />,
  dystopia_utopia: <Eye className="h-4 w-4 shrink-0" />,
  cognitive_bias: <Brain className="h-4 w-4 shrink-0" />,
  feynman_technique: <Lightbulb className="h-4 w-4 shrink-0" />,
  mental_models: <Binary className="h-4 w-4 shrink-0" />,
  speed_reading_digest: <Zap className="h-4 w-4 shrink-0" />,
  memory_palace: <Sparkles className="h-4 w-4 shrink-0" />,
  emotional_reframer: <HeartHandshake className="h-4 w-4 shrink-0" />,
  polymath_curator: <Sparkles className="h-4 w-4 shrink-0" />,
  deep_work_planner: <Shield className="h-4 w-4 shrink-0" />,
  argument_mapper: <Split className="h-4 w-4 shrink-0" />,
  sleep_chronotype: <SunMedium className="h-4 w-4 shrink-0" />,
  boardroom_sim: <Users className="h-4 w-4 shrink-0" />,
  first_100_days: <Flag className="h-4 w-4 shrink-0" />,
  pricing_psychology: <Tag className="h-4 w-4 shrink-0" />,
  crisis_pr: <AlertTriangle className="h-4 w-4 shrink-0" />,
  fundraising_memo: <Banknote className="h-4 w-4 shrink-0" />,
  executive_ghostwriter: <PenTool className="h-4 w-4 shrink-0" />,
  job_offer_matrix: <Calculator className="h-4 w-4 shrink-0" />,
  influence_audit: <Magnet className="h-4 w-4 shrink-0" />,
  zero_to_one: <Compass className="h-4 w-4 shrink-0" />,
  talent_hunter: <FileUser className="h-4 w-4 shrink-0" />,
  agent_architect: <Cpu className="h-4 w-4 shrink-0" />,
  microservices_split: <Network className="h-4 w-4 shrink-0" />,
  database_schema_3d: <TableProperties className="h-4 w-4 shrink-0" />,
  perf_optimizer: <Gauge className="h-4 w-4 shrink-0" />,
  smart_contract: <Gem className="h-4 w-4 shrink-0" />,
  cli_builder: <Terminal className="h-4 w-4 shrink-0" />,
  graphql_architect: <Share2 className="h-4 w-4 shrink-0" />,
  webrtc_live: <Radio className="h-4 w-4 shrink-0" />,
  git_troubleshooter: <GitPullRequest className="h-4 w-4 shrink-0" />,
  api_payload_generator: <Braces className="h-4 w-4 shrink-0" />,
  game_designer: <Gamepad2 className="h-4 w-4 shrink-0" />,
  socratic_dating: <Heart className="h-4 w-4 shrink-0" />,
  personal_manifesto: <ScrollText className="h-4 w-4 shrink-0" />,
  budget_cashflow: <DollarSign className="h-4 w-4 shrink-0" />,
  fitness_hypertrophy: <Dumbbell className="h-4 w-4 shrink-0" />,
  book_club_guide: <BookMarked className="h-4 w-4 shrink-0" />,
  interior_spatial: <Palette className="h-4 w-4 shrink-0" />,
  gift_concierge: <Gift className="h-4 w-4 shrink-0" />,
  crisis_prep: <LifeBuoy className="h-4 w-4 shrink-0" />,
  eulogy_tribute: <Feather className="h-4 w-4 shrink-0" />,

  // Education & Schooling (Teachers, Students & Parents) (91-105)
  lesson_plan: <School className="h-4 w-4 shrink-0" />,
  rubric_builder: <CheckSquare className="h-4 w-4 shrink-0" />,
  iep_accommodations: <HeartHandshake className="h-4 w-4 shrink-0" />,
  substitute_plan: <ClipboardList className="h-4 w-4 shrink-0" />,
  class_behavior: <Users className="h-4 w-4 shrink-0" />,
  essay_thesis: <PenTool className="h-4 w-4 shrink-0" />,
  study_flashcards: <Zap className="h-4 w-4 shrink-0" />,
  college_essay: <GraduationCap className="h-4 w-4 shrink-0" />,
  science_fair: <FlaskConical className="h-4 w-4 shrink-0" />,
  lab_report: <FileText className="h-4 w-4 shrink-0" />,
  parent_conference: <HelpCircle className="h-4 w-4 shrink-0" />,
  report_card_explainer: <Award className="h-4 w-4 shrink-0" />,
  bedtime_story: <Moon className="h-4 w-4 shrink-0" />,
  homework_coach: <Backpack className="h-4 w-4 shrink-0" />,
  college_funding: <DollarSign className="h-4 w-4 shrink-0" />,
};

const CATEGORIES = [
  "All",
  "Education",
  "Creative",
  "Strategy",
  "Business",
  "Technical",
  "Research",
  "Productivity",
  "Career",
] as const;
type CategoryFilter = (typeof CATEGORIES)[number];

function triggerTextDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugifyFilename(title: string, ext: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${clean || "power-suite-output"}${ext}`;
}

export function PowerSuiteStudio() {
  const [tools, setTools] = useState<PowerSuiteTool[]>([]);
  const [runs, setRuns] = useState<PowerSuiteRun[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [category, setCategory] = useState<CategoryFilter>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedToolId, setSelectedToolId] = useState<string>("slides");

  const [primaryInput, setPrimaryInput] = useState("");
  const [secondaryInput, setSecondaryInput] = useState("");
  const [optionValue, setOptionValue] = useState("");

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<PowerSuiteRun | null>(null);

  // Slide Deck state
  const [slideIndex, setSlideIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(true);
  const [slideViewMode, setSlideViewMode] = useState<"deck" | "markdown">("deck");

  // History state
  const [historyScope, setHistoryScope] = useState<"tool" | "all">("all");
  const [copied, setCopied] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Live Soundscape Audio Player state
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.3);
  const [audioPreset, setAudioPreset] = useState("Cyberpunk Rain & Low-Fi");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [catalogRes, runsRes] = await Promise.all([
          apiFetch<{ tools: PowerSuiteTool[] }>("/api/suite/catalog"),
          apiFetch<{ runs: PowerSuiteRun[] }>("/api/suite/runs"),
        ]);
        if (cancelled) return;
        const loadedTools = catalogRes.tools || [];
        setTools(loadedTools);
        setRuns(runsRes.runs || []);
        if (loadedTools.length > 0) {
          const first = loadedTools[0];
          setSelectedToolId(first.id);
          setOptionValue(first.options?.[0] || "");
        }
        if ((runsRes.runs || []).length > 0) {
          setActiveRun(runsRes.runs[0]);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load AI Power Suite.");
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    })();
    return () => {
      cancelled = true;
      soundEngine.stop();
    };
  }, []);

  const selectedTool = useMemo(
    () => tools.find((t) => t.id === selectedToolId) || tools[0] || null,
    [tools, selectedToolId]
  );

  const filteredTools = useMemo(() => {
    let list = category === "All" ? tools : tools.filter((t) => t.category === category);
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.tagline.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q)
      );
    }
    return list;
  }, [tools, category, searchQuery]);

  const visibleHistory = useMemo(
    () => (historyScope === "all" ? runs : runs.filter((r) => r.tool_id === selectedTool?.id)),
    [runs, historyScope, selectedTool]
  );

  const handleSelectTool = (tool: PowerSuiteTool) => {
    setSelectedToolId(tool.id);
    setOptionValue(tool.options?.[0] || "");
    setError(null);
    const matchingRun = runs.find((r) => r.tool_id === tool.id);
    if (matchingRun) {
      setActiveRun(matchingRun);
      setSlideIndex(0);
      setSlideViewMode("deck");
    }
  };

  const handleSurpriseMe = () => {
    if (tools.length === 0) return;
    const randomIndex = Math.floor(Math.random() * tools.length);
    const randomTool = tools[randomIndex];
    setSelectedToolId(randomTool.id);
    setCategory("All");
    setSearchQuery("");
    setError(null);

    if (randomTool.samplePrompt) {
      setPrimaryInput(randomTool.samplePrompt.primary);
      setSecondaryInput(randomTool.samplePrompt.secondary || "");
    }
    if (randomTool.options && randomTool.options.length > 0) {
      setOptionValue(randomTool.options[0]);
    }
  };

  const handleToggleSoundscape = (preset?: string) => {
    const target = preset || audioPreset;
    if (audioPlaying) {
      soundEngine.stop();
      setAudioPlaying(false);
    } else {
      soundEngine.start(target, audioVolume);
      setAudioPreset(target);
      setAudioPlaying(true);
    }
  };

  const handleVolumeChange = (newVol: number) => {
    setAudioVolume(newVol);
    soundEngine.setVolume(newVol);
  };

  const handleRunTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTool || running) return;
    if (!primaryInput.trim()) {
      setError(`${selectedTool.primaryLabel} is required.`);
      return;
    }

    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{ run: PowerSuiteRun }>("/api/suite/run", {
        method: "POST",
        body: JSON.stringify({
          toolId: selectedTool.id,
          primaryInput: primaryInput.trim(),
          secondaryInput: secondaryInput.trim(),
          option: optionValue || selectedTool.options?.[0] || "",
        }),
      });
      setActiveRun(res.run);
      setRuns((prev) => [res.run, ...prev.filter((r) => r.id !== res.run.id)].slice(0, 50));
      setSlideIndex(0);
      setSlideViewMode("deck");

      // If user ran the soundscape tool, automatically trigger ambient synth preview!
      if (selectedTool.id === "soundscape" && !audioPlaying) {
        soundEngine.start(optionValue || "Cyberpunk Rain & Low-Fi", audioVolume);
        setAudioPlaying(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run tool. Please try again.");
    } finally {
      setRunning(false);
    }
  };

  const handleOpenRun = (run: PowerSuiteRun) => {
    setActiveRun(run);
    setSelectedToolId(run.tool_id);
    setPrimaryInput(run.inputs?.primaryInput || "");
    setSecondaryInput(run.inputs?.secondaryInput || "");
    const t = tools.find((x) => x.id === run.tool_id);
    setOptionValue(run.inputs?.option || t?.options?.[0] || "");
    setSlideIndex(0);
    setSlideViewMode("deck");
    setError(null);
  };

  const handleDeleteRun = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (deletingId) return;
    setDeletingId(id);
    try {
      await apiFetch(`/api/suite/runs/${encodeURIComponent(id)}`, { method: "DELETE" });
      setRuns((prev) => prev.filter((r) => r.id !== id));
      if (activeRun?.id === id) {
        const next = runs.find((r) => r.id !== id) || null;
        setActiveRun(next);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete saved run.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!activeRun?.output_markdown) return;
    try {
      await navigator.clipboard.writeText(activeRun.output_markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Clipboard access denied.");
    }
  };

  const toolNameMap = useMemo(() => new Map(tools.map((t) => [t.id, t.name])), [tools]);
  const slides = activeRun?.tool_id === "slides" ? activeRun.meta?.slides || [] : [];
  const currentSlide = slides.length > 0 ? slides[Math.min(slideIndex, slides.length - 1)] : null;
  const activeSvgUri = activeRun?.tool_id === "diagram" ? activeRun.meta?.svgDataUri : undefined;

  if (loadingCatalog) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-sm text-neutral-500 dark:text-neutral-400">
        <Loader2 className="h-4 w-4 animate-spin mr-2 text-amber-500" />
        Loading AI Power Suite…
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#faf9f6] dark:bg-[#0b0d13] text-[#2c2620] dark:text-neutral-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Header with Tool Count and Surprise Me CTA */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#e8decb] dark:border-neutral-800/80 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-[11px] font-mono uppercase tracking-[0.18em]">
              <Wand2 className="h-3.5 w-3.5" />
              <span>105 Out-Of-The-Box Specialized Workspaces</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">AI Power Suite</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-2xl">
              105 mind-expanding AI tools across Education (Teachers, Students &amp; Parents), Creative Labs, Strategy, Deep Tech, Science, and Human Potential.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleSurpriseMe}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500/20 via-amber-400/15 to-amber-500/10 hover:from-amber-500/30 hover:to-amber-400/25 border border-amber-500/40 text-xs font-semibold text-[#2c2620] dark:text-amber-300 transition-all shadow-sm"
              title="Pick a random brilliant tool and prompt"
            >
              <Dices className="h-3.5 w-3.5 text-amber-500 animate-spin-slow" />
              <span>Surprise Me</span>
            </button>
            <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#12141c] border border-[#e8decb] dark:border-neutral-800 text-xs font-mono tabular-nums">
              <span className="text-amber-600 dark:text-amber-400 font-semibold">{tools.length}</span>{" "}
              <span className="text-neutral-500 dark:text-neutral-400">tools</span>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#12141c] border border-[#e8decb] dark:border-neutral-800 text-xs font-mono tabular-nums">
              <span className="text-amber-600 dark:text-amber-400 font-semibold">{runs.length}</span>{" "}
              <span className="text-neutral-500 dark:text-neutral-400">saved</span>
            </div>
          </div>
        </header>

        {/* Ambient Synthesizer Interactive Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500/10 via-[#151823]/80 to-amber-950/20 border border-amber-500/30 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => handleToggleSoundscape()}
              className={`p-1.5 rounded-lg flex items-center justify-center transition-all ${
                audioPlaying
                  ? "bg-amber-400 text-neutral-950 shadow-md animate-pulse"
                  : "bg-white dark:bg-[#12141c] text-neutral-700 dark:text-neutral-300 border border-[#e8decb] dark:border-neutral-700 hover:border-amber-400"
              }`}
              title={audioPlaying ? "Pause Audio" : "Play Live Ambient Soundscape"}
            >
              {audioPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
            </button>
            <div className="min-w-0">
              <span className="font-semibold text-[#2c2620] dark:text-neutral-100 flex items-center gap-1.5 truncate">
                <span>{audioPreset}</span>
                {audioPlaying && (
                  <span className="flex items-center gap-0.5 h-2.5">
                    <span className="w-0.5 h-2 bg-amber-400 animate-pulse" />
                    <span className="w-0.5 h-3 bg-amber-400 animate-pulse delay-75" />
                    <span className="w-0.5 h-1.5 bg-amber-400 animate-pulse delay-150" />
                  </span>
                )}
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 block truncate">
                Web Audio Acoustic Synthesizer · Live In-Browser Binaural Atmosphere
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5">
              {["Cyberpunk Rain & Low-Fi", "Binaural Theta Focus (6 Hz)", "Orbital Station Deep Drone"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleToggleSoundscape(preset)}
                  className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                    audioPreset === preset && audioPlaying
                      ? "bg-amber-400 text-neutral-950 font-semibold"
                      : "bg-white/80 dark:bg-neutral-800/80 text-neutral-600 dark:text-neutral-300 hover:text-amber-500"
                  }`}
                >
                  {preset.split(" ")[0]}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 pl-2 border-l border-[#e8decb] dark:border-neutral-800">
              <button
                type="button"
                onClick={() => handleVolumeChange(audioVolume === 0 ? 0.25 : 0)}
                aria-label="Toggle mute"
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
              >
                {audioVolume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={audioVolume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                aria-label="Soundscape volume"
                className="w-16 h-1 accent-amber-400 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Category Filter Tabs & Fast Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap border ${
                    active
                      ? "bg-amber-400 text-neutral-950 border-amber-300 font-semibold"
                      : "bg-white dark:bg-[#12141c] border-[#e8decb] dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-amber-500/50"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[240px] max-w-xs shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 105 AI tools..."
              className="w-full pl-8 pr-8 py-1.5 rounded-lg text-xs bg-white dark:bg-[#12141c] border border-[#e8decb] dark:border-neutral-800 focus:border-amber-400 focus:outline-none placeholder:text-neutral-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Tool Selector Grid */}
        {filteredTools.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-[#e8decb] dark:border-neutral-800 space-y-2">
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              No AI tools match &ldquo;{searchQuery}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setCategory("All");
              }}
              className="text-xs text-amber-600 dark:text-amber-400 font-semibold hover:underline"
            >
              Reset filters &amp; show all 105 tools
            </button>
          </div>
        ) : (
          <section aria-label="Power Suite Tools" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
            {filteredTools.map((tool) => {
              const active = selectedTool?.id === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => handleSelectTool(tool)}
                  className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                    active
                      ? "bg-gradient-to-br from-amber-500/15 via-amber-400/5 to-white dark:from-amber-950/45 dark:via-[#151823] dark:to-[#12141c] border-amber-400 shadow-sm"
                      : "bg-white dark:bg-[#12141c] border-[#e8decb] dark:border-neutral-800/90 hover:border-amber-500/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`p-1.5 rounded-lg border ${
                        active
                          ? "bg-amber-400 text-neutral-950 border-amber-300"
                          : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                      }`}
                    >
                      {TOOL_ICONS[tool.id] || <Sparkles className="h-4 w-4 shrink-0" />}
                    </span>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      {tool.category}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#2c2620] dark:text-neutral-100 leading-snug">
                      {tool.name}
                    </div>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                      {tool.tagline}
                    </p>
                  </div>
                </button>
              );
            })}
          </section>
        )}

        {/* Main Workspace Split */}
        {selectedTool && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Dynamic Form + Saved History */}
            <div className="lg:col-span-5 space-y-5">
              <form
                onSubmit={handleRunTool}
                className="bg-white dark:bg-[#12141c] border border-[#e8decb] dark:border-neutral-800 rounded-2xl p-5 space-y-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2.5 pb-3 border-b border-[#e8decb]/70 dark:border-neutral-800/80">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="p-2 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25">
                      {TOOL_ICONS[selectedTool.id] || <Sparkles className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold truncate">{selectedTool.name}</h2>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        {selectedTool.tagline}
                      </p>
                    </div>
                  </div>

                  {selectedTool.samplePrompt && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrimaryInput(selectedTool.samplePrompt!.primary);
                        setSecondaryInput(selectedTool.samplePrompt!.secondary || "");
                      }}
                      className="px-2 py-1 rounded-md text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 border border-amber-500/20 shrink-0"
                    >
                      Use Sample
                    </button>
                  )}
                </div>

                {selectedTool.options && selectedTool.options.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {selectedTool.optionLabel || "Mode"}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {selectedTool.options.map((opt) => {
                        const isPicked = optionValue === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setOptionValue(opt)}
                            className={`px-2.5 py-2 rounded-lg text-xs border text-left transition-colors truncate ${
                              isPicked
                                ? "bg-amber-400 text-neutral-950 border-amber-300 font-semibold"
                                : "bg-[#faf9f6] dark:bg-[#0d0e14] border-[#e8decb] dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-amber-500/50"
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {selectedTool.primaryLabel}
                  </label>
                  <textarea
                    value={primaryInput}
                    onChange={(e) => setPrimaryInput(e.target.value)}
                    placeholder={selectedTool.primaryPlaceholder}
                    rows={5}
                    className="w-full rounded-xl bg-[#faf9f6] dark:bg-[#0d0e14] border border-[#e8decb] dark:border-neutral-800 focus:border-amber-400 focus:outline-none px-3.5 py-2.5 text-sm leading-relaxed resize-y"
                  />
                </div>

                {selectedTool.secondaryLabel && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {selectedTool.secondaryLabel}
                    </label>
                    <textarea
                      value={secondaryInput}
                      onChange={(e) => setSecondaryInput(e.target.value)}
                      placeholder={selectedTool.secondaryPlaceholder}
                      rows={3}
                      className="w-full rounded-xl bg-[#faf9f6] dark:bg-[#0d0e14] border border-[#e8decb] dark:border-neutral-800 focus:border-amber-400 focus:outline-none px-3.5 py-2.5 text-sm leading-relaxed resize-y"
                    />
                  </div>
                )}

                {error && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={running}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-neutral-950 font-semibold text-sm py-2.5 px-4 transition-colors shadow-sm"
                >
                  {running ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Generating with {selectedTool.name}…</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      <span>Run {selectedTool.name}</span>
                    </>
                  )}
                </button>
              </form>

              {/* Saved Run History */}
              <section className="bg-white dark:bg-[#12141c] border border-[#e8decb] dark:border-neutral-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <History className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Saved History</span>
                    <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                      ({visibleHistory.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setHistoryScope("all")}
                      className={`px-2 py-1 rounded text-[11px] font-medium ${
                        historyScope === "all"
                          ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                          : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryScope("tool")}
                      className={`px-2 py-1 rounded text-[11px] font-medium ${
                        historyScope === "tool"
                          ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                          : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                      }`}
                    >
                      This tool
                    </button>
                  </div>
                </div>

                {visibleHistory.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 py-4 text-center">
                    No saved runs yet. Run any tool above to save it automatically.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {visibleHistory.map((item) => {
                      const isActive = activeRun?.id === item.id;
                      return (
                        <div
                          key={item.id}
                          onClick={() => handleOpenRun(item)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleOpenRun(item);
                            }
                          }}
                          className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
                            isActive
                              ? "bg-amber-500/10 border-amber-400/60"
                              : "bg-[#faf9f6] dark:bg-[#0d0e14] border-[#e8decb]/80 dark:border-neutral-800/80 hover:border-amber-500/40"
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="text-amber-600 dark:text-amber-400 shrink-0">
                              {TOOL_ICONS[item.tool_id] || <FileText className="h-3.5 w-3.5" />}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{item.title}</div>
                              <div className="text-[10px] text-neutral-500 truncate">
                                {toolNameMap.get(item.tool_id) || item.tool_id} ·{" "}
                                {new Date(item.created_at).toLocaleDateString()}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteRun(item.id, e)}
                            disabled={deletingId === item.id}
                            aria-label="Delete saved run"
                            className="p-1 rounded-md text-neutral-400 hover:text-rose-500 hover:bg-rose-500/10 opacity-70 group-hover:opacity-100 transition-colors shrink-0"
                          >
                            {deletingId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Right: Output Studio */}
            <div className="lg:col-span-7 bg-white dark:bg-[#12141c] border border-[#e8decb] dark:border-neutral-800 rounded-2xl overflow-hidden shadow-sm min-h-[480px] flex flex-col">
              {/* Output Header Bar */}
              <div className="px-5 py-3.5 border-b border-[#e8decb] dark:border-neutral-800/90 flex flex-wrap items-center justify-between gap-3 bg-[#f5f2eb]/70 dark:bg-[#0d0e14]/70">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    {activeRun ? toolNameMap.get(activeRun.tool_id) || activeRun.tool_id : selectedTool.name}
                    {activeRun?.meta?.option ? ` · ${activeRun.meta.option}` : ""}
                  </div>
                  <h3 className="text-sm font-semibold truncate">
                    {activeRun ? activeRun.title : "Output Preview"}
                  </h3>
                </div>

                {activeRun && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {slides.length > 0 && (
                      <div className="flex items-center rounded-lg border border-[#e8decb] dark:border-neutral-700 overflow-hidden mr-1">
                        <button
                          type="button"
                          onClick={() => setSlideViewMode("deck")}
                          className={`px-2.5 py-1 text-[11px] font-medium ${
                            slideViewMode === "deck"
                              ? "bg-amber-400 text-neutral-950 font-semibold"
                              : "text-neutral-600 dark:text-neutral-300"
                          }`}
                        >
                          Deck
                        </button>
                        <button
                          type="button"
                          onClick={() => setSlideViewMode("markdown")}
                          className={`px-2.5 py-1 text-[11px] font-medium ${
                            slideViewMode === "markdown"
                              ? "bg-amber-400 text-neutral-950 font-semibold"
                              : "text-neutral-600 dark:text-neutral-300"
                          }`}
                        >
                          Outline
                        </button>
                      </div>
                    )}

                    {activeRun.meta?.htmlExport && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerTextDownload(
                            activeRun.meta!.htmlExport!,
                            activeRun.meta?.htmlFilename || slugifyFilename(activeRun.title, ".html"),
                            "text/html;charset=utf-8"
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-neutral-950 text-xs font-semibold transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>HTML Deck</span>
                      </button>
                    )}

                    {activeRun.meta?.svgMarkup && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerTextDownload(
                            activeRun.meta!.svgMarkup!,
                            activeRun.meta?.svgFilename || slugifyFilename(activeRun.title, ".svg"),
                            "image/svg+xml;charset=utf-8"
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-neutral-950 text-xs font-semibold transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download SVG</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#e8decb] dark:border-neutral-700 hover:border-amber-400 text-xs font-medium transition-colors"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? "Copied" : "Copy"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        triggerTextDownload(
                          activeRun.output_markdown,
                          slugifyFilename(activeRun.title, ".md"),
                          "text/markdown;charset=utf-8"
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#e8decb] dark:border-neutral-700 hover:border-amber-400 text-xs font-medium transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>.md</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Output Body */}
              <div className="flex-1 p-5 overflow-y-auto">
                {running ? (
                  <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center gap-3 text-neutral-500 dark:text-neutral-400">
                    <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
                    <div className="text-sm font-medium text-[#2c2620] dark:text-neutral-200">
                      Running {selectedTool.name}…
                    </div>
                    <p className="text-xs max-w-sm">
                      Synthesizing intelligence across deep models and saving straight to your history.
                    </p>
                  </div>
                ) : !activeRun ? (
                  <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center gap-3 text-neutral-500 dark:text-neutral-400">
                    <span className="p-3 rounded-2xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
                      {TOOL_ICONS[selectedTool.id] || <Sparkles className="h-6 w-6" />}
                    </span>
                    <div className="text-sm font-semibold text-[#2c2620] dark:text-neutral-200">
                      Ready to run {selectedTool.name}
                    </div>
                    <p className="text-xs max-w-md leading-relaxed">
                      Fill in your prompt on the left (or click &ldquo;Use Sample&rdquo; or &ldquo;Surprise Me&rdquo;) and hit Run. Every output is structured, high-signal, and saved automatically.
                    </p>
                  </div>
                ) : activeSvgUri ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-neutral-800 bg-[#0e1018] p-3 overflow-auto flex items-center justify-center">
                      <img
                        src={activeSvgUri}
                        alt={activeRun.title}
                        className="max-w-full h-auto rounded-lg"
                      />
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 flex items-center justify-between gap-2">
                      <span>Sanitized vector SVG diagram — safe to download and embed anywhere.</span>
                    </div>
                  </div>
                ) : slides.length > 0 && currentSlide && slideViewMode === "deck" ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-[#0e1018] border border-neutral-800 p-6 sm:p-8 text-neutral-100 min-h-[300px] flex flex-col justify-between shadow-inner">
                      <div className="space-y-4">
                        <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-widest text-amber-400 tabular-nums">
                          <span>{activeRun.meta?.deckTitle || activeRun.title}</span>
                          <span>
                            Slide {slideIndex + 1} / {slides.length}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          <h4 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                            {currentSlide.title}
                          </h4>
                          {currentSlide.subtitle && (
                            <p className="text-sm text-amber-300/90 font-medium">{currentSlide.subtitle}</p>
                          )}
                        </div>
                        <ul className="space-y-2.5 pt-2 text-sm text-neutral-200 leading-relaxed list-disc pl-5">
                          {(currentSlide.bullets || []).map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      </div>

                      {currentSlide.notes && (
                        <div className="mt-6 pt-3 border-t border-neutral-800">
                          <button
                            type="button"
                            onClick={() => setShowNotes((v) => !v)}
                            className="text-[11px] font-mono uppercase tracking-wider text-neutral-400 hover:text-amber-300"
                          >
                            {showNotes ? "Hide Speaker Notes" : "Show Speaker Notes"}
                          </button>
                          {showNotes && (
                            <p className="mt-1.5 text-xs text-neutral-400 leading-relaxed">
                              {currentSlide.notes}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Slide Navigation */}
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
                        disabled={slideIndex === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e8decb] dark:border-neutral-700 disabled:opacity-40 text-xs font-medium hover:border-amber-400"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span>Previous</span>
                      </button>

                      <div className="flex items-center gap-1.5 overflow-x-auto px-1">
                        {slides.map((_, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setSlideIndex(i)}
                            aria-label={`Go to slide ${i + 1}`}
                            className={`h-2 rounded-full transition-all ${
                              i === slideIndex
                                ? "w-6 bg-amber-400"
                                : "w-2 bg-neutral-300 dark:bg-neutral-700 hover:bg-amber-400/60"
                            }`}
                          />
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))}
                        disabled={slideIndex >= slides.length - 1}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e8decb] dark:border-neutral-700 disabled:opacity-40 text-xs font-medium hover:border-amber-400"
                      >
                        <span>Next</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="prose prose-sm dark:prose-invert max-w-none">
                    <MarkdownRenderer content={activeRun.output_markdown} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
