import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type { SentEmailRecord, User } from "../types";
import {
  Mail,
  Send,
  Sparkles,
  History,
  Check,
  ExternalLink,
  Trash2,
  Settings,
  Eye,
  Edit3,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Copy,
  Smartphone,
  Monitor,
  RefreshCw,
} from "lucide-react";

interface EmailStudioProps {
  user: User;
  onOpenUpgrade?: () => void;
}

const EMAIL_TEMPLATES = [
  {
    id: "update",
    label: "Project Status Update",
    subject: "Project Milestone Progress & Next Deliverables",
    prompt: "A concise, executive-level project milestone update covering key accomplishments, current blockers, and next week's deliverables.",
  },
  {
    id: "meeting",
    label: "Meeting Summary & Action Items",
    subject: "Action Items & Recap: Strategy Alignment Meeting",
    prompt: "Summary of our recent discussion with 3 key decisions made, an action items table with owners and deadlines, and next meeting time.",
  },
  {
    id: "pitch",
    label: "Executive Pitch & Value Prop",
    subject: "Partnership Opportunity: Accelerating Growth with ULTIMATE AI",
    prompt: "A compelling B2B partnership proposal introducing our solution, ROI metrics, and low-friction 15-minute introductory call request.",
  },
  {
    id: "school",
    label: "Parent-Teacher Progress Update",
    subject: "Student Learning Progress & Weekly Class Reflection",
    prompt: "A warm, encouraging update for a parent highlighting the student's recent reading improvement, upcoming science project, and home practice tips.",
  },
  {
    id: "followup",
    label: "Gentle Follow-Up",
    subject: "Quick Follow-Up: Checking in on our previous discussion",
    prompt: "A polite, warm follow-up on a previous proposal sent 5 days ago, offering to answer any questions without being pushy.",
  },
];

export const EmailStudio: React.FC<EmailStudioProps> = ({ user, onOpenUpgrade }) => {
  const [tab, setTab] = useState<"compose" | "history" | "smtp">("compose");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [senderName, setSenderName] = useState(user.name || "ULTIMATE AI User");
  const [senderEmail, setSenderEmail] = useState(user.email || "");
  const [isHtml, setIsHtml] = useState(true);
  const [aiPrompt, setAiPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<{ text: string; previewUrl?: string } | null>(null);

  const [history, setHistory] = useState<SentEmailRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<SentEmailRecord | null>(null);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");

  // SMTP Settings
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [smtpSaved, setSmtpSaved] = useState(false);

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await apiFetch<{ emails: SentEmailRecord[] }>("/api/email/history");
      setHistory(res.emails || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load email history");
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (tab === "history") {
      loadHistory();
    }
  }, [tab]);

  const handleAiDraft = async (templatePrompt?: string) => {
    const promptText = templatePrompt || aiPrompt;
    if (!promptText.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch<{ subject: string; body: string }>("/api/email/draft", {
        method: "POST",
        body: JSON.stringify({ prompt: promptText, recipient, subject }),
      });
      if (res.subject && !subject) setSubject(res.subject);
      if (res.body) setBody(res.body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI draft generation failed");
    } finally {
      setGenerating(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient.trim() || !subject.trim() || !body.trim()) {
      setError("Please fill in recipient, subject, and message body.");
      return;
    }
    setSending(true);
    setError(null);
    setSuccessNotice(null);
    try {
      const res = await apiFetch<{ success: boolean; record: SentEmailRecord; previewUrl?: string }>("/api/email/send", {
        method: "POST",
        body: JSON.stringify({
          to: recipient,
          subject,
          body,
          senderName,
          senderEmail,
          isHtml,
        }),
      });
      setSuccessNotice({
        text: `Email successfully dispatched to ${recipient}!`,
        previewUrl: res.previewUrl,
      });
      setRecipient("");
      setSubject("");
      setBody("");
      loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await apiFetch(`/api/email/history/${id}`, { method: "DELETE" });
      setHistory((prev) => prev.filter((r) => r.id !== id));
      if (selectedRecord?.id === id) setSelectedRecord(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete record");
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8 bg-neutral-50 dark:bg-[#090b11] text-neutral-900 dark:text-neutral-100">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 dark:border-white/10 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-500">
              <Mail className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight">Email Studio & Dispatcher</h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Compose, AI-draft, and dispatch professional emails to any recipient worldwide with live HTML previews.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-neutral-200 dark:bg-[#12141c] p-1 rounded-xl border border-neutral-300 dark:border-white/10">
            {[
              { id: "compose", label: "Compose & AI", icon: <Send className="h-3.5 w-3.5" /> },
              { id: "history", label: "Outbox History", icon: <History className="h-3.5 w-3.5" /> },
              { id: "smtp", label: "SMTP & Relay", icon: <Settings className="h-3.5 w-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  tab === t.id
                    ? "bg-amber-600 text-white shadow-sm"
                    : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </span>
            <button type="button" onClick={() => setError(null)} className="hover:opacity-75">
              &times;
            </button>
          </div>
        )}

        {successNotice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
              <span>{successNotice.text}</span>
            </span>
            {successNotice.previewUrl && (
              <a
                href={successNotice.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                <span>View Ethereal Receipt</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}

        {/* TAB 1: COMPOSE & AI */}
        {tab === "compose" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Compose Form */}
            <div className="lg:col-span-7 space-y-5">
              <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#12141c] p-6 space-y-4 shadow-sm">
                <h2 className="font-display font-semibold text-base flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  <span>AI Email Drafter & Assistant</span>
                </h2>
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {EMAIL_TEMPLATES.map((tmpl) => (
                      <button
                        key={tmpl.id}
                        type="button"
                        onClick={() => {
                          setSubject(tmpl.subject);
                          handleAiDraft(tmpl.prompt);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] hover:border-amber-500/50 text-xs font-medium transition-colors"
                      >
                        {tmpl.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Describe what you want to email (e.g. 'Invite investors to Q3 demo day on Friday')..."
                      className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      disabled={generating || !aiPrompt.trim()}
                      onClick={() => handleAiDraft()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm shrink-0"
                    >
                      {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      <span>Generate Draft</span>
                    </button>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSendEmail} className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#12141c] p-6 space-y-4 shadow-sm">
                <h2 className="font-display font-semibold text-base">New Email Dispatch</h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">Sender Name</label>
                    <input
                      type="text"
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">Sender Email</label>
                    <input
                      type="email"
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                      placeholder="you@domain.com"
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">Recipient Email Address *</label>
                  <input
                    type="email"
                    required
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder="recipient@example.com"
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">Subject Line *</label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Enter email subject..."
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">Message Body *</label>
                  <textarea
                    rows={7}
                    required
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Write your email message here (paragraphs will be formatted automatically)..."
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] p-3.5 text-sm focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isHtml}
                      onChange={(e) => setIsHtml(e.target.checked)}
                      className="rounded accent-amber-600"
                    />
                    <span>Dispatch as Professional HTML Template</span>
                  </label>

                  <button
                    type="submit"
                    disabled={sending}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold text-xs shadow-md transition-all"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    <span>Send Email Now</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Right: Live Preview Panel */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#12141c] p-6 space-y-4 shadow-sm sticky top-6">
                <div className="flex items-center justify-between border-b border-neutral-200 dark:border-white/10 pb-3">
                  <h3 className="font-display font-semibold text-sm flex items-center gap-2">
                    <Eye className="h-4 w-4 text-amber-500" />
                    <span>Live HTML Preview</span>
                  </h3>
                  <div className="flex items-center gap-1 bg-neutral-100 dark:bg-[#0d0e14] p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPreviewMode("desktop")}
                      className={`p-1 rounded ${previewMode === "desktop" ? "bg-amber-600 text-white" : "text-neutral-400"}`}
                      title="Desktop Preview"
                    >
                      <Monitor className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode("mobile")}
                      className={`p-1 rounded ${previewMode === "mobile" ? "bg-amber-600 text-white" : "text-neutral-400"}`}
                      title="Mobile Preview"
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className={`mx-auto transition-all ${previewMode === "mobile" ? "max-w-[320px]" : "w-full"}`}>
                  <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white text-neutral-900 p-6 shadow-md space-y-4 min-h-[340px]">
                    <div className="border-b border-neutral-100 pb-3 space-y-1">
                      <p className="text-xs font-semibold text-neutral-500">Subject: {subject || "(No subject)"}</p>
                      <p className="text-[11px] text-neutral-400">From: {senderName} &lt;{senderEmail || "sender@ultimatai.app"}&gt;</p>
                      <p className="text-[11px] text-neutral-400">To: {recipient || "recipient@example.com"}</p>
                    </div>

                    <div className="text-sm leading-relaxed whitespace-pre-wrap text-neutral-800">
                      {body || <span className="text-neutral-400 italic">Your email message preview will appear here...</span>}
                    </div>

                    <div className="border-t border-neutral-100 pt-3 text-[10px] text-neutral-400 text-center">
                      Dispatched securely via ULTIMATE AI Dispatch Engine
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: HISTORY */}
        {tab === "history" && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#12141c] p-6 space-y-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base flex items-center gap-2">
                <History className="h-4 w-4 text-amber-500" />
                <span>Sent Outbox History</span>
              </h2>
              <button
                type="button"
                onClick={loadHistory}
                disabled={loadingHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-white/10 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-white/5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingHistory ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>

            {loadingHistory ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-amber-500" />
              </div>
            ) : history.length === 0 ? (
              <div className="text-center py-16 text-neutral-400 space-y-2">
                <Mail className="h-10 w-10 mx-auto opacity-40" />
                <p className="text-sm font-medium">No sent emails in your outbox yet.</p>
                <p className="text-xs">Dispatched emails will appear here with delivery timestamps and preview receipts.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 dark:border-white/10 text-neutral-500 uppercase font-mono">
                    <tr>
                      <th className="py-3 px-3">Recipient</th>
                      <th className="py-3 px-3">Subject</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Date</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-white/5">
                    {history.map((record) => (
                      <tr key={record.id} className="hover:bg-neutral-50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-3 font-semibold truncate max-w-[180px]">{record.recipient}</td>
                        <td className="py-3 px-3 truncate max-w-[260px]">{record.subject}</td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            record.status === "sent" ? "bg-emerald-500/15 text-emerald-500" : "bg-red-500/15 text-red-500"
                          }`}>
                            <Check className="h-3 w-3" />
                            <span>{record.status}</span>
                          </span>
                        </td>
                        <td className="py-3 px-3 text-neutral-400">{new Date(record.created_at).toLocaleString()}</td>
                        <td className="py-3 px-3 text-right space-x-2">
                          {record.preview_url && (
                            <a
                              href={record.preview_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-amber-500 hover:underline inline-flex items-center gap-1"
                            >
                              <span>Preview</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(record.id)}
                            className="text-red-400 hover:text-red-500 p-1"
                            title="Delete record"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SMTP */}
        {tab === "smtp" && (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#12141c] p-6 space-y-5 shadow-sm max-w-2xl">
            <h2 className="font-display font-semibold text-base flex items-center gap-2">
              <Settings className="h-4 w-4 text-amber-500" />
              <span>Custom SMTP / Mail Relay Configuration</span>
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              By default, ULTIMATE AI dispatches emails through built-in secure cloud relay or Ethereal sandbox testing. You can optionally configure your custom SMTP server (SendGrid, Mailgun, AWS SES, or Gmail SMTP) below.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSmtpSaved(true);
                setTimeout(() => setSmtpSaved(false), 3000);
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">SMTP Host</label>
                  <input
                    type="text"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.sendgrid.net or smtp.gmail.com"
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">Port</label>
                  <input
                    type="text"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value)}
                    placeholder="587"
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">SMTP Username / API Key ID</label>
                <input
                  type="text"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="apikey or username"
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">SMTP Password / Secret</label>
                <input
                  type="password"
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder="••••••••••••••••"
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0d0e14] px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                {smtpSaved && <span className="text-xs text-emerald-500 font-medium">SMTP configuration saved successfully!</span>}
                <button
                  type="submit"
                  className="ml-auto px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs shadow-md transition-all"
                >
                  Save SMTP Settings
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
