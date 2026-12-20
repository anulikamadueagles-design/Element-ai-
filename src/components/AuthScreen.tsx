import React, { useEffect, useState } from "react";
import { apiFetch, setAuthToken } from "../lib/api";
import { signInWithGoogle } from "../lib/firebaseAuth";
import type { User } from "../types";
import { ArrowRight, KeyRound, Lock, Mail, ShieldCheck, User as UserIcon } from "lucide-react";

interface AuthScreenProps {
  onAuthenticated: (user: User) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register" | "reset">("login");
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [issuedTokenHint, setIssuedTokenHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showLegal, setShowLegal] = useState<"privacy" | "terms" | null>(null);

  useEffect(() => {
    apiFetch<{ hasAdmin: boolean }>("/api/auth/status")
      .then((d) => {
        setHasAdmin(d.hasAdmin);
        if (!d.hasAdmin) setMode("register");
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await apiFetch<{ user: User; token: string }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === "register") {
        const res = await apiFetch<{ user: User; token: string }>("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, name, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === "reset") {
        if (!resetToken) {
          const res = await apiFetch<{ message: string; verificationToken?: string }>("/api/auth/password-reset/request", {
            method: "POST",
            body: JSON.stringify({ email }),
          });
          setInfo(res.message);
          if (res.verificationToken) setIssuedTokenHint(res.verificationToken);
        } else {
          await apiFetch("/api/auth/password-reset/confirm", {
            method: "POST",
            body: JSON.stringify({ token: resetToken, newPassword: password }),
          });
          setInfo("Password updated. You can now sign in.");
          setMode("login");
          setResetToken("");
          setIssuedTokenHint(null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const idToken = await signInWithGoogle();
      const res = await apiFetch<{ user: User; token: string }>("/api/auth/google", {
        method: "POST",
        body: JSON.stringify({ idToken }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google sign-in failed";
      if (!msg.includes("popup-closed-by-user")) {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#0d0e14] text-neutral-900 dark:text-[#f3f4f6] flex flex-col lg:flex-row">
      {/* Left Minimal Showcase */}
      <div className="relative lg:w-1/2 min-h-[240px] lg:min-h-screen overflow-hidden bg-[#08090d] flex flex-col justify-between p-8 lg:p-14 border-b lg:border-b-0 lg:border-r border-[#e8decb] dark:border-white/[0.08]">
        <img
          src="/src/assets/images/ultimate_studio_backdrop_1795639754445.jpg"
          alt="ULTIMATE AI workspace backdrop"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#08090d] via-[#1C0E10]/70 to-red-950/35" />

        <div className="relative z-10 flex items-center gap-3">
          <img
            src="/src/assets/images/ultimate_ai_emblem_1795639753762.jpg"
            alt="ULTIMATE AI emblem"
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-full object-cover border border-white/15"
          />
          <span className="font-display text-lg font-semibold tracking-tight text-white">ULTIMATE AI</span>
        </div>

        <div className="relative z-10 max-w-lg space-y-4 mt-10 lg:mt-0">
          <h1 className="font-display text-3xl lg:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
            Conversational intelligence, deep synthesis, and creative studios in one workspace.
          </h1>
          <p className="text-sm lg:text-base text-neutral-300 leading-relaxed">
            Chat seamlessly with Gemini, inspect documents and spreadsheets, run code in an isolated sandbox, and manage private account memory.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2 text-xs text-neutral-400">
            <span>Chat & Vision</span>
            <span aria-hidden="true">·</span>
            <span>Private Memory</span>
            <span aria-hidden="true">·</span>
            <span>Voice & Code Studios</span>
          </div>
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              {mode === "login" ? "Welcome back" : mode === "register" ? "Create your account" : "Reset password"}
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {mode === "login"
                ? "Sign in to access your conversations, projects, and memory."
                : mode === "register"
                ? !hasAdmin
                  ? "First account created receives Administrator access."
                  : "Register for private workspace storage and AI tools."
                : "Request a verification token to reset your password."}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-[#08090d] border border-neutral-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); }}
              className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === "login" ? "bg-white dark:bg-[#12141c] text-neutral-900 dark:text-white shadow-sm" : "text-neutral-500 dark:text-neutral-400"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode("register"); setError(null); }}
              className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === "register" ? "bg-white dark:bg-[#12141c] text-neutral-900 dark:text-white shadow-sm" : "text-neutral-500 dark:text-neutral-400"
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => { setMode("reset"); setError(null); }}
              className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                mode === "reset" ? "bg-white dark:bg-[#12141c] text-neutral-900 dark:text-white shadow-sm" : "text-neutral-500 dark:text-neutral-400"
              }`}
            >
              Reset
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-amber-300">
              {error}
            </div>
          )}

          {info && (
            <div className="rounded-xl border border-neutral-300 dark:border-white/15 bg-neutral-100 dark:bg-[#12141c] px-4 py-3 text-sm space-y-1">
              <p>{info}</p>
              {issuedTokenHint && (
                <p className="font-mono text-xs break-all select-all">Token: {issuedTokenHint}</p>
              )}
            </div>
          )}

          {mode !== "reset" && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-full border border-neutral-300 dark:border-white/15 bg-white hover:bg-neutral-50 dark:bg-[#12141c] dark:hover:bg-[#333333] text-neutral-900 dark:text-white disabled:opacity-50 px-5 py-2.5 text-sm font-medium transition-colors"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Sign in with Google</span>
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-neutral-200 dark:border-white/[0.08]" />
                <span className="mx-3 shrink-0 text-[11px] uppercase tracking-wider text-neutral-400">or with email</span>
                <div className="flex-grow border-t border-neutral-200 dark:border-white/[0.08]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Full Name</label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-3 h-4 w-4 text-neutral-400" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ada Lovelace"
                    className="w-full rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#12141c] pl-10 pr-4 py-2.5 text-sm focus:border-amber-500 dark:focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-neutral-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#12141c] pl-10 pr-4 py-2.5 text-sm focus:border-amber-500 dark:focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            {mode === "reset" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  Verification Token (leave blank first to request one)
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-neutral-400" />
                  <input
                    type="text"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste verification token"
                    className="w-full rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#12141c] pl-10 pr-4 py-2.5 text-sm font-mono focus:border-amber-500 dark:focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {(mode !== "reset" || resetToken) && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {mode === "reset" ? "New Password (min 8 chars)" : "Password"}
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 h-4 w-4 text-neutral-400" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#12141c] pl-10 pr-4 py-2.5 text-sm focus:border-amber-500 dark:focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 px-5 py-2.5 text-sm font-semibold transition-colors"
            >
              <span>
                {loading
                  ? "Processing..."
                  : mode === "login"
                  ? "Continue"
                  : mode === "register"
                  ? "Create Account"
                  : resetToken
                  ? "Update Password"
                  : "Send Reset Token"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="pt-3 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 border-t border-neutral-200 dark:border-white/[0.06]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Private per-account workspace</span>
            </span>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setShowLegal("privacy")} className="hover:underline">
                Privacy
              </button>
              <button type="button" onClick={() => setShowLegal("terms")} className="hover:underline">
                Terms
              </button>
            </div>
          </div>
        </div>
      </div>

      {showLegal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-w-lg w-full rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#12141c] p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold">
              {showLegal === "privacy" ? "Privacy & Data Isolation" : "Terms of Service"}
            </h3>
            <div className="text-sm text-neutral-600 dark:text-neutral-300 space-y-2 max-h-72 overflow-y-auto">
              {showLegal === "privacy" ? (
                <>
                  <p>ULTIMATE AI isolates all conversations, uploaded documents, project workspaces, and memory per user account.</p>
                  <p>Memory requires explicit consent and can be paused, edited, or deleted at any time.</p>
                  <p>Temporary chats are excluded from history and memory extraction.</p>
                </>
              ) : (
                <>
                  <p>You retain ownership of your prompts, uploaded documents, and generated assets subject to provider terms.</p>
                  <p>Automated agents require explicit human approval before executing external actions.</p>
                </>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowLegal(null)}
                className="rounded-full bg-amber-600 hover:bg-amber-500 text-white px-5 py-2 text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
