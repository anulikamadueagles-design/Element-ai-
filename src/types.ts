export interface User {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin";
  plan: "free" | "pro" | "business" | "enterprise";
  email_verified: number;
  preferred_model: string;
  theme: "dark" | "light";
  accent_color?: AccentColorId;
  memory_enabled: number;
  memory_consent: number;
  language: string;
  avatar_url: string;
  created_at: string;
  last_active_at: string;
}

export type AccentColorId = "amber" | "emerald" | "sky" | "violet" | "crimson";

export const ACCENT_THEMES: Array<{ id: AccentColorId; label: string; swatch: string }> = [
  { id: "amber", label: "Amber Gold", swatch: "#f59e0b" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "sky", label: "Sky Blue", swatch: "#0ea5e9" },
  { id: "violet", label: "Violet", swatch: "#8b5cf6" },
  { id: "crimson", label: "Crimson", swatch: "#dc2626" },
];

export const TONE_PRESETS: Array<{ id: string; label: string; description: string }> = [
  { id: "direct", label: "Direct & Crisp", description: "Concise, high-signal answers" },
  { id: "socratic", label: "Warm Socratic Guide", description: "Step-by-step coaching & analogies" },
  { id: "witty", label: "Witty Collaborator", description: "Sharp, creative, lively energy" },
  { id: "executive", label: "Executive Strategist", description: "Trade-offs, risks & next steps" },
];

export interface PromptTemplate {
  id: string;
  user_id: string | null;
  kind: "prompt" | "persona";
  title: string;
  category: string;
  content: string;
  target_workspace: "chat" | "books" | "coding" | "writing" | "research";
  is_builtin: number;
  created_at: string;
  updated_at: string;
}

export interface ActiveSession {
  id: string;
  isCurrent: boolean;
  created_at: string;
  expires_at: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  providerName: string;
  category: "fast" | "reasoning" | "coding" | "research" | "creative" | "image" | "video" | "audio";
  description: string;
  connected: boolean;
  requiresPaidKey?: boolean;
  missingEnvVar?: string;
  supportsSearch?: boolean;
  supportsVision?: boolean;
  supportsThinking?: boolean;
}

export interface Conversation {
  id: string;
  user_id: string;
  project_id: string | null;
  folder: string;
  title: string;
  model_id: string;
  agent_id: string | null;
  is_pinned: number;
  is_archived: number;
  is_temporary: number;
  tone: string;
  response_length: string;
  tier?: IntelligenceTierId;
  share_token: string | null;
  share_expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export type IntelligenceTierId = "lite" | "core" | "prime" | "omega" | "sovereign";

export interface IntelligenceTier {
  id: IntelligenceTierId;
  name: string;
  badge: string;
  tagline: string;
  description: string;
  thinkingLevel: "low" | "medium" | "high" | "xhigh";
}

export const INTELLIGENCE_TIERS: IntelligenceTier[] = [
  {
    id: "lite",
    name: "Lite",
    badge: "Tier 1",
    tagline: "Ultra Fast",
    description: "Instant answers, summaries, and rapid drafting.",
    thinkingLevel: "low",
  },
  {
    id: "core",
    name: "Core",
    badge: "Tier 2",
    tagline: "Daily Engine",
    description: "Everyday brilliance with balanced reasoning and speed.",
    thinkingLevel: "low",
  },
  {
    id: "prime",
    name: "Prime",
    badge: "Tier 3",
    tagline: "Technical",
    description: "Code, systems engineering, analysis, and debugging.",
    thinkingLevel: "medium",
  },
  {
    id: "omega",
    name: "Omega",
    badge: "Tier 4",
    tagline: "Deep Engineering",
    description: "Architecture, math, proofs, and multi-layered reasoning.",
    thinkingLevel: "high",
  },
  {
    id: "sovereign",
    name: "Sovereign",
    badge: "Tier 5",
    tagline: "Apex Depth",
    description: "Strategic synthesis, executive depth, and full trade-offs.",
    thinkingLevel: "xhigh",
  },
];

export interface BookChapter {
  id: string;
  book_id: string;
  chapter_number: number;
  title: string;
  outline: string;
  content: string;
  word_count: number;
  created_at: string;
  updated_at: string;
}

export interface BookProject {
  id: string;
  title: string;
  genre: string;
  writing_style: string;
  synopsis: string;
  world_setting: string;
  characters: string;
  target_chapter_count: number;
  total_words: number;
  chapters: BookChapter[];
  created_at: string;
  updated_at: string;
}

export interface StudyQuizQuestion {
  id: string;
  type: "mcq" | "short";
  prompt: string;
  options?: string[];
  correctIndex?: number;
  sampleAnswer?: string;
  explanation: string;
}

export interface StudyQuizAttempt {
  timestamp: string;
  overallScore: number;
  correctCount: number;
  totalQuestions: number;
  results: Array<{
    id: string;
    type: "mcq" | "short";
    score: number;
    isCorrect: boolean;
    feedback: string;
  }>;
}

export interface CodeDiagnostic {
  line: number;
  severity: "error" | "warning";
  message: string;
}

export interface VoicePersona {
  id: string;
  label: string;
  voiceName: string;
  accent: string;
  gender: "Male" | "Female";
  description: string;
  style: string;
}

export const VOICE_PERSONAS: VoicePersona[] = [
  { id: "us-m", label: "Atlas", voiceName: "Fenrir", accent: "US English", gender: "Male", description: "Confident, crisp studio tone", style: "Clear, warm, confident American English male narrator" },
  { id: "us-f", label: "Nova", voiceName: "Zephyr", accent: "US English", gender: "Female", description: "Bright, conversational, articulate", style: "Warm, articulate, natural American English female assistant" },
  { id: "uk-m", label: "Rowan", voiceName: "Charon", accent: "British English", gender: "Male", description: "Measured, calm, analytical", style: "Calm, refined, articulate British English male speaker" },
  { id: "uk-f", label: "Claire", voiceName: "Kore", accent: "British English", gender: "Female", description: "Polished, expressive, poised", style: "Poised, clear, natural British English female speaker" },
  { id: "ng-m", label: "Kade", voiceName: "Puck", accent: "Nigerian English", gender: "Male", description: "Energetic, sharp, expressive", style: "Warm, confident, articulate Nigerian English male voice" },
  { id: "ng-f", label: "Amara", voiceName: "Zephyr", accent: "Nigerian English", gender: "Female", description: "Engaging, poised, resonant", style: "Clear, warm, articulate Nigerian English female voice" },
  { id: "au-m", label: "Finn", voiceName: "Fenrir", accent: "Australian English", gender: "Male", description: "Approachable, relaxed, direct", style: "Friendly, relaxed, clear Australian English male voice" },
  { id: "au-f", label: "Skye", voiceName: "Kore", accent: "Australian English", gender: "Female", description: "Fresh, lively, clear delivery", style: "Bright, natural, articulate Australian English female voice" },
];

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

export interface ChatAttachment {
  id?: string;
  name: string;
  mimeType: string;
  previewUrl?: string;
  localPreviewUrl?: string;
}

export interface ImagePreviewState {
  kind: "image";
  status: "generating" | "rendering";
  title?: string;
  statusText?: string;
  progressPct?: number;
  etaSeconds?: number;
  svgDataUrl?: string;
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  model_id?: string | null;
  attachments_json?: string;
  citations_json?: string;
  artifacts_json?: string;
  follow_ups_json?: string;
  tokens_used?: number;
  created_at: string;
}

export interface Project {
  id: string;
  user_id: string;
  name: string;
  description: string;
  instructions: string;
  agent_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MemoryItem {
  id: string;
  project_id: string | null;
  category: string;
  content: string;
  importance: number;
  score?: number;
  created_at: string;
  updated_at: string;
}

export interface FileRecord {
  id: string;
  project_id: string | null;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  preview?: string;
  preview_url?: string | null;
  localPreviewUrl?: string;
  created_at: string;
}

export interface Agent {
  id: string;
  user_id: string | null;
  name: string;
  category: string;
  description: string;
  instructions: string;
  model_id: string;
  tools_json: string;
  memory_enabled: number;
  requires_approval_for_external: number;
  is_builtin: number;
  created_at: string;
}

export interface AgentRun {
  id: string;
  agent_id: string;
  goal: string;
  status: "running" | "awaiting_approval" | "completed" | "failed";
  steps_json: string;
  pending_action_json: string | null;
  result_text: string;
  created_at: string;
}

export interface MediaJob {
  id: string;
  kind: "image" | "video" | "music" | "tts";
  model_id: string;
  prompt: string;
  config_json: string;
  status: string;
  output_url: string | null;
  output_meta_json: string;
  error_message: string | null;
  created_at: string;
}

export interface ResearchReport {
  id: string;
  query: string;
  mode: string;
  plan_json: string;
  report_markdown: string;
  sources_json: string;
  created_at: string;
}

export interface TaskNote {
  id: string;
  project_id: string | null;
  kind: "task" | "note" | "goal" | "reminder";
  title: string;
  content: string;
  status: string;
  priority: string;
  due_date: string | null;
  recurrence?: "none" | "daily" | "weekly" | "monthly";
  created_at: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  severity: string;
  created_at: string;
}

export interface AccessCode {
  id: string;
  code: string;
  plan: string;
  max_uses: number;
  uses_count: number;
  expires_at: string | null;
  is_active: number;
  created_at: string;
}

export type PlanId = "free" | "pro" | "business" | "enterprise";

export interface PlanEntitlements {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceUsd: number | null;
  annualPriceUsd: number | null;
  messagesPerDay: number;
  researchPerDay: number;
  imagesPerDay: number;
  dataAnalysesPerDay: number;
  maxBooks: number;
  maxChapterWords: number;
  maxCodeFiles: number;
  maxTranslateChars: number;
  allowedTiers: string[];
  compareMode: boolean;
  pythonExecution: boolean;
  codeProActions: boolean;
  bookRevision: boolean;
  bookPdfExport: boolean;
  dataFileUpload: boolean;
  dataXlsxExport: boolean;
  videoTranslate: boolean;
  translateLocalization: boolean;
  priorityRouting: boolean;
  highlights: string[];
}

export interface UsageSnapshot {
  messagesToday: number;
  researchToday: number;
  imagesToday: number;
  dataAnalysesToday: number;
  booksTotal: number;
  resetsAt: string;
}

export interface GatewayStatus {
  selarConfigured: boolean;
  selarWebhookConfigured: boolean;
  selarLinks?: {
    proMonthly: boolean;
    proAnnual: boolean;
    businessMonthly: boolean;
    businessAnnual: boolean;
  };
  stripeConfigured: boolean;
  stripeWebhookConfigured: boolean;
  paystackConfigured: boolean;
  paystackCurrency: string;
  paystackNgnRate: number;
}

export interface BillingRecord {
  id: string;
  plan: string;
  provider: string;
  amount_cents: number;
  currency: string;
  status: string;
  reference: string;
  created_at: string;
}

export interface BillingStatus {
  plan: PlanId;
  planExpiresAt?: string | null;
  entitlements: PlanEntitlements;
  usage: UsageSnapshot;
  plans: PlanEntitlements[];
  gateways?: GatewayStatus;
  history?: BillingRecord[];
}

export interface PlanLimitDetail {
  error: string;
  code: "PLAN_LIMIT";
  feature?: string;
  requiredPlan?: PlanId;
  limit?: number;
  used?: number;
}

export interface SlideDeckItem {
  title: string;
  subtitle?: string;
  bullets: string[];
  notes?: string;
}

export interface PowerSuiteTool {
  id: string;
  name: string;
  category: "Business" | "Career" | "Content" | "Technical" | "Research" | "Productivity" | "Creative" | "Strategy" | "Education";
  tagline: string;
  primaryLabel: string;
  primaryPlaceholder: string;
  secondaryLabel?: string;
  secondaryPlaceholder?: string;
  optionLabel?: string;
  options?: string[];
  samplePrompt?: {
    primary: string;
    secondary?: string;
  };
}

export interface PowerSuiteRun {
  id: string;
  tool_id: string;
  title: string;
  inputs?: { primaryInput?: string; secondaryInput?: string; option?: string };
  output_markdown: string;
  meta?: {
    option?: string;
    deckTitle?: string;
    slides?: SlideDeckItem[];
    htmlFilename?: string;
    htmlExport?: string;
    svgDataUri?: string;
    svgMarkup?: string;
    svgFilename?: string;
  };
  created_at: string;
}

export interface SentEmailRecord {
  id: string;
  user_id: string;
  recipient: string;
  sender: string;
  subject: string;
  body_text: string;
  body_html: string;
  status: "sent" | "failed" | "draft";
  provider: string;
  preview_url?: string;
  metadata_json?: string;
  created_at: string;
}

export interface ConnectedService {
  id: string;
  user_id: string;
  service_id: string;
  status: "connected" | "disconnected" | "error";
  config_json?: string;
  updated_at: string;
}

export type WorkspaceId =
  | "chat"
  | "research"
  | "books"
  | "images"
  | "video"
  | "voice"
  | "documents"
  | "coding"
  | "data"
  | "agents"
  | "projects"
  | "writing"
  | "education"
  | "social"
  | "productivity"
  | "translate"
  | "prompts"
  | "memory"
  | "suite"
  | "email"
  | "settings"
  | "admin";
