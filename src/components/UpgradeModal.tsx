import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type { BillingStatus, PlanLimitDetail, User } from "../types";
import { SolarEmblem } from "./SolarEmblem";
import { Check, CreditCard, Crown, ExternalLink, KeyRound, Lock, X } from "lucide-react";

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  user: User;
  billing: BillingStatus | null;
  limitContext?: PlanLimitDetail | null;
  onUserUpdated: (user: User) => void;
  onBillingUpdated: (billing: BillingStatus) => void;
}

function isTrustedCheckoutUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const isAllowed = (domain: string) => host === domain || host.endsWith(`.${domain}`);
    return (
      parsed.protocol === "https:" &&
      (isAllowed("selar.co") ||
        isAllowed("selar.com") ||
        isAllowed("stripe.com") ||
        isAllowed("paystack.com") ||
        isAllowed("paystack.co"))
    );
  } catch {
    return false;
  }
}

export const UpgradeModal: React.FC<UpgradeModalProps> = ({
  open,
  onClose,
  user,
  billing,
  limitContext,
  onUserUpdated,
  onBillingUpdated,
}) => {
  const [cadence, setCadence] = useState<"monthly" | "annual">("monthly");
  const [accessCode, setAccessCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [busyCheckout, setBusyCheckout] = useState<string | null>(null);
  const [checkoutLink, setCheckoutLink] = useState<{ provider: string; url: string } | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCodeBox, setShowCodeBox] = useState(false);

  useEffect(() => {
    if (open) {
      setFeedback(null);
      setCheckoutLink(null);
      apiFetch<BillingStatus>("/api/billing/status")
        .then((d) => onBillingUpdated(d))
        .catch(() => {});
    }
  }, [open]);

  if (!open) return null;

  const plans = billing?.plans || [];
  const mainPlans = plans.filter((p) => p.id !== "enterprise");
  const enterprisePlan = plans.find((p) => p.id === "enterprise");
  const currentPlan = billing?.plan || user.plan || "free";
  const usage = billing?.usage;
  const entitlements = billing?.entitlements;
  const gateways = billing?.gateways;

  const startCheckout = async (planId: "pro" | "business", provider: "selar" | "stripe" | "paystack") => {
    setBusyCheckout(`${planId}:${provider}`);
    setFeedback(null);
    setCheckoutLink(null);
    try {
      const res = await apiFetch<{ url: string }>(`/api/billing/checkout/${provider}`, {
        method: "POST",
        body: JSON.stringify({ plan: planId, cadence }),
      });
      if (!res.url || !isTrustedCheckoutUrl(res.url)) {
        throw new Error("Received an invalid checkout URL from the server.");
      }
      const label = provider === "selar" ? "Selar" : provider === "stripe" ? "Stripe" : "Paystack";
      setCheckoutLink({ provider: label, url: res.url });
      // Redirect when not blocked by an embedded sandbox iframe
      if (window.self === window.top) {
        window.location.href = res.url;
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Could not start checkout." });
    } finally {
      setBusyCheckout(null);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = accessCode.trim();
    if (!code) return;
    setRedeeming(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: User; message: string }>("/api/pro/redeem", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      onUserUpdated(res.user);
      setAccessCode("");
      const updatedBilling = await apiFetch<BillingStatus>("/api/billing/status");
      onBillingUpdated(updatedBilling);
      setFeedback({ ok: true, text: res.message });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Invalid access code." });
    } finally {
      setRedeeming(false);
    }
  };

  const quotaPct = (used: number, max: number) => Math.min(100, max > 0 ? Math.round((used / max) * 100) : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Upgrade ULTIMATE AI plan"
    >
      <div
        className="relative w-full max-w-4xl rounded-2xl border border-[#e8decb] dark:border-neutral-800 bg-[#faf9f6] dark:bg-[#0d0e14] text-[#2c2620] dark:text-neutral-100 shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-7 py-5 border-b border-[#e8decb] dark:border-neutral-800/80">
          <div className="flex items-center gap-3 min-w-0">
            <SolarEmblem size="sm" />
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight [text-wrap:balance]">
                Upgrade your ULTIMATE AI plan
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Current plan: <span className="capitalize font-medium text-amber-700 dark:text-amber-400">{currentPlan}</span>
                {usage && entitlements ? (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">{usage.messagesToday}/{entitlements.messagesPerDay} messages today</span>
                  </>
                ) : null}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 sm:px-7 py-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Limit hit banner when triggered by a gated action */}
          {limitContext && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-start gap-3">
              <Lock className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-[#2c2620] dark:text-neutral-100">
                  {limitContext.feature ? `${limitContext.feature} is on ${String(limitContext.requiredPlan || "pro").toUpperCase()}` : "Plan limit reached"}
                </p>
                <p className="text-neutral-600 dark:text-neutral-300">{limitContext.error}</p>
              </div>
            </div>
          )}

          {/* Billing feedback / secure checkout link */}
          {feedback && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs ${
                feedback.ok
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {checkoutLink && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>Your secure <strong>{checkoutLink.provider}</strong> checkout session is ready.</span>
              <a
                href={checkoutLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 px-3.5 py-2 font-semibold whitespace-nowrap shrink-0"
              >
                <span>Open {checkoutLink.provider} Checkout</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          {/* Billing cadence segmented control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-black/[0.05] dark:bg-[#141620] border border-[#e8decb] dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setCadence("monthly")}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cadence === "monthly"
                    ? "bg-white dark:bg-[#1f2230] text-[#2c2620] dark:text-white shadow-sm"
                    : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCadence("annual")}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cadence === "annual"
                    ? "bg-white dark:bg-[#1f2230] text-[#2c2620] dark:text-white shadow-sm"
                    : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                Annual · Save 20%
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowCodeBox((s) => !s)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Have an access code?</span>
            </button>
          </div>

          {/* 3-Column Tier Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {mainPlans.map((plan) => {
              const isCurrent = currentPlan === plan.id;
              const isPopular = plan.id === "pro";
              const isPaid = plan.id === "pro" || plan.id === "business";
              const price = cadence === "annual" ? plan.annualPriceUsd : plan.monthlyPriceUsd;
              const totalBilled = cadence === "annual" ? (price ?? 0) * 12 : (price ?? 0);
              const ngnAmount =
                isPaid && gateways?.paystackCurrency === "NGN"
                  ? Math.round(totalBilled * (gateways.paystackNgnRate || 1600))
                  : null;

              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-2xl border p-5 transition-colors ${
                    isPopular
                      ? "border-amber-500/70 bg-white dark:bg-[#131622]"
                      : "border-[#e8decb] dark:border-neutral-800 bg-white dark:bg-[#11131b]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold flex items-center gap-1.5">
                      {isPopular && <Crown className="h-4 w-4 text-amber-500 shrink-0" />}
                      <span>{plan.name}</span>
                    </h3>
                    {isPopular && (
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{plan.tagline}</p>

                  <div className="mt-4 pb-4 border-b border-[#e8decb] dark:border-neutral-800/80 space-y-1">
                    <div className="flex items-baseline gap-1">
                      <span className="font-display text-3xl font-bold tabular-nums">
                        ${(price ?? 0).toFixed(price && price % 1 !== 0 ? 2 : 0)}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">
                        / month{cadence === "annual" && isPaid ? " billed annually" : ""}
                      </span>
                    </div>
                    {isPaid && (
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {cadence === "annual" ? `$${totalBilled.toFixed(0)}/year` : `$${totalBilled.toFixed(0)}/month`}
                        {ngnAmount ? ` · ≈ ₦${ngnAmount.toLocaleString()} via Paystack` : ""}
                      </p>
                    )}
                  </div>

                  <ul className="mt-4 space-y-2.5 text-xs text-neutral-700 dark:text-neutral-200 flex-1">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>

                  {isCurrent ? (
                    <button
                      type="button"
                      disabled
                      className="mt-5 w-full rounded-xl py-2.5 text-xs font-semibold border border-[#e8decb] dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 cursor-default"
                    >
                      Current Plan
                    </button>
                  ) : isPaid ? (
                    <div className="mt-5 space-y-2">
                      <button
                        type="button"
                        disabled={busyCheckout !== null}
                        onClick={() => startCheckout(plan.id as "pro" | "business", "selar")}
                        className={`w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                          isPopular
                            ? "bg-amber-500 hover:bg-amber-400 text-neutral-950"
                            : "bg-[#2c2620] hover:bg-neutral-800 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-white"
                        }`}
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {busyCheckout === `${plan.id}:selar` ? "Opening Selar..." : "Pay with Selar"}
                        </span>
                      </button>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busyCheckout !== null}
                          onClick={() => startCheckout(plan.id as "pro" | "business", "stripe")}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#e8decb] dark:border-neutral-700 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] py-2 text-[11px] font-medium text-[#2c2620] dark:text-neutral-200 transition-colors whitespace-nowrap disabled:opacity-60"
                        >
                          <CreditCard className="h-3 w-3 shrink-0" />
                          <span>{busyCheckout === `${plan.id}:stripe` ? "Stripe..." : "Stripe"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyCheckout !== null}
                          onClick={() => startCheckout(plan.id as "pro" | "business", "paystack")}
                          className="rounded-xl border border-amber-500/40 hover:bg-amber-500/10 py-2 text-[11px] font-medium text-amber-700 dark:text-amber-300 transition-colors whitespace-nowrap disabled:opacity-60"
                        >
                          {busyCheckout === `${plan.id}:paystack` ? "Paystack..." : "Paystack"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="mt-5 w-full rounded-xl py-2.5 text-xs font-medium border border-[#e8decb] dark:border-neutral-800 text-neutral-400 cursor-default"
                    >
                      Included Free
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Gateway Readiness Note (honest status when links/keys are not yet added) */}
          {gateways && (!gateways.selarConfigured || !gateways.selarWebhookConfigured || !gateways.stripeConfigured || !gateways.paystackConfigured) && (
            <div className="rounded-xl border border-[#e8decb] dark:border-neutral-800 bg-white dark:bg-[#11131b] px-4 py-3 text-xs text-neutral-600 dark:text-neutral-300 space-y-1">
              <p className="font-semibold text-[#2c2620] dark:text-neutral-100">Payment gateway setup</p>
              <p>
                Selar links: <strong>{gateways.selarConfigured ? "Ready" : "Add product URLs in Admin Console"}</strong>
                <span aria-hidden="true"> · </span>
                Selar webhook: <strong>{gateways.selarWebhookConfigured ? "Verified" : "Add SELAR_WEBHOOK_SECRET"}</strong>
                <span aria-hidden="true"> · </span>
                Stripe: <strong>{gateways.stripeConfigured ? "Connected" : "Optional"}</strong>
                <span aria-hidden="true"> · </span>
                Paystack: <strong>{gateways.paystackConfigured ? "Connected" : "Optional"}</strong>
              </p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Paste your Selar product checkout links in Admin Console → Pricing &amp; Payment Gateways. Add SELAR_WEBHOOK_SECRET in Secrets to enable automatic upgrades from Selar sales via Zapier or Make.
              </p>
            </div>
          )}

          {/* Enterprise Strip */}
          {enterprisePlan && (
            <div className="rounded-2xl border border-[#e8decb] dark:border-neutral-800 bg-white dark:bg-[#11131b] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">
                  {enterprisePlan.name} <span className="font-normal text-neutral-500 dark:text-neutral-400">· {enterprisePlan.tagline}</span>
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                  {enterprisePlan.messagesPerDay.toLocaleString()} messages/day · {enterprisePlan.researchPerDay.toLocaleString()} research/day · {enterprisePlan.imagesPerDay.toLocaleString()} images/day · Full audit &amp; admin provisioning
                </p>
              </div>
              <button
                type="button"
                disabled={currentPlan === "enterprise"}
                onClick={() => {
                  setShowCodeBox(true);
                  document.getElementById("upgrade-access-code-input")?.focus();
                }}
                className="rounded-xl border border-amber-500/40 px-4 py-2 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {currentPlan === "enterprise" ? "Active" : "Redeem Enterprise Code"}
              </button>
            </div>
          )}

          {/* Live Daily Usage Snapshot */}
          {usage && entitlements && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              {[
                { label: "Messages today", used: usage.messagesToday, max: entitlements.messagesPerDay },
                { label: "Research today", used: usage.researchToday, max: entitlements.researchPerDay },
                { label: "Images today", used: usage.imagesToday, max: entitlements.imagesPerDay },
                { label: "Book projects", used: usage.booksTotal, max: entitlements.maxBooks },
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-neutral-500 dark:text-neutral-400">{item.label}</span>
                    <span className="font-mono tabular-nums text-[#2c2620] dark:text-neutral-200">
                      {item.used}/{item.max}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/[0.06] dark:bg-neutral-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all"
                      style={{ width: `${quotaPct(item.used, item.max)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Real Access Code Redemption Box */}
          {(showCodeBox || limitContext) && (
            <form
              onSubmit={handleRedeem}
              className="rounded-2xl border border-[#e8decb] dark:border-neutral-800 bg-white dark:bg-[#11131b] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                  <span>Redeem Access Code</span>
                </span>
                <span className="text-neutral-500 dark:text-neutral-400">
                  Admins can generate promo or enterprise codes in Admin Console.
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="upgrade-access-code-input"
                  type="text"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                  placeholder="PRO-XXXX / BIZ-XXXX / ENT-XXXX"
                  className="flex-1 rounded-xl border border-[#e8decb] dark:border-neutral-700 bg-[#faf9f6] dark:bg-[#0d0e14] px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={redeeming || !accessCode.trim()}
                  className="rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 px-5 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {redeeming ? "Activating..." : "Activate Plan"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
