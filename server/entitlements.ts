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
  maxBooks: number;
  allowedTiers: string[];
  compareMode: boolean;
  pythonExecution: boolean;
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
    maxBooks: 1,
    allowedTiers: ["lite", "core"],
    compareMode: false,
    pythonExecution: false,
    priorityRouting: false,
    highlights: [
      "30 chat messages per day",
      "Lite & Core intelligence tiers",
      "2 Deep Research reports per day",
      "3 AI image generations or edits per day",
      "1 active Book Studio project",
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
    maxBooks: 15,
    allowedTiers: ["lite", "core", "prime", "omega", "sovereign"],
    compareMode: true,
    pythonExecution: true,
    priorityRouting: true,
    highlights: [
      "300 chat messages per day",
      "All 5 tiers through Sovereign reasoning",
      "Side-by-side Model Compare mode",
      "Isolated Python 3 code execution",
      "25 Deep Research & 40 image runs/day",
      "Up to 15 Book Studio projects",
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
    maxBooks: 100,
    allowedTiers: ["lite", "core", "prime", "omega", "sovereign"],
    compareMode: true,
    pythonExecution: true,
    priorityRouting: true,
    highlights: [
      "1,500 chat messages per day",
      "100 Deep Research & 150 image runs/day",
      "Up to 100 Book Studio projects",
      "Full Compare mode & Python 3 sandbox",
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
    maxBooks: 500,
    allowedTiers: ["lite", "core", "prime", "omega", "sovereign"],
    compareMode: true,
    pythonExecution: true,
    priorityRouting: true,
    highlights: [
      "Virtually unlimited daily quotas",
      "Dedicated access code provisioning",
      "Full admin audit & provider controls",
      "All reasoning tiers & studio tools",
    ],
  },
};

export interface UsageSnapshot {
  messagesToday: number;
  researchToday: number;
  imagesToday: number;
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
  const bookRow = db
    .prepare("SELECT COUNT(*) as cnt FROM books WHERE user_id = ?")
    .get(userId) as { cnt: number } | undefined;

  return {
    messagesToday: Number(msgRow?.cnt || 0),
    researchToday: Number(resRow?.cnt || 0),
    imagesToday: Number(imgRow?.cnt || 0),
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

export function checkFeatureAccess(
  plan: string | null | undefined,
  feature: "compareMode" | "pythonExecution" | "tier",
  tierId?: string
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
  if (feature === "tier" && tierId && !ent.allowedTiers.includes(tierId)) {
    return {
      error: `The ${tierId.charAt(0).toUpperCase() + tierId.slice(1)} reasoning tier requires ULTIMATE Pro.`,
      code: "PLAN_LIMIT",
      feature: `${tierId.charAt(0).toUpperCase() + tierId.slice(1)} Reasoning Tier`,
      requiredPlan: "pro",
    };
  }
  return null;
}

export function checkQuota(
  userId: string,
  plan: string | null | undefined,
  quota: "messages" | "research" | "images" | "books"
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
