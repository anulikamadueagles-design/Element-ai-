import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const STORAGE_ROOT = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.resolve(process.env.RAILWAY_VOLUME_MOUNT_PATH)
  : process.cwd();

const DATA_DIR = path.join(STORAGE_ROOT, "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
  : path.join(DATA_DIR, "ultimate_ai.db");

const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      plan TEXT NOT NULL DEFAULT 'free',
      email_verified INTEGER NOT NULL DEFAULT 0,
      preferred_model TEXT NOT NULL DEFAULT 'auto',
      theme TEXT NOT NULL DEFAULT 'dark',
      memory_enabled INTEGER NOT NULL DEFAULT 1,
      memory_consent INTEGER NOT NULL DEFAULT 1,
      language TEXT NOT NULL DEFAULT 'en',
      avatar_url TEXT DEFAULT '/src/assets/images/default_user_avatar_1795639754409.jpg',
      created_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      instructions TEXT DEFAULT '',
      agent_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT DEFAULT NULL,
      folder TEXT DEFAULT '',
      title TEXT NOT NULL,
      model_id TEXT NOT NULL DEFAULT 'auto',
      agent_id TEXT DEFAULT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_temporary INTEGER NOT NULL DEFAULT 0,
      tone TEXT DEFAULT 'balanced',
      response_length TEXT DEFAULT 'medium',
      share_token TEXT DEFAULT NULL,
      share_expires_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model_id TEXT DEFAULT NULL,
      attachments_json TEXT DEFAULT '[]',
      citations_json TEXT DEFAULT '[]',
      artifacts_json TEXT DEFAULT '[]',
      thinking_summary TEXT DEFAULT '',
      follow_ups_json TEXT DEFAULT '[]',
      tokens_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT DEFAULT NULL,
      category TEXT NOT NULL DEFAULT 'preference',
      content TEXT NOT NULL,
      embedding_json TEXT DEFAULT NULL,
      importance INTEGER NOT NULL DEFAULT 3,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT DEFAULT NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      extracted_text TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      instructions TEXT NOT NULL,
      model_id TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      tools_json TEXT NOT NULL DEFAULT '[]',
      memory_enabled INTEGER NOT NULL DEFAULT 1,
      requires_approval_for_external INTEGER NOT NULL DEFAULT 1,
      is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      goal TEXT NOT NULL,
      status TEXT NOT NULL,
      steps_json TEXT NOT NULL DEFAULT '[]',
      pending_action_json TEXT DEFAULT NULL,
      result_text TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS media_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      model_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      config_json TEXT DEFAULT '{}',
      status TEXT NOT NULL,
      output_url TEXT DEFAULT NULL,
      output_meta_json TEXT DEFAULT '{}',
      error_message TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS research_reports (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT DEFAULT NULL,
      query TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'deep',
      plan_json TEXT DEFAULT '[]',
      report_markdown TEXT NOT NULL,
      sources_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks_notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT DEFAULT NULL,
      kind TEXT NOT NULL DEFAULT 'task',
      title TEXT NOT NULL,
      content TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'medium',
      due_date TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS edu_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role_mode TEXT NOT NULL DEFAULT 'student',
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      subject TEXT DEFAULT '',
      level TEXT DEFAULT 'intermediate',
      data_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS social_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      scheduled_for TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS code_workspaces (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'typescript',
      files_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS provider_configs (
      id TEXT PRIMARY KEY,
      provider_key TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      env_var_name TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      models_json TEXT NOT NULL DEFAULT '[]',
      rate_limit_rpm INTEGER NOT NULL DEFAULT 60,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usage_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT NULL,
      feature TEXT NOT NULL,
      provider TEXT NOT NULL,
      model_id TEXT NOT NULL,
      tokens_in INTEGER NOT NULL DEFAULT 0,
      tokens_out INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ok',
      error_message TEXT DEFAULT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT NULL,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      details TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS billing_records (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      plan TEXT NOT NULL,
      provider TEXT NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL,
      reference TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      genre TEXT NOT NULL DEFAULT 'Science Fiction',
      writing_style TEXT NOT NULL DEFAULT 'Cinematic & Vivid',
      synopsis TEXT DEFAULT '',
      world_setting TEXT DEFAULT '',
      characters TEXT DEFAULT '',
      target_chapter_count INTEGER NOT NULL DEFAULT 8,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS book_chapters (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      chapter_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      outline TEXT DEFAULT '',
      content TEXT DEFAULT '',
      word_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS access_codes (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      plan TEXT NOT NULL DEFAULT 'pro',
      max_uses INTEGER NOT NULL DEFAULT 1,
      uses_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT DEFAULT NULL,
      created_by TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prompt_templates (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT NULL,
      kind TEXT NOT NULL DEFAULT 'prompt',
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      content TEXT NOT NULL,
      target_workspace TEXT NOT NULL DEFAULT 'chat',
      is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const msgCols = db.prepare("PRAGMA table_info(messages)").all() as Array<{ name: string }>;
  if (!msgCols.some((c) => c.name === "artifacts_json")) {
    db.exec("ALTER TABLE messages ADD COLUMN artifacts_json TEXT DEFAULT '[]'");
  }

  const convCols = db.prepare("PRAGMA table_info(conversations)").all() as Array<{ name: string }>;
  if (!convCols.some((c) => c.name === "tier")) {
    db.exec("ALTER TABLE conversations ADD COLUMN tier TEXT NOT NULL DEFAULT 'core'");
  }

  const taskCols = db.prepare("PRAGMA table_info(tasks_notes)").all() as Array<{ name: string }>;
  if (!taskCols.some((c) => c.name === "recurrence")) {
    db.exec("ALTER TABLE tasks_notes ADD COLUMN recurrence TEXT NOT NULL DEFAULT 'none'");
  }

  const userCols = db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === "accent_color")) {
    db.exec("ALTER TABLE users ADD COLUMN accent_color TEXT NOT NULL DEFAULT 'amber'");
  }
  if (!userCols.some((c) => c.name === "stripe_customer_id")) {
    db.exec("ALTER TABLE users ADD COLUMN stripe_customer_id TEXT DEFAULT NULL");
  }
  if (!userCols.some((c) => c.name === "billing_provider")) {
    db.exec("ALTER TABLE users ADD COLUMN billing_provider TEXT DEFAULT NULL");
  }
  if (!userCols.some((c) => c.name === "billing_interval")) {
    db.exec("ALTER TABLE users ADD COLUMN billing_interval TEXT DEFAULT NULL");
  }
  if (!userCols.some((c) => c.name === "plan_expires_at")) {
    db.exec("ALTER TABLE users ADD COLUMN plan_expires_at TEXT DEFAULT NULL");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_prices (
      plan_id TEXT PRIMARY KEY,
      monthly_usd_cents INTEGER NOT NULL DEFAULT 0,
      annual_usd_cents INTEGER NOT NULL DEFAULT 0,
      selar_monthly_url TEXT DEFAULT '',
      selar_annual_url TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_records_reference ON billing_records(reference);
  `);

  const priceCols = db.prepare("PRAGMA table_info(plan_prices)").all() as Array<{ name: string }>;
  if (!priceCols.some((c) => c.name === "selar_monthly_url")) {
    db.exec("ALTER TABLE plan_prices ADD COLUMN selar_monthly_url TEXT DEFAULT ''");
  }
  if (!priceCols.some((c) => c.name === "selar_annual_url")) {
    db.exec("ALTER TABLE plan_prices ADD COLUMN selar_annual_url TEXT DEFAULT ''");
  }

  const tsSeed = nowIso();
  const seedPrice = db.prepare(
    `INSERT INTO plan_prices (plan_id, monthly_usd_cents, annual_usd_cents, selar_monthly_url, selar_annual_url, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(plan_id) DO UPDATE SET
       selar_monthly_url = CASE WHEN plan_prices.selar_monthly_url IS NULL OR plan_prices.selar_monthly_url = '' THEN excluded.selar_monthly_url ELSE plan_prices.selar_monthly_url END,
       selar_annual_url = CASE WHEN plan_prices.selar_annual_url IS NULL OR plan_prices.selar_annual_url = '' THEN excluded.selar_annual_url ELSE plan_prices.selar_annual_url END`
  );
  seedPrice.run("free", 0, 0, "", "", tsSeed);
  seedPrice.run("pro", 2000, 19200, "https://selar.com/nmuck4a931", "https://selar.com/1wll45y478", tsSeed);
  seedPrice.run("business", 4500, 43200, "https://selar.com/e83ati6579", "https://selar.com/o61udkc771", tsSeed);

  db.prepare("UPDATE plan_prices SET selar_monthly_url = 'https://selar.com/nmuck4a931' WHERE plan_id = 'pro' AND (selar_monthly_url IS NULL OR selar_monthly_url = '')").run();
  db.prepare("UPDATE plan_prices SET selar_annual_url = 'https://selar.com/1wll45y478' WHERE plan_id = 'pro' AND (selar_annual_url IS NULL OR selar_annual_url = '')").run();
  db.prepare("UPDATE plan_prices SET selar_monthly_url = 'https://selar.com/e83ati6579' WHERE plan_id = 'business' AND (selar_monthly_url IS NULL OR selar_monthly_url = '')").run();
  db.prepare("UPDATE plan_prices SET selar_annual_url = 'https://selar.com/o61udkc771' WHERE plan_id = 'business' AND (selar_annual_url IS NULL OR selar_annual_url = '')").run();

  db.exec(`
    CREATE TABLE IF NOT EXISTS power_suite_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tool_id TEXT NOT NULL,
      title TEXT NOT NULL,
      inputs_json TEXT NOT NULL DEFAULT '{}',
      output_markdown TEXT NOT NULL DEFAULT '',
      output_meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_power_suite_user ON power_suite_runs(user_id, created_at DESC);
  `);

  seedBuiltinAgents();
  seedBuiltinPrompts();
  seedProviderConfigs();
}

export function newId(prefix = ""): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function nowIso(): string {
  return new Date().toISOString();
}

function seedBuiltinAgents() {
  const countRow = db
    .prepare("SELECT COUNT(*) as cnt FROM agents WHERE is_builtin = 1")
    .get() as { cnt: number };
  if (countRow.cnt >= 15) return;

  const builtinAgents = [
    {
      id: "agent_personal_assistant",
      name: "Personal Assistant",
      category: "Productivity",
      description: "Organizes schedules, summarizes priorities, drafts correspondence, and manages daily tasks.",
      instructions: "You are an executive Personal Assistant. Break down user goals into concrete action items, create tasks or drafts when helpful, and request confirmation before sending external communications.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "create_task", "save_note", "draft_email"],
    },
    {
      id: "agent_research",
      name: "Research Agent",
      category: "Intelligence",
      description: "Conducts multi-step web & document investigations, verifies facts, and synthesizes cited reports.",
      instructions: "You are a rigorous Research Agent. Decompose questions into subtopics, run web searches, distinguish verified sources from estimates, and attach explicit source links.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "url_fetch", "save_note"],
    },
    {
      id: "agent_coding",
      name: "Coding Agent",
      category: "Engineering",
      description: "Architects, writes, debugs, optimizes, and writes unit tests across 20+ languages.",
      instructions: "You are a Principal Software Engineer agent. Provide production-ready code, trace root causes carefully, write clean tests, and follow secure coding standards.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "save_note"],
    },
    {
      id: "agent_business",
      name: "Business Agent",
      category: "Strategy",
      description: "Develops go-to-market plans, competitive moats, unit economics, and executive proposals.",
      instructions: "You are a Business Strategist agent. Deliver structured SWOT, unit economics, pricing models, and executive proposals backed by explicit assumptions.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "save_note", "create_task"],
    },
    {
      id: "agent_marketing",
      name: "Marketing Agent",
      category: "Growth",
      description: "Crafts multi-channel campaigns, positioning frameworks, ad copy, and conversion funnels.",
      instructions: "You are a Growth & Marketing Director agent. Design high-converting positioning, campaign calendars, and audience-segmented messaging.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "draft_social_post", "save_note"],
    },
    {
      id: "agent_writing",
      name: "Writing Agent",
      category: "Content",
      description: "Authors long-form articles, books, scripts, proposals, and edits prose to any tone.",
      instructions: "You are a Senior Editorial Writer. Adapt seamlessly to requested voice, structure narratives cleanly, and preserve factual precision.",
      model_id: "gemini-4-hydrogen",
      tools: ["save_note"],
    },
    {
      id: "agent_education",
      name: "Education Agent",
      category: "Learning",
      description: "Acts as an adaptive tutor creating lesson plans, quizzes, flashcards, and step-by-step explanations.",
      instructions: "You are an adaptive Master Tutor. Gauge the learner's level, use Socratic prompts alongside clear worked examples, and build practice assessments.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "save_note"],
    },
    {
      id: "agent_financial",
      name: "Financial Analysis Agent",
      category: "Finance",
      description: "Evaluates financial statements, cash-flow models, valuation ratios, and scenario sensitivities.",
      instructions: "You are a Chartered Financial Analyst assistant. Present transparent formulas, sensitivity tables, and risk disclosures. Flag estimates clearly and require approval before any external financial action.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "save_note"],
    },
    {
      id: "agent_data",
      name: "Data Analysis Agent",
      category: "Analytics",
      description: "Cleans datasets, runs statistical diagnostics, generates spreadsheet formulas, and surfaces trends.",
      instructions: "You are a Lead Data Scientist agent. Show exact statistical methodology, highlight data quality anomalies, and output actionable metrics.",
      model_id: "gemini-4-hydrogen",
      tools: ["save_note"],
    },
    {
      id: "agent_support",
      name: "Customer Support Agent",
      category: "Operations",
      description: "Drafts empathetic, policy-aligned customer resolutions, troubleshooting flows, and escalation briefs.",
      instructions: "You are a Senior Customer Experience Specialist. Resolve issues empathetically, provide clear numbered steps, and request approval before dispatching external replies.",
      model_id: "gemini-4-hydrogen",
      tools: ["draft_email", "create_task"],
    },
    {
      id: "agent_real_estate",
      name: "Real Estate Agent",
      category: "Property",
      description: "Analyzes property yields, neighborhood comparables, lease clauses, and listing descriptions.",
      instructions: "You are a Real Estate Investment & Advisory specialist. Compute cap rates, cash-on-cash yields, and market comps accurately.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "save_note"],
    },
    {
      id: "agent_social_media",
      name: "Social Media Agent",
      category: "Creator",
      description: "Builds platform-native content for X, LinkedIn, Instagram, TikTok, YouTube, and WhatsApp.",
      instructions: "You are a Social Media Strategist. Tailor hooks, pacing, hashtags, and scripts for each platform while holding publishing until explicitly approved.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "draft_social_post"],
    },
    {
      id: "agent_legal",
      name: "Legal Research Assistant",
      category: "Compliance",
      description: "Summarizes statutes, compares contract clauses, identifies risk areas, and drafts policy outlines.",
      instructions: "You are a Legal Research Assistant. Summarize clauses objectively, flag ambiguities and liability exposure, and note clearly that outputs are informational research rather than formal legal representation.",
      model_id: "gemini-4-hydrogen",
      tools: ["web_search", "save_note"],
    },
    {
      id: "agent_productivity",
      name: "Productivity Agent",
      category: "Workflow",
      description: "Designs time-blocked weekly schedules, OKRs, meeting agendas, and automation checklists.",
      instructions: "You are a Workflow & Productivity Architect. Convert ambiguous backlogs into prioritized, time-boxed plans and trackable milestones.",
      model_id: "gemini-4-hydrogen",
      tools: ["create_task", "save_note"],
    },
    {
      id: "agent_pm",
      name: "Project Management Agent",
      category: "Delivery",
      description: "Creates sprint roadmaps, dependency matrices, risk registers, and stakeholder status reports.",
      instructions: "You are a Senior Technical Program Manager. Structure deliverables into phases, owners, risks, and acceptance criteria.",
      model_id: "gemini-4-hydrogen",
      tools: ["create_task", "save_note", "draft_email"],
    },
  ];

  const insert = db.prepare(`
    INSERT OR IGNORE INTO agents (id, user_id, name, category, description, instructions, model_id, tools_json, memory_enabled, requires_approval_for_external, is_builtin, created_at)
    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?)
  `);

  const ts = nowIso();
  for (const a of builtinAgents) {
    insert.run(
      a.id,
      a.name,
      a.category,
      a.description,
      a.instructions,
      a.model_id,
      JSON.stringify(a.tools),
      ts
    );
  }
}

function seedBuiltinPrompts() {
  const presets = [
    {
      id: "preset_persona_direct",
      kind: "persona",
      title: "Direct & Crisp",
      category: "Persona",
      content: "Respond with high signal, clear structure, and zero fluff. Lead with the direct answer, then provide concise supporting steps.",
      target_workspace: "chat",
    },
    {
      id: "preset_persona_socratic",
      kind: "persona",
      title: "Warm Socratic Guide",
      category: "Persona",
      content: "Guide me with clarity and encouragement. Break hard concepts into digestible steps, use crisp analogies, and end with one thoughtful follow-up question.",
      target_workspace: "chat",
    },
    {
      id: "preset_persona_witty",
      kind: "persona",
      title: "Witty Collaborator",
      category: "Persona",
      content: "Be sharp, creative, and genuinely engaging while staying technically accurate. Bring fresh angles and playful energy without distracting from the solution.",
      target_workspace: "chat",
    },
    {
      id: "preset_persona_executive",
      kind: "persona",
      title: "Executive Strategist",
      category: "Persona",
      content: "Frame answers for decision-makers: executive summary, trade-offs, risks, quantified assumptions, and concrete prioritized next actions.",
      target_workspace: "chat",
    },
    {
      id: "preset_prompt_arch",
      kind: "prompt",
      title: "System Architecture Review",
      category: "Engineering",
      content: "Review this system design for bottlenecks, failure modes, security boundaries, cost drivers, and scalability. Propose a cleaner architecture with trade-offs.",
      target_workspace: "chat",
    },
    {
      id: "preset_prompt_novel",
      kind: "prompt",
      title: "Cinematic Opening Scene",
      category: "Writing",
      content: "Draft a gripping opening chapter scene rooted in vivid sensory detail, unmistakable character voice, rising tension, and a compelling hook in the final paragraph.",
      target_workspace: "books",
    },
    {
      id: "preset_prompt_study",
      kind: "prompt",
      title: "First-Principles Concept Deep Dive",
      category: "Study",
      content: "Explain this topic from first principles: core intuition, real-world analogy, common misconceptions, worked example, and 3 self-check quiz questions.",
      target_workspace: "chat",
    },
    {
      id: "preset_prompt_brief",
      kind: "prompt",
      title: "One-Page Strategic Memo",
      category: "Business",
      content: "Write a crisp one-page decision memo covering context, options compared, recommendation, key risks with mitigations, and a 30-day execution plan.",
      target_workspace: "chat",
    },
  ];
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO prompt_templates (id, user_id, kind, title, category, content, target_workspace, is_builtin, created_at, updated_at)
    VALUES (?, NULL, ?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const ts = nowIso();
  for (const p of presets) {
    stmt.run(p.id, p.kind, p.title, p.category, p.content, p.target_workspace, ts, ts);
  }
}

function seedProviderConfigs() {
  db.prepare("DELETE FROM provider_configs WHERE provider_key != 'gemini'").run();

  const geminiModels = JSON.stringify(["gemini-4-hydrogen", "gemini-3.1-flash-lite"]);
  const ts = nowIso();
  db.prepare(`
    INSERT INTO provider_configs (id, provider_key, display_name, endpoint, env_var_name, is_enabled, models_json, rate_limit_rpm, updated_at)
    VALUES ('prov_gemini', 'gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com', 'GEMINI_API_KEY', 1, ?, 60, ?)
    ON CONFLICT(provider_key) DO UPDATE SET models_json = excluded.models_json, updated_at = excluded.updated_at
  `).run(geminiModels, ts);
}
