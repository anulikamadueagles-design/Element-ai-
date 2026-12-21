import { db } from "./db.ts";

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

export const PLAN_CATALOG: Record<PlanId, PlanEntitlements> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "For everyday exploration",
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    messagesPerDay: 30,
    researchPerDay: 2,
    imagesPerDay: 3,
    dataAnalysesPerDay: 2,
    maxBooks: 1,
    maxChapterWords: 1200,
    maxCodeFiles: 3,
    maxTranslateChars: 1500,
    allowedTiers: ["lite", "core"],
    compareMode: false,
    pythonExecution: false,
    codeProActions: false,
    bookRevision: false,
    bookPdfExport: false,
    dataFileUpload: false,
    dataXlsxExport: false,
    videoTranslate: false,
    translateLocalization: false,
    priorityRouting: false,
    highlights: [
      "30 chat messages & Lite/Core tiers",
      "2 Deep Research & 3 AI images/day",
      "Code Studio: JS sandbox, Explain/Debug & 3 files",
      "Book Studio: 1 novel, up to 1,200 words/chapter",
      "Data Lab: CSV paste, 2 AI runs/day & CSV/MD export",
      "Translate: direct text up to 1,500 chars & Video scripts",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "For power users and creators",
    monthlyPriceUsd: 20,
    annualPriceUsd: 16,
    messagesPerDay: 300,
    researchPerDay: 25,
    imagesPerDay: 40,
    dataAnalysesPerDay: 30,
    maxBooks: 15,
    maxChapterWords: 3500,
    maxCodeFiles: 15,
    maxTranslateChars: 10000,
    allowedTiers: ["lite", "core", "prime", "omega", "sovereign"],
    compareMode: true,
    pythonExecution: true,
    codeProActions: true,
    bookRevision: true,
    bookPdfExport: true,
    dataFileUpload: true,
    dataXlsxExport: true,
    videoTranslate: true,
    translateLocalization: true,
    priorityRouting: true,
    highlights: [
      "All 5 tiers through Sovereign + Model Compare",
      "Code Studio: Python 3, Security Review, Tests, Refactor & 15 files",
      "Book Studio: 15 novels, 3,000-word chapters, AI Revise & PDF export",
      "Data Lab: XLSX/CSV upload, 30 AI runs/day & Excel export",
      "Video & Translate: SRT video translation, localization & 10K chars",
      "300 messages, 25 Deep Research & 40 images/day",
    ],
  },
  business: {
    id: "business",
    name: "Business",
    tagline: "For scaling teams and studios",
    monthlyPriceUsd: 45,
    annualPriceUsd: 36,
    messagesPerDay: 1500,
    researchPerDay: 100,
    imagesPerDay: 150,
    dataAnalysesPerDay: 150,
    maxBooks: 100,
    maxChapterWords: 3500,
    maxCodeFiles: 50,
    maxTranslateChars: 25000,
    allowedTiers: ["lite", "core", "prime", "omega", "sovereign"],
    compareMode: true,
    pythonExecution: true,
    codeProActions: true,
    bookRevision: true,
    bookPdfExport: true,
    dataFileUpload: true,
    dataXlsxExport: true,
    videoTranslate: true,
    translateLocalization: true,
    priorityRouting: true,
    highlights: [
      "1,500 messages, 100 Research & 150 images/day",
      "Code Studio: 50 files, Python 3 & full AI engineering suite",
      "Book Studio: 100 novels, AI Revise & print PDF export",
      "Data Lab: 150 AI runs/day, XLSX upload & export",
      "Video & Translate: SRT translation, localization & 25K chars",
      "Priority model routing",
    ],
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Custom governance at scale",
    monthlyPriceUsd: null,
    annualPriceUsd: null,
    messagesPerDay: 10000,
    researchPerDay: 1000,
    imagesPerDay: 1000,
    dataAnalysesPerDay: 1000,
    maxBooks: 500,
    maxChapterWords: 3500,
    maxCodeFiles: 200,
    maxTranslateChars: 50000,
    allowedTiers: ["lite", "core", "prime", "omega", "sovereign"],
    compareMode: true,
    pythonExecution: true,
    codeProActions: true,
    bookRevision: true,
    bookPdfExport: true,
    dataFileUpload: true,
    dataXlsxExport: true,
    videoTranslate: true,
    translateLocalization: true,
    priorityRouting: true,
    highlights: [
      "Virtually unlimited daily quotas across all studios",
      "Dedicated access code provisioning",
      "Full admin audit & provider controls",
      "All reasoning tiers, sandboxes & studio exports",
    ],
  },
};

export interface UsageSnapshot {
  messagesToday: number;
  researchToday: number;
  imagesToday: number;
  dataAnalysesToday: number;
  booksTotal: number;
  resetsAt: string;
}

export function normalizePlan(plan?: string | null): PlanId {
  if (plan === "pro" || plan === "business" || plan === "enterprise") return plan;
  return "free";
}

export function getEntitlements(plan?: string | null): PlanEntitlements {
  return PLAN_CATALOG[normalizePlan(plan)];
}

export function getPlanPriceRow(planId: "free" | "pro" | "business"): { monthlyUsdCents: number; annualUsdCents: number } {
  const row = db
    .prepare("SELECT monthly_usd_cents, annual_usd_cents FROM plan_prices WHERE plan_id = ?")
    .get(planId) as { monthly_usd_cents: number; annual_usd_cents: number } | undefined;
  if (row) {
    return { monthlyUsdCents: Number(row.monthly_usd_cents), annualUsdCents: Number(row.annual_usd_cents) };
  }
  const fallback = PLAN_CATALOG[planId];
  return {
    monthlyUsdCents: (fallback.monthlyPriceUsd ?? 0) * 100,
    annualUsdCents: (fallback.annualPriceUsd ?? 0) * 1200,
  };
}

export function getPlansWithLivePrices(): PlanEntitlements[] {
  const ids: PlanId[] = ["free", "pro", "business", "enterprise"];
  return ids.map((id) => {
    const base = { ...PLAN_CATALOG[id] };
    if (id === "pro" || id === "business" || id === "free") {
      const p = getPlanPriceRow(id);
      base.monthlyPriceUsd = Math.round(p.monthlyUsdCents) / 100;
      base.annualPriceUsd = Math.round(p.annualUsdCents / 12) / 100;
    }
    return base;
  });
}

export function getStartOfUtcDayIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export function getNextUtcDayResetIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

export function getUserUsage(userId: string): UsageSnapshot {
  const dayStart = getStartOfUtcDayIso();
  const msgRow = db
    .prepare("SELECT COUNT(*) as cnt FROM messages WHERE user_id = ? AND role = 'user' AND created_at >= ?")
    .get(userId, dayStart) as { cnt: number } | undefined;
  const resRow = db
    .prepare("SELECT COUNT(*) as cnt FROM research_reports WHERE user_id = ? AND created_at >= ?")
    .get(userId, dayStart) as { cnt: number } | undefined;
  const imgRow = db
    .prepare("SELECT COUNT(*) as cnt FROM media_jobs WHERE user_id = ? AND kind = 'image' AND created_at >= ?")
    .get(userId, dayStart) as { cnt: number } | undefined;
  const dataRow = db
    .prepare("SELECT COUNT(*) as cnt FROM usage_logs WHERE user_id = ? AND feature = 'data_analyze' AND created_at >= ?")
    .get(userId, dayStart) as { cnt: number } | undefined;
  const bookRow = db
    .prepare("SELECT COUNT(*) as cnt FROM books WHERE user_id = ?")
    .get(userId) as { cnt: number } | undefined;

  return {
    messagesToday: Number(msgRow?.cnt || 0),
    researchToday: Number(resRow?.cnt || 0),
    imagesToday: Number(imgRow?.cnt || 0),
    dataAnalysesToday: Number(dataRow?.cnt || 0),
    booksTotal: Number(bookRow?.cnt || 0),
    resetsAt: getNextUtcDayResetIso(),
  };
}

export interface PlanLimitPayload {
  error: string;
  code: "PLAN_LIMIT";
  feature: string;
  requiredPlan: "pro" | "business" | "enterprise";
  limit?: number;
  used?: number;
}

export type PremiumFeatureKey =
  | "compareMode"
  | "pythonExecution"
  | "tier"
  | "codeProActions"
  | "bookRevision"
  | "bookPdfExport"
  | "dataFileUpload"
  | "dataXlsxExport"
  | "videoTranslate"
  | "translateLocalization";

export function checkFeatureAccess(
  plan: string | null | undefined,
  feature: PremiumFeatureKey,
  detail?: string
): PlanLimitPayload | null {
  const ent = getEntitlements(plan);
  if (feature === "compareMode" && !ent.compareMode) {
    return {
      error: "Side-by-side Model Compare requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Model Compare Mode",
      requiredPlan: "pro",
    };
  }
  if (feature === "pythonExecution" && !ent.pythonExecution) {
    return {
      error: "Isolated Python 3 execution requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Python 3 Code Execution",
      requiredPlan: "pro",
    };
  }
  if (feature === "tier" && detail && !ent.allowedTiers.includes(detail)) {
    return {
      error: `The ${detail.charAt(0).toUpperCase() + detail.slice(1)} reasoning tier requires ULTIMATE Pro.`,
      code: "PLAN_LIMIT",
      feature: `${detail.charAt(0).toUpperCase() + detail.slice(1)} Reasoning Tier`,
      requiredPlan: "pro",
    };
  }
  if (feature === "codeProActions" && !ent.codeProActions) {
    const label = detail ? detail.charAt(0).toUpperCase() + detail.slice(1) : "Advanced AI engineering";
    return {
      error: `${label} in Code Studio requires ULTIMATE Pro.`,
      code: "PLAN_LIMIT",
      feature: "Code Studio Pro Actions",
      requiredPlan: "pro",
    };
  }
  if (feature === "bookRevision" && !ent.bookRevision) {
    return {
      error: "AI Manuscript Revision in Book Studio requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "AI Manuscript Revision",
      requiredPlan: "pro",
    };
  }
  if (feature === "bookPdfExport" && !ent.bookPdfExport) {
    return {
      error: "Print-ready PDF manuscript export requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Book PDF Export",
      requiredPlan: "pro",
    };
  }
  if (feature === "dataFileUpload" && !ent.dataFileUpload) {
    return {
      error: "Uploading CSV / Excel files to Data Lab requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Data Lab File Upload",
      requiredPlan: "pro",
    };
  }
  if (feature === "dataXlsxExport" && !ent.dataXlsxExport) {
    return {
      error: "Excel (.xlsx) export in Data Lab requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Data Lab Excel Export",
      requiredPlan: "pro",
    };
  }
  if (feature === "videoTranslate" && !ent.videoTranslate) {
    return {
      error: "Video Intelligence, transcription, and subtitle translation require ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Translate Video & Subtitles",
      requiredPlan: "pro",
    };
  }
  if (feature === "translateLocalization" && !ent.translateLocalization) {
    return {
      error: "Natural cultural localization requires ULTIMATE Pro.",
      code: "PLAN_LIMIT",
      feature: "Cultural Localization",
      requiredPlan: "pro",
    };
  }
  return null;
}

export function checkQuota(
  userId: string,
  plan: string | null | undefined,
  quota: "messages" | "research" | "images" | "books" | "dataAnalyses"
): PlanLimitPayload | null {
  const ent = getEntitlements(plan);
  const usage = getUserUsage(userId);
  const nextPlan: "pro" | "business" | "enterprise" =
    ent.id === "free" ? "pro" : ent.id === "pro" ? "business" : "enterprise";

  if (quota === "messages" && usage.messagesToday >= ent.messagesPerDay) {
    return {
      error: `You reached your daily limit of ${ent.messagesPerDay} messages on the ${ent.name} plan.`,
      code: "PLAN_LIMIT",
      feature: "Daily Chat Messages",
      requiredPlan: nextPlan,
      limit: ent.messagesPerDay,
      used: usage.messagesToday,
    };
  }
  if (quota === "research" && usage.researchToday >= ent.researchPerDay) {
    return {
      error: `You reached your daily limit of ${ent.researchPerDay} Deep Research reports on the ${ent.name} plan.`,
      code: "PLAN_LIMIT",
      feature: "Daily Deep Research",
      requiredPlan: nextPlan,
      limit: ent.researchPerDay,
      used: usage.researchToday,
    };
  }
  if (quota === "images" && usage.imagesToday >= ent.imagesPerDay) {
    return {
      error: `You reached your daily limit of ${ent.imagesPerDay} AI images on the ${ent.name} plan.`,
      code: "PLAN_LIMIT",
      feature: "Daily AI Image Studio",
      requiredPlan: nextPlan,
      limit: ent.imagesPerDay,
      used: usage.imagesToday,
    };
  }
  if (quota === "dataAnalyses" && usage.dataAnalysesToday >= ent.dataAnalysesPerDay) {
    return {
      error: `You reached your daily limit of ${ent.dataAnalysesPerDay} Data Lab AI analyses on the ${ent.name} plan.`,
      code: "PLAN_LIMIT",
      feature: "Data Lab AI Analyst",
      requiredPlan: nextPlan,
      limit: ent.dataAnalysesPerDay,
      used: usage.dataAnalysesToday,
    };
  }
  if (quota === "books" && usage.booksTotal >= ent.maxBooks) {
    return {
      error: `Your ${ent.name} plan includes up to ${ent.maxBooks} Book Studio project${ent.maxBooks === 1 ? "" : "s"}.`,
      code: "PLAN_LIMIT",
      feature: "Book Studio Projects",
      requiredPlan: nextPlan,
      limit: ent.maxBooks,
      used: usage.booksTotal,
    };
  }
  return null;
}
