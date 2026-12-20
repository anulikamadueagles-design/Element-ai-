export interface SensitiveFinding {
  label: string;
  count: number;
}

const SENSITIVE_PATTERNS: Array<{ label: string; regex: RegExp; placeholder: string }> = [
  {
    label: "OpenAI / API key",
    regex: /\bsk-[a-zA-Z0-9_-]{16,}\b/g,
    placeholder: "[REDACTED_API_KEY]",
  },
  {
    label: "Google API key",
    regex: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    placeholder: "[REDACTED_GOOGLE_KEY]",
  },
  {
    label: "GitHub token",
    regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
    placeholder: "[REDACTED_GITHUB_TOKEN]",
  },
  {
    label: "Bearer token",
    regex: /Bearer\s+[A-Za-z0-9._-]{20,}/gi,
    placeholder: "Bearer [REDACTED_TOKEN]",
  },
  {
    label: "Private key block",
    regex: /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g,
    placeholder: "[REDACTED_PRIVATE_KEY]",
  },
  {
    label: "Email address",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    placeholder: "[REDACTED_EMAIL]",
  },
];

export function detectSensitiveData(text: string): SensitiveFinding[] {
  if (!text || text.length < 6) return [];
  const findings: SensitiveFinding[] = [];
  for (const rule of SENSITIVE_PATTERNS) {
    const matches = text.match(rule.regex);
    if (matches && matches.length > 0) {
      findings.push({ label: rule.label, count: matches.length });
    }
  }
  return findings;
}

export function redactSensitiveText(text: string): { redacted: string; replacedCount: number } {
  let out = text;
  let replacedCount = 0;
  for (const rule of SENSITIVE_PATTERNS) {
    out = out.replace(rule.regex, () => {
      replacedCount += 1;
      return rule.placeholder;
    });
  }
  return { redacted: out, replacedCount };
}
