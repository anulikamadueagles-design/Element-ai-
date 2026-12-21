import { Router } from "express";
import type { Request, Response } from "express";
import crypto from "node:crypto";
import { db, newId, nowIso } from "../db.ts";
import { logAudit, requireAdmin, requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import {
  getEntitlements,
  getPlanPriceRow,
  getPlansWithLivePrices,
  getUserUsage,
  normalizePlan,
} from "../entitlements.ts";

export const billingRouter = Router();

function getAppBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000").split(",")[0].trim();
  return `${proto}://${host}`;
}

export function isAllowedSelarUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === "https:" &&
      (host === "selar.co" || host === "selar.com" || host.endsWith(".selar.co") || host.endsWith(".selar.com"))
    );
  } catch {
    return false;
  }
}

export function getSelarLink(planId: "pro" | "business", cadence: "monthly" | "annual"): string {
  const col = cadence === "annual" ? "selar_annual_url" : "selar_monthly_url";
  const row = db
    .prepare(`SELECT ${col} as url FROM plan_prices WHERE plan_id = ?`)
    .get(planId) as { url?: string } | undefined;
  const dbUrl = String(row?.url || "").trim();
  if (dbUrl && isAllowedSelarUrl(dbUrl)) return dbUrl;

  const envMap: Record<string, string | undefined> = {
    "pro:monthly": process.env.SELAR_PRO_MONTHLY_URL || "https://selar.com/nmuck4a931",
    "pro:annual": process.env.SELAR_PRO_ANNUAL_URL || "https://selar.com/1wll45y478",
    "business:monthly": process.env.SELAR_BUSINESS_MONTHLY_URL || "https://selar.com/e83ati6579",
    "business:annual": process.env.SELAR_BUSINESS_ANNUAL_URL || "https://selar.com/o61udkc771",
  };
  const envUrl = String(envMap[`${planId}:${cadence}`] || "").trim();
  return envUrl && isAllowedSelarUrl(envUrl) ? envUrl : "";
}

export function getGatewayStatus() {
  const currency = (process.env.PAYSTACK_CURRENCY || "NGN").trim().toUpperCase();
  const parsedRate = Number(process.env.PAYSTACK_NGN_RATE || 1600);
  const ngnRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 1600;
  const selarLinks = {
    proMonthly: Boolean(getSelarLink("pro", "monthly")),
    proAnnual: Boolean(getSelarLink("pro", "annual")),
    businessMonthly: Boolean(getSelarLink("business", "monthly")),
    businessAnnual: Boolean(getSelarLink("business", "annual")),
  };
  return {
    selarConfigured: Object.values(selarLinks).some(Boolean),
    selarWebhookConfigured: Boolean(process.env.SELAR_WEBHOOK_SECRET && process.env.SELAR_WEBHOOK_SECRET.trim().length >= 8),
    selarLinks,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().length > 10),
    stripeWebhookConfigured: Boolean(
      process.env.STRIPE_WEBHOOK_SECRET && process.env.STRIPE_WEBHOOK_SECRET.trim().length > 8
    ),
    paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY && process.env.PAYSTACK_SECRET_KEY.trim().length > 10),
    paystackCurrency: ["NGN", "USD", "GHS", "ZAR", "KES"].includes(currency) ? currency : "NGN",
    paystackNgnRate: ngnRate,
  };
}

export function computeServerAmount(planId: "pro" | "business", cadence: "monthly" | "annual") {
  const priceRow = getPlanPriceRow(planId);
  const usdCents = cadence === "annual" ? priceRow.annualUsdCents : priceRow.monthlyUsdCents;
  const gw = getGatewayStatus();
  const paystackAmountSubunit =
    gw.paystackCurrency === "NGN" ? Math.round((usdCents / 100) * gw.paystackNgnRate * 100) : usdCents;
  return {
    usdCents,
    paystackCurrency: gw.paystackCurrency,
    paystackAmountSubunit,
    days: cadence === "annual" ? 365 : 30,
  };
}

export function verifyStripeSignature(rawBody: Buffer, sigHeader: string | undefined, secret: string): boolean {
  if (!sigHeader || !secret) return false;
  const parts = sigHeader.split(",").map((p) => p.trim());
  const tPart = parts.find((p) => p.startsWith("t="));
  const v1Parts = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!tPart || v1Parts.length === 0) return false;

  const timestamp = tPart.slice(2);
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  // 5-minute replay tolerance
  if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) return false;

  const payload = `${timestamp}.${rawBody.toString("utf8")}`;
  const expected = crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");

  return v1Parts.some((sig) => {
    try {
      const actualBuf = Buffer.from(sig, "hex");
      return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}

export function verifyPaystackSignature(rawBody: Buffer, sigHeader: string | undefined, secret: string): boolean {
  if (!sigHeader || !secret) return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  try {
    const expectedBuf = Buffer.from(expected, "hex");
    const actualBuf = Buffer.from(sigHeader.trim(), "hex");
    return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function verifySelarWebhookSecret(headerSecret: string | undefined, authHeader: string | undefined, expectedSecret: string): boolean {
  if (!expectedSecret || expectedSecret.length < 8) return false;
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const provided = String(headerSecret || bearer || "").trim();
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function applyPaidUpgrade(params: {
  userId: string;
  planId: "pro" | "business";
  cadence: "monthly" | "annual";
  provider: "stripe" | "paystack" | "selar";
  reference: string;
  amountCents: number;
  currency: string;
  stripeCustomerId?: string | null;
}) {
  const days = params.cadence === "annual" ? 365 : 30;
  const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  const ts = nowIso();

  const existing = db
    .prepare("SELECT id, status FROM billing_records WHERE reference = ?")
    .get(params.reference) as { id: string; status: string } | undefined;

  if (existing && existing.status === "paid") {
    return { alreadyProcessed: true, expiresAt };
  }

  if (existing) {
    db.prepare(
      "UPDATE billing_records SET status = 'paid', amount_cents = ?, currency = ? WHERE reference = ?"
    ).run(params.amountCents, params.currency, params.reference);
  } else {
    db.prepare(
      `INSERT INTO billing_records (id, user_id, plan, provider, amount_cents, currency, status, reference, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)`
    ).run(newId("bill"), params.userId, params.planId, params.provider, params.amountCents, params.currency, params.reference, ts);
  }

  db.prepare(
    `UPDATE users
     SET plan = ?, billing_provider = ?, billing_interval = ?, plan_expires_at = ?,
         stripe_customer_id = COALESCE(?, stripe_customer_id)
     WHERE id = ?`
  ).run(params.planId, params.provider, params.cadence, expiresAt, params.stripeCustomerId || null, params.userId);

  logAudit(params.userId, "payment_succeeded", params.provider, `plan=${params.planId},cadence=${params.cadence},ref=${params.reference}`);
  return { alreadyProcessed: false, expiresAt };
}

function getSafeUserRow(userId: string) {
  return db
    .prepare(
      `SELECT id, email, name, role, plan, email_verified, preferred_model, theme, accent_color,
              memory_enabled, memory_consent, language, avatar_url, created_at, last_active_at
       FROM users WHERE id = ?`
    )
    .get(userId);
}

// 1. Live Billing Status, Pricing, Usage & Receipts
billingRouter.get("/billing/status", requireAuth, (req: AuthedRequest, res) => {
  const plan = normalizePlan(req.user!.plan);
  const userMeta = db
    .prepare("SELECT plan_expires_at FROM users WHERE id = ?")
    .get(req.user!.id) as { plan_expires_at: string | null } | undefined;
  const history = db
    .prepare(
      `SELECT id, plan, provider, amount_cents, currency, status, reference, created_at
       FROM billing_records
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 15`
    )
    .all(req.user!.id);

  return res.json({
    plan,
    planExpiresAt: userMeta?.plan_expires_at || null,
    entitlements: getEntitlements(plan),
    usage: getUserUsage(req.user!.id),
    plans: getPlansWithLivePrices(),
    gateways: getGatewayStatus(),
    history,
  });
});

// 2. Stripe Checkout Session Creation (Server-side authoritative price)
billingRouter.post("/billing/checkout/stripe", requireAuth, async (req: AuthedRequest, res) => {
  const secretKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!secretKey) {
    return res.status(503).json({
      error: "Stripe is not connected yet. Add STRIPE_SECRET_KEY (and STRIPE_WEBHOOK_SECRET) in Settings → Secrets to accept card payments.",
      code: "GATEWAY_NOT_CONFIGURED",
      gateway: "stripe",
    });
  }

  const planId = String(req.body?.plan || "") === "business" ? "business" : String(req.body?.plan || "") === "pro" ? "pro" : null;
  const cadence = String(req.body?.cadence || "monthly") === "annual" ? "annual" : "monthly";
  if (!planId) {
    return res.status(400).json({ error: "Select either the Pro or Business plan." });
  }

  const pricing = computeServerAmount(planId, cadence);
  if (pricing.usdCents <= 0) {
    return res.status(400).json({ error: "Configured plan price must be greater than $0." });
  }

  const baseUrl = getAppBaseUrl(req);
  const successUrl = `${baseUrl}/?billing=stripe&session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = `${baseUrl}/?billing=cancelled`;
  const planTitle = planId === "business" ? "ULTIMATE AI Business" : "ULTIMATE AI Pro";

  const form = new URLSearchParams({
    mode: "subscription",
    success_url: successUrl,
    cancel_url: cancelUrl,
    customer_email: req.user!.email,
    client_reference_id: req.user!.id,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(pricing.usdCents),
    "line_items[0][price_data][recurring][interval]": cadence === "annual" ? "year" : "month",
    "line_items[0][price_data][product_data][name]": planTitle,
    "line_items[0][price_data][product_data][description]": `${cadence === "annual" ? "Annual" : "Monthly"} subscription for ULTIMATE AI`,
    "metadata[user_id]": req.user!.id,
    "metadata[plan_id]": planId,
    "metadata[cadence]": cadence,
  });

  try {
    const resp = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });
    const data = (await resp.json()) as { id?: string; url?: string; error?: { message?: string } };
    if (!resp.ok || !data.url || !data.id) {
      return res.status(502).json({ error: data.error?.message || "Failed to initialize Stripe Checkout." });
    }

    db.prepare(
      `INSERT OR IGNORE INTO billing_records (id, user_id, plan, provider, amount_cents, currency, status, reference, created_at)
       VALUES (?, ?, ?, 'stripe', ?, 'USD', 'pending', ?, ?)`
    ).run(newId("bill"), req.user!.id, planId, pricing.usdCents, data.id, nowIso());

    logAudit(req.user!.id, "checkout_started", "stripe", `plan=${planId},cadence=${cadence},session=${data.id}`, req.ip || "");
    return res.json({ url: data.url, sessionId: data.id });
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : "Stripe connection failed." });
  }
});

// 3. Stripe Session Verification on Redirect Return
billingRouter.post("/billing/verify/stripe", requireAuth, async (req: AuthedRequest, res) => {
  const secretKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  const sessionId = String(req.body?.sessionId || "").trim();
  if (!secretKey || !sessionId || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
    return res.status(400).json({ error: "Invalid Stripe session ID or gateway not configured." });
  }

  try {
    const resp = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
    });
    const session = (await resp.json()) as {
      id?: string;
      payment_status?: string;
      customer?: string;
      amount_total?: number;
      currency?: string;
      metadata?: { user_id?: string; plan_id?: string; cadence?: string };
      error?: { message?: string };
    };
    if (!resp.ok || !session.id) {
      return res.status(502).json({ error: session.error?.message || "Could not verify Stripe session." });
    }
    if (session.metadata?.user_id !== req.user!.id) {
      return res.status(403).json({ error: "This payment session belongs to a different account." });
    }
    if (session.payment_status !== "paid") {
      return res.status(400).json({ error: `Payment is not completed yet (status: ${session.payment_status || "unknown"}).` });
    }

    const planId = session.metadata?.plan_id === "business" ? "business" : "pro";
    const cadence = session.metadata?.cadence === "annual" ? "annual" : "monthly";
    const { expiresAt } = applyPaidUpgrade({
      userId: req.user!.id,
      planId,
      cadence,
      provider: "stripe",
      reference: session.id,
      amountCents: Number(session.amount_total || 0),
      currency: String(session.currency || "usd").toUpperCase(),
      stripeCustomerId: typeof session.customer === "string" ? session.customer : null,
    });

    return res.json({
      ok: true,
      plan: planId,
      expiresAt,
      user: getSafeUserRow(req.user!.id),
      message: `Payment verified! Your account is now on ULTIMATE ${planId.toUpperCase()}.`,
    });
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : "Verification error." });
  }
});

// 4. Paystack Transaction Initialization (Server-side authoritative price)
billingRouter.post("/billing/checkout/paystack", requireAuth, async (req: AuthedRequest, res) => {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY || "").trim();
  if (!secretKey) {
    return res.status(503).json({
      error: "Paystack is not connected yet. Add PAYSTACK_SECRET_KEY in Settings → Secrets to accept Paystack card, bank transfer, and mobile money payments.",
      code: "GATEWAY_NOT_CONFIGURED",
      gateway: "paystack",
    });
  }

  const planId = String(req.body?.plan || "") === "business" ? "business" : String(req.body?.plan || "") === "pro" ? "pro" : null;
  const cadence = String(req.body?.cadence || "monthly") === "annual" ? "annual" : "monthly";
  if (!planId) {
    return res.status(400).json({ error: "Select either the Pro or Business plan." });
  }

  const pricing = computeServerAmount(planId, cadence);
  if (pricing.paystackAmountSubunit <= 0) {
    return res.status(400).json({ error: "Configured plan price must be greater than 0." });
  }

  const reference = `UAI_${planId.toUpperCase()}_${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const baseUrl = getAppBaseUrl(req);
  const callbackUrl = `${baseUrl}/?billing=paystack&reference=${encodeURIComponent(reference)}`;

  try {
    const resp = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: req.user!.email,
        amount: pricing.paystackAmountSubunit,
        currency: pricing.paystackCurrency,
        reference,
        callback_url: callbackUrl,
        metadata: {
          user_id: req.user!.id,
          plan_id: planId,
          cadence,
          expected_subunit: pricing.paystackAmountSubunit,
        },
      }),
    });
    const payload = (await resp.json()) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; reference?: string };
    };
    if (!resp.ok || !payload.status || !payload.data?.authorization_url) {
      return res.status(502).json({ error: payload.message || "Failed to initialize Paystack checkout." });
    }

    db.prepare(
      `INSERT OR IGNORE INTO billing_records (id, user_id, plan, provider, amount_cents, currency, status, reference, created_at)
       VALUES (?, ?, ?, 'paystack', ?, ?, 'pending', ?, ?)`
    ).run(newId("bill"), req.user!.id, planId, pricing.paystackAmountSubunit, pricing.paystackCurrency, reference, nowIso());

    logAudit(req.user!.id, "checkout_started", "paystack", `plan=${planId},cadence=${cadence},ref=${reference}`, req.ip || "");
    return res.json({ url: payload.data.authorization_url, reference });
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : "Paystack connection failed." });
  }
});

// 5. Paystack Verification on Redirect Return
billingRouter.post("/billing/verify/paystack", requireAuth, async (req: AuthedRequest, res) => {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY || "").trim();
  const reference = String(req.body?.reference || "").trim();
  if (!secretKey || !reference || !/^[a-zA-Z0-9_-]{6,80}$/.test(reference)) {
    return res.status(400).json({ error: "Invalid Paystack reference or gateway not configured." });
  }

  try {
    const resp = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
    });
    const payload = (await resp.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        status?: string;
        amount?: number;
        currency?: string;
        reference?: string;
        metadata?: { user_id?: string; plan_id?: string; cadence?: string; expected_subunit?: number };
      };
    };
    const tx = payload.data;
    if (!resp.ok || !payload.status || !tx) {
      return res.status(502).json({ error: payload.message || "Could not verify Paystack transaction." });
    }
    if (tx.metadata?.user_id !== req.user!.id) {
      return res.status(403).json({ error: "This payment reference belongs to a different account." });
    }
    if (tx.status !== "success") {
      return res.status(400).json({ error: `Payment was not successful (status: ${tx.status || "unknown"}).` });
    }
    const expectedMin = Number(tx.metadata?.expected_subunit || 0);
    if (expectedMin > 0 && Number(tx.amount || 0) < expectedMin) {
      return res.status(400).json({ error: "Verified payment amount is lower than expected plan price." });
    }

    const planId = tx.metadata?.plan_id === "business" ? "business" : "pro";
    const cadence = tx.metadata?.cadence === "annual" ? "annual" : "monthly";
    const { expiresAt } = applyPaidUpgrade({
      userId: req.user!.id,
      planId,
      cadence,
      provider: "paystack",
      reference: String(tx.reference || reference),
      amountCents: Number(tx.amount || 0),
      currency: String(tx.currency || "NGN").toUpperCase(),
    });

    return res.json({
      ok: true,
      plan: planId,
      expiresAt,
      user: getSafeUserRow(req.user!.id),
      message: `Payment verified! Your account is now on ULTIMATE ${planId.toUpperCase()}.`,
    });
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : "Verification error." });
  }
});

// 5b. Selar Direct Checkout Link Initialization (Pre-fills buyer email & name)
billingRouter.post("/billing/checkout/selar", requireAuth, (req: AuthedRequest, res) => {
  const planId = String(req.body?.plan || "") === "business" ? "business" : String(req.body?.plan || "") === "pro" ? "pro" : null;
  const cadence = String(req.body?.cadence || "monthly") === "annual" ? "annual" : "monthly";
  if (!planId) {
    return res.status(400).json({ error: "Select either the Pro or Business plan." });
  }

  const baseLink = getSelarLink(planId, cadence);
  if (!baseLink) {
    return res.status(503).json({
      error: `Selar checkout link for ${planId.toUpperCase()} (${cadence}) is not added yet. Add your Selar product URL in Admin Console → Pricing & Payment Gateways.`,
      code: "GATEWAY_NOT_CONFIGURED",
      gateway: "selar",
    });
  }

  const pricing = computeServerAmount(planId, cadence);
  const reference = `SLR_${planId.toUpperCase()}_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const checkoutUrl = new URL(baseLink);
  checkoutUrl.searchParams.set("add_to_cart", "1");
  checkoutUrl.searchParams.set("email", req.user!.email);
  if (req.user!.name) {
    checkoutUrl.searchParams.set("fullname", req.user!.name);
  }

  db.prepare(
    `INSERT OR IGNORE INTO billing_records (id, user_id, plan, provider, amount_cents, currency, status, reference, created_at)
     VALUES (?, ?, ?, 'selar', ?, 'USD', 'pending', ?, ?)`
  ).run(newId("bill"), req.user!.id, planId, pricing.usdCents, reference, nowIso());

  logAudit(req.user!.id, "checkout_started", "selar", `plan=${planId},cadence=${cadence},ref=${reference}`, req.ip || "");
  return res.json({ url: checkoutUrl.toString(), reference });
});

// 6. Webhook Handlers (mounted with express.raw BEFORE express.json in server.ts)
export function handleSelarWebhook(req: Request, res: Response) {
  const secret = (process.env.SELAR_WEBHOOK_SECRET || "").trim();
  if (!secret || secret.length < 8) {
    return res.status(503).json({ error: "SELAR_WEBHOOK_SECRET is not configured on the server." });
  }
  const ok = verifySelarWebhookSecret(
    req.headers["x-webhook-secret"] as string | undefined,
    req.headers.authorization,
    secret
  );
  if (!ok) {
    return res.status(401).json({ error: "Invalid Selar webhook secret." });
  }

  try {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body || {});
    const body = JSON.parse(raw) as Record<string, unknown>;
    const data = (body.data && typeof body.data === "object" ? body.data : body) as Record<string, unknown>;
    const customer = (data.customer && typeof data.customer === "object" ? data.customer : {}) as Record<string, unknown>;

    const email = String(customer.email || data.customer_email || data.email || "").trim().toLowerCase();
    const productName = String(data.product_name || data.product || body.product_name || "").toLowerCase();
    const explicitPlan = String(data.plan || data.plan_id || body.plan || "").toLowerCase();
    const explicitCadence = String(data.cadence || data.interval || body.cadence || "").toLowerCase();
    const reference = String(
      data.transaction_reference || data.order_id || data.reference || body.order_id || `SLR_WH_${crypto.randomBytes(6).toString("hex").toUpperCase()}`
    ).trim();
    const amountRaw = Number(data.amount || data.price || 0);
    const currency = String(data.currency || "NGN").trim().toUpperCase().slice(0, 6);

    if (!email) {
      return res.status(400).json({ error: "Customer email is required in Selar webhook payload." });
    }

    const userRow = db
      .prepare("SELECT id FROM users WHERE LOWER(email) = ?")
      .get(email) as { id: string } | undefined;

    if (!userRow) {
      return res.status(404).json({ error: "No ULTIMATE AI account matches that buyer email yet." });
    }

    const planId: "pro" | "business" =
      explicitPlan === "business" || productName.includes("business") ? "business" : "pro";
    const cadence: "monthly" | "annual" =
      explicitCadence === "annual" || explicitCadence === "yearly" || productName.includes("annual") || productName.includes("year")
        ? "annual"
        : "monthly";

    const result = applyPaidUpgrade({
      userId: userRow.id,
      planId,
      cadence,
      provider: "selar",
      reference,
      amountCents: Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) : 0,
      currency: currency || "NGN",
    });

    return res.json({ received: true, upgraded: !result.alreadyProcessed, plan: planId, cadence, reference });
  } catch {
    return res.status(400).json({ error: "Malformed Selar webhook payload." });
  }
}

export function handleStripeWebhook(req: Request, res: Response) {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  const sigHeader = req.headers["stripe-signature"] as string | undefined;

  if (!secret || !verifyStripeSignature(rawBody, sigHeader, secret)) {
    return res.status(400).send("Invalid Stripe signature.");
  }

  try {
    const event = JSON.parse(rawBody.toString("utf8")) as {
      type?: string;
      data?: {
        object?: {
          id?: string;
          payment_status?: string;
          customer?: string;
          amount_total?: number;
          currency?: string;
          metadata?: { user_id?: string; plan_id?: string; cadence?: string };
        };
      };
    };

    if (event.type === "checkout.session.completed") {
      const s = event.data?.object;
      if (s?.id && s.payment_status === "paid" && s.metadata?.user_id) {
        const planId = s.metadata.plan_id === "business" ? "business" : "pro";
        const cadence = s.metadata.cadence === "annual" ? "annual" : "monthly";
        applyPaidUpgrade({
          userId: s.metadata.user_id,
          planId,
          cadence,
          provider: "stripe",
          reference: s.id,
          amountCents: Number(s.amount_total || 0),
          currency: String(s.currency || "usd").toUpperCase(),
          stripeCustomerId: typeof s.customer === "string" ? s.customer : null,
        });
      }
    }
    return res.json({ received: true });
  } catch {
    return res.status(400).send("Malformed webhook event.");
  }
}

export function handlePaystackWebhook(req: Request, res: Response) {
  const secret = (process.env.PAYSTACK_SECRET_KEY || "").trim();
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  const sigHeader = req.headers["x-paystack-signature"] as string | undefined;

  if (!secret || !verifyPaystackSignature(rawBody, sigHeader, secret)) {
    return res.status(400).send("Invalid Paystack signature.");
  }

  try {
    const event = JSON.parse(rawBody.toString("utf8")) as {
      event?: string;
      data?: {
        reference?: string;
        amount?: number;
        currency?: string;
        status?: string;
        metadata?: { user_id?: string; plan_id?: string; cadence?: string; expected_subunit?: number };
      };
    };

    if (event.event === "charge.success" && event.data?.reference && event.data.metadata?.user_id) {
      const tx = event.data;
      const expectedMin = Number(tx.metadata?.expected_subunit || 0);
      if (expectedMin === 0 || Number(tx.amount || 0) >= expectedMin) {
        const planId = tx.metadata?.plan_id === "business" ? "business" : "pro";
        const cadence = tx.metadata?.cadence === "annual" ? "annual" : "monthly";
        applyPaidUpgrade({
          userId: String(tx.metadata?.user_id),
          planId,
          cadence,
          provider: "paystack",
          reference: String(tx.reference),
          amountCents: Number(tx.amount || 0),
          currency: String(tx.currency || "NGN").toUpperCase(),
        });
      }
    }
    return res.json({ received: true });
  } catch {
    return res.status(400).send("Malformed webhook event.");
  }
}

// 7. Admin Pricing & Payment Gateway Management
billingRouter.get("/admin/billing/overview", requireAuth, requireAdmin, (_req: AuthedRequest, res) => {
  const prices = db
    .prepare("SELECT plan_id, monthly_usd_cents, annual_usd_cents, selar_monthly_url, selar_annual_url, updated_at FROM plan_prices")
    .all();
  const records = db
    .prepare(
      `SELECT b.id, b.user_id, u.email as user_email, b.plan, b.provider, b.amount_cents, b.currency, b.status, b.reference, b.created_at
       FROM billing_records b
       LEFT JOIN users u ON u.id = b.user_id
       ORDER BY b.created_at DESC
       LIMIT 50`
    )
    .all();

  const paidUsdRow = db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) as total FROM billing_records WHERE status = 'paid' AND currency = 'USD'")
    .get() as { total: number };
  const paidNgnRow = db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) as total FROM billing_records WHERE status = 'paid' AND currency = 'NGN'")
    .get() as { total: number };

  return res.json({
    gateways: getGatewayStatus(),
    prices,
    records,
    revenueUsdCents: Number(paidUsdRow?.total || 0),
    revenueNgnKobo: Number(paidNgnRow?.total || 0),
  });
});

billingRouter.patch("/admin/billing/prices/:planId", requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const planId = String(req.params.planId || "");
  if (planId !== "pro" && planId !== "business") {
    return res.status(400).json({ error: "Only Pro and Business prices can be edited." });
  }

  const monthlyUsd = Number(req.body?.monthlyUsd);
  const annualUsd = Number(req.body?.annualUsd);
  if (!Number.isFinite(monthlyUsd) || monthlyUsd < 1 || monthlyUsd > 10000) {
    return res.status(400).json({ error: "Monthly price must be between $1 and $10,000." });
  }
  if (!Number.isFinite(annualUsd) || annualUsd < 1 || annualUsd > 100000) {
    return res.status(400).json({ error: "Annual price must be between $1 and $100,000." });
  }

  const rawMonthlyUrl = String(req.body?.selarMonthlyUrl || "").trim();
  const rawAnnualUrl = String(req.body?.selarAnnualUrl || "").trim();
  if (rawMonthlyUrl && !isAllowedSelarUrl(rawMonthlyUrl)) {
    return res.status(400).json({ error: "Monthly Selar link must be an HTTPS URL on selar.co or selar.com." });
  }
  if (rawAnnualUrl && !isAllowedSelarUrl(rawAnnualUrl)) {
    return res.status(400).json({ error: "Annual Selar link must be an HTTPS URL on selar.co or selar.com." });
  }

  const monthlyCents = Math.round(monthlyUsd * 100);
  const annualCents = Math.round(annualUsd * 100);
  db.prepare(
    `INSERT INTO plan_prices (plan_id, monthly_usd_cents, annual_usd_cents, selar_monthly_url, selar_annual_url, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(plan_id) DO UPDATE SET
       monthly_usd_cents = excluded.monthly_usd_cents,
       annual_usd_cents = excluded.annual_usd_cents,
       selar_monthly_url = excluded.selar_monthly_url,
       selar_annual_url = excluded.selar_annual_url,
       updated_at = excluded.updated_at`
  ).run(planId, monthlyCents, annualCents, rawMonthlyUrl, rawAnnualUrl, nowIso());

  logAudit(req.user!.id, "admin_update_price", planId, `monthly=$${monthlyUsd},annual=$${annualUsd},selar=${Boolean(rawMonthlyUrl || rawAnnualUrl)}`, req.ip || "");
  return res.json({ ok: true, planId, monthlyUsdCents: monthlyCents, annualUsdCents: annualCents, selarMonthlyUrl: rawMonthlyUrl, selarAnnualUrl: rawAnnualUrl });
});
