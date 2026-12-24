import { Router } from "express";
import { Type } from "@google/genai";
import { db, newId, nowIso } from "../db.ts";
import { requireAuth } from "../auth.ts";
import type { AuthedRequest } from "../auth.ts";
import { formatGeminiError, generateContentWithFallback, logUsage } from "../providers.ts";
import { sanitizeDisplayFilename, sanitizeSvgMarkup, svgToDataUri } from "../artifacts.ts";

export const powerSuiteRouter = Router();

export interface PowerSuiteToolMeta {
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

export const POWER_SUITE_TOOLS: PowerSuiteToolMeta[] = [
  {
    id: "slides",
    name: "AI Slide Deck Builder",
    category: "Business",
    tagline: "Structured multi-slide presentations with speaker notes & HTML deck export.",
    primaryLabel: "Presentation topic & goal",
    primaryPlaceholder: "e.g., Launching a solar microgrid startup across West Africa for seed investors...",
    secondaryLabel: "Key points or audience details (optional)",
    secondaryPlaceholder: "Target audience: angel investors. Include traction targets and go-to-market milestones.",
    optionLabel: "Slide count",
    options: ["6 slides", "8 slides", "10 slides", "12 slides"],
  },
  {
    id: "legal",
    name: "Contract & Risk Reviewer",
    category: "Business",
    tagline: "Plain-English summary, risky clause flags, missing protections & redlines.",
    primaryLabel: "Paste contract, NDA, or agreement text",
    primaryPlaceholder: "Paste the clauses or agreement you want reviewed for risks and redlines...",
    secondaryLabel: "Your role / focus concerns (optional)",
    secondaryPlaceholder: "e.g., Freelance developer signing a client MSA — check IP ownership & payment terms.",
    optionLabel: "Review focus",
    options: ["Balanced Review", "Protect My Rights", "IP & Confidentiality", "Payment & Termination"],
  },
  {
    id: "resume",
    name: "Resume & Cover Letter",
    category: "Career",
    tagline: "Tailored summary, quantified achievement bullets, ATS keywords & cover letter.",
    primaryLabel: "Your experience, skills, or current resume text",
    primaryPlaceholder: "Paste your current resume or summarize your past roles, achievements, and skills...",
    secondaryLabel: "Target job description or role",
    secondaryPlaceholder: "Paste the job posting you are applying for so keywords and bullets match...",
    optionLabel: "Output style",
    options: ["Modern Tech / Startup", "Executive & Corporate", "Entry-Level / Graduate", "Freelance / Consulting"],
  },
  {
    id: "interview",
    name: "Interview Coach & Grader",
    category: "Career",
    tagline: "Role-specific questions, STAR answers, and real critique of your draft reply.",
    primaryLabel: "Target role & company context",
    primaryPlaceholder: "e.g., Senior Product Designer at a fintech company focusing on mobile payments...",
    secondaryLabel: "Optional: paste your draft answer to critique",
    secondaryPlaceholder: "Leave blank to generate mock questions + ideal answers, or paste an answer to get scored.",
    optionLabel: "Interview round",
    options: ["Behavioral (STAR)", "Technical Deep Dive", "System Design / Case", "Executive / Hiring Manager"],
  },
  {
    id: "pitch",
    name: "Startup Pitch & Plan",
    category: "Business",
    tagline: "Investor-ready business plan with GTM strategy, pricing & 30/60/90 roadmap.",
    primaryLabel: "Describe your business idea or product",
    primaryPlaceholder: "e.g., WhatsApp-based inventory and bookkeeping assistant for retail shops in Lagos...",
    secondaryLabel: "Target market, pricing idea, or budget (optional)",
    secondaryPlaceholder: "e.g., $10/month SaaS, starting with 50 pilot shops.",
    optionLabel: "Plan format",
    options: ["Investor Pitch Brief", "One-Page Lean Plan", "Full Business Plan", "Go-To-Market Playbook"],
  },
  {
    id: "repurpose",
    name: "Content Repurposer",
    category: "Content",
    tagline: "Turn one transcript or article into titles, X thread, LinkedIn, newsletter & hook.",
    primaryLabel: "Paste video transcript, article, or raw notes",
    primaryPlaceholder: "Paste your YouTube script, podcast notes, blog post, or voice transcript...",
    secondaryLabel: "Brand voice or CTA (optional)",
    secondaryPlaceholder: "e.g., Conversational, sharp, end with a link to our free guide.",
    optionLabel: "Tone",
    options: ["Punchy & Viral", "Educational & Clear", "Thought Leader", "Warm & Conversational"],
  },
  {
    id: "meeting",
    name: "Meeting Notes & Actions",
    category: "Business",
    tagline: "Extract executive recap, key decisions, open questions & owner action table.",
    primaryLabel: "Paste raw meeting notes or transcript",
    primaryPlaceholder: "Paste messy bullet points or a call transcript from your team meeting...",
    secondaryLabel: "Project or attendees context (optional)",
    secondaryPlaceholder: "e.g., Q1 launch sync with Ada (Product), Tunde (Eng), and Sam (Growth).",
    optionLabel: "Summary style",
    options: ["Executive Recap + Table", "Detailed Minutes", "Slack/Email Follow-Up", "Sprint Action Checklist"],
  },
  {
    id: "diagram",
    name: "AI Flowchart & Diagram",
    category: "Technical",
    tagline: "Generates clean, downloadable SVG flowcharts, architecture maps & mindmaps.",
    primaryLabel: "Describe the system, workflow, or process to diagram",
    primaryPlaceholder: "e.g., User signs in -> Upgrade modal -> Selar checkout -> Webhook verifies secret -> Plan upgraded to Pro...",
    secondaryLabel: "Style notes or key labels (optional)",
    secondaryPlaceholder: "e.g., Left-to-right flow, highlight payment verification step in amber.",
    optionLabel: "Diagram type",
    options: ["Process Flowchart", "System Architecture", "User Journey Map", "Concept Mindmap"],
  },
  {
    id: "math",
    name: "Math & Formula Solver",
    category: "Technical",
    tagline: "Step-by-step algebra, calculus, stats, physics & finance with KaTeX math.",
    primaryLabel: "Enter the math, stats, physics, or finance problem",
    primaryPlaceholder: "e.g., Solve the integral of x^2 * e^x dx, or calculate compound interest on $5,000 at 8% over 10 years...",
    secondaryLabel: "Optional: your current working to check",
    secondaryPlaceholder: "Paste your own attempt so the solver can verify where you got stuck.",
    optionLabel: "Explanation depth",
    options: ["Step-by-Step Guide", "Quick Final + Check", "Teach From Basics", "Exam-Ready Solution"],
  },
  {
    id: "seo",
    name: "SEO Content Optimizer",
    category: "Content",
    tagline: "Meta tags, search intent, H1–H3 outline, long-tail keywords & FAQ schema.",
    primaryLabel: "Target topic, URL idea, or draft article",
    primaryPlaceholder: "e.g., Best AI writing tools for small businesses in 2026...",
    secondaryLabel: "Target audience or country (optional)",
    secondaryPlaceholder: "e.g., Founders and creators in Nigeria, UK, and US.",
    optionLabel: "Goal",
    options: ["Rank a New Article", "Optimize Existing Draft", "Landing Page SEO", "Cluster Content Plan"],
  },
  // 30 Brand New Power Suite Tools (Tools 11 - 40)
  {
    id: "competitor",
    name: "Competitor Intelligence",
    category: "Business",
    tagline: "Deep SWOT breakdown, feature-by-feature matrix, pricing gaps & moat analysis.",
    primaryLabel: "Target company, product, or competitors to analyze",
    primaryPlaceholder: "e.g., Notion vs Obsidian in personal knowledge management, or our B2B SaaS startup...",
    secondaryLabel: "Your offering or differentiation angle (optional)",
    secondaryPlaceholder: "e.g., We provide local SQLite + AI agents that run on user devices.",
    optionLabel: "Analysis focus",
    options: ["SWOT & Moat Matrix", "Feature Comparison Table", "Pricing & Packaging", "Disruption Opportunities"],
  },
  {
    id: "email_campaign",
    name: "Cold Email & Drip Sequence",
    category: "Business",
    tagline: "High-converting 4-stage cold outreach, follow-ups & merge tag personalization.",
    primaryLabel: "Target prospect persona and your core offer",
    primaryPlaceholder: "e.g., Pitching an automated invoicing tool to mid-sized construction company CFOs...",
    secondaryLabel: "Value proposition, proof points, or metric (optional)",
    secondaryPlaceholder: "e.g., Cut payment collection cycle from 42 days to 9 days for 150+ builders.",
    optionLabel: "Sequence type",
    options: ["4-Step Cold Outreach", "Welcome Onboarding Drip", "Feature Re-engagement", "Webinar Invitation Flow"],
  },
  {
    id: "policy",
    name: "HR Policy & Handbook",
    category: "Business",
    tagline: "Compliance-ready company policies (remote work, security, PTO, code of conduct).",
    primaryLabel: "Policy topic and company requirements",
    primaryPlaceholder: "e.g., Remote-first work policy, employee code of conduct, BYOD & device security...",
    secondaryLabel: "Industry, team size, or regional nuances (optional)",
    secondaryPlaceholder: "e.g., Distributed tech company with team members across Africa, UK, and US.",
    optionLabel: "Policy type",
    options: ["Remote Work & Hours", "Security & Data Privacy", "Code of Conduct & Ethics", "PTO & Leave Policy"],
  },
  {
    id: "rfp",
    name: "RFP & Enterprise Proposal",
    category: "Business",
    tagline: "Formal enterprise client bids, statement of work (SOW) & deliverable milestones.",
    primaryLabel: "Client RFP requirements or project scope",
    primaryPlaceholder: "e.g., Enterprise client looking for custom mobile banking app redesign with ISO 27001...",
    secondaryLabel: "Your team credentials, milestones, or budget ballpark (optional)",
    secondaryPlaceholder: "e.g., 12-week timeline, 3 senior engineers, budget $45,000.",
    optionLabel: "Proposal format",
    options: ["Full Enterprise Proposal", "Executive Summary Bid", "Statement of Work (SOW)", "Vendor Assessment Response"],
  },
  {
    id: "financial_model",
    name: "Unit Economics Forecaster",
    category: "Business",
    tagline: "LTV, CAC, payback period, gross margin, burn rate & 12-month projections.",
    primaryLabel: "Pricing, COGS, acquisition cost, and churn metrics",
    primaryPlaceholder: "e.g., B2B SaaS charging $49/mo, $300 CAC, 3% monthly churn, 85% gross margin...",
    secondaryLabel: "Growth assumptions or headcount targets (optional)",
    secondaryPlaceholder: "e.g., Targeting 15% month-over-month growth, hiring 2 support reps in Q2.",
    optionLabel: "Model scenario",
    options: ["SaaS Unit Economics (LTV/CAC)", "12-Month Cash Burn & Runway", "Break-Even Analysis", "Pricing Tier Optimization"],
  },
  {
    id: "customer_support",
    name: "Customer Support Playbook",
    category: "Business",
    tagline: "Macro response templates, de-escalation scripts & troubleshooting decision trees.",
    primaryLabel: "Customer issue, complaint, or product feature",
    primaryPlaceholder: "e.g., User angry about subscription auto-renewal, or account lockouts after password resets...",
    secondaryLabel: "Refund policy or company tone guidelines (optional)",
    secondaryPlaceholder: "e.g., Warm, highly empathetic, 14-day refund window without questions.",
    optionLabel: "Playbook mode",
    options: ["De-escalation Script", "FAQ Macro Responses", "Tier 1-3 Escalation Tree", "Incident Post-Mortem Notice"],
  },
  {
    id: "podcast_script",
    name: "Podcast & Video Script",
    category: "Content",
    tagline: "Hooks, dialogue beats, interview questions, sponsor segments & outros.",
    primaryLabel: "Episode theme, guest background, or discussion topic",
    primaryPlaceholder: "e.g., The rise of autonomous AI agents with an AI research founder...",
    secondaryLabel: "Episode target length, audience, or sponsor notes (optional)",
    secondaryPlaceholder: "e.g., 30-minute episode for engineers and founders, sponsor is a cloud hosting provider.",
    optionLabel: "Episode format",
    options: ["Solo Deep Dive", "2-Person Interview Dialogue", "Roundtable Debate", "Short Video Script (5-10m)"],
  },
  {
    id: "ad_copy",
    name: "Multi-Platform Ad Copy",
    category: "Content",
    tagline: "High-CTR copy for Meta (FB/IG), Google Search RSA, LinkedIn & TikTok hooks.",
    primaryLabel: "Product name, core hook, and target customer",
    primaryPlaceholder: "e.g., Smart ergonomic chair for engineers working 10+ hour remote shifts...",
    secondaryLabel: "Special offer, discount, or guarantee (optional)",
    secondaryPlaceholder: "e.g., 30-day money-back trial + free nationwide shipping.",
    optionLabel: "Ad channel bundle",
    options: ["Meta (FB & IG) Hooks", "Google Search Responsive Ads", "LinkedIn B2B Sponsored", "TikTok / Reels Hook Script"],
  },
  {
    id: "press_release",
    name: "AP-Style Press Release",
    category: "Content",
    tagline: "Newsworthy lead, executive quotes, media boilerplate & distribution checklist.",
    primaryLabel: "Company announcement or product launch details",
    primaryPlaceholder: "e.g., ULTIMATE AI launches version 4.0 with real-time multi-agent orchestration...",
    secondaryLabel: "Executive quote ideas or partnership details (optional)",
    secondaryPlaceholder: "e.g., Quote from founder emphasizing accessibility and local payment support.",
    optionLabel: "Release type",
    options: ["Product Launch Announcement", "Funding Round News", "Key Executive Hire", "Strategic Partnership"],
  },
  {
    id: "course_creator",
    name: "Curriculum & Course Builder",
    category: "Content",
    tagline: "Multi-week module syllabus, learning outcomes, quizzes & capstone project.",
    primaryLabel: "Topic, target skill level, and course objective",
    primaryPlaceholder: "e.g., 6-week hands-on bootcamp: Building Full-Stack Apps with React & Node for beginners...",
    secondaryLabel: "Prerequisites or tools covered (optional)",
    secondaryPlaceholder: "e.g., Basic HTML/CSS knowledge required, covers Vite, Tailwind, Express, SQLite.",
    optionLabel: "Structure",
    options: ["6-Week Module Syllabus", "Single Lesson Plan & Quiz", "Capstone Project Spec", "Micro-Learning Crash Course"],
  },
  {
    id: "newsletter",
    name: "Curated Newsletter Digest",
    category: "Content",
    tagline: "Engaging editorial hook, 3 big ideas, curated deep-dive & sponsor block.",
    primaryLabel: "Theme, industry news items, or raw links and notes",
    primaryPlaceholder: "e.g., This week in AI: Open-weights breakthroughs, new benchmark records, and prompt tips...",
    secondaryLabel: "Audience profile or sponsor CTA (optional)",
    secondaryPlaceholder: "e.g., 10,000 busy tech leaders who want signal over hype.",
    optionLabel: "Newsletter style",
    options: ["Curated 3-2-1 Digest", "Deep-Dive Editorial", "Weekly Industry Round-up", "Founder's Journal"],
  },
  {
    id: "brand_voice",
    name: "Brand Voice & Style Guide",
    category: "Content",
    tagline: "Tone spectrum, vocabulary do's and don'ts, grammar rules & copy makeovers.",
    primaryLabel: "Company name, target persona, and core mission",
    primaryPlaceholder: "e.g., Fintech app for Gen Z freelancers who hate banking jargon...",
    secondaryLabel: "Words you love or words you ban (optional)",
    secondaryPlaceholder: "e.g., Avoid 'synergy', 'disruptive', 'paradigm'. Love 'straightforward', 'unstuck'.",
    optionLabel: "Guide scope",
    options: ["Complete Brand Style Guide", "Tone & Voice Spectrum", "Copywriting Do's and Don'ts", "Before/After Copy Makeovers"],
  },
  {
    id: "regex",
    name: "Regex & Parser Generator",
    category: "Technical",
    tagline: "Production regular expressions with step-by-step breakdown & test strings.",
    primaryLabel: "What pattern do you need to match, extract, or validate?",
    primaryPlaceholder: "e.g., Match international phone numbers with optional country code and extensions...",
    secondaryLabel: "Target language or regex engine (optional)",
    secondaryPlaceholder: "e.g., TypeScript / JavaScript ES2024 with named capture groups.",
    optionLabel: "Flavor",
    options: ["JavaScript / TypeScript", "Python (re)", "PCRE / PHP", "Go / Rust"],
  },
  {
    id: "sql_query",
    name: "SQL Architect & Optimizer",
    category: "Technical",
    tagline: "Complex window functions, CTEs, indexes, query plans & performance tuning.",
    primaryLabel: "Describe what data to query or paste slow SQL to optimize",
    primaryPlaceholder: "e.g., Calculate 30-day rolling retention and cohort churn by sign-up month...",
    secondaryLabel: "Table schemas or database dialect (optional)",
    secondaryPlaceholder: "e.g., PostgreSQL 16 with users(id, created_at) and activity_logs(user_id, timestamp).",
    optionLabel: "SQL dialect",
    options: ["PostgreSQL", "MySQL / MariaDB", "SQLite", "Snowflake / BigQuery"],
  },
  {
    id: "api_docs",
    name: "API Spec & OpenAPI Writer",
    category: "Technical",
    tagline: "OpenAPI 3.1 specs, JSON schemas, curl request samples & error tables.",
    primaryLabel: "Endpoints, request payloads, and response structures",
    primaryPlaceholder: "e.g., POST /api/v1/payments with customerId, amount, currency, and idempotency key...",
    secondaryLabel: "Authentication scheme and error conditions (optional)",
    secondaryPlaceholder: "e.g., Bearer token auth, 401 unauth, 402 card declined, 429 rate limited.",
    optionLabel: "Output format",
    options: ["OpenAPI 3.1 YAML/JSON", "Markdown Documentation", "curl & SDK Request Samples", "Webhook Spec & Payload"],
  },
  {
    id: "docker_k8s",
    name: "Docker & Cloud Infrastructure",
    category: "Technical",
    tagline: "Multi-stage Dockerfiles, docker-compose, Kubernetes manifests & CI/CD.",
    primaryLabel: "Application tech stack and deployment environment",
    primaryPlaceholder: "e.g., Node 22 TypeScript API + Redis worker + SQLite volume, deploying to Railway/Kubernetes...",
    secondaryLabel: "Port, environment variables, or healthcheck path (optional)",
    secondaryPlaceholder: "e.g., Port 3000, /api/health endpoint, needs non-root user security.",
    optionLabel: "Config target",
    options: ["Multi-Stage Dockerfile", "Docker Compose Bundle", "Kubernetes Deployment & Service", "CI/CD GitHub Actions Workflow"],
  },
  {
    id: "security_audit",
    name: "Code Vulnerability Auditor",
    category: "Technical",
    tagline: "OWASP Top 10 security review, taint analysis, injection flags & patches.",
    primaryLabel: "Paste code snippet, route handler, or architecture design",
    primaryPlaceholder: "e.g., Express route that takes user input and generates file path or executes command...",
    secondaryLabel: "Known dependencies or attack vectors of concern (optional)",
    secondaryPlaceholder: "e.g., Check for SSRF, path traversal, ReDoS, and timing attack risks.",
    optionLabel: "Audit focus",
    options: ["OWASP Top 10 Review", "Auth & Access Control", "Input Sanitization & Injection", "API Hardening Checklist"],
  },
  {
    id: "cron_worker",
    name: "Cron Scheduler & Worker",
    category: "Technical",
    tagline: "Crontab expressions, human timetable, resilient worker code & retry logic.",
    primaryLabel: "Schedule frequency and background task requirements",
    primaryPlaceholder: "e.g., Run every weekday at 8:30 AM UTC, retry twice on failure, notify Slack on crash...",
    secondaryLabel: "Language or scheduling library (optional)",
    secondaryPlaceholder: "e.g., Node.js with BullMQ or node-cron, graceful shutdown support.",
    optionLabel: "Implementation",
    options: ["Crontab + Schedule Humanizer", "Node.js (node-cron / BullMQ)", "Python (schedule / Celery)", "Systemd Timer Spec"],
  },
  {
    id: "literature_review",
    name: "Academic Literature Review",
    category: "Research",
    tagline: "Synthesize research papers into frameworks, methodologies & knowledge gaps.",
    primaryLabel: "Research topic, hypothesis, or list of papers and theories",
    primaryPlaceholder: "e.g., Impact of retrieval-augmented generation on hallucination rates in medical NLP...",
    secondaryLabel: "Target discipline or academic methodology (optional)",
    secondaryPlaceholder: "e.g., Computer science / health informatics, focus on empirical evaluations since 2023.",
    optionLabel: "Review structure",
    options: ["Theoretical Framework", "Methodological Synthesis", "Research Gap Analysis", "Executive Meta-Summary"],
  },
  {
    id: "survey_designer",
    name: "Survey & Questionnaire Architect",
    category: "Research",
    tagline: "Likert scales, demographic screeners, branching logic & bias-reduction.",
    primaryLabel: "Research objective, target respondents, and key hypotheses",
    primaryPlaceholder: "e.g., Measuring user churn reasons among first-month SaaS subscribers...",
    secondaryLabel: "Demographic quotas or constraints (optional)",
    secondaryPlaceholder: "e.g., B2B decision makers, max 10-minute completion time.",
    optionLabel: "Question type focus",
    options: ["Likert Scale & Satisfaction (CSAT/NPS)", "Product-Market Fit Survey", "Demographic & Screener Logic", "Qualitative Open-End Battery"],
  },
  {
    id: "grant_proposal",
    name: "Grant Proposal & Funding Bid",
    category: "Research",
    tagline: "Problem statement, methodology, impact metrics & budget justification.",
    primaryLabel: "Project vision, target beneficiaries, and funding goal",
    primaryPlaceholder: "e.g., $50,000 community solar training program for youth in under-resourced urban districts...",
    secondaryLabel: "Grantor organization or key criteria (optional)",
    secondaryPlaceholder: "e.g., Clean energy workforce grant, emphasis on measurable job placements.",
    optionLabel: "Proposal section",
    options: ["Complete Grant Narrative", "Problem Statement & Need", "Impact Metrics & Evaluation", "Budget Justification Table"],
  },
  {
    id: "data_cleaner",
    name: "Data Cleaning & Anomaly Recipe",
    category: "Research",
    tagline: "Pandas/SQL recipes for handling missing values, outliers, type casts & schemas.",
    primaryLabel: "Dataset columns, messy data description, or schema issues",
    primaryPlaceholder: "e.g., CSV with dates in multiple formats, missing customer IDs, outlier purchase amounts...",
    secondaryLabel: "Target output format or tool (optional)",
    secondaryPlaceholder: "e.g., Python 3 Pandas code with unit tests on dirty sample data.",
    optionLabel: "Recipe type",
    options: ["Python Pandas Script", "SQL Data Transformation", "Anomaly & Outlier Rules", "Data Quality Audit Checklist"],
  },
  {
    id: "stat_analysis",
    name: "Statistical Test Advisor",
    category: "Research",
    tagline: "Hypothesis testing, sample size & power, APA writeups & statistical code.",
    primaryLabel: "Independent and dependent variables, sample size, and data types",
    primaryPlaceholder: "e.g., Comparing conversion rates of 3 landing page variants with 1,200 visitors per group...",
    secondaryLabel: "Distribution assumptions (normal vs skewed) (optional)",
    secondaryPlaceholder: "e.g., Conversion is binary (0/1), check if Chi-square or Logistic Regression is best.",
    optionLabel: "Output deliverable",
    options: ["Test Recommendation & Formula", "APA-Style Results Writeup", "Sample Size & Power Analysis", "Step-by-Step R / Python Code"],
  },
  {
    id: "executive_brief",
    name: "White Paper & Industry Brief",
    category: "Research",
    tagline: "Deep industry analysis, macroeconomic context, statistical exhibits & insights.",
    primaryLabel: "Industry trend, technological breakthrough, or policy change",
    primaryPlaceholder: "e.g., Commercial adoption of small modular nuclear reactors in European industrial grids...",
    secondaryLabel: "Target audience (C-suite, policymakers, or investors) (optional)",
    secondaryPlaceholder: "e.g., Institutional energy infrastructure funds evaluating 10-year allocations.",
    optionLabel: "Format",
    options: ["C-Suite Executive Briefing", "Industry White Paper", "Macro Risk Assessment", "Strategic Options Matrix"],
  },
  {
    id: "negotiation",
    name: "Salary & Deal Negotiation Coach",
    category: "Productivity",
    tagline: "BATNA analysis, walk-away numbers, counter-offer scripts & anchored tactics.",
    primaryLabel: "Job offer details, current compensation, or contract terms",
    primaryPlaceholder: "e.g., Offered $140k base + $20k equity for Staff Engineer in Chicago, target is $165k...",
    secondaryLabel: "Your leverage, past achievements, or counter-offers (optional)",
    secondaryPlaceholder: "e.g., Led migration that saved $280k/yr, competing final round at second company.",
    optionLabel: "Negotiation angle",
    options: ["Salary Counter-Offer Email", "BATNA & Walk-Away Strategy", "Vendor Contract Re-negotiation", "Live Call Talk-Tracks"],
  },
  {
    id: "habit_coach",
    name: "Habit Loop & Routine Designer",
    category: "Productivity",
    tagline: "Atomic habit cue-routine-rewards, friction reduction & 30-day streak plans.",
    primaryLabel: "Habit you want to build or break, and your current daily routine",
    primaryPlaceholder: "e.g., Want to write for 45 minutes every morning before opening email...",
    secondaryLabel: "Common distractions or past obstacles (optional)",
    secondaryPlaceholder: "e.g., Checking phone notifications in bed, feeling fatigued by 8:30 AM.",
    optionLabel: "Coaching framework",
    options: ["Atomic Habit Stacking Plan", "30-Day Implementation Tracker", "Friction Reduction Audit", "Relapse Prevention Protocol"],
  },
  {
    id: "recipe_chef",
    name: "Nutritional Recipe & Meal Plan",
    category: "Productivity",
    tagline: "Macro-balanced meal prep, pantry-based cooking recipes & grocery lists.",
    primaryLabel: "Available ingredients in pantry, dietary restrictions, and macro goals",
    primaryPlaceholder: "e.g., Chicken breast, quinoa, broccoli, coconut milk, garlic, olive oil — high protein, low dairy...",
    secondaryLabel: "Number of servings or prep time limit (optional)",
    secondaryPlaceholder: "e.g., 4 meal-prep portions, under 35 minutes total active cooking time.",
    optionLabel: "Meal plan mode",
    options: ["Gourmet Pantry Recipe", "Weekly Meal Prep Matrix", "Grocery Shopping Checklist", "Macro Breakdown & Swaps"],
  },
  {
    id: "travel_planner",
    name: "Hyper-Detailed Travel Itinerary",
    category: "Productivity",
    tagline: "Hour-by-hour day blocks, transit routes, budget estimates & local etiquette.",
    primaryLabel: "Destination, duration, travel dates, and companion details",
    primaryPlaceholder: "e.g., 5 days in Tokyo with a focus on tech districts, vintage shops, ramen, and day trip to Kamakura...",
    secondaryLabel: "Budget tier, mobility constraints, or special preferences (optional)",
    secondaryPlaceholder: "e.g., Moderate budget, traveling with partner, prefer walking & metro over taxis.",
    optionLabel: "Itinerary style",
    options: ["Day-by-Day Hour Blocks", "Food & Hidden Gems Guide", "Budget & Transit Optimization", "Packing & Customs Checklist"],
  },
  {
    id: "language_tutor",
    name: "Conversational Language Tutor",
    category: "Productivity",
    tagline: "Immersive bilingual dialogues, native slang, grammar drills & culture tips.",
    primaryLabel: "Language to practice, your current level, and situational topic",
    primaryPlaceholder: "e.g., Spanish (intermediate) — negotiating rent with a landlord in Madrid...",
    secondaryLabel: "Specific grammar focus or idioms you want included (optional)",
    secondaryPlaceholder: "e.g., Focus on subjunctive mood and polite formal forms (usted).",
    optionLabel: "Lesson style",
    options: ["Bilingual Dialogue & Breakdown", "Idioms & Natural Phrasing", "Grammar Deep-Dive + Drills", "Pronunciation & Culture Tips"],
  },
  {
    id: "decision_matrix",
    name: "Weighted Decision Matrix",
    category: "Productivity",
    tagline: "Multi-criteria weighted scoring framework, risk trade-offs & regret tests.",
    primaryLabel: "The options you are choosing between and key dilemma",
    primaryPlaceholder: "e.g., Choosing between joining an early-stage startup as founding engineer vs Big Tech Senior role...",
    secondaryLabel: "Your personal priorities (salary, growth, work-life, equity) (optional)",
    secondaryPlaceholder: "e.g., Priority 1 is high autonomy, priority 2 is financial safety for next 2 years.",
    optionLabel: "Decision framework",
    options: ["Weighted Criteria Matrix", "Worst-Case Scenario Stress Test", "Pros, Cons & Regret Minimization", "10/10/10 Rule Analysis"],
    samplePrompt: {
      primary: "Choosing between accepting a Big Tech Senior Engineer offer ($210k total comp, high stability) vs joining an early-stage AI startup as founding engineer ($120k + 2.5% equity).",
      secondary: "Top priorities: high agency & career trajectory, but need at least $8,000/month post-tax living budget.",
    },
  },
  // 50 Out-Of-The-Box, Smart, & Distinct Tools (Tools 41 - 90)
  {
    id: "dream_decoder",
    name: "Jungian Dream Decoder",
    category: "Creative",
    tagline: "Archetypes, shadow symbols, emotional core & personal journaling prompts.",
    primaryLabel: "Describe your dream narrative & key visual symbols",
    primaryPlaceholder: "e.g., I was swimming in an underground cathedral filled with luminescent fish, but a locked bronze door kept humming...",
    secondaryLabel: "Waking life context or current life crossroads (optional)",
    secondaryPlaceholder: "e.g., Recently left a corporate job to launch my own design studio.",
    optionLabel: "Interpretation lens",
    options: ["Jungian Archetypes & Shadow", "Gestalt Dream Voices", "Mythological Motifs", "Lucid Dream Callback"],
    samplePrompt: {
      primary: "I was standing in an infinite clocktower where the gears were made of frozen glass. A clockmaker wearing a mirror for a face handed me a silver key that melted into my hand.",
      secondary: "Feeling overwhelmed by tight deadlines and fear of losing control over my creative work.",
    },
  },
  {
    id: "sci_fi_world",
    name: "Sci-Fi & Fantasy Worldbuilder",
    category: "Creative",
    tagline: "Planetary physics, alien biology, magic system laws, factions & conflict map.",
    primaryLabel: "World concept, central premise, or magic/tech anomaly",
    primaryPlaceholder: "e.g., A tidally locked desert planet where civilization survives exclusively in the twilight terminator band...",
    secondaryLabel: "Tone or scientific hardness (optional)",
    secondaryPlaceholder: "e.g., Hard sci-fi with biological bio-luminescence, gritty political intrigue.",
    optionLabel: "Worldbuilding focus",
    options: ["Planetary & Bio Ecology", "Magic System Laws & Limits", "Faction & Geopolitics", "Religions & Sacred Lore"],
    samplePrompt: {
      primary: "A tidally locked desert planet where civilization survives exclusively in the 50-mile twilight terminator band between scorching day and frozen night.",
      secondary: "Hard science fiction with biologically synthesized water extraction networks and rival nomadic wind-crawler guilds.",
    },
  },
  {
    id: "soundscape",
    name: "Soundscape & Binaural Designer",
    category: "Creative",
    tagline: "Atmospheric acoustic architecture with frequencies & live audio synthesis.",
    primaryLabel: "Describe the acoustic environment or mental state you want",
    primaryPlaceholder: "e.g., Rainy midnight cafe in Neo-Tokyo with gentle jazz Rhodes, distant thunder, and 432 Hz theta waves...",
    secondaryLabel: "Target focus state or mood (optional)",
    secondaryPlaceholder: "e.g., Deep non-distracting coding session, calming anxious racing thoughts.",
    optionLabel: "Acoustic mode",
    options: ["Cyberpunk Rain & Low-Fi", "Orbital Station Deep Drone", "Ancient Zen Monastery", "Binaural Theta Focus (6 Hz)"],
    samplePrompt: {
      primary: "Rainy midnight cafe in Neo-Tokyo with distant monorail hum, soft warm vinyl crackle, and steady 432 Hz / 6 Hz theta binaural pulse.",
      secondary: "Calm, deeply immersive focus for 2-hour software architecture sprint.",
    },
  },
  {
    id: "time_traveler",
    name: "Alternate History Simulator",
    category: "Creative",
    tagline: "Timeline forks, historical butterfly effects & primary source letters.",
    primaryLabel: "Historical point of divergence or 'What If' scenario",
    primaryPlaceholder: "e.g., What if the Library of Alexandria had been preserved and cataloged in Gutenberg-style print...",
    secondaryLabel: "Era, region, or specific historical figure (optional)",
    secondaryPlaceholder: "e.g., 3rd Century BCE Mediterranean and Silk Road trade routes.",
    optionLabel: "Simulation output",
    options: ["Century-by-Century Timeline", "Primary Source Letter / Diary", "Geopolitical Map Breakdown", "Technological Butterfly Effect"],
    samplePrompt: {
      primary: "What if the Library of Alexandria never burned and its scholars developed movable type printing in 150 BCE?",
      secondary: "Focus on how scientific astronomy, global seafaring, and medical hygiene evolve by 1000 CE.",
    },
  },
  {
    id: "socratic_adversary",
    name: "Devil's Advocate & Stress-Tester",
    category: "Strategy",
    tagline: "Rigorous steelmanning, vulnerability audit & counter-arguments.",
    primaryLabel: "The thesis, business strategy, or moral position you hold",
    primaryPlaceholder: "e.g., Every company should mandate 100% in-person office work for engineering velocity...",
    secondaryLabel: "Your primary defenses or blindspots you worry about (optional)",
    secondaryPlaceholder: "e.g., Worried about senior talent attrition and global hiring disadvantages.",
    optionLabel: "Attack rigor",
    options: ["Brutal Socratic Interrogation", "VC Committee Red Team", "Customer Skeptic Defense", "Philosophical Inversion"],
    samplePrompt: {
      primary: "Autonomous AI agents will eliminate 70% of middle-management roles within 3 years, making flat organizational hierarchies the dominant corporate structure.",
      secondary: "Test for political resistance within organizations, regulatory liability, and communication breakdown failure modes.",
    },
  },
  {
    id: "cinematic_storyboard",
    name: "Cinematic Shot Director",
    category: "Creative",
    tagline: "Camera angles, lighting cues, focal lengths & scene blocking.",
    primaryLabel: "Scene description, characters, and dramatic tension",
    primaryPlaceholder: "e.g., Two rival founders meet secretly at a diner counter at 2:00 AM before a major merger announcement...",
    secondaryLabel: "Visual reference or cinematic style (optional)",
    secondaryPlaceholder: "e.g., Denis Villeneuve (Blade Runner 2049) anamorphic lenses, anamorphic flares, muted amber.",
    optionLabel: "Directing style",
    options: ["Film Director Shot List", "Animated Commercial Storyboard", "Music Video Visual Script", "Suspense Thriller Breakdown"],
    samplePrompt: {
      primary: "Two rival founders meet secretly at an empty neon-lit 24-hour diner at 2:00 AM to negotiate an emergency acquisition before the stock market opens.",
      secondary: "Style of Denis Villeneuve & Roger Deakins: anamorphic widescreen lenses, rain reflections, high-contrast shadows.",
    },
  },
  {
    id: "mythology_forge",
    name: "Mythology & Pantheons Forge",
    category: "Creative",
    tagline: "Deities, creation cosmologies, sacred artifacts & folklore prophecies.",
    primaryLabel: "Mythological theme, culture vibe, or primordial origin",
    primaryPlaceholder: "e.g., A seafaring civilization that worships sentient tidal currents and star constellations made of living crystal...",
    secondaryLabel: "Taboos, sacred relics, or heroic trials (optional)",
    secondaryPlaceholder: "e.g., The forbidden ritual of consuming bioluminescent deep-sea pearls.",
    optionLabel: "Mythic lore",
    options: ["Pantheon & Deities Hierarchy", "Creation & Cataclysm Myth", "Heroic Trial & Prophecy", "Sacred Relics & Grimoire"],
    samplePrompt: {
      primary: "A seafaring oceanic culture whose gods are sentient deep-sea trenches and magnetic currents that guide navigation.",
      secondary: "Include the creation myth of the First Wave and the prophecy of the Great Calm when tides stop forever.",
    },
  },
  {
    id: "comedy_roast",
    name: "Stand-Up Comedy & Roast",
    category: "Creative",
    tagline: "Observation bits, comedic rule-of-three punchlines & 3-minute sets.",
    primaryLabel: "Subject, annoying modern trend, or person/product to roast",
    primaryPlaceholder: "e.g., Tech founders obsessed with ice baths, cold plunges, and circadian optimization protocols...",
    secondaryLabel: "Comedic tone or venue (optional)",
    secondaryPlaceholder: "e.g., Dry observational stand-up comedy club style, light-hearted roast.",
    optionLabel: "Comedy format",
    options: ["Observational Stand-Up Bit", "Affectionate Roast Jokes", "Satirical Corporate Monologue", "Self-Deprecating Monologue"],
    samplePrompt: {
      primary: "Tech founders obsessed with 4:00 AM ice baths, continuous glucose monitors, and biohacking their way to immortality while eating powdered sludge.",
      secondary: "Style of Jerry Seinfeld meets modern tech Twitter satire.",
    },
  },
  {
    id: "poetic_alchemist",
    name: "Poetic Alchemist & Lyricist",
    category: "Creative",
    tagline: "Metaphor matrices, rhyme schemes, sonnets, spoken word & haiku series.",
    primaryLabel: "Emotion, memory, sensory image, or lyrical theme",
    primaryPlaceholder: "e.g., The quiet feeling of walking through an airport terminal at dawn after saying goodbye...",
    secondaryLabel: "Form, meter, or musical genre inspiration (optional)",
    secondaryPlaceholder: "e.g., Spoken word with percussive internal rhymes, or Shakespearean sonnet.",
    optionLabel: "Poetic form",
    options: ["Spoken Word & Cadence", "Classical Sonnet / Meter", "Haiku & Tanka Sequence", "Indie Song Lyrics & Bridge"],
    samplePrompt: {
      primary: "The quiet luminescence of cities seen from an airplane window at midnight, reflecting on distance and forgotten conversations.",
      secondary: "Rich sensory metaphors with internal rhymes and melancholic warmth.",
    },
  },
  {
    id: "dystopia_utopia",
    name: "50-Year Futurecast & Ethics",
    category: "Strategy",
    tagline: "Dual utopian breakthrough vs dystopian fallout analysis for emerging tech.",
    primaryLabel: "Emerging technology, socio-economic trend, or biological breakthrough",
    primaryPlaceholder: "e.g., Direct neural brain-computer interfaces (BCIs) that enable telepathic file sharing and skill downloading...",
    secondaryLabel: "Key stakeholders or ethical fault-lines (optional)",
    secondaryPlaceholder: "e.g., Wealth inequality, cognitive privacy, state surveillance, and child development.",
    optionLabel: "Futurecast horizon",
    options: ["Dual Utopia vs Dystopia", "Ethical Stress-Test Matrix", "2076 Historical Retrospective", "Regulatory Policy Roadmap"],
    samplePrompt: {
      primary: "Direct neural brain-computer interfaces (BCIs) that allow instant thought-to-thought communication and cloud-based skill downloads.",
      secondary: "Examine cognitive privacy, cognitive disparity between rich/poor, and state surveillance.",
    },
  },
  {
    id: "cognitive_bias",
    name: "Cognitive Bias Diagnostic",
    category: "Research",
    tagline: "Identifies confirmation, sunk cost, anchoring & status quo biases.",
    primaryLabel: "Describe a tricky decision, debate, or dilemma you are facing",
    primaryPlaceholder: "e.g., We have invested $150k and 14 months into building this custom CRM, but users aren't converting and off-the-shelf tools exist...",
    secondaryLabel: "Your emotional inclinations or gut preferences (optional)",
    secondaryPlaceholder: "e.g., I feel personal pride in the code and dread having to tell our investors we scrapped it.",
    optionLabel: "Diagnostic framework",
    options: ["Top 5 Biases Flagged & Fixes", "Inversion & Pre-Mortem", "Cold Truth De-biasing Script", "Probabilistic Re-framing"],
    samplePrompt: {
      primary: "We spent 14 months and $180,000 building our own proprietary email delivery infrastructure. It has 88% deliverability and costs $4,000/month to maintain, while SendGrid/Postmark cost $200/mo and have 99% deliverability. Our team keeps insisting on fixing it.",
      secondary: "The team lead who wrote the original code is threatening to quit if we abandon it.",
    },
  },
  {
    id: "feynman_technique",
    name: "4-Tier Feynman Explainer",
    category: "Research",
    tagline: "5-Year-Old → High Schooler → Undergrad → Lead Scientist explanations.",
    primaryLabel: "Complex concept, scientific theory, or technical mechanism",
    primaryPlaceholder: "e.g., Zero-Knowledge Proofs (zk-SNARKs), CRISPR Cas9 gene editing, or Transformer Self-Attention...",
    secondaryLabel: "Specific analogies you prefer or want avoided (optional)",
    secondaryPlaceholder: "e.g., Use physical analogies with color puzzles or library cards.",
    optionLabel: "Target depth",
    options: ["All 4 Tiers (Kid to Scientist)", "ELIF 5-Year Old Mastery", "Undergraduate Rigor", "The Intuitive Breakthrough"],
    samplePrompt: {
      primary: "Zero-Knowledge Proofs (specifically zk-SNARKs) in cryptography and privacy-preserving blockchain transactions.",
      secondary: "Provide intuitive physical analogies first, then formal mathematical logic.",
    },
  },
  {
    id: "mental_models",
    name: "Latticework of Mental Models",
    category: "Strategy",
    tagline: "Inversion, First Principles, Second-Order Effects & Antifragility.",
    primaryLabel: "Problem, business bottleneck, or strategic decision",
    primaryPlaceholder: "e.g., How should we price and position our developer tool when open-source alternatives are completely free?",
    secondaryLabel: "Industry context or competitor constraints (optional)",
    secondaryPlaceholder: "e.g., Self-hosted vs managed cloud service model.",
    optionLabel: "Model lattice",
    options: ["Charlie Munger Core Lattice (6 Models)", "Antifragility & Nassim Taleb", "First Principles Deconstruction", "Second & Third Order Effects"],
    samplePrompt: {
      primary: "How should an AI code review tool compete when open-source CLI tools provide free local analysis?",
      secondary: "Apply Inversion, Second-Order Thinking, Antifragility, Network Effects, and Opportunity Cost.",
    },
  },
  {
    id: "speed_reading_digest",
    name: "Speed-Reading & Golden 5%",
    category: "Research",
    tagline: "Extracts dense 50-page text into the essential 5% signal.",
    primaryLabel: "Paste long report, white paper, academic paper, or book summary",
    primaryPlaceholder: "e.g., Paste a dense 5,000-word industry report or transcript...",
    secondaryLabel: "Your exact objective or what you need to decide (optional)",
    secondaryPlaceholder: "e.g., Decide whether to partner with this vendor by Thursday.",
    optionLabel: "Digest format",
    options: ["The Golden 5% Signal", "Contrarian Findings vs Fluff", "Executive 3-Minute Brief", "Actionable Decision Checklist"],
    samplePrompt: {
      primary: "Paste dense 4,000-word enterprise cybersecurity report on Zero Trust Network Architecture and microsegmentation implementation benchmarks.",
      secondary: "Highlight only real empirical data, hidden implementation costs, and failure modes.",
    },
  },
  {
    id: "memory_palace",
    name: "Memory Palace Architect",
    category: "Productivity",
    tagline: "Method of Loci spatial visual journey for rapid total recall.",
    primaryLabel: "List of terms, concepts, speeches, or formulas to memorize",
    primaryPlaceholder: "e.g., The 12 cranial nerves in order, or the 7 key points of our pitch deck...",
    secondaryLabel: "Familiar real-world building (your childhood home, school, route to work)",
    secondaryPlaceholder: "e.g., My 2-story childhood house starting at the red front door, through the hallway to kitchen.",
    optionLabel: "Palace structure",
    options: ["Room-by-Room Vivid Stations", "Absurd & Sensory Imagery Hook", "Numbered Peg System", "Spaced Repetition Review Schedule"],
    samplePrompt: {
      primary: "The 10 foundational cognitive biases: Confirmation Bias, Sunk Cost, Anchoring, Availability Heuristic, Halo Effect, Framing, Dunning-Kruger, Ingroup Bias, Negativity Bias, and Hindsight Bias.",
      secondary: "Familiar setting: My childhood two-story home starting at the porch and ending in the backyard.",
    },
  },
  {
    id: "emotional_reframer",
    name: "Stoic & CBT Reframer",
    category: "Productivity",
    tagline: "Reappraises stress, imposter syndrome & setbacks into actionable clarity.",
    primaryLabel: "What situation is making you anxious, angry, or demoralized?",
    primaryPlaceholder: "e.g., Our biggest enterprise client just churned without warning after 8 months of custom feature requests...",
    secondaryLabel: "The automatic negative thoughts running in your head (optional)",
    secondaryPlaceholder: "e.g., 'We built the wrong product, investors will lose faith, I'm not cut out for this.'",
    optionLabel: "Reframing philosophy",
    options: ["Stoic Dichotomy of Control", "CBT Cognitive Distortion Audit", "Growth & Antifragile Reframe", "Actionable 24-Hour Reset"],
    samplePrompt: {
      primary: "A key prospective client rejected our proposal after 3 months of negotiations and chose our cheaper, inferior competitor. I feel betrayed and demoralized.",
      secondary: "Thoughts: 'We wasted 3 months, our pricing is too high, and maybe the market doesn't care about quality.'",
    },
  },
  {
    id: "polymath_curator",
    name: "Polymath Idea Synthesizer",
    category: "Creative",
    tagline: "Connects unrelated domains to invent novel solutions.",
    primaryLabel: "Two or three completely unrelated fields, problems, or hobbies",
    primaryPlaceholder: "e.g., Deep-sea bioluminescence + Distributed peer-to-peer databases...",
    secondaryLabel: "Target goal (startup idea, creative writing, architectural design) (optional)",
    secondaryPlaceholder: "e.g., Designing resilient edge network protocols for intermittent connectivity.",
    optionLabel: "Synthesis type",
    options: ["Cross-Disciplinary Startup Ideas", "Biomimetic Tech Concepts", "Creative Philosophical Essay", "Novel Product Features"],
    samplePrompt: {
      primary: "Mycology (fungal mycelium networks) + Distributed Edge Computing + Public Transport Logistics.",
      secondary: "Goal: Designing self-healing decentralized routing algorithms for urban parcel delivery.",
    },
  },
  {
    id: "deep_work_planner",
    name: "Deep Work & Flow State Architect",
    category: "Productivity",
    tagline: "Ultradian cycles, distraction defenses & shutdown rituals.",
    primaryLabel: "Your high-leverage cognitive task and available focus blocks",
    primaryPlaceholder: "e.g., Writing the core algorithm documentation and API spec, have 4 hours tomorrow morning...",
    secondaryLabel: "Your primary focus vulnerabilities (Slack, phone, snacks) (optional)",
    secondaryPlaceholder: "e.g., Checking work Slack every 12 minutes out of FOMO.",
    optionLabel: "Protocol design",
    options: ["90-Minute Ultradian Sprint", "Full-Day Monastic Protocol", "Distraction Defense Armor", "Evening Shutdown Ritual"],
    samplePrompt: {
      primary: "Writing a 15-page comprehensive technical white paper on decentralized identity architecture. Available window: 8:00 AM to 1:00 PM.",
      secondary: "Vulnerabilities: Checking email/Slack notifications, impulse web browsing when hitting difficult paragraphs.",
    },
  },
  {
    id: "argument_mapper",
    name: "Toulmin Argument Mapper",
    category: "Strategy",
    tagline: "Claims, data warrants, backing, qualifiers & rebuttal defense.",
    primaryLabel: "The central claim or proposition you need to defend or evaluate",
    primaryPlaceholder: "e.g., Remote work increases long-term company enterprise value despite short-term onboarding friction...",
    secondaryLabel: "Key evidence, data points, or counter-claims (optional)",
    secondaryPlaceholder: "e.g., Include data on employee retention vs collaboration survey metrics.",
    optionLabel: "Argument model",
    options: ["Full Toulmin Schema (6 Components)", "Vulnerability & Weak Link Audit", "Counter-Rebuttal Defense Tree", "Persuasive Essay Outline"],
    samplePrompt: {
      primary: "Open-source software foundations produce more durable, secure infrastructure than proprietary closed platforms over a 10-year horizon.",
      secondary: "Address the counter-claim of maintainer burnout, rogue commits, and lack of enterprise support SLAs.",
    },
  },
  {
    id: "sleep_chronotype",
    name: "Circadian & Chronotype Biohacker",
    category: "Productivity",
    tagline: "Tailors caffeine, sunlight, peak focus windows & wind-down routines.",
    primaryLabel: "Your sleep habits, wakeup time, natural energy dip, and chronotype",
    primaryPlaceholder: "e.g., Wake up at 7:30 AM feeling groggy, peak energy at 8:00 PM, struggle to fall asleep before 1:00 AM...",
    secondaryLabel: "Work schedule constraints and caffeine consumption (optional)",
    secondaryPlaceholder: "e.g., Drink 3 cups of coffee between 9 AM and 4 PM, desk job with fluorescent lighting.",
    optionLabel: "Protocol focus",
    options: ["Personalized 24-Hour Schedule", "Caffeine & Light Timing Protocol", "Jetlag & Travel Reset", "Deep Sleep Architecture"],
    samplePrompt: {
      primary: "Wolf/Night Owl chronotype: naturally fall asleep at 1:30 AM, wake up at 8:30 AM. Peak creative flow hits between 7:00 PM and 11:00 PM. Drink 3 espresso shots throughout afternoon.",
      secondary: "Need high morning alertness for 10:00 AM client standups without ruining evening creative focus.",
    },
  },
  {
    id: "boardroom_sim",
    name: "Board of Directors War Room",
    category: "Strategy",
    tagline: "Aggressive VC, Pragmatic COO, Paranoid Legal & Customer Advocate debate.",
    primaryLabel: "Major strategic pivot, funding decision, or expansion proposal",
    primaryPlaceholder: "e.g., We are considering shifting from our $20/mo B2C subscription to exclusively enterprise $50k/yr contracts...",
    secondaryLabel: "Current ARR, runway, and team strengths (optional)",
    secondaryPlaceholder: "e.g., $400k ARR, 14 months runway, strong product but small 2-person sales team.",
    optionLabel: "War room dynamic",
    options: ["4-Way Boardroom Debate", "Hostile Takeover Scenario", "Emergency Capital Infusion", "Unanimous Consensus Road"],
    samplePrompt: {
      primary: "Should we pivot our AI productivity app from an open $15/month self-serve subscription to enterprise-only $35,000 annual minimum contracts?",
      secondary: "Current traction: $600k ARR with 3,500 self-serve users, but 4 Fortune 500 enterprise pilots waiting for custom SOC2 compliance.",
    },
  },
  {
    id: "first_100_days",
    name: "Executive First 100 Days Plan",
    category: "Strategy",
    tagline: "Day 1-30 listening tour, 31-60 quick wins, 61-100 strategic transformation.",
    primaryLabel: "Your new executive role, team size, and organizational mandate",
    primaryPlaceholder: "e.g., Hired as VP of Product at a 150-person fintech struggling with slow sprint velocity and siloed engineering...",
    secondaryLabel: "Key stakeholders, legacy debt, or political tensions (optional)",
    secondaryPlaceholder: "e.g., Engineering VP has been there for 6 years and resists roadmap changes.",
    optionLabel: "Milestone timeline",
    options: ["30-60-90-100 Day Roadmap", "First 30 Days Listening Tour", "Quick Wins Matrix (Impact/Effort)", "Organizational Health Diagnostic"],
    samplePrompt: {
      primary: "New Head of Engineering stepping into a Series B scaleup (45 engineers). High tech debt, release cycles take 3 weeks, and sprint morale is declining.",
      secondary: "Founder is anxious about feature delivery deadlines; team feels micromanaged.",
    },
  },
  {
    id: "pricing_psychology",
    name: "Behavioral Pricing Architect",
    category: "Business",
    tagline: "Charm pricing, decoy anchoring, loss-aversion framing & tier bundles.",
    primaryLabel: "Your current pricing tiers, target customers, and product value",
    primaryPlaceholder: "e.g., Currently offer Free, $19/mo Pro, and $49/mo Team for our design collaboration software...",
    secondaryLabel: "Target goal (increase ARPU, push annual subscriptions, upsell enterprise) (optional)",
    secondaryPlaceholder: "e.g., Increase annual plan adoption from 18% to 45%.",
    optionLabel: "Pricing tactic",
    options: ["Decoy Effect & 3-Tier Redesign", "Annual Billing Incentive Architecture", "Feature-Gating Psychological Matrix", "Price Increase Grandfathering Script"],
    samplePrompt: {
      primary: "SaaS analytics tool currently priced at $29/mo (Basic) and $99/mo (Pro). 85% of signups pick the $29 plan, but demand features from the $99 plan.",
      secondary: "Goal: Introduce an irresistible $69/mo 'Sweet Spot' decoy tier that increases ARPU and annual prepaid conversions.",
    },
  },
  {
    id: "crisis_pr",
    name: "Crisis PR & War Room Command",
    category: "Business",
    tagline: "24-hour response clock, holding statement, press Q&A & stakeholder matrix.",
    primaryLabel: "Describe the crisis, bug, data breach, or PR disaster",
    primaryPlaceholder: "e.g., A security vulnerability exposed customer email addresses for 4 hours before being patched...",
    secondaryLabel: "Key affected parties and internal facts (optional)",
    secondaryPlaceholder: "e.g., No passwords or payment cards leaked, 8,200 accounts affected.",
    optionLabel: "Response protocol",
    options: ["24-Hour Incident Command Timeline", "CEO Public Apology & Holding Statement", "Hardball Press Q&A Talk-Tracks", "Internal Employee Briefing Memo"],
    samplePrompt: {
      primary: "A configuration error in our cloud storage bucket exposed 12,000 user profile images and public metadata for 3 hours before our team locked it down.",
      secondary: "TechCrunch has reached out for comment with a 4-hour deadline. No financial or password data was accessed.",
    },
  },
  {
    id: "fundraising_memo",
    name: "VC Partner Investment Memo",
    category: "Strategy",
    tagline: "Written from top-tier partner pitching your startup to investment committee.",
    primaryLabel: "Startup metrics, traction, founder pedigree, and unique insight",
    primaryPlaceholder: "e.g., B2B AI workspace growing 25% MoM, $50k MRR, founders ex-Google DeepMind, raising $3M Seed...",
    secondaryLabel: "Target valuation, lead investor terms, or market size (optional)",
    secondaryPlaceholder: "e.g., $15M post-money cap, $35B TAM in enterprise knowledge management.",
    optionLabel: "Memo structure",
    options: ["Full 6-Page Partner Memo", "The 10x Bull Case Thesis", "Risks & Diligence Checklist", "Why We Will Lose If We Pass"],
    samplePrompt: {
      primary: "Seed round memo for an AI-native operating system for African retail merchants: $65,000 MRR, 28% MoM growth, 98% monthly retention, ex-Paystack founding engineers.",
      secondary: "Raising $2.5M Seed at $12M cap. Massive unbanked merchant TAM across Nigeria, Kenya, and Ghana.",
    },
  },
  {
    id: "executive_ghostwriter",
    name: "C-Suite Ghostwriter & Essayist",
    category: "Content",
    tagline: "High-signal op-eds, provocative LinkedIn essays & keynotes.",
    primaryLabel: "Core insight, contrarian take, or lesson from company trenches",
    primaryPlaceholder: "e.g., Why hiring 50 engineers slowed us down, and how shrinking to a 6-person SWAT team 10x'd our revenue...",
    secondaryLabel: "Author persona, executive title, and target audience (optional)",
    secondaryPlaceholder: "e.g., Technical Founder & CEO speaking to fellow scaleup leaders.",
    optionLabel: "Format & tone",
    options: ["Viral LinkedIn Long-Form Essay", "TechCrunch/Forbes Op-Ed", "All-Hands Keynote Speech", "Substack Deep Dive"],
    samplePrompt: {
      primary: "Why we fired our sales team and made every software engineer spend 5 hours a week in customer support—and how it tripled our net revenue retention.",
      secondary: "Author: Technical Founder & CEO. Tone: Humble, contrarian, evidence-backed, zero corporate jargon.",
    },
  },
  {
    id: "job_offer_matrix",
    name: "Comp & Equity Deconstructor",
    category: "Career",
    tagline: "Base, bonus, stock options vs RSUs, 409A valuation & vesting models.",
    primaryLabel: "Compare 2 or 3 job offers with base salary, equity grants, and bonuses",
    primaryPlaceholder: "e.g., Offer A: Big Tech $175k base + $80k/yr RSUs. Offer B: Series A startup $145k base + 0.75% stock options ($60k 409A valuation)...",
    secondaryLabel: "Your risk tolerance, current liquid runway, and career horizon (optional)",
    secondaryPlaceholder: "e.g., Single, 28 years old, 12 months savings, willing to take moderate equity risk for high upside.",
    optionLabel: "Evaluation model",
    options: ["4-Scenario Exit Valuation (1x to 20x)", "Net Effective Hourly Rate & Taxes", "Vesting Cliff & Liquidity Timeline", "Counter-Offer Leverage Script"],
    samplePrompt: {
      primary: "Offer 1: Series A Startup — $135,000 base + 0.6% equity (4-year vest with 1-year cliff) at $25M valuation. Offer 2: Public Tech Giant — $180,000 base + $75,000 annual RSUs + 15% target bonus.",
      secondary: "Priorities: Long-term wealth accumulation vs financial stability for family with 1 child.",
    },
  },
  {
    id: "influence_audit",
    name: "Cialdini Influence Auditor",
    category: "Business",
    tagline: "Reciprocity, commitment, social proof, authority, liking, scarcity review.",
    primaryLabel: "Paste landing page copy, pitch script, or sales email",
    primaryPlaceholder: "e.g., Paste the hero section, testimonial layout, and CTA block of your product page...",
    secondaryLabel: "Customer objections or drop-off point in funnel (optional)",
    secondaryPlaceholder: "e.g., High visitor traffic, but only 1.2% click the free trial button.",
    optionLabel: "Audit focus",
    options: ["6 Principles Scorecard (1-10)", "Social Proof & Authority Makeover", "Ethical Scarcity & Urgency Injection", "Frictionless Commitment Ladder"],
    samplePrompt: {
      primary: "Landing page copy for a $499/year executive productivity membership that currently converts at only 1.1% from cold visitor traffic.",
      secondary: "Audit against Cialdini's 6 levers: Reciprocity, Commitment, Social Proof, Authority, Liking, and Scarcity.",
    },
  },
  {
    id: "zero_to_one",
    name: "Peter Thiel 0 to 1 Validator",
    category: "Strategy",
    tagline: "Contrarian truths, monopoly secrets & durability assessment.",
    primaryLabel: "What is your startup idea, and what secret do you know that others don't?",
    primaryPlaceholder: "e.g., We believe traditional SaaS databases are obsolete; AI agents need local ephemeral vector-relational memories on device...",
    secondaryLabel: "Which 1-to-N competitors are you bypassing? (optional)",
    secondaryPlaceholder: "e.g., Bypassing centralized cloud data warehouses like Snowflake.",
    optionLabel: "Thiel framework",
    options: ["Contrarian Truth & Monopoly Audit", "The 4 Monopoly Characteristics (10x, Network, Scale, Brand)", "Last Mover Advantage Test", "Definite Optimist Action Plan"],
    samplePrompt: {
      primary: "Most people believe enterprise software should live in multi-tenant cloud databases. We believe high-security enterprise teams will demand zero-cloud, client-side encrypted local AI runtimes.",
      secondary: "Evaluate our 10x technological advantage, network effect potential, and defense against Big Tech incumbents.",
    },
  },
  {
    id: "talent_hunter",
    name: "Elite Talent Scorecard & Pitch",
    category: "Career",
    tagline: "Mission, 5 key outcomes, competencies scorecard & outreach hooks.",
    primaryLabel: "Role title, company mission, and the massive challenge they will own",
    primaryPlaceholder: "e.g., Lead AI Infrastructure Engineer to scale our distributed inference engine from 1M to 50M requests/day...",
    secondaryLabel: "Target pedigree, past company backgrounds, or ideal traits (optional)",
    secondaryPlaceholder: "e.g., Engineers who worked on low-latency systems at Cloudflare, Jane Street, or Meta.",
    optionLabel: "Hiring asset",
    options: ["A-Player Scorecard (Mission & Outcomes)", "Irresistible Passive Candidate Pitch", "Behavioral Interview Question Battery", "Candidate Closing Script"],
    samplePrompt: {
      primary: "Founding Staff Infrastructure Engineer to scale our real-time streaming engine to 100k concurrent WebSocket connections with sub-50ms latency.",
      secondary: "Seeking engineers who contributed to open-source distributed systems or worked on high-frequency trading infrastructure.",
    },
  },
  {
    id: "agent_architect",
    name: "Autonomous AI Agent Architect",
    category: "Technical",
    tagline: "Multi-agent graphs, memory states, tool specs & reflection loops.",
    primaryLabel: "Agent mission, environment tools, and target workflow",
    primaryPlaceholder: "e.g., Autonomous financial analyst agent that ingests 10-K filings, queries live stock APIs, verifies calculations, and generates charts...",
    secondaryLabel: "Constraints, rate limits, or safety guardrails (optional)",
    secondaryPlaceholder: "e.g., Must enforce deterministic JSON schema outputs and never execute hallucinated SQL.",
    optionLabel: "Architecture component",
    options: ["Full Multi-Agent Graph Spec", "Tool & Function Calling Schema", "Memory & Context Compaction Policy", "Self-Correction & Reflection Loop"],
    samplePrompt: {
      primary: "An autonomous customer retention agent that inspects telemetry logs for churning user patterns, drafts personalized incentive offers, and queries billing APIs.",
      secondary: "Must include human-in-the-loop escalation rules for discounts over $100 and deterministic JSON execution.",
    },
  },
  {
    id: "microservices_split",
    name: "Monolith to Microservices",
    category: "Technical",
    tagline: "Domain-Driven Design (DDD) bounded contexts, message buses & migration.",
    primaryLabel: "Describe your current monolith stack, database, and pain points",
    primaryPlaceholder: "e.g., 8-year-old Ruby on Rails monolith with 250 models, single PostgreSQL database, 45-minute test suites, blocking team deployments...",
    secondaryLabel: "High-traffic domains (e.g., auth, billing, notification, order processing)",
    secondaryPlaceholder: "e.g., Payments and inventory checkout have 100x the throughput of user profile updates.",
    optionLabel: "Migration strategy",
    options: ["Strangler Fig Migration Plan", "Bounded Context Domain Map", "Event-Driven Architecture (Kafka/RabbitMQ)", "Database Decomposition & Dual-Write"],
    samplePrompt: {
      primary: "Monolithic Node.js Express + PostgreSQL application handling ecommerce catalog, inventory, user auth, credit card payments, and email delivery. 40 developers, deployments block each other.",
      secondary: "Goal: Carve out Payments and Inventory into independent, resilient services with zero downtime.",
    },
  },
  {
    id: "database_schema_3d",
    name: "Database Schema Architect",
    category: "Technical",
    tagline: "Normalized ERD tables, foreign keys, compound indexes & partitioning.",
    primaryLabel: "Data entities, user relationships, and core query patterns",
    primaryPlaceholder: "e.g., Multi-tenant B2B project management app with organizations, workspaces, projects, tasks, comments, and audit logs...",
    secondaryLabel: "Target database engine and scale requirements (optional)",
    secondaryPlaceholder: "e.g., PostgreSQL with Row Level Security (RLS) for tenant isolation, 10M rows/year.",
    optionLabel: "Schema deliverable",
    options: ["SQL DDL with Keys & Indexes", "ERD Entity Relationship ASCII Map", "Row-Level Security (RLS) Policies", "Sharding & Partitioning Strategy"],
    samplePrompt: {
      primary: "Multi-tenant B2B project management platform with Organizations, Teams, Projects, Tasks, Subtasks, Activity Feeds, and Role-Based Permissions (Owner, Admin, Member, Guest).",
      secondary: "PostgreSQL 16 syntax with UUID primary keys, compound indexes for fast status filtering, and foreign key cascades.",
    },
  },
  {
    id: "perf_optimizer",
    name: "Core Web Vitals & Perf Auditor",
    category: "Technical",
    tagline: "LCP, FID/INP, CLS diagnostic with critical rendering path & caching fixes.",
    primaryLabel: "Website URL or description of performance bottlenecks",
    primaryPlaceholder: "e.g., Next.js React app with 4.8s LCP on mobile, 350ms INP lag on dropdown clicks, and 0.28 CLS layout shifts...",
    secondaryLabel: "Tech stack, third-party scripts, or hosting CDN (optional)",
    secondaryPlaceholder: "e.g., Tailwind CSS, Google Tag Manager, Inter fonts, hosted on Vercel.",
    optionLabel: "Audit focus",
    options: ["Complete Core Web Vitals Action Plan", "LCP Critical Path Optimization", "INP & JavaScript Main-Thread Fixes", "CLS Layout Shift Elimination"],
    samplePrompt: {
      primary: "React + Tailwind landing page with slow 4.2-second Largest Contentful Paint (LCP) on 4G mobile, heavy Google Tag Manager scripts, and shifting hero banner images.",
      secondary: "Provide exact code fixes: image preloading, CSS content-visibility, font display swap, and bundle splitting.",
    },
  },
  {
    id: "smart_contract",
    name: "Web3 Smart Contract Architect",
    category: "Technical",
    tagline: "ERC token mechanics, reentrancy guards & gas optimization.",
    primaryLabel: "Contract purpose, tokenomics, and access control rules",
    primaryPlaceholder: "e.g., ERC-721 membership pass with royalty enforcement, merkle tree allowlist minting, and owner withdrawal safety...",
    secondaryLabel: "Target EVM chain (Ethereum, Polygon, Arbitrum, Base) (optional)",
    secondaryPlaceholder: "e.g., Base L2 with OpenZeppelin 5.0 contracts.",
    optionLabel: "Contract type",
    options: ["Solidity Contract with OpenZeppelin", "Security Audit & Reentrancy Check", "Merkle Tree Airdrop Script", "Gas Optimization Review"],
    samplePrompt: {
      primary: "ERC-721 dynamic membership NFT with Merkle-proof allowlist minting, custom royalty split (EIP-2981), and multi-signature owner withdrawal vault.",
      secondary: "Solidity 0.8.24 with OpenZeppelin 5.0 and reentrancy protection.",
    },
  },
  {
    id: "cli_builder",
    name: "Modern CLI Tool Architect",
    category: "Technical",
    tagline: "Flags, interactive prompts, ANSI color themes & UNIX piping.",
    primaryLabel: "CLI tool name, commands, flags, and purpose",
    primaryPlaceholder: "e.g., 'deployer' CLI with commands: init, deploy, status, logs --tail. Needs interactive prompts and spinner...",
    secondaryLabel: "Language (Node.js/TypeScript, Go, Python, Rust) (optional)",
    secondaryPlaceholder: "e.g., Node.js TypeScript with Commander.js, Chalk, and Ora spinners.",
    optionLabel: "CLI implementation",
    options: ["TypeScript (Commander + Chalk)", "Go CLI (Cobra)", "Python CLI (Click / Rich)", "Bash / POSIX Shell Script"],
    samplePrompt: {
      primary: "A developer CLI called 'shipit' with commands: 'shipit init', 'shipit deploy --env=prod --dry-run', 'shipit logs --tail', and 'shipit rollback'.",
      secondary: "TypeScript with interactive terminal prompts, progress spinner, colored status badges, and non-zero exit codes on failure.",
    },
  },
  {
    id: "graphql_architect",
    name: "GraphQL Schema & Federation",
    category: "Technical",
    tagline: "Types, queries, mutations, DataLoader patterns & stitching.",
    primaryLabel: "Domain entities, query relationships, and mutation needs",
    primaryPlaceholder: "e.g., E-commerce schema with User, Order, Product, Category, and Cart. Needs queries with nested reviews and checkout mutation...",
    secondaryLabel: "N+1 batching requirements or Apollo Federation subgraphs (optional)",
    secondaryPlaceholder: "e.g., DataLoader implementation for batching user profile queries.",
    optionLabel: "GraphQL deliverable",
    options: ["Schema Definition Language (SDL)", "TypeScript Resolvers & DataLoader", "Apollo Federation Subgraph", "Frontend Query & Mutation Hooks"],
    samplePrompt: {
      primary: "E-commerce GraphQL schema supporting Products, Inventory, Orders, and Customers with pagination, filtering by category, and a complete checkout mutation.",
      secondary: "Include DataLoader batching pattern to prevent N+1 queries when fetching product reviews and author profiles.",
    },
  },
  {
    id: "webrtc_live",
    name: "WebRTC & Realtime Streaming",
    category: "Technical",
    tagline: "Signaling, STUN/TURN ICE, data channels & low-latency audio/video.",
    primaryLabel: "Realtime application requirements (video chat, audio room, peer data)",
    primaryPlaceholder: "e.g., Multi-user 1-to-many live streaming room with peer-to-peer data channel chat and screen share...",
    secondaryLabel: "Signaling server protocol or SFU architecture (optional)",
    secondaryPlaceholder: "e.g., Node.js WebSocket signaling with LiveKit or mediasoup SFU.",
    optionLabel: "Streaming architecture",
    options: ["Signaling Flow & State Machine", "PeerConnection Lifecycle Code", "STUN/TURN ICE Candidate Setup", "DataChannel Messaging Protocol"],
    samplePrompt: {
      primary: "Low-latency peer-to-peer audio broadcast room with WebSocket signaling, adaptive bitrate negotiation, and DataChannel text chat.",
      secondary: "Provide full signaling sequence, ICE candidate handling, and fallback when direct P2P connections are blocked by symmetric NAT.",
    },
  },
  {
    id: "git_troubleshooter",
    name: "Git Disaster Recovery & Git-Fu",
    category: "Technical",
    tagline: "Detached HEAD fixes, interactive rebases, git bisect & cherry-picks.",
    primaryLabel: "What Git mess did you get into? (paste error or describe state)",
    primaryPlaceholder: "e.g., I accidentally committed my API keys 3 commits ago and pushed to main, how do I rewrite history cleanly?",
    secondaryLabel: "Git status or branch context (optional)",
    secondaryPlaceholder: "e.g., 3 teammates have already pulled main.",
    optionLabel: "Recovery plan",
    options: ["Emergency Step-by-Step Recovery", "Interactive Rebase & Clean History", "Git Reflog Undos", "Git Bisect Automated Bug Hunt"],
    samplePrompt: {
      primary: "I merged a feature branch into main with massive merge conflicts, panicked, ran git reset --hard, and now my last 4 commits from yesterday are completely missing.",
      secondary: "Need exact git reflog and branch recovery commands without losing uncommitted work.",
    },
  },
  {
    id: "api_payload_generator",
    name: "Mock Data & Edge Case Factory",
    category: "Technical",
    tagline: "Synthesizes realistic JSON with unicode, leap years, huge numbers & nulls.",
    primaryLabel: "Describe the JSON schema or data model you need to test",
    primaryPlaceholder: "e.g., User object with ID, international phone number, billing address, currency balance, and subscription status...",
    secondaryLabel: "Target test scenarios (boundary values, extreme strings, null safety) (optional)",
    secondaryPlaceholder: "e.g., Test SQL injection strings, RTL Arabic text, leap year February 29th timestamps.",
    optionLabel: "Payload suite",
    options: ["10 Edge Case Payloads (Stress Test)", "Realistic 20-Record JSON Array", "Type Contract & Zod Schema", "Malicious Input Fuzzing Payload"],
    samplePrompt: {
      primary: "User checkout order payload with customer profile, multiple cart items, discount coupons, shipping address, and credit card token.",
      secondary: "Include extreme edge cases: unicode emoji names, zero-value totals, leap-year expiration dates, and 500-character addresses.",
    },
  },
  {
    id: "game_designer",
    name: "Indie Game Mechanics & GDD",
    category: "Creative",
    tagline: "Core gameplay loops, win/loss mechanics, progression trees & narrative beats.",
    primaryLabel: "Game genre, core hook, and player fantasy",
    primaryPlaceholder: "e.g., A 2D roguelike deckbuilder where cards are culinary cooking ingredients and enemies are hyper-critical food critics...",
    secondaryLabel: "Platform, art style, or session length (optional)",
    secondaryPlaceholder: "e.g., PC / Steam, pixel art, 20-minute run times like Slay the Spire.",
    optionLabel: "Game design document",
    options: ["Core Gameplay Loop Spec", "Card/Ability Progression Tree", "Boss Encounter Mechanics", "Monetization & Retention Loop"],
    samplePrompt: {
      primary: "A 2D roguelike deckbuilder where cards are culinary cooking techniques and ingredients, and boss battles are high-stakes restaurant critiques.",
      secondary: "Session duration: 25 minutes per run. Include starter deck, synergy mechanics, and relic progression.",
    },
  },
  {
    id: "socratic_dating",
    name: "Dating Profile & Wit Architect",
    category: "Productivity",
    tagline: "Profile prompt rewrites, authentic wit, conversation openers & date ideas.",
    primaryLabel: "Your real hobbies, quirky habits, self-deprecating quirks, and dating goals",
    primaryPlaceholder: "e.g., 30yo software engineer who loves sourdough baking, obscure 90s cinema, and trail running, looking for a serious partner...",
    secondaryLabel: "Apps you use (Hinge, Bumble, Tinder) or specific prompts to answer (optional)",
    secondaryPlaceholder: "e.g., Hinge: 'A boundary of mine is...', 'The hallmark of a good relationship is...'",
    optionLabel: "Profile deliverable",
    options: ["Hinge Prompt Makeover (3 Prompts)", "Bio & Hook Overhaul", "Charismatic Conversation Starters", "Low-Pressure 1st Date Itinerary"],
    samplePrompt: {
      primary: "31-year-old product designer who loves fermenting hot sauces, weekend gravel cycling, and visiting independent bookstores. Looking for an authentic partner with dry humor.",
      secondary: "Hinge profile: Rewrite 'A random fact I love', 'I go crazy for', and 'Dating me is like'. Zero generic travel cliches.",
    },
  },
  {
    id: "personal_manifesto",
    name: "Personal Life Manifesto",
    category: "Productivity",
    tagline: "Core values, non-negotiables, personal commandments & annual review audit.",
    primaryLabel: "Your deepest values, life lessons, recurring struggles, and long-term vision",
    primaryPlaceholder: "e.g., I value radical autonomy, deep craft mastery, physical vitality, and deep unhurried friendships over status...",
    secondaryLabel: "Habits or traps you want to outlaw forever (optional)",
    secondaryPlaceholder: "e.g., No vanity metrics, no agreeing to meetings without agendas, no sacrificing sleep for performative hustle.",
    optionLabel: "Manifesto form",
    options: ["10 Personal Commandments", "Quarterly Decision Filter", "Personal Philosophy Statement", "Eulogy-Driven Retrospective"],
    samplePrompt: {
      primary: "Core values: Intellectual honesty, financial independence, physical longevity, creative autonomy, and family presence over institutional prestige.",
      secondary: "Traps to ban: Performative busyness, social media doomscrolling, saying yes out of guilt, and optimizing for other people's approval.",
    },
  },
  {
    id: "budget_cashflow",
    name: "Zero-Based Budget & FIRE Plan",
    category: "Productivity",
    tagline: "50/30/20 breakdown, savings acceleration & safe withdrawal rates.",
    primaryLabel: "Monthly take-home income, fixed expenses, debts, and savings goals",
    primaryPlaceholder: "e.g., Net income $6,500/mo. Rent $2,100, student loans $450 ($18k total at 5.5%), groceries $600, want to save for home downpayment...",
    secondaryLabel: "Target timeline or financial independence target age (optional)",
    secondaryPlaceholder: "e.g., Want to achieve lean-FIRE ($1.2M portfolio) in 12 years.",
    optionLabel: "Financial blueprint",
    options: ["Zero-Based Dollar Allocation", "Debt Snowball vs Avalanche", "FIRE Number & Timeline Calculator", "Emergency Fund & Sinking Funds"],
    samplePrompt: {
      primary: "Monthly net income: $7,200. Expenses: $2,300 rent, $500 groceries, $350 car note, $400 student loans. Current liquid savings: $15,000.",
      secondary: "Goal: Maximize Roth IRA, build 6-month emergency cushion, and save $60,000 down payment in 36 months.",
    },
  },
  {
    id: "fitness_hypertrophy",
    name: "Science-Based Workout & Deload",
    category: "Productivity",
    tagline: "Progressive overload targets, RPE, volume per muscle group & deloads.",
    primaryLabel: "Fitness experience, weekly schedule availability, and primary goal",
    primaryPlaceholder: "e.g., Intermediate lifter (3 years), 4 days/week available (Mon/Tue/Thu/Fri), goal is hypertrophy in upper back, shoulders, and chest...",
    secondaryLabel: "Any injuries or equipment limitations (optional)",
    secondaryPlaceholder: "e.g., Mild lower back impingement — prefer dumbbell/cable work over heavy barbell squats.",
    optionLabel: "Program split",
    options: ["4-Day Upper / Lower Hypertrophy", "3-Day Full Body Powerbuilding", "Push / Pull / Legs (PPL)", "Deload & Joint Recovery Week"],
    samplePrompt: {
      primary: "Intermediate trainee, 4 days per week (Monday, Tuesday, Thursday, Friday). Goal: Hypertrophy for chest, lateral delts, and upper back.",
      secondary: "Full commercial gym access. Mild lower back sensitivity (avoid heavy axial barbell loading). Target RPE 7-9.",
    },
  },
  {
    id: "book_club_guide",
    name: "Literary Companion & Book Club",
    category: "Content",
    tagline: "Thematic discussion questions, historical context & companion readings.",
    primaryLabel: "Book title and author you are reading or hosting a discussion for",
    primaryPlaceholder: "e.g., 'Klara and the Sun' by Kazuo Ishiguro, or 'Dune' by Frank Herbert...",
    secondaryLabel: "Club profile or specific themes you want to explore (optional)",
    secondaryPlaceholder: "e.g., Group of tech workers and philosophers debating the nature of artificial empathy.",
    optionLabel: "Guide materials",
    options: ["10 Thought-Provoking Discussion Prompts", "Author Themes & Historical Context", "Character Psychological Breakdown", "Companion Reading & Film Pairings"],
    samplePrompt: {
      primary: "'Klara and the Sun' by Kazuo Ishiguro.",
      secondary: "Book club consisting of engineers, writers, and educators focusing on AI consciousness, maternal grief, and societal stratification.",
    },
  },
  {
    id: "interior_spatial",
    name: "Interior Spatial & Moodboard",
    category: "Creative",
    tagline: "Lighting temperatures, 60-30-10 color schemes, ergonomics & layout.",
    primaryLabel: "Room type, square footage, natural light, and desired aesthetic",
    primaryPlaceholder: "e.g., 14x12 home office with north-facing window. Desired style: Warm Scandinavian Minimalist with walnut wood and brass accents...",
    secondaryLabel: "Budget tier, current furniture you must keep, or functional needs (optional)",
    secondaryPlaceholder: "e.g., Must fit an electric standing desk, 2 monitors, and a reading armchair under $3,000 total budget.",
    optionLabel: "Design blueprint",
    options: ["Spatial Layout & Zoning Plan", "60-30-10 Color & Material Palette", "Lighting & Lumens Architecture", "Shopping List & Accent Selection"],
    samplePrompt: {
      primary: "15x12 ft home office with one large east-facing window. Style: Japandi / Warm Organic Modern (light oak, matte black, linen textures, indoor greenery).",
      secondary: "Needs: Dual-monitor motorized standing desk, ergonomic task chair, acoustic wall treatment, warm 2700K ambient lighting.",
    },
  },
  {
    id: "gift_concierge",
    name: "Uncommon Gift Concierge",
    category: "Productivity",
    tagline: "Hyper-personalized memorable gifts tailored to quirks & shared history.",
    primaryLabel: "Recipient's personality, niche obsessions, quirks, and relationship to you",
    primaryPlaceholder: "e.g., My sister turning 30: loves obscure Japanese stationery, cold brew coffee, ceramic pottery, and hates cluttered knick-knacks...",
    secondaryLabel: "Budget range and occasion (birthday, anniversary, holiday) (optional)",
    secondaryPlaceholder: "e.g., $75 to $200 budget.",
    optionLabel: "Gift style",
    options: ["5 Uncommon Artifacts (Tangible)", "Experiential & Memory Gifts", "Custom Personalized Commission Ideas", "Care Package Curation"],
    samplePrompt: {
      primary: "My brother turning 35: Senior software engineer who loves mechanical keyboards, single-origin espresso, analog film photography, and hiking national parks.",
      secondary: "Budget: $100 - $250. Absolutely zero generic Amazon gift cards or corporate novelty mugs.",
    },
  },
  {
    id: "crisis_prep",
    name: "Emergency Preparedness Plan",
    category: "Productivity",
    tagline: "72-hour family emergency checklist, backup comms, power & water kits.",
    primaryLabel: "Your geographic region, household size, pets, and most likely risks",
    primaryPlaceholder: "e.g., Suburban Pacific Northwest, 2 adults, 1 toddler, 1 dog. Risks: Winter power outages, earthquake (Cascadia subduction), wildfire smoke...",
    secondaryLabel: "Living situation (apartment vs house with yard) (optional)",
    secondaryPlaceholder: "e.g., Single-family home with natural gas line and garage.",
    optionLabel: "Preparedness scope",
    options: ["72-Hour Bug-Out & Survival Kit", "2-Week Stay-at-Home Grid Resilience", "Family Emergency Comms Plan", "First-Aid & Triage Inventory"],
    samplePrompt: {
      primary: "Suburban household in California: 2 adults, 2 kids (ages 6 and 9), 1 cat. Principal risks: Earthquake, extended 5-day grid power outages, and wildfire smoke.",
      secondary: "Two-story home with yard. Need clear potable water storage calculations, backup battery power sizing, and communication protocol if cell towers fail.",
    },
  },
  {
    id: "eulogy_tribute",
    name: "Heartfelt Eulogy & Tribute",
    category: "Creative",
    tagline: "Meaningful tributes celebrating quirks, wisdom, impact & legacy.",
    primaryLabel: "Name of the person, your relationship, and their character traits",
    primaryPlaceholder: "e.g., My grandmother Elena: an unstoppable gardener, spoke 3 languages, baked fresh bread every Sunday, survived political unrest with humor...",
    secondaryLabel: "Vivid memories, signature catchphrases, or key life lessons (optional)",
    secondaryPlaceholder: "e.g., Remember her hands coated in flour, always telling us 'Never leave the table angry.'",
    optionLabel: "Tribute tone",
    options: ["Celebration of Life & Joy", "Deep Poignant Reverence", "Storyteller's Journey", "Family Remembrance Speech"],
    samplePrompt: {
      primary: "Eulogy for my grandfather Arthur, a retired carpenter and jazz saxophonist who lived to 89. Known for his roaring laugh, worn leather jacket, and mentoring young musicians.",
      secondary: "Key memory: Teaching me how to find the grain in oak wood and saying, 'Don't fight the wood, listen to where it wants to bend.'",
    },
  },
  // Dedicated Education Suite for Teachers, Students & Parents (Tools 91 - 105)
  {
    id: "lesson_plan",
    name: "Multi-Standard Lesson Plan",
    category: "Education",
    tagline: "Common Core, UK & IB aligned lesson plan with hook, direct instruction & checks.",
    primaryLabel: "Grade level, subject, and lesson topic / objective",
    primaryPlaceholder: "e.g., 8th Grade Science: Photosynthesis and cellular respiration energy cycle...",
    secondaryLabel: "Target duration, standards, or class size (optional)",
    secondaryPlaceholder: "e.g., 50-minute period, NGSS MS-LS1-6 standard, 28 students with mixed reading levels.",
    optionLabel: "Standard framework",
    options: ["Common Core / NGSS (US)", "UK National Curriculum (KS3/4)", "IB MYP / DP Criterion", "5E Inquiry Model (Engage/Explore)"],
    samplePrompt: {
      primary: "8th Grade Science: Photosynthesis light-dependent vs light-independent reactions and the cellular energy cycle.",
      secondary: "50-minute block, include hands-on lab hook using Elodea water plants in test tubes.",
    },
  },
  {
    id: "rubric_builder",
    name: "Grading Rubric & Mastery Matrix",
    category: "Education",
    tagline: "4-tier standards-based rubric with explicit, observable mastery criteria.",
    primaryLabel: "Assignment title, grade level, and deliverable format",
    primaryPlaceholder: "e.g., 10th Grade English: Persuasive research paper on climate policy (1,200 words)...",
    secondaryLabel: "Key criteria to evaluate (e.g., thesis, evidence, organization, grammar) (optional)",
    secondaryPlaceholder: "e.g., Argument depth (30%), textual evidence (30%), logical flow (20%), mechanics (20%).",
    optionLabel: "Rubric format",
    options: ["4-Level Analytic Rubric", "Single-Point Holistic Rubric", "Competency Mastery Matrix", "Peer-Review Scoring Guide"],
    samplePrompt: {
      primary: "10th Grade English: Persuasive research essay analyzing the rhetorical techniques in Martin Luther King Jr.'s 'Letter from Birmingham Jail'.",
      secondary: "Evaluate Thesis, Rhetorical Analysis, Textual Citation, and Sentence Fluency.",
    },
  },
  {
    id: "iep_accommodations",
    name: "IEP & 504 Customizer",
    category: "Education",
    tagline: "Practical classroom adaptations for ADHD, dyslexia, sensory & ELL needs.",
    primaryLabel: "Student profile, learning challenges, and subject area",
    primaryPlaceholder: "e.g., 6th Grade student with ADHD and dysgraphia struggling with multi-step math word problems and timed tests...",
    secondaryLabel: "Current strengths and classroom triggers (optional)",
    secondaryPlaceholder: "e.g., Excellent verbal logic and mechanical creativity, gets overwhelmed by dense black-and-white text.",
    optionLabel: "Accommodation category",
    options: ["Executive Function & ADHD", "Reading & Dyslexia Supports", "Math & Dyscalculia Scaffolds", "ELL / Dual-Language Adaptations"],
    samplePrompt: {
      primary: "7th Grade student with ADHD combined type and working memory deficits struggling during 60-minute independent reading and writing blocks.",
      secondary: "High visual spatial intelligence, easily frustrated when writing by hand for more than 10 minutes.",
    },
  },
  {
    id: "substitute_plan",
    name: "Substitute Emergency Pack",
    category: "Education",
    tagline: "Turnkey schedule, low-prep engaging activities, class rules & feedback log.",
    primaryLabel: "Class grade, subject, and general unit currently being studied",
    primaryPlaceholder: "e.g., 5th Grade general classroom: currently on fractions and American colonial history...",
    secondaryLabel: "Helpful student helpers, medical notes, or room layout (optional)",
    secondaryPlaceholder: "e.g., Lucas and Maya are trusted errand runners; nurse has epi-pen for peanut allergy.",
    optionLabel: "Sub plan type",
    options: ["Emergency Low-Prep Daily Plan", "Subject-Specific Worksheets Pack", "Classroom Management & Procedures", "End-of-Day Sub Report Card"],
    samplePrompt: {
      primary: "5th Grade elementary classroom: Morning reading workshop (historical fiction), midday fraction math games, afternoon ecosystem science.",
      secondary: "Classroom helpers: Sam and Elena. 25 students, strictly enforce hall pass policy.",
    },
  },
  {
    id: "class_behavior",
    name: "Classroom Culture & PBIS",
    category: "Education",
    tagline: "Restorative reflection sheets, de-escalation talk-tracks & positive PBIS systems.",
    primaryLabel: "Behavior challenge, recurring disruption, or classroom culture goal",
    primaryPlaceholder: "e.g., Frequent side-talking and phone checking during group work in 9th Grade Algebra...",
    secondaryLabel: "Grade level and current disciplinary policies (optional)",
    secondaryPlaceholder: "e.g., School uses PBIS points system, goal is de-escalating power struggles respectfully.",
    optionLabel: "Intervention mode",
    options: ["Restorative Reflection Sheet", "Teacher De-escalation Talk-Track", "PBIS Positive Reward Economy", "Parent Behavior Check-In Note"],
    samplePrompt: {
      primary: "9th Grade high school students disengaging, checking smartphones under desks, and talking over teacher instructions during transition times.",
      secondary: "Design a respectful restorative agreement and classroom points incentive system.",
    },
  },
  {
    id: "essay_thesis",
    name: "Essay Thesis & Argument Outliner",
    category: "Education",
    tagline: "Turns any essay prompt into a defensible thesis, topic sentences & evidence slots.",
    primaryLabel: "Essay prompt, assignment instructions, or research topic",
    primaryPlaceholder: "e.g., Analyze whether Macbeth's downfall was driven by fate or personal hubris...",
    secondaryLabel: "Your initial stance or target word count (optional)",
    secondaryPlaceholder: "e.g., Stance: personal hubris weaponized by Lady Macbeth; 1,500 words, 5 paragraphs.",
    optionLabel: "Essay structure",
    options: ["5-Paragraph Persuasive Outline", "Comparative / Synthesis Outline", "College Admissions Argument", "Counter-Argument & Rebuttal Model"],
    samplePrompt: {
      primary: "Prompt: 'Was the fall of the Western Roman Empire primarily caused by external barbarian invasions or internal political corruption?'",
      secondary: "Argue that internal institutional decay and fiscal debasement created the vulnerability exploited by external tribes.",
    },
  },
  {
    id: "study_flashcards",
    name: "Active Recall Flashcard Deck",
    category: "Education",
    tagline: "Front/back Q&A cards with mnemonic hints formatted for Anki/Quizlet export.",
    primaryLabel: "Textbook chapter, lecture notes, or key concepts to turn into flashcards",
    primaryPlaceholder: "e.g., Cell biology: organelles, mitosis phases, ATP synthesis, osmosis vs active transport...",
    secondaryLabel: "Number of cards or specific exam focus (e.g. MCAT, AP Bio) (optional)",
    secondaryPlaceholder: "e.g., 15 high-yield cards with tricky distractors and memory tricks.",
    optionLabel: "Deck format",
    options: ["Anki / Markdown Spaced Repetition", "Concept vs Definition Grid", "True/False & Common Traps", "Scenario & Clinical Vignettes"],
    samplePrompt: {
      primary: "AP Biology: Cellular respiration (Glycolysis, Krebs cycle, Electron Transport Chain, Chemiosmosis, ATP yields).",
      secondary: "Include front question, back answer, and a clever mnemonic hook for each.",
    },
  },
  {
    id: "college_essay",
    name: "College Admissions Essay Coach",
    category: "Education",
    tagline: "Authentic personal statement narrative arc, hook, vulnerability & reflection.",
    primaryLabel: "Your story idea, transformative experience, or Common App prompt",
    primaryPlaceholder: "e.g., Common App Prompt 1: The background or story central to my identity — working at my immigrant parents' tailor shop...",
    secondaryLabel: "Qualities you want admissions officers to see (curiosity, grit, humor) (optional)",
    secondaryPlaceholder: "e.g., Show problem-solving grit, attention to micro-details, and community service.",
    optionLabel: "Essay coach phase",
    options: ["Narrative Hook & Arc Blueprint", "Full Draft Revision & Critique", "Vulnerability & 'So What?' Test", "Supplemental 'Why Us?' Essay"],
    samplePrompt: {
      primary: "Common App Prompt 1: How repairing broken vintage mechanical watches in my basement taught me how to diagnose complex software bugs and listen patiently.",
      secondary: "Target schools: MIT, Stanford, Carnegie Mellon. Show intellectual vitality and humble curiosity.",
    },
  },
  {
    id: "science_fair",
    name: "Science Fair & Hypothesis Lab",
    category: "Education",
    tagline: "Scientific investigation plan with variables, control group & safety rules.",
    primaryLabel: "Scientific interest, question, or problem you want to test",
    primaryPlaceholder: "e.g., Which natural biodegradable materials insulate cold beverages best compared to styrofoam?",
    secondaryLabel: "Grade level, budget, and timeline (optional)",
    secondaryPlaceholder: "e.g., Middle school regional fair, 3-week experiment, under $30 materials.",
    optionLabel: "Project component",
    options: ["Complete Science Fair Proposal", "Variables & Control Group Plan", "Step-by-Step Lab Protocol", "Tri-Fold Presentation Board Plan"],
    samplePrompt: {
      primary: "Investigating whether natural mycelium fungal packaging insulates heat better than expanded polystyrene (Styrofoam) over 4 hours.",
      secondary: "Middle school science fair, budget under $40, includes quantifiable thermometer data.",
    },
  },
  {
    id: "lab_report",
    name: "STEM Lab Report Assistant",
    category: "Education",
    tagline: "Hypothesis, apparatus, procedure, data tables, error analysis & conclusion.",
    primaryLabel: "Experiment title, objective, and raw data observations",
    primaryPlaceholder: "e.g., Chemistry titration: Determining the concentration of acetic acid in commercial vinegar using 0.1M NaOH...",
    secondaryLabel: "Formulas used, unexpected errors, or percent yield (optional)",
    secondaryPlaceholder: "e.g., Indicator used: phenolphthalein. Trial 3 was slightly over-titrated to dark pink.",
    optionLabel: "Report section",
    options: ["Full Scientific Lab Report", "Error Analysis & Uncertainties", "Discussion & Conclusion Section", "Pre-Lab Hypothesis & Safety Sheet"],
    samplePrompt: {
      primary: "Physics Lab: Measuring gravitational acceleration (g) using a simple pendulum of variable string lengths (0.2m to 1.0m) and photogate timers.",
      secondary: "Experimental g calculated was 9.62 m/s^2. Address air resistance, string elasticity, and measurement errors.",
    },
  },
  {
    id: "parent_conference",
    name: "Parent-Teacher Conference Prep",
    category: "Education",
    tagline: "Advocacy questions to ask, partnership framing & follow-up email scripts.",
    primaryLabel: "Child's grade, key concerns or observations, and goals for meeting",
    primaryPlaceholder: "e.g., 4th Grade daughter struggling with reading comprehension tests despite loving bedtime books, teacher mentioned focus issues...",
    secondaryLabel: "Child's emotional response at home (crying over homework, anxious) (optional)",
    secondaryPlaceholder: "e.g., Tears up during timed spelling tests, complains teacher moves too fast.",
    optionLabel: "Conference tool",
    options: ["10 Strategic Questions to Ask", "Collaborative Advocacy Script", "Action Plan Agreement Template", "Post-Conference Follow-Up Email"],
    samplePrompt: {
      primary: "Parent-teacher conference for our 3rd-grade son. Math scores dropped from B+ to D, teacher says he gets distracted and talks to peers.",
      secondary: "At home he says math sheets are confusing and he's embarrassed to raise his hand. Want a collaborative, non-defensive meeting.",
    },
  },
  {
    id: "report_card_explainer",
    name: "Report Card & Grade Decoder",
    category: "Education",
    tagline: "Translates teacher comments, percentiles & creates a supportive home plan.",
    primaryLabel: "Paste teacher report card comments, grades, or test scores",
    primaryPlaceholder: "e.g., 'Grade: C+. Marcus is capable of higher marks but struggles with executive follow-through and independent pacing...'",
    secondaryLabel: "Child's age and how they feel about their grades (optional)",
    secondaryPlaceholder: "e.g., 7th Grader, feels discouraged and thinks his teacher dislikes him.",
    optionLabel: "Analysis mode",
    options: ["Parent Translation & Action Plan", "Encouraging Conversation Script", "Targeted Weak-Spot Study Routine", "Teacher Clarification Email"],
    samplePrompt: {
      primary: "Teacher comments: 'Sophia displays bright creative insights during group discussions but frequently fails to submit homework on time and scores below benchmark on MAP standardized math assessments.'",
      secondary: "Sophia is in 6th grade, transitioning to middle school. Parents need a calm, supportive home action plan without shouting.",
    },
  },
  {
    id: "bedtime_story",
    name: "Educational Bedtime Story",
    category: "Education",
    tagline: "Personalized tale incorporating child's name, interests & gentle moral lessons.",
    primaryLabel: "Child's name, age, favorite animals/hobbies, and the lesson to teach",
    primaryPlaceholder: "e.g., Leo, age 6. Loves space rockets and golden retrievers. Lesson: It's okay to make mistakes when learning new things...",
    secondaryLabel: "Preferred tone (magical, cozy, whimsical, rhyming) (optional)",
    secondaryPlaceholder: "e.g., Warm, soothing, slow-paced bedtime rhythm that helps with falling asleep.",
    optionLabel: "Story atmosphere",
    options: ["Cozy Bedtime Wind-Down", "Whimsical Space Adventure", "Enchanted Forest Quest", "Rhyming Bedtime Song & Tale"],
    samplePrompt: {
      primary: "Child: Maya, age 7. Loves sea turtles, painting, and stargazing. Moral theme: Learning to share and being patient with a younger sibling.",
      secondary: "Warm, poetic, calming bedtime rhythm that gently lulls her to sleep.",
    },
  },
  {
    id: "homework_coach",
    name: "Parent Homework Helper",
    category: "Education",
    tagline: "Explains modern math (Common Core/arrays) & phonics in plain parent English.",
    primaryLabel: "Describe the homework problem or confusing school method",
    primaryPlaceholder: "e.g., 3rd Grade math: Multiplying 24 x 6 using an 'area model' and 'partial products' instead of the traditional column method...",
    secondaryLabel: "Where your child gets stuck or frustrated (optional)",
    secondaryPlaceholder: "e.g., Child gets confused about which numbers go inside the boxes.",
    optionLabel: "Help deliverable",
    options: ["Plain-English Parent Explanation", "Step-by-Step Visual Walkthrough", "Gentle Socratic Guiding Questions", "Fun Real-World Kitchen Analogy"],
    samplePrompt: {
      primary: "3rd-grade math homework: Subtracting 503 - 287 using a number line and 'counting up' instead of borrowing/regrouping. Child is in tears.",
      secondary: "Explain the concept simply to the parent first, then provide exact words to guide the child without frustration.",
    },
  },
  {
    id: "college_funding",
    name: "College Savings & FAFSA Guide",
    category: "Education",
    tagline: "529 college savings, FAFSA / SAI tips, merit scholarships & budget roadmap.",
    primaryLabel: "Child's current age / grade, family savings capacity, and college goals",
    primaryPlaceholder: "e.g., Child is a sophomore in high school (16yo). Family has $25k in 529 plan, can save $400/mo, target is public state university...",
    secondaryLabel: "Income bracket or financial aid concerns (optional)",
    secondaryPlaceholder: "e.g., Household income $110,000, worried about not qualifying for need-based aid.",
    optionLabel: "Financial roadmap",
    options: ["FAFSA & Student Aid Index (SAI)", "529 Savings Growth Projection", "Merit & Local Scholarship Strategy", "4-Year Net Price Calculator Audit"],
    samplePrompt: {
      primary: "High school sophomore (10th grade). Parents have $30,000 in a 529 account, can contribute $500/month. Target is 4-year public university engineering program.",
      secondary: "Household income $125k. Need strategies for maximizing institutional merit aid and navigating the updated FAFSA rules.",
    },
  },
];

const TOOL_MAP = new Map(POWER_SUITE_TOOLS.map((t) => [t.id, t]));

export function escapeHtmlForExport(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildSafeSlideDeckHtml(title: string, slides: Array<{ title: string; subtitle?: string; bullets: string[]; notes?: string }>): string {
  const safeTitle = escapeHtmlForExport(title);
  const slideCards = slides
    .map(
      (s, i) => `
      <section class="slide">
        <div class="meta">Slide ${i + 1} / ${slides.length}</div>
        <h2>${escapeHtmlForExport(s.title)}</h2>
        ${s.subtitle ? `<p class="sub">${escapeHtmlForExport(s.subtitle)}</p>` : ""}
        <ul>
          ${(s.bullets || []).map((b) => `<li>${escapeHtmlForExport(b)}</li>`).join("\n")}
        </ul>
        ${s.notes ? `<div class="notes"><strong>Speaker Notes:</strong> ${escapeHtmlForExport(s.notes)}</div>` : ""}
      </section>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0c0d14; color: #f5f5f4; margin: 0; padding: 32px 16px; }
  .wrap { max-width: 900px; margin: 0 auto; display: grid; gap: 24px; }
  header h1 { margin: 0; font-size: 28px; color: #fbbf24; }
  .slide { background: #151823; border: 1px solid #2b2f40; border-radius: 16px; padding: 32px; page-break-after: always; }
  .meta { font-family: monospace; font-size: 11px; color: #a1a1aa; text-transform: uppercase; letter-spacing: 0.08em; }
  h2 { margin: 10px 0 8px; font-size: 24px; color: #ffffff; }
  .sub { margin: 0 0 16px; color: #fbbf24; font-size: 14px; }
  ul { margin: 12px 0 0; padding-left: 20px; line-height: 1.7; font-size: 15px; }
  .notes { margin-top: 20px; padding-top: 12px; border-top: 1px solid #2b2f40; font-size: 12px; color: #a1a1aa; }
</style>
</head>
<body>
  <div class="wrap">
    <header><h1>${safeTitle}</h1></header>
    ${slideCards}
  </div>
</body>
</html>`;
}

// 1. Catalog
powerSuiteRouter.get("/suite/catalog", requireAuth, (_req: AuthedRequest, res) => {
  return res.json({ tools: POWER_SUITE_TOOLS });
});

// 2. Saved run history (strictly scoped to signed-in user)
powerSuiteRouter.get("/suite/runs", requireAuth, (req: AuthedRequest, res) => {
  const toolFilter = req.query.tool ? String(req.query.tool).trim() : "";
  const rows = toolFilter
    ? db
        .prepare(
          `SELECT id, tool_id, title, inputs_json, output_markdown, output_meta_json, created_at
           FROM power_suite_runs
           WHERE user_id = ? AND tool_id = ?
           ORDER BY created_at DESC
           LIMIT 50`
        )
        .all(req.user!.id, toolFilter)
    : db
        .prepare(
          `SELECT id, tool_id, title, inputs_json, output_markdown, output_meta_json, created_at
           FROM power_suite_runs
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 50`
        )
        .all(req.user!.id);

  return res.json({
    runs: (rows as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      inputs: safeParseJson(String(r.inputs_json || "{}")),
      meta: safeParseJson(String(r.output_meta_json || "{}")),
    })),
  });
});

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// 3. Delete a saved run
powerSuiteRouter.delete("/suite/runs/:id", requireAuth, (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM power_suite_runs WHERE id = ? AND user_id = ?").run(req.params.id, req.user!.id);
  return res.json({ ok: true });
});

// 4. Execute any of the 10 AI Power Suite tools
powerSuiteRouter.post("/suite/run", requireAuth, async (req: AuthedRequest, res) => {
  const toolId = String(req.body?.toolId || "").trim().toLowerCase();
  const tool = TOOL_MAP.get(toolId);
  if (!tool) {
    return res.status(400).json({ error: "Unknown Power Suite tool." });
  }

  const primaryInput = String(req.body?.primaryInput || "").trim().slice(0, 30_000);
  const secondaryInput = String(req.body?.secondaryInput || "").trim().slice(0, 12_000);
  const selectedOption = String(req.body?.option || tool.options?.[0] || "").trim().slice(0, 80);

  if (!primaryInput) {
    return res.status(400).json({ error: `${tool.primaryLabel} is required.` });
  }

  const startedAt = Date.now();
  const userId = req.user!.id;
  const title = primaryInput.split(/\r?\n/)[0].slice(0, 80) || tool.name;

  try {
    let outputMarkdown = "";
    let meta: Record<string, unknown> = { option: selectedOption };

    if (toolId === "slides") {
      const slideCountMatch = selectedOption.match(/\d+/);
      const slideCount = Math.min(12, Math.max(4, slideCountMatch ? Number(slideCountMatch[0]) : 8));

      const response = await generateContentWithFallback({
        contents: `Create a crisp, compelling ${slideCount}-slide presentation deck.\nTopic: ${primaryInput}\n${
          secondaryInput ? `Context / Audience: ${secondaryInput}\n` : ""
        }Return strict JSON with deckTitle and an array of exactly ${slideCount} slides.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              deckTitle: { type: Type.STRING },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    notes: { type: Type.STRING },
                  },
                  required: ["title", "bullets"],
                },
              },
            },
            required: ["deckTitle", "slides"],
          },
        },
      });

      const parsed = JSON.parse((response.text || "{}").trim()) as {
        deckTitle?: string;
        slides?: Array<{ title: string; subtitle?: string; bullets: string[]; notes?: string }>;
      };
      const slides = Array.isArray(parsed.slides) ? parsed.slides.slice(0, 12) : [];
      if (slides.length === 0) {
        throw new Error("Could not generate slides. Try giving a bit more detail.");
      }
      const deckTitle = String(parsed.deckTitle || title).slice(0, 120);
      outputMarkdown = [
        `# ${deckTitle}`,
        ...slides.map(
          (s, idx) =>
            `## Slide ${idx + 1}: ${s.title}\n${s.subtitle ? `*${s.subtitle}*\n\n` : ""}${(s.bullets || [])
              .map((b) => `- ${b}`)
              .join("\n")}${s.notes ? `\n\n> Speaker notes: ${s.notes}` : ""}`
        ),
      ].join("\n\n---\n\n");
      meta = {
        option: selectedOption,
        deckTitle,
        slides,
        htmlFilename: sanitizeDisplayFilename(deckTitle, ".html", "slide-deck"),
        htmlExport: buildSafeSlideDeckHtml(deckTitle, slides),
      };
    } else if (toolId === "diagram") {
      const response = await generateContentWithFallback({
        contents: `Generate a clean, modern, high-contrast vector SVG diagram (viewBox="0 0 960 540") for:\nDiagram Type: ${selectedOption}\nDescription: ${primaryInput}\n${
          secondaryInput ? `Style / Label Notes: ${secondaryInput}\n` : ""
        }\nDesign rules:\n- Use dark background #0e1018 with rounded rectangles (#171b28 fill, #3b4257 stroke), amber accents (#f59e0b) for key nodes, emerald (#10b981) for completion, and crisp readable white/gray sans-serif text.\n- Ensure labels never overflow boxes, arrows connect cleanly, and include a clear title at top.\n- Output ONLY raw <svg ...>...</svg> markup with no markdown fences or commentary.`,
      });
      const rawText = (response.text || "").trim();
      const svgMatch = rawText.match(/<svg[\s\S]*<\/svg>/i);
      const rawSvg = svgMatch ? svgMatch[0] : rawText;
      const sanitizedSvg = sanitizeSvgMarkup(rawSvg, 960, 540);
      const dataUri = svgToDataUri(sanitizedSvg);
      outputMarkdown = `### ${selectedOption}: ${title}\n\nGenerated a clean vector SVG diagram ready to download and embed anywhere.`;
      meta = {
        option: selectedOption,
        svgDataUri: dataUri,
        svgMarkup: sanitizedSvg,
        svgFilename: sanitizeDisplayFilename(title, ".svg", "diagram"),
      };
    } else {
      const promptMap: Record<string, string> = {
        legal: `You are an expert contract analyst (include a brief one-line reminder that this is AI-assisted analysis, not formal legal advice).\nReview Focus: ${selectedOption}\n${
          secondaryInput ? `User Context / Role: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Overall Risk Rating** (Low / Medium / High) with concise reason\n2. **Plain-English Summary**\n3. **Flagged Risky Clauses** (Quote → Risk → Suggested Redline)\n4. **Missing Protections & Questions to Ask Before Signing**\n\nContract Text:\n${primaryInput}`,
        resume: `You are a senior executive recruiter and ATS specialist.\nStyle: ${selectedOption}\n${
          secondaryInput ? `Target Job Description:\n${secondaryInput}\n` : ""
        }\nDeliver:\n1. **ATS Keyword Alignment** (matched vs missing keywords + score estimate)\n2. **Tailored Professional Summary**\n3. **Upgraded Impact Bullet Points** (action verb + metric placeholders where needed)\n4. **Matching Cover Letter** (crisp, human, non-generic)\n\nCandidate Background:\n${primaryInput}`,
        interview: `You are an elite interview coach.\nRound Type: ${selectedOption}\nRole / Company: ${primaryInput}\n${
          secondaryInput
            ? `Candidate Draft Answer to Critique:\n${secondaryInput}\n\nProvide: Score (/10), Strengths, Specific Gaps, Upgraded STAR/Model Answer, and 3 Tough Follow-Up Questions.`
            : "Generate 6 realistic high-signal interview questions, what interviewers are really grading for each, and strong concise model answers (using STAR where applicable)."
        }`,
        pitch: `You are a startup strategist and venture analyst.\nFormat: ${selectedOption}\nIdea: ${primaryInput}\n${
          secondaryInput ? `Constraints / Market / Pricing Notes: ${secondaryInput}\n` : ""
        }\nInclude: Executive Summary, Problem & Solution, Ideal Customer Profile, Revenue & Pricing Model, Go-To-Market Channels, Key Risks & Mitigations, and a concrete **30 / 60 / 90-Day Roadmap** table.`,
        repurpose: `You are a top content strategist.\nTone: ${selectedOption}\n${
          secondaryInput ? `Brand Voice / CTA: ${secondaryInput}\n` : ""
        }\nRepurpose the source material below into:\n1. **5 High-Converting Titles / Hooks**\n2. **Structured Outline / Chapters**\n3. **X / Twitter Thread** (6–8 punchy posts)\n4. **LinkedIn Post**\n5. **Short-Form Video Script (30–45s)**\n6. **Newsletter Blurb**\n\nSource Material:\n${primaryInput}`,
        meeting: `You are a sharp chief of staff turning raw notes into crisp deliverables.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Project / Attendees: ${secondaryInput}\n` : ""
        }\nInclude:\n1. **Executive Recap** (3–5 bullets)\n2. **Decisions Made**\n3. **Action Items Table** (Action | Owner | Deadline | Priority)\n4. **Open Questions & Risks**\n\nRaw Notes:\n${primaryInput}`,
        math: `You are a clear, rigorous math, statistics, physics, and finance tutor. Use clean LaTeX math ($...$ and $$...$$) formatted for KaTeX.\nDepth: ${selectedOption}\nProblem: ${primaryInput}\n${
          secondaryInput ? `Student's Attempt to Check:\n${secondaryInput}\n` : ""
        }\nInclude:\n1. **Concept & Formula Setup**\n2. **Step-by-Step Derivation**\n3. **Final Answer** (clearly boxed/bolded)\n4. **Verification / Sanity Check**`,
        seo: `You are a senior technical & content SEO strategist.\nGoal: ${selectedOption}\n${
          secondaryInput ? `Audience / Region: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Search Intent & Primary Keyword**\n2. **Long-Tail Keywords Table** (Keyword | Intent | Priority)\n3. **3 Optimized Meta Title & Description Options**\n4. **SEO H1–H3 Content Outline**\n5. **FAQ Questions** (ready for FAQ schema) & **On-Page Tips**\n\nTopic / Draft:\n${primaryInput}`,
        competitor: `You are an elite competitive intelligence and market strategist.\nFocus: ${selectedOption}\n${
          secondaryInput ? `Our Offering / Differentiator: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Competitor Landscape & Market Overview**\n2. **SWOT Breakdown** (Strengths, Weaknesses, Opportunities, Threats)\n3. **Feature-by-Feature Comparison Matrix** (Markdown table)\n4. **Pricing & Moat Analysis**\n5. **High-Impact Counter-Strategies & Disruption Tactics**\n\nTarget Subject:\n${primaryInput}`,
        email_campaign: `You are a world-class outbound email copywriter.\nSequence: ${selectedOption}\n${
          secondaryInput ? `Proof Points / Value Prop: ${secondaryInput}\n` : ""
        }\nDeliver a full 4-stage email sequence with:\n- Subject Lines (3 A/B test variations per email)\n- Preview Text\n- Email Body with personalized merge tags (e.g. {{First_Name}}, {{Company}})\n- Clear, low-friction Call to Action (CTA)\n- Specific timing delay recommendation (e.g. Day 1, Day 3, Day 7, Day 12)\n\nProspect & Pitch Context:\n${primaryInput}`,
        policy: `You are a corporate HR compliance and governance director.\nPolicy Type: ${selectedOption}\n${
          secondaryInput ? `Nuances / Jurisdictions: ${secondaryInput}\n` : ""
        }\nDeliver a complete, formal, professional company policy document including:\n1. **Purpose & Scope**\n2. **Core Guidelines & Employee Responsibilities**\n3. **Company Obligations & Support**\n4. **Security, Privacy & Compliance Standards**\n5. **Violations, Disciplinary Actions & Reporting Procedure**\n\nPolicy Subject:\n${primaryInput}`,
        rfp: `You are an enterprise business development director and bid proposal writer.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Credentials / Budget / Timeline: ${secondaryInput}\n` : ""
        }\nDeliver a winning, structured enterprise proposal with:\n1. **Executive Bid Summary**\n2. **Client Needs & Problem Diagnosis**\n3. **Proposed Technical Solution & Architecture**\n4. **Deliverables & Milestone Timeline Table** (Phase | Milestone | Duration | Deliverables)\n5. **Commercials & Pricing Breakdown**\n6. **Risk Management & SLAs**\n\nRFP / Scope Requirements:\n${primaryInput}`,
        financial_model: `You are a venture capital CFO and financial modeling expert.\nScenario: ${selectedOption}\n${
          secondaryInput ? `Assumptions / Headcount: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Executive Unit Economics Summary**\n2. **Key Metric Calculations** (CAC, LTV, LTV/CAC Ratio, Months to Recover CAC, Gross Margin %)\n3. **Monthly Financial Projection Table** (Revenue, COGS, Gross Profit, OPEX, Net Burn, Ending Cash)\n4. **Sensitivity & Breakeven Analysis**\n5. **Top 3 Strategic Levers to Improve Margins**\n\nBusiness Financials / Metrics:\n${primaryInput}`,
        customer_support: `You are a VP of Customer Experience.\nPlaybook Mode: ${selectedOption}\n${
          secondaryInput ? `Company Policies / Tone: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Situation Assessment & Root Cause**\n2. **Immediate De-escalation Response Script** (Empathetic, clear, and reassuring)\n3. **Step-by-Step Resolution Workflow**\n4. **3 Ready-to-Use Macro Templates** (Initial Response, Resolution & Offer, Follow-up Check)\n5. **Internal Prevention & System Fix Recommendation**\n\nCustomer Issue:\n${primaryInput}`,
        podcast_script: `You are an award-winning podcast producer and scriptwriter.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Target Length / Sponsor Notes: ${secondaryInput}\n` : ""
        }\nDeliver a production-ready script with:\n1. **Episode Overview & Cold Open Hook** (0:00–1:00)\n2. **Intro & Host Welcome Beats**\n3. **Segment-by-Segment Timed Breakdown** with talking points, sound cues [SFX], and transition lines\n4. **Seamless Sponsor Integration Script**\n5. **Engaging Outro & Call to Action (CTA)**\n\nEpisode Topic:\n${primaryInput}`,
        ad_copy: `You are a direct-response performance marketing copywriter.\nBundle: ${selectedOption}\n${
          secondaryInput ? `Offer / Guarantee: ${secondaryInput}\n` : ""
        }\nDeliver high-converting ad copy across:\n1. **Meta (Facebook & Instagram)**: 3 Hook variations + Primary Text + Headline + CTA button\n2. **Google Search Responsive Ads**: 5 Headlines (max 30 chars each) + 3 Descriptions (max 90 chars each)\n3. **LinkedIn Sponsored Content**: Professional B2B thought-leadership angle with CTA\n4. **TikTok / Reels Script**: 30-second punchy visual + verbal hook with text overlay cues\n\nProduct / Campaign Brief:\n${primaryInput}`,
        press_release: `You are a veteran PR director writing an AP-style press release.\nRelease Type: ${selectedOption}\n${
          secondaryInput ? `Quotes / Partners / Data: ${secondaryInput}\n` : ""
        }\nDeliver a formal press release:\n- **FOR IMMEDIATE RELEASE** header with Dateline\n- **Compelling, Newsworthy Headline & Subheadline**\n- **Lead Paragraph** (Who, What, Where, When, Why)\n- **Executive Quote** (Visionary and punchy)\n- **Body Paragraphs** (Market context, impact, metrics)\n- **Partner / Customer Quote** (Social proof)\n- **About Boilerplate**\n- **Media Contact Information Block**\n\nAnnouncement Details:\n${primaryInput}`,
        course_creator: `You are an instructional designer and master educator.\nStructure: ${selectedOption}\n${
          secondaryInput ? `Prerequisites / Tools: ${secondaryInput}\n` : ""
        }\nDeliver a comprehensive educational course curriculum with:\n1. **Course Overview & Core Learning Outcomes**\n2. **Weekly Module Breakdown Table** (Week | Module Title | Core Topics | Hands-on Project)\n3. **Detailed Lesson Plan for Module 1** (Introduction, Concept Lecture, Guided Exercise)\n4. **5 Formative Assessment / Quiz Questions** with answer keys\n5. **Capstone Project Specification & Grading Rubric**\n\nCourse Topic & Level:\n${primaryInput}`,
        newsletter: `You are an acclaimed newsletter editor.\nStyle: ${selectedOption}\n${
          secondaryInput ? `Audience / Sponsor: ${secondaryInput}\n` : ""
        }\nDeliver an engaging newsletter issue:\n1. **Subject Line Ideas** (3 high open-rate options)\n2. **Editorial Intro Hook** (Personal, sharp observation)\n3. **"3 Big Ideas" Digest** (Key takeaways with context)\n4. **Deep-Dive Feature** (Insightful narrative with actionable lessons)\n5. **Curated Links / Tools of the Week**\n6. **Sponsor / Community Sign-off & Poll Question**\n\nNewsletter Raw Notes / Theme:\n${primaryInput}`,
        brand_voice: `You are a brand identity and voice architect.\nScope: ${selectedOption}\n${
          secondaryInput ? `Vocabulary Preferences: ${secondaryInput}\n` : ""
        }\nDeliver a practical brand voice guide:\n1. **Brand Personality Archetype & Core Attributes**\n2. **Tone Spectrum** (e.g. Serious vs Playful, Confident vs Humble with sliders)\n3. **Vocabulary Guidelines** (Words We Love vs Words We Ban)\n4. **Grammar & Formatting Conventions**\n5. **Before & After Copy Makeovers** (Hero title, 404 page, error message, email greeting)\n\nBrand & Audience Context:\n${primaryInput}`,
        regex: `You are a regular expression and compiler expert.\nFlavor: ${selectedOption}\n${
          secondaryInput ? `Engine / Target Language: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Production-Ready Regular Expression** (boxed in code fence with flags)\n2. **Token-by-Token Breakdown Table** (Token | Meaning | Purpose)\n3. **Test Cases Matrix** (5 Positive Matches & 5 Negative Non-matches with explanation)\n4. **Ready-to-Run Code Snippet** in ${selectedOption}\n5. **Performance & ReDoS Safety Notes**\n\nPattern Requirement:\n${primaryInput}`,
        sql_query: `You are a principal database administrator and query optimization architect.\nDialect: ${selectedOption}\n${
          secondaryInput ? `Schema / Existing Query: ${secondaryInput}\n` : ""
        }\nDeliver:\n1. **Optimized SQL Query** (Using modern syntax, CTEs, or window functions where appropriate)\n2. **Line-by-Line Query Explanation**\n3. **Performance & Indexing Recommendations** (Exact CREATE INDEX statements)\n4. **Execution Plan Analysis** (Potential bottlenecks and scan warnings)\n5. **Edge Cases Handled** (NULLs, zero divisions, timezone offsets)\n\nQuery Requirement:\n${primaryInput}`,
        api_docs: `You are a principal API documentation engineer.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Auth & Errors: ${secondaryInput}\n` : ""
        }\nDeliver complete, production-grade API documentation:\n1. **Endpoint Overview & HTTP Methods**\n2. **Authentication & Required Headers**\n3. **Request Parameters & JSON Body Schema**\n4. **Response Schemas (200 OK, 400 Bad Request, 401 Unauthorized, 429 Rate Limit)**\n5. **curl Request & Response Examples**\n\nAPI Specifications:\n${primaryInput}`,
        docker_k8s: `You are a senior DevOps and cloud infrastructure architect.\nTarget: ${selectedOption}\n${
          secondaryInput ? `Ports / Envs / Healthchecks: ${secondaryInput}\n` : ""
        }\nDeliver production-ready cloud deployment configurations:\n1. **Complete Configuration File** (Fully commented Dockerfile, docker-compose.yml, or Kubernetes YAML)\n2. **Security Hardening Applied** (Non-root user, minimal base image, read-only rootfs)\n3. **Environment Variables & Secrets Handling**\n4. **Healthcheck & Resource Limit Best Practices**\n5. **Build & Run CLI Commands**\n\nStack & Deployment Requirements:\n${primaryInput}`,
        security_audit: `You are a senior cybersecurity auditor and penetration tester.\nAudit Focus: ${selectedOption}\n${
          secondaryInput ? `Concerns / Attack Vectors: ${secondaryInput}\n` : ""
        }\nDeliver a thorough security assessment:\n1. **Vulnerability Summary & Severity Rating** (Critical / High / Medium / Low)\n2. **Line-by-Line Code Analysis with Flaw Identification**\n3. **Proof of Concept Attack Scenario** (How an attacker exploits this)\n4. **Secure Patched Code Solution** (Drop-in replacement snippet)\n5. **Defensive Hardening Checklist**\n\nCode / Architecture to Audit:\n${primaryInput}`,
        cron_worker: `You are a distributed systems and backend engineer.\nImplementation: ${selectedOption}\n${
          secondaryInput ? `Libraries / Constraints: ${secondaryInput}\n` : ""
        }\nDeliver resilient task scheduling architecture:\n1. **Crontab Expression & Human-Readable Schedule**\n2. **Next 5 Scheduled Run Timestamps**\n3. **Resilient Worker Implementation Code** (With error catching, timeout handling, and idempotency)\n4. **Retry Strategy & Dead-Letter Handling**\n5. **Observability & Logging Setup**\n\nScheduled Task Requirements:\n${primaryInput}`,
        literature_review: `You are a senior academic researcher and professor.\nReview Structure: ${selectedOption}\n${
          secondaryInput ? `Methodology / Discipline: ${secondaryInput}\n` : ""
        }\nDeliver an academic literature review:\n1. **Abstract & Conceptual Problem Formulation**\n2. **Theoretical Foundations & Canonical Frameworks**\n3. **Methodological Synthesis Table** (Study/Author | Paradigm | Key Findings | Limitations)\n4. **Identified Knowledge Gaps & Contradictions in Existing Literature**\n5. **Promising Future Research Questions**\n\nResearch Subject:\n${primaryInput}`,
        survey_designer: `You are a lead quantitative UX researcher and psychometrician.\nQuestion Focus: ${selectedOption}\n${
          secondaryInput ? `Quotas / Constraints: ${secondaryInput}\n` : ""
        }\nDeliver a scientifically sound survey instrument:\n1. **Research Objectives & Hypothesis Alignment**\n2. **Participant Screener & Demographic Questions**\n3. **Full Question Battery** (Numbered with question text, response options, Likert scales, and skip logic)\n4. **Cognitive Bias & Acquiescence Audit** (How leading phrasing was eliminated)\n5. **Data Analysis & Tabulation Plan**\n\nResearch Goals:\n${primaryInput}`,
        grant_proposal: `You are a senior grant writer with an 85%+ award record.\nProposal Section: ${selectedOption}\n${
          secondaryInput ? `Grantor / Criteria: ${secondaryInput}\n` : ""
        }\nDeliver a competitive grant application narrative:\n1. **Executive Summary & Abstract**\n2. **Statement of Need & Beneficiary Community Diagnosis**\n3. **Project Methodology, Work Plan & Milestones Table**\n4. **Measurable Outcomes & Evaluation Framework**\n5. **Sustainability Plan Beyond Grant Funding**\n6. **Detailed Itemized Budget Justification Table**\n\nProject Brief:\n${primaryInput}`,
        data_cleaner: `You are a senior data engineer and Pandas specialist.\nRecipe Type: ${selectedOption}\n${
          secondaryInput ? `Target Output / Tools: ${secondaryInput}\n` : ""
        }\nDeliver data hygiene scripts and transformation recipes:\n1. **Data Quality Audit & Identified Anomalies** (Nulls, type mismatches, duplicates, outliers)\n2. **Complete Python Pandas / SQL Transformation Script** with clean comments\n3. **Validation & Assertion Checks**\n4. **Before vs After Data Profile Summary**\n5. **Production Ingestion Pipeline Recommendations**\n\nDataset Description / Issues:\n${primaryInput}`,
        stat_analysis: `You are a biostatistician and statistical consultant.\nDeliverable: ${selectedOption}\n${
          secondaryInput ? `Distribution Assumptions: ${secondaryInput}\n` : ""
        }\nDeliver rigorous statistical test guidance:\n1. **Recommended Statistical Test with Justification**\n2. **Null (H0) and Alternative (H1) Hypotheses Formulations**\n3. **Required Assumptions Checklist** (Normality, Homoscedasticity, Independence)\n4. **APA 7th Edition Reporting Template**\n5. **Executable R / Python Code** with sample interpretation\n\nResearch Variables & Sample:\n${primaryInput}`,
        executive_brief: `You are a principal management consultant at a premier strategy firm.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Audience / Stakeholders: ${secondaryInput}\n` : ""
        }\nDeliver a high-impact executive briefing:\n1. **Executive Takeaway & Bottom-Line Recommendation**\n2. **Macro Drivers & Industry Context**\n3. **Strategic Implications Matrix** (Impact vs Urgency)\n4. **3 Actionable Strategic Pathways with Pros & Cons**\n5. **Implementation Timeline & Key Risk Mitigations**\n\nSubject Matter:\n${primaryInput}`,
        negotiation: `You are an executive compensation coach and master negotiator.\nAngle: ${selectedOption}\n${
          secondaryInput ? `Leverage / Counter-offers: ${secondaryInput}\n` : ""
        }\nDeliver a tactical negotiation playbook:\n1. **BATNA & Walk-Away Analysis** (Defining your reservation price)\n2. **Anchoring Strategy & Psychological Framing**\n3. **Word-for-Word Counter-Offer Email Script**\n4. **Live Call / Meeting Talk-Tracks** (Handling pushback: "That's above our band", "Equity is standard")\n5. **Non-Salary Concessions to Negotiate** (Sign-on, bonus, remote flexibility, title, review date)\n\nNegotiation Context:\n${primaryInput}`,
        habit_coach: `You are a behavioral scientist and habit architecture coach.\nFramework: ${selectedOption}\n${
          secondaryInput ? `Distractions / Triggers: ${secondaryInput}\n` : ""
        }\nDeliver a behavioral habit blueprint:\n1. **Habit Loop Breakdown** (Cue → Craving → Response → Reward)\n2. **Implementation Intentions Formula** ("When [Cue], I will [Routine] at [Time] in [Location]")\n3. **Friction Reduction & Environment Design Audit**\n4. **Habit Stacking Sequence** (Anchoring to existing routines)\n5. **30-Day Progress Tracker & Relapse Recovery Protocol**\n\nHabit Objective:\n${primaryInput}`,
        recipe_chef: `You are a culinary chef and sports nutritionist.\nMode: ${selectedOption}\n${
          secondaryInput ? `Servings / Prep Limits: ${secondaryInput}\n` : ""
        }\nDeliver a delicious, nutritionally balanced meal plan:\n1. **Recipe Title & Overview**\n2. **Nutritional & Macro Breakdown** (Calories, Protein, Carbs, Fats, Fiber)\n3. **Pantry Ingredients List with Flexible Substitutions**\n4. **Step-by-Step Cooking Instructions** (Clear, timed, with chef tips)\n5. **Meal-Prep Storage & Reheating Instructions**\n\nPantry Ingredients & Dietary Goals:\n${primaryInput}`,
        travel_planner: `You are a luxury travel concierge and local insider.\nStyle: ${selectedOption}\n${
          secondaryInput ? `Preferences / Constraints: ${secondaryInput}\n` : ""
        }\nDeliver an unforgettable travel itinerary:\n1. **Trip Overview & Seasonal Travel Tips**\n2. **Day-by-Day Hour Blocks** (Morning, Afternoon, Evening with transit guidance)\n3. **Curated Culinary Recommendations** (Street food, iconic dining, reservation tips)\n4. **Estimated Budget Breakdown Table** (Accommodation, Food, Transit, Activities)\n5. **Packing & Local Cultural Etiquette Checklist**\n\nDestination & Trip Details:\n${primaryInput}`,
        language_tutor: `You are an immersive bilingual language coach.\nLesson Style: ${selectedOption}\n${
          secondaryInput ? `Grammar / Target Nuance: ${secondaryInput}\n` : ""
        }\nDeliver an interactive language lesson:\n1. **Contextual Situational Dialogue** (Target language with native idioms)\n2. **Line-by-Line English Translation**\n3. **Key Vocabulary & Slang Table** (Term | Pronunciation | Literal Meaning | Usage Note)\n4. **Grammar & Cultural Etiquette Deep-Dive**\n5. **Interactive Practice Exercises** (3 Fill-in-the-blank & 2 Role-play challenges with answers)\n\nLanguage, Level & Scenario:\n${primaryInput}`,
        decision_matrix: `You are a decision strategist and behavioral economist.\nFramework: ${selectedOption}\n${
          secondaryInput ? `Personal Priorities / Weights: ${secondaryInput}\n` : ""
        }\nDeliver a structured decision evaluation:\n1. **Decision Framing & Core Dilemma Summary**\n2. **Weighted Scoring Matrix Table** (Criteria | Weight % | Option A Score | Option B Score | Weighted Totals)\n3. **Worst-Case Scenario Stress Test** (Pre-mortem of each option)\n4. **Regret Minimization & 10/10/10 Analysis** (10 days, 10 months, 10 years)\n5. **Unambiguous Recommendation & Immediate Next Step**\n\nDecision Dilemma:\n${primaryInput}`,
        dream_decoder: `You are an expert in Jungian psychoanalysis and archetypal dream interpretation.\nLens: ${selectedOption}\n${
          secondaryInput ? `Waking Context: ${secondaryInput}\n` : ""
        }\nDeliver a profound dream analysis:\n1. **Core Symbolic Breakdown** (Key figures, colors, portals, animals)\n2. **Archetypal & Shadow Dynamics** (The Anima/Animus, Shadow, Self, Persona)\n3. **Emotional Resonance & Waking Life Parallels**\n4. **Unconscious Message & Psychological Thesis**\n5. **3 Somatic Journaling Prompts for Active Imagination**\n\nDream Narrative:\n${primaryInput}`,
        sci_fi_world: `You are a world-class sci-fi and speculative fiction worldbuilding consultant.\nFocus: ${selectedOption}\n${
          secondaryInput ? `Scientific Hardness / Tone: ${secondaryInput}\n` : ""
        }\nDeliver rich, immersive worldbuilding:\n1. **Cosmological & Environmental Baseline** (Planetary physics, atmosphere, ecosystems)\n2. **The Anomaly / Magic System Law** (Rules, costs, energy sources, limitations)\n3. **Civilization, Factions & Geopolitics** (Who rules, who starves, who resists)\n4. **Material Culture & Slang** (Everyday rituals, foods, idioms, tech artifacts)\n5. **Inciting Planetary Conflict & Narrative Hooks**\n\nWorld Premise:\n${primaryInput}`,
        soundscape: `You are an acoustic sound designer, audio engineer, and psychoacoustics researcher.\nMode: ${selectedOption}\n${
          secondaryInput ? `Target Focus State: ${secondaryInput}\n` : ""
        }\nDeliver a complete atmospheric soundscape blueprint:\n1. **Acoustic Scene Architecture & Narrative Setting**\n2. **Frequency Spectrum & Tuning** (Fundamental drone Hz, binaural delta Hz, resonant EQ peaks)\n3. **Layer-by-Layer Audio Elements Table** (Layer | Sound Element | Frequency Range | Panning & Reverb Depth | Modulation)\n4. **Dynamic Evolution Timeline** (0 to 60 Minutes progression)\n5. **Web Audio Synthesizer Parameters** (Carrier Hz, Modulator Hz, Noise Type, Filter Q)\n\nSoundscape Vision:\n${primaryInput}`,
        time_traveler: `You are an alternate history historian and counterfactual analyst.\nSimulation Output: ${selectedOption}\n${
          secondaryInput ? `Era / Regional Anchor: ${secondaryInput}\n` : ""
        }\nDeliver a rigorous alternate history simulation:\n1. **The Divergence Event (The Pod Point)** (Immediate point of departure)\n2. **Chronological Butterfly Cascade Table** (Year | Geopolitical Shift | Technological Consequence)\n3. **Altered Global Power Map** (Nations that rose, empires that fell)\n4. **A Primary Source Artifact** (A letter, treaty excerpt, or diary written in that altered era)\n5. **Modern 2026 Parallel** (What our world looks like today in this timeline)\n\nCounterfactual Premise:\n${primaryInput}`,
        socratic_adversary: `You are an intellectually formidable Socratic adversary and red-team strategist.\nRigor: ${selectedOption}\n${
          secondaryInput ? `Perceived Blindspots: ${secondaryInput}\n` : ""
        }\nDeliver an uncompromising stress-test of the user's position:\n1. **The Steelmanned Counter-Thesis** (The strongest possible opposing argument)\n2. **3 Fatal Assumptions & Fragility Points**\n3. **Real-World Historical / Empirical Precedents of Failure**\n4. **5 Razor-Sharp Cross-Examination Questions**\n5. **How to Bulletproof the Thesis (If it can survive at all)**\n\nThesis Under Fire:\n${primaryInput}`,
        cinematic_storyboard: `You are a visionary film director and director of photography (DP).\nStyle: ${selectedOption}\n${
          secondaryInput ? `Cinematic Reference: ${secondaryInput}\n` : ""
        }\nDeliver a production-ready director's storyboard and shot list:\n1. **Scene Dramatic Vision & Mood Palette** (Color palette, aspect ratio, lens choice)\n2. **Shot-by-Shot Director Table** (Shot # | Shot Type & Lens | Camera Movement | Lighting & Color | Audio Cue | Character Action)\n3. **Key Visual Metaphor & Framing Composition**\n4. **Blocking & Actor Movement Notes**\n5. **Director's Note to the Editor & Composer**\n\nScene Concept:\n${primaryInput}`,
        mythology_forge: `You are a mythologist, folklorist, and cultural anthropologist.\nLore Focus: ${selectedOption}\n${
          secondaryInput ? `Sacred Relics / Taboos: ${secondaryInput}\n` : ""
        }\nDeliver an authentic mythological cosmology:\n1. **The Primordial Cosmogony** (How the cosmos began)\n2. **Pantheon of Deities & Cosmic Forces Table** (Name | Domain | Sacred Animal | Symbol | Flaw/Curse)\n3. **The Great Cataclysm / Divine War**\n4. **Sacred Taboos, Rituals & Relics**\n5. **The Prophecy of Return or Twilight** (Rendered in mythic verse)\n\nMythological Premise:\n${primaryInput}`,
        comedy_roast: `You are an elite stand-up comedian and comedy club headliner.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Tone / Venue: ${secondaryInput}\n` : ""
        }\nDeliver an original, razor-sharp comedy set:\n1. **Opening Crowd Hook & Premise Setup**\n2. **Observational Bit #1 with Rule-of-Three Punchlines**\n3. **The Escalation & Absurdist Act-Out**\n4. **Roast Punchlines & One-Liners (5 Tight Hits)**\n5. **Killer Closing Tag & Callback**\n\nSubject of Comedy:\n${primaryInput}`,
        poetic_alchemist: `You are a master poet and lyrical alchemist.\nForm: ${selectedOption}\n${
          secondaryInput ? `Style / Meter: ${secondaryInput}\n` : ""
        }\nDeliver transformative poetic literature:\n1. **The Complete Poem / Lyrical Composition** (Rich typography, cadence, and visceral imagery)\n2. **Metaphor & Symbolism Architecture Table** (Symbol | Surface Meaning | Esoteric Meaning)\n3. **Rhythm, Meter & Phonic Texture Analysis** (Internal rhymes, assonance, caesuras)\n4. **Behind the Ink (Poet's Reflection on the Emotion)**\n5. **Alternative Variation / Spoken Word Coda**\n\nEmotional Core:\n${primaryInput}`,
        dystopia_utopia: `You are a speculative philosopher, bioethicist, and technological forecaster.\nHorizon: ${selectedOption}\n${
          secondaryInput ? `Stakeholders / Faultlines: ${secondaryInput}\n` : ""
        }\nDeliver a rigorous 50-year socio-technological forecast:\n1. **The Utopian Horizon (Solarpunk / Abundance)** (How this elevates humanity, health, and freedom)\n2. **The Dystopian Horizon (Cyberpunk / Extraction)** (How this leads to monopoly, control, and alienation)\n3. **The 5 Pivotal Tipping Points Between Now and 2076**\n4. **The Ethical Balance Sheet Table** (Stakeholder | Gained Power | Sacrificed Autonomy)\n5. **The Necessary Regulatory & Cultural Guardrails**\n\nEmerging Technology:\n${primaryInput}`,
        cognitive_bias: `You are a behavioral economist and cognitive scientist.\nDiagnostic: ${selectedOption}\n${
          secondaryInput ? `Emotional Inclinations: ${secondaryInput}\n` : ""
        }\nDeliver an objective cognitive bias diagnostic:\n1. **Primary Biases Detected Table** (Bias Name | Symptom in Narrative | Destructive Blindspot)\n2. **The De-Biasing Stress Test (Pre-Mortem Inversion)**\n3. **Probabilistic Base-Rate Reality Check**\n4. **Cold-Truth Alternative Scenarios**\n5. **Actionable Decision Heuristic Rule**\n\nDecision Scenario:\n${primaryInput}`,
        feynman_technique: `You are Richard Feynman—master of radical intuitive clarity.\nTarget Depth: ${selectedOption}\n${
          secondaryInput ? `Analogies Preferred: ${secondaryInput}\n` : ""
        }\nExplain this concept across 4 distinct, brilliant intellectual tiers:\n1. **Tier 1: The 5-Year-Old Sandbox** (Zero jargon, tangible playground physics)\n2. **Tier 2: The High School Student** (Core concepts, intuitive cause-and-effect)\n3. **Tier 3: The Undergraduate** (Mechanics, formal terminology, underlying math/logic)\n4. **Tier 4: The Research Scientist** (Edge cases, open questions, frontier limits)\n5. **Feynman's Golden Intuition (The One Sentence Eureka)**\n\nConcept to Explain:\n${primaryInput}`,
        mental_models: `You are Charlie Munger and a master of multidisciplinary thinking.\nLattice: ${selectedOption}\n${
          secondaryInput ? `Constraints: ${secondaryInput}\n` : ""
        }\nAnalyze this problem through 6 foundational mental models:\n1. **Inversion** (How to guarantee catastrophic failure, and how to avoid it)\n2. **First Principles** (Stripping away convention to fundamental physics/math)\n3. **Second & Third-Order Consequences** (What happens after what happens?)\n4. **Antifragility & Convexity** (How to gain from chaos rather than break)\n5. **Opportunity Cost & Capital Allocation**\n6. **The Multidisciplinary Verdict**\n\nProblem Context:\n${primaryInput}`,
        speed_reading_digest: `You are an elite intelligence briefing officer and speed-reading synthesizer.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Decision Needed: ${secondaryInput}\n` : ""
        }\nExtract the pure signal from this dense material:\n1. **The Golden 5% Core Thesis** (The 3 indispensable insights)\n2. **Empirical Data & Crucial Exhibits Table**\n3. **What Can Be Safely Ignored as Fluff / Filler**\n4. **Contrarian Findings vs Conventional Wisdom**\n5. **Immediate Executive Action Checklist**\n\nDense Material:\n${primaryInput}`,
        memory_palace: `You are an international memory champion and Grandmaster of Memory.\nStructure: ${selectedOption}\n${
          secondaryInput ? `Familiar Setting: ${secondaryInput}\n` : ""
        }\nArchitect a vivid Method of Loci Memory Palace:\n1. **The Architectural Floorplan & Route Overview**\n2. **Memory Station Table** (Station # | Location in Room | Absurd Visceral Imagery | Concept Encoded)\n3. **Sensory Anchors** (Smell, sound, motion, shock value)\n4. **Mental Walkthrough Script** (Narrative journey from Station 1 to End)\n5. **Spaced Repetition Review Schedule (1-3-7-30 Days)**\n\nItems to Memorize:\n${primaryInput}`,
        emotional_reframer: `You are Marcus Aurelius combined with a clinical cognitive behavioral therapist.\nPhilosophy: ${selectedOption}\n${
          secondaryInput ? `Automatic Negative Thoughts: ${secondaryInput}\n` : ""
        }\nDeliver a transformative cognitive and emotional reframing:\n1. **The Dichotomy of Control Matrix** (100% In Your Control vs 100% Outside Your Control)\n2. **Cognitive Distortion Audit** (Catastrophizing, mind-reading, black-and-white thinking)\n3. **The Stoic Inversion ("The Obstacle is the Way")**\n4. **The Antifragile Reframe** (How this adversity makes you stronger)\n5. **Your 24-Hour Reset Action Plan**\n\nAdversity Faced:\n${primaryInput}`,
        polymath_curator: `You are a Renaissance polymath synthesizing breakthroughs across distant domains.\nSynthesis: ${selectedOption}\n${
          secondaryInput ? `Goal / Target: ${secondaryInput}\n` : ""
        }\nDeliver groundbreaking cross-pollinated insights:\n1. **Domain Overlap Matrix** (Principles from Domain A mapped to Domain B)\n2. **Biomimetic / Cross-Disciplinary Analogy**\n3. **3 Radical Novel Concepts / Inventions**\n4. **Architectural Prototype Specification**\n5. **Unfair Advantage in the Market**\n\nDomains to Combine:\n${primaryInput}`,
        deep_work_planner: `You are Cal Newport—author of Deep Work—and a human performance engineer.\nProtocol: ${selectedOption}\n${
          secondaryInput ? `Vulnerabilities: ${secondaryInput}\n` : ""
        }\nDesign an airtight deep work protocol:\n1. **Ultradian Focus Cycle Architecture** (Warm-up, Deep Sprint, Active Recovery)\n2. **Environmental & Digital Defenses Checklist** (Notifications, tabs, phone quarantine)\n3. **Cognitive Entry Ritual** (Somatic trigger to enter flow state)\n4. **Handling Impulses & Boredom Friction**\n5. **Hard Evening Shutdown Protocol**\n\nHigh-Leverage Work:\n${primaryInput}`,
        argument_mapper: `You are a master rhetorician and informal logic analyst.\nModel: ${selectedOption}\n${
          secondaryInput ? `Counter-claims: ${secondaryInput}\n` : ""
        }\nDeconstruct the argument using the complete Toulmin Argumentation Model:\n1. **Claim** (The exact assertion)\n2. **Data / Grounds** (Empirical evidence and facts)\n3. **Warrant** (The logical bridge connecting grounds to claim)\n4. **Backing** (Foundational justification for the warrant)\n5. **Qualifier & Modality** (Scope and certainty limits)\n6. **Rebuttal Defense Tree** (Preemptive counter-arguments neutralized)\n\nArgument Under Analysis:\n${primaryInput}`,
        sleep_chronotype: `You are an elite chronobiologist and circadian medicine specialist.\nProtocol: ${selectedOption}\n${
          secondaryInput ? `Constraints / Caffeine: ${secondaryInput}\n` : ""
        }\nDeliver an optimized biological operating rhythm:\n1. **Chronotype Profile & Biological Clock Alignment**\n2. **24-Hour Master Schedule Table** (Hour | Biological Phase | Light Protocol | Caffeine/Meals | Cognitive Task)\n3. **Cortisol & Melatonin Trigger Optimization**\n4. **Adenosine Clearance & Nap Protocol**\n5. **Evening Wind-Down Architecture for Deep Stage-4 & REM Sleep**\n\nSleep & Energy Profile:\n${primaryInput}`,
        boardroom_sim: `You are moderating a high-stakes Board of Directors war room.\nDynamic: ${selectedOption}\n${
          secondaryInput ? `Financial Traction: ${secondaryInput}\n` : ""
        }\nDeliver a gripping, high-intelligence boardroom debate transcript with 4 distinct voices:\n- **Victoria Sterling (Aggressive Tier-1 VC)**: Demands 10x scale, hates incrementalism, attacks small thinking.\n- **Marcus Vance (Pragmatic COO)**: Obsessed with unit economics, burn rate, churn, and operational reality.\n- **Elena Rostova (Paranoid General Counsel)**: Flags compliance, liability, IP risk, and edge cases.\n- **Tunde Bakare (Customer Champion & CPO)**: Defends user trust, product integrity, and culture.\nEnd with:\n- **The Tally & Board Resolution**\n- **Immediate Directive to the CEO**\n\nStrategic Dilemma:\n${primaryInput}`,
        first_100_days: `You are an elite executive coach advising Fortune 500 and unicorn C-suite leaders.\nTimeline: ${selectedOption}\n${
          secondaryInput ? `Political / Tech Context: ${secondaryInput}\n` : ""
        }\nDeliver an authoritative First 100 Days Executive Playbook:\n1. **Days 1–30: The Listening & Diagnostic Tour** (Questions to ask, people to interview, traps to avoid)\n2. **Days 31–60: Quick Wins & Alignment** (High-impact, low-friction victories that earn political capital)\n3. **Days 61–90: Strategic Reorganization & Systemic Shifts**\n4. **Days 91–100: The Long-Term Vision Reveal & KPI Dashboard**\n5. **Stakeholder Influence Matrix Table** (Ally | Neutral | Skeptic Management)\n\nNew Executive Mandate:\n${primaryInput}`,
        pricing_psychology: `You are a behavioral economist and SaaS pricing monetization specialist.\nTactic: ${selectedOption}\n${
          secondaryInput ? `Goal: ${secondaryInput}\n` : ""
        }\nDeliver a psychologically optimized pricing architecture:\n1. **The 3-Tier Packaging Matrix** (Starter | Decoy Growth Tier | Enterprise Anchor)\n2. **Decoy Effect & Center-Stage Anchoring Mechanics**\n3. **Loss Aversion & Framing Copy** (Annual savings, price-per-day breakdown)\n4. **Feature-Gating Psychological Thresholds**\n5. **Customer grandfathering & Migration Email Script**\n\nCurrent Pricing & Product:\n${primaryInput}`,
        crisis_pr: `You are an elite Crisis PR communications director.\nProtocol: ${selectedOption}\n${
          secondaryInput ? `Key Facts / Context: ${secondaryInput}\n` : ""
        }\nDeliver an incident command crisis communications package:\n1. **The First 24-Hour War Room Timeline** (Hour 0 to Hour 24 actions)\n2. **The Golden Holding Statement (Under 100 words)**\n3. **CEO Formal Public Address Letter** (Accountability, empathy, corrective action)\n4. **Hardball Press Q&A Battle-Cards Table** (Hostile Question | The Trap | Pivoted Answer)\n5. **Internal Employee Town Hall Talking Points**\n\nCrisis Details:\n${primaryInput}`,
        fundraising_memo: `You are a legendary venture capital General Partner writing an internal Investment Committee (IC) Memo.\nStructure: ${selectedOption}\n${
          secondaryInput ? `Terms / Cap: ${secondaryInput}\n` : ""
        }\nDeliver a comprehensive VC Investment Memo:\n1. **Executive Thesis & Deal Terms**\n2. **The Problem & Unfair Proprietary Insight**\n3. **Product & Technological Moat**\n4. **Traction, Cohort Retention & Unit Economics**\n5. **The 100x Bull Case Scenario**\n6. **Key Underwriting Risks & How We Mitigate Them**\n7. **Partner Recommendation: Strong Conviction Invest**\n\nStartup Profile:\n${primaryInput}`,
        executive_ghostwriter: `You are an elite ghostwriter for Forbes 400 founders and tech luminaries.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Author Persona: ${secondaryInput}\n` : ""
        }\nDeliver a compelling, viral thought-leadership piece:\n1. **The Scroll-Stopping Contrarian Hook**\n2. **The Vulnerable War Story / Trench Lesson**\n3. **The Paradigm Shift (Why conventional advice is dead)**\n4. **3 Actionable, High-Signal Principles**\n5. **The Memorable Mic-Drop Conclusion**\n\nCore Insight:\n${primaryInput}`,
        job_offer_matrix: `You are a Silicon Valley compensation negotiator and executive career strategist.\nEvaluation: ${selectedOption}\n${
          secondaryInput ? `Risk Tolerance: ${secondaryInput}\n` : ""
        }\nDeliver a rigorous total compensation deconstruction:\n1. **Side-by-Side Compensation Table** (Base | Target Bonus | Equity Grant | Annualized Value | Liquidity Stage)\n2. **4-Tier Equity Exit Simulation Table** (Downside 0.5x | Base 3x | Bull 10x | Moonshot 25x)\n3. **Vesting Cliffs, 83(b) Tax Elections & Golden Handcuffs**\n4. **Net Effective Hourly Value & Quality of Life Index**\n5. **Counter-Offer Negotiation Talking Points**\n\nOffers to Compare:\n${primaryInput}`,
        influence_audit: `You are Dr. Robert Cialdini—the pioneer of ethical persuasion and influence.\nFocus: ${selectedOption}\n${
          secondaryInput ? `Objections: ${secondaryInput}\n` : ""
        }\nAudit this asset across the 6 Universal Principles of Influence:\n1. **Reciprocity** (What valuable value are you offering upfront?)\n2. **Commitment & Consistency** (The micro-commitments ladder)\n3. **Social Proof** (Specific, relatable testimonials and empirical consensus)\n4. **Authority** (Credentials, data, institutional trust markers)\n5. **Liking** (Relatability, authentic storytelling, human warmth)\n6. **Scarcity** (True ethical urgency and exclusive availability)\nDeliver with a Scorecard (1–10) and exact rewrite recommendations.\n\nMaterial to Audit:\n${primaryInput}`,
        zero_to_one: `You are Peter Thiel evaluating a startup from first principles.\nThiel Framework: ${selectedOption}\n${
          secondaryInput ? `Competitors: ${secondaryInput}\n` : ""
        }\nEvaluate this business idea:\n1. **The Contrarian Secret** ("What important truth do very few people agree with you on?")\n2. **The 4 Monopoly Characteristics** (10x Proprietary Tech, Network Effects, Economies of Scale, Brand Moat)\n3. **Distribution Strategy** (Sales virality vs enterprise sales force)\n4. **Last Mover Advantage** (Will this dominate the market 10–20 years from now?)\n5. **Definite Optimism Action Plan**\n\nStartup Idea:\n${primaryInput}`,
        talent_hunter: `You are a top executive search partner headhunting top 0.1% talent.\nAsset: ${selectedOption}\n${
          secondaryInput ? `Target Background: ${secondaryInput}\n` : ""
        }\nDeliver an irresistible talent acquisition blueprint:\n1. **Role Mission & 5 Concrete 12-Month Outcomes**\n2. **A-Player Competencies & Red Flags Scorecard**\n3. **The Irresistible Cold Reachout Message** (Hyper-personalized, high agency, zero recruiter spam)\n4. **The Screening Interview Question Battery**\n5. **The Closing Conversation Script** (Handling competing offers)\n\nRole & Mission:\n${primaryInput}`,
        agent_architect: `You are a principal AI systems architect designing production-grade autonomous agent networks.\nComponent: ${selectedOption}\n${
          secondaryInput ? `Safety Guardrails: ${secondaryInput}\n` : ""
        }\nDeliver an enterprise-grade agent system specification:\n1. **Agent Topology & Graph Workflow Diagram** (ASCII/State Machine)\n2. **Agent Roles, System Prompts & Boundaries Table**\n3. **Tool & Function Schema Specifications (JSON/TypeScript)**\n4. **Memory Architecture** (Short-term context, working scratchpad, long-term vector/relational)\n5. **Self-Correction, Reflection & Error-Recovery Circuit Breakers**\n\nAgent System Mission:\n${primaryInput}`,
        microservices_split: `You are an enterprise software architect specializing in legacy modernization and distributed systems.\nStrategy: ${selectedOption}\n${
          secondaryInput ? `High-Traffic Domains: ${secondaryInput}\n` : ""
        }\nDeliver a battle-tested monolith decomposition blueprint:\n1. **Bounded Context Domain Map** (Core domains, supporting domains, generic domains)\n2. **The Strangler Fig Phased Rollout Table** (Phase | Extracted Service | API Routing | Data Sync)\n3. **Event-Driven Architecture & Message Contract (Kafka/RabbitMQ)**\n4. **Database Decomposition & Dual-Write / Reconciliation Strategy**\n5. **Failure Modes & Rollback Procedure**\n\nCurrent Monolith System:\n${primaryInput}`,
        database_schema_3d: `You are a principal database administrator and data modeling architect.\nDeliverable: ${selectedOption}\n${
          secondaryInput ? `Database Engine: ${secondaryInput}\n` : ""
        }\nDeliver production-grade relational and vector database architecture:\n1. **Normalized Entity Relationship Model (ERD in ASCII)**\n2. **Complete DDL SQL Scripts** (UUID PKs, FK cascades, NOT NULL constraints, check constraints)\n3. **Performance Indexing Architecture** (B-tree, compound indexes, partial indexes)\n4. **Row-Level Security (RLS) Tenant Isolation Policies**\n5. **Scaling Strategy (Partitioning, Read Replicas, Archival)**\n\nData Requirements:\n${primaryInput}`,
        perf_optimizer: `You are a Google Chrome Web Performance expert and Core Web Vitals specialist.\nAudit Focus: ${selectedOption}\n${
          secondaryInput ? `Tech Stack: ${secondaryInput}\n` : ""
        }\nDeliver an aggressive web performance optimization plan:\n1. **Core Web Vitals Diagnostic Table** (Metric | Target | Typical Bottleneck | Concrete Code Fix)\n2. **LCP Critical Path Optimization** (Image preloading, font-display, server SSR/SSG)\n3. **INP & Main Thread JavaScript Triage** (Code-splitting, Web Workers, debounce)\n4. **CLS Elimination (Aspect-ratio reserving, layout containment)**\n5. **Caching & CDN Edge Strategy**\n\nPerformance Problem:\n${primaryInput}`,
        smart_contract: `You are a senior smart contract security researcher and EVM protocol architect.\nType: ${selectedOption}\n${
          secondaryInput ? `Target Chain: ${secondaryInput}\n` : ""
        }\nDeliver production-grade Web3 smart contract code:\n1. **Complete Solidity Contract** (OpenZeppelin 5.0, Custom Errors, NatSpec documentation)\n2. **State Variables & Storage Layout Optimization**\n3. **Security Defenses** (ReentrancyGuard, Ownable2Step, Checks-Effects-Interactions)\n4. **Gas Optimization Commentary** (Calldata usage, custom errors vs require strings)\n5. **Automated Foundry / Hardhat Test Scenarios**\n\nContract Purpose:\n${primaryInput}`,
        cli_builder: `You are a developer tooling engineer building world-class CLI experiences.\nImplementation: ${selectedOption}\n${
          secondaryInput ? `Language / Libraries: ${secondaryInput}\n` : ""
        }\nDeliver a modern, beautiful terminal application:\n1. **CLI Command & Flag Hierarchy**\n2. **Complete Executable Source Code** (Argument parsing, interactive prompts, ANSI color palette)\n3. **Animated Terminal Progress & Spinner Logic**\n4. **Error Handling & UNIX Pipeline Piping Support**\n5. **Installation & Packaging Script (npm / brew / curl)**\n\nCLI Tool Requirements:\n${primaryInput}`,
        graphql_architect: `You are a principal API architect specializing in GraphQL and distributed federated schemas.\nDeliverable: ${selectedOption}\n${
          secondaryInput ? `Batching Requirements: ${secondaryInput}\n` : ""
        }\nDeliver production-grade GraphQL architecture:\n1. **Schema Definition Language (SDL)** (Queries, Mutations, Subscriptions, Input Types)\n2. **TypeScript Resolver Implementation**\n3. **DataLoader Batching Pattern (Eliminating N+1 queries)**\n4. **Pagination Strategy (Relay Cursor-based Connection)**\n5. **Schema Governance & Security Directives**\n\nDomain Entities:\n${primaryInput}`,
        webrtc_live: `You are a real-time systems engineer specializing in WebRTC, RTP audio/video, and low-latency networking.\nArchitecture: ${selectedOption}\n${
          secondaryInput ? `Signaling Protocol: ${secondaryInput}\n` : ""
        }\nDeliver a complete WebRTC architecture implementation:\n1. **Signaling Flow State Machine** (Offer, Answer, ICE candidate exchange)\n2. **Client-Side RTCPeerConnection Implementation Code**\n3. **DataChannel Messaging Architecture** (Binary / Text serialization)\n4. **STUN/TURN Server Configuration & NAT Traversal Strategy**\n5. **Adaptive Bitrate & Network Degradation Fallback**\n\nStreaming Requirements:\n${primaryInput}`,
        git_troubleshooter: `You are a Git internals wizard and DevOps firefighter.\nRecovery: ${selectedOption}\n${
          secondaryInput ? `Git Context: ${secondaryInput}\n` : ""
        }\nDeliver emergency Git recovery instructions:\n1. **Emergency Safety First: Backup Current State (.git/refs snapshot)**\n2. **The Exact Command Sequence to Fix the Problem**\n3. **What Happened Under the Hood (Object Graph Explanation)**\n4. **Reflog Time-Travel Restoration Recipe**\n5. **Preventive Git Configuration to Never Get Stuck Again**\n\nGit Dilemma / Error:\n${primaryInput}`,
        api_payload_generator: `You are a QA automation architect and software fuzzing specialist.\nSuite: ${selectedOption}\n${
          secondaryInput ? `Scenarios: ${secondaryInput}\n` : ""
        }\nDeliver a comprehensive test payload factory:\n1. **10 Extreme Edge-Case JSON Payloads** (Unicode emojis, null bytes, leap years, overflow, SQLi strings)\n2. **Realistic 15-Record Mock Dataset Array**\n3. **Type-Safe Schema Validation Code (Zod / TypeScript)**\n4. **Fuzzing Boundary Assertions Checklist**\n5. **Sample Unit Test Execution Code**\n\nSchema / Data Model:\n${primaryInput}`,
        game_designer: `You are a veteran game director and systems designer.\nDocument: ${selectedOption}\n${
          secondaryInput ? `Platform / Session: ${secondaryInput}\n` : ""
        }\nDeliver a Game Design Document (GDD) specification:\n1. **Core Gameplay Loop Diagram & Mechanics Breakdown**\n2. **Player Agency, Friction & Reward Dynamics**\n3. **Progression System & Skill Tree Table**\n4. **Level / Encounter Design Archetype**\n5. **Retention, Juice & Polish Directives**\n\nGame Hook:\n${primaryInput}`,
        socratic_dating: `You are a charismatic conversational strategist and modern dating consultant.\nDeliverable: ${selectedOption}\n${
          secondaryInput ? `Apps / Prompts: ${secondaryInput}\n` : ""
        }\nDeliver an authentic, irresistible dating profile package:\n1. **3 High-Signal Dating Profile Prompts (Rewritten with wit & intrigue)**\n2. **Bio & Vibe Makeover (Zero travel cliches, high personality)**\n3. **5 Conversation Openers Based on Their Profile Hooks**\n4. **Flirtatious Banter & Storytelling Framework**\n5. **The Low-Pressure First Date Itinerary**\n\nDating Profile Context:\n${primaryInput}`,
        personal_manifesto: `You are an existential philosopher and high-performance life architect.\nManifesto Form: ${selectedOption}\n${
          secondaryInput ? `Traps to Ban: ${secondaryInput}\n` : ""
        }\nDeliver a powerful personal life manifesto:\n1. **The 10 Personal Commandments (Non-negotiables)**\n2. **Core Value Hierarchy & Operational Definitions**\n3. **The Quarterly Decision Filter (When to say YES vs NO)**\n4. **Personal Anti-Goals (What you will NEVER sacrifice)**\n5. **The Annual Life Audit Scorecard**\n\nPersonal Values & Vision:\n${primaryInput}`,
        budget_cashflow: `You are a certified financial planner and FIRE (Financial Independence, Retire Early) architect.\nBlueprint: ${selectedOption}\n${
          secondaryInput ? `Timeline / Goals: ${secondaryInput}\n` : ""
        }\nDeliver an intelligent financial blueprint:\n1. **Zero-Based Monthly Cash Flow Allocation Table**\n2. **Debt Optimization (Avalanche vs Snowball Comparison)**\n3. **FIRE Number, Safe Withdrawal Rate & Timeline Projection**\n4. **Automated Savings & Investment Waterfall**\n5. **Emergency Resilience & Sinking Funds Setup**\n\nFinancial Profile:\n${primaryInput}`,
        fitness_hypertrophy: `You are an exercise physiologist and evidence-based strength coach.\nProgram: ${selectedOption}\n${
          secondaryInput ? `Injuries / Equipment: ${secondaryInput}\n` : ""
        }\nDeliver a science-based training program:\n1. **Weekly Split Schedule & Muscle Group Volume Targets**\n2. **Day-by-Day Exercise Table** (Exercise | Target Sets x Reps | RPE Target | Rest Period | Tempo)\n3. **Progressive Overload Algorithm (Double Progression Method)**\n4. **Deload Protocol & Injury Prevention**\n5. **Post-Workout Nutrition & Sleep Recovery Metrics**\n\nFitness Goals:\n${primaryInput}`,
        book_club_guide: `You are a literary scholar and book club discussion leader.\nMaterials: ${selectedOption}\n${
          secondaryInput ? `Themes / Group Profile: ${secondaryInput}\n` : ""
        }\nDeliver an enriching literary companion guide:\n1. **Book Overview, Historical Context & Author's Milieu**\n2. **10 Deep, Thought-Provoking Discussion Prompts** (Thematic, moral, and psychological)\n3. **Character Psychology & Symbolism Matrix**\n4. **Pivotal Passage Analysis with Excerpts**\n5. **Companion Readings, Poetry & Film Pairings**\n\nBook Title & Author:\n${primaryInput}`,
        interior_spatial: `You are an interior architect and spatial designer.\nBlueprint: ${selectedOption}\n${
          secondaryInput ? `Budget / Furniture: ${secondaryInput}\n` : ""
        }\nDeliver a complete interior design concept:\n1. **Spatial Zoning & Ergonomic Floorplan Layout**\n2. **The 60-30-10 Color & Material Palette** (Dominant, Secondary, Accent)\n3. **Lighting Architecture (Ambient, Task, Accent Kelvin & Lumens)**\n4. **Furniture & Fixtures Curation Checklist**\n5. **Acoustic & Tactile Styling Accents**\n\nRoom & Aesthetic Vision:\n${primaryInput}`,
        gift_concierge: `You are a luxury gift concierge and creative anthropologist.\nGift Style: ${selectedOption}\n${
          secondaryInput ? `Budget / Occasion: ${secondaryInput}\n` : ""
        }\nDeliver unforgettable, deeply meaningful gift recommendations:\n1. **5 Uncommon Tangible Artifacts (With the story of why it fits them)**\n2. **2 Experiential & Memory-Making Gift Ideas**\n3. **Personalized Custom Commission Concept**\n4. **The Packaging & Unboxing Ritual Idea**\n5. **Handwritten Gift Card Message Copy**\n\nRecipient Profile:\n${primaryInput}`,
        crisis_prep: `You are an emergency management director and wilderness survival expert.\nScope: ${selectedOption}\n${
          secondaryInput ? `Household / Risks: ${secondaryInput}\n` : ""
        }\nDeliver a realistic, practical emergency preparedness plan:\n1. **Immediate 72-Hour Evacuation & Bug-Out Bag Checklist**\n2. **14-Day Grid-Down Stay-at-Home Resilience Inventory** (Water, Calories, Power, Heat)\n3. **Family Emergency Communications Protocol (When cell towers drop)**\n4. **Trauma First-Aid & Essential Medication Staging**\n5. **Important Documents & Evacuation Route Mapping**\n\nHousehold & Regional Hazards:\n${primaryInput}`,
        eulogy_tribute: `You are a master speechwriter and storyteller celebrating life and legacy.\nTribute Tone: ${selectedOption}\n${
          secondaryInput ? `Key Memories: ${secondaryInput}\n` : ""
        }\nDeliver a deeply moving, unforgettable eulogy speech:\n1. **The Opening Moment of Connection (A vivid sensory snapshot)**\n2. **The Quirks, Humor & Unique Humanity of the Person**\n3. **The Core Story (A pivotal moment that revealed their soul)**\n4. **The Wisdom & Enduring Lessons Passed to Us**\n5. **The Final Farewell & Blessing**\n\nThe Person Being Honored:\n${primaryInput}`,
        lesson_plan: `You are an expert curriculum designer, pedagogical coach, and master teacher.\nFramework: ${selectedOption}\n${
          secondaryInput ? `Duration / Standards / Class Context: ${secondaryInput}\n` : ""
        }\nDeliver a comprehensive, battle-tested lesson plan:\n1. **Lesson Overview, Standards Alignment & Observable Learning Objectives (SWBAT)**\n2. **Materials, Tech Setup & Anticipatory Set (The 5-Min Hook)**\n3. **Step-by-Step Instructional Sequence Table** (Phase | Duration | Teacher Direct Instruction | Student Active Tasks | Checks for Understanding)\n4. **Differentiation Strategies** (Support for striving learners + extension for advanced students)\n5. **Formative Exit Ticket Assessment & Homework Extension**\n\nLesson Subject & Topic:\n${primaryInput}`,
        rubric_builder: `You are an assessment specialist and instructional designer.\nRubric Format: ${selectedOption}\n${
          secondaryInput ? `Evaluation Criteria & Weights: ${secondaryInput}\n` : ""
        }\nDeliver an objective, transparent, student-friendly grading rubric:\n1. **Assessment Purpose & Core Competencies**\n2. **Multi-Tier Standards Rubric Table** (Criteria | Advanced/Exemplary [4] | Proficient/Target [3] | Developing/Approaching [2] | Beginning/Struggling [1]) with unambiguous, observable behavioral criteria\n3. **Common Student Pitfalls & Self-Check Pre-Submission Checklist**\n4. **Scoring Calculator & Grade Weight Conversion Guide**\n5. **Constructive Feedback Sentence Starters for Graders**\n\nAssignment Details:\n${primaryInput}`,
        iep_accommodations: `You are a licensed Special Education specialist and school psychologist.\nAccommodation Focus: ${selectedOption}\n${
          secondaryInput ? `Strengths & Triggers: ${secondaryInput}\n` : ""
        }\nDeliver a practical, legally sound educational accommodation plan:\n1. **Student Cognitive Profile & Learning Strengths Analysis**\n2. **Classroom Accommodations Matrix Table** (Domain | Observable Challenge | Classroom Modification | Assistive Tool/Strategy)\n3. **Assessment & Testing Accommodations** (Time modifications, setting, formatting)\n4. **Sensory & Executive Function Scaffolds** (Checklists, visual schedules, movement breaks)\n5. **Positive Behavior & Self-Advocacy Talk-Tracks for the Student**\n\nStudent Profile & Needs:\n${primaryInput}`,
        substitute_plan: `You are a veteran educator preparing emergency substitute teacher materials.\nPack Type: ${selectedOption}\n${
          secondaryInput ? `Helpers / Medical / Room Layout: ${secondaryInput}\n` : ""
        }\nDeliver a foolproof, turn-key substitute lesson and management pack:\n1. **Emergency Day-at-a-Glance Timetable** (Block times, transitions, recess/lunch duty)\n2. **Low-Prep Core Academic Activities** with crystal-clear student instructions and answer keys\n3. **Emergency Classroom Management Protocols** (Hall passes, quiet signals, rewards, trusted student helpers)\n4. **Early Finisher Sponge Activities & Indoor Recess Backup**\n5. **Substitute Teacher End-of-Day Feedback Report Card Template**\n\nClass & Unit Context:\n${primaryInput}`,
        class_behavior: `You are a restorative justice coordinator and PBIS (Positive Behavioral Interventions and Supports) coach.\nIntervention: ${selectedOption}\n${
          secondaryInput ? `Grade Level & Disciplinary Norms: ${secondaryInput}\n` : ""
        }\nDeliver a high-impact classroom culture and behavior toolkit:\n1. **Behavior Root Cause Analysis** (Seeking attention, avoiding failure, sensory overload)\n2. **Restorative Reflection / Self-Regulation Worksheet** for students to complete calmly\n3. **Teacher De-escalation & Redirection Script** (What to say, non-verbal cues, avoiding power struggles)\n4. **PBIS Positive Token / Class Economy Incentive Structure**\n5. **Collaborative Parent Check-In Message** (Honest, respectful, solution-oriented)\n\nBehavior Situation:\n${primaryInput}`,
        essay_thesis: `You are an elite academic writing coach and composition professor.\nStructure: ${selectedOption}\n${
          secondaryInput ? `Stance & Word Target: ${secondaryInput}\n` : ""
        }\nDeliver an airtight essay architecture and thesis roadmap:\n1. **The Formulaic & Sophisticated Thesis Statement** (Counter-argument + Stance + 3 Supporting Pillars)\n2. **Paragraph-by-Paragraph Outline Table** (Paragraph # | Focus | Claim/Topic Sentence | Textual Evidence Slot | Analysis & Bridge)\n3. **Anticipated Counter-Arguments & Rebuttal Strategy**\n4. **High-Impact Opening Hook & Resonant Concluding Insight**\n5. **Academic Transition Words & Syntactic Variety Guide**\n\nEssay Prompt & Topic:\n${primaryInput}`,
        study_flashcards: `You are a cognitive science specialist in spaced repetition and active recall testing.\nDeck Format: ${selectedOption}\n${
          secondaryInput ? `Card Count / Exam Focus: ${secondaryInput}\n` : ""
        }\nDeliver a high-yield study flashcard deck optimized for Anki/Quizlet:\n1. **Study Strategy & Memory Palace Tip for This Subject**\n2. **Spaced Repetition Flashcard Table** (Card # | Front (Stimulus/Question) | Back (Answer & Why) | Mnemonic Hook / Memory Trick)\n3. **High-Yield "Trap" Cards** (Common misconceptions, tricky lookalikes, examiner favorites)\n4. **Concept Summary Cheat Sheet**\n5. **Recommended Spaced Repetition Review Cadence** (Day 1, 3, 7, 21)\n\nSubject / Lecture Notes:\n${primaryInput}`,
        college_essay: `You are an elite Ivy League and selective college admissions essay coach.\nStage: ${selectedOption}\n${
          secondaryInput ? `Desired Character Traits / Target Schools: ${secondaryInput}\n` : ""
        }\nDeliver a transformative college admissions personal statement analysis:\n1. **The "Show, Don't Tell" Cinematic Opening Hook** (Sensory anchor, immediate intrigue)\n2. **Narrative Arc & Vulnerability Spine** (Status quo → Inciting tension → Failure/Struggle → Epiphany → Growth)\n3. **The "So What?" Intellectual Vitality Test** (Why this reveals who you will be in college)\n4. **Line-by-Line Polish & Cliché Eradication** (Phrases to delete vs fresh alternatives)\n5. **Memorable Concluding Image That Connects Back to the Opening**\n\nStudent Story & Prompt:\n${primaryInput}`,
        science_fair: `You are a STEM research scientist, science fair judge, and mentor.\nDeliverable: ${selectedOption}\n${
          secondaryInput ? `Grade / Budget / Timeline: ${secondaryInput}\n` : ""
        }\nDeliver a winning, scientifically rigorous science fair plan:\n1. **Hypothesis Formulation** (Formal "If... then... because..." testable statement)\n2. **Variables Specification Table** (Independent Variable | Dependent Variable | Controlled Variables [Constant 1-5])\n3. **Materials, Apparatus & Safety Protocol**\n4. **Step-by-Step Experimental Procedure** (Replicable, with multiple trials and measurement tools)\n5. **Data Collection Table Template & Tri-Fold Display Board Layout** (Title, Abstract, Graphs, Conclusions)\n\nScientific Query / Problem:\n${primaryInput}`,
        lab_report: `You are a university STEM laboratory instructor and scientific writer.\nFormat: ${selectedOption}\n${
          secondaryInput ? `Formulas / Errors / Anomalies: ${secondaryInput}\n` : ""
        }\nDeliver a rigorous, publication-grade scientific laboratory report:\n1. **Title, Formal Abstract & Theoretical Background**\n2. **Hypothesis, Apparatus & Detailed Experimental Procedure**\n3. **Raw Data & Processed Data Presentation Table** (With units, uncertainties, and calculated sample equations)\n4. **Error Analysis & Uncertainty Propagation** (Systematic vs Random errors, percent error calculation)\n5. **Discussion of Results, Scientific Significance & Validated Conclusion**\n\nLab Experiment & Data:\n${primaryInput}`,
        parent_conference: `You are a compassionate family education advocate and veteran school counselor.\nTool: ${selectedOption}\n${
          secondaryInput ? `Home Observations & Emotional State: ${secondaryInput}\n` : ""
        }\nDeliver an empowering parent-teacher conference preparation kit:\n1. **Meeting Mindset & Collaborative Framing** (Treating the teacher as a valued teammate)\n2. **10 High-Signal Questions to Ask the Teacher** (Academic progress, social dynamics, learning pace, executive function)\n3. **Word-for-Word Advocacy Script** (How to raise sensitive issues without sounding confrontational)\n4. **Shared Home-School Action Plan Table** (Goal | Teacher Action | Home Support | 4-Week Check-in Date)\n5. **Post-Conference Thank-You & Accountability Follow-Up Email Template**\n\nConference Context & Concerns:\n${primaryInput}`,
        report_card_explainer: `You are a veteran school counselor and child development specialist.\nMode: ${selectedOption}\n${
          secondaryInput ? `Child Age & Feelings: ${secondaryInput}\n` : ""
        }\nDeliver a compassionate, actionable report card translation and plan:\n1. **Teacher Comment Decoder Table** (Teacher's Written Phrase | What It Really Means | What You Can Do at Home)\n2. **Balanced Assessment** (Celebrating authentic strengths vs diagnosing growth areas)\n3. **Script for the Parent-Child Report Card Chat** (Warm, shame-free, encouraging growth mindset)\n4. **4-Week Weekly Study Routine & Executive Function Checklist**\n5. **Respectful Teacher Clarification Email Template** (Seeking guidance on specific skills)\n\nReport Card Comments & Grades:\n${primaryInput}`,
        bedtime_story: `You are a beloved children's book author and bedtime mindfulness storyteller.\nAtmosphere: ${selectedOption}\n${
          secondaryInput ? `Tone & Rhythm: ${secondaryInput}\n` : ""
        }\nDeliver a soothing, educational bedtime story designed to calm and inspire:\n1. **Cozy Story Title & Setting the Peaceful Scene**\n2. **The Narrative Journey** (Starring the child, weaving their favorite elements into a gentle, non-overstimulating adventure)\n3. **The Hidden Golden Lesson** (Gentle moral about patience, kindness, curiosity, or bravery without being preachy)\n4. **Mindful Wind-Down Breathing Coda** (A relaxing closing paragraph encouraging deep breaths, heavy eyelids, and restful sleep)\n5. **3 Soft Bedtime Conversation Whispers** (Questions for parent and child before lights out)\n\nChild's Details & Desired Moral:\n${primaryInput}`,
        homework_coach: `You are a master elementary and middle school math/literacy coach explaining modern teaching methods to parents.\nDeliverable: ${selectedOption}\n${
          secondaryInput ? `Where Child Gets Stuck: ${secondaryInput}\n` : ""
        }\nDeliver an illuminating parent homework guide that eliminates tears and frustration:\n1. **The "Why We Teach It This Way" Explanation** (How modern conceptual methods build deeper number sense or phonemic fluency)\n2. **Visual Step-by-Step Problem Walkthrough** (Comparing the modern method to the traditional parent algorithm side-by-side)\n3. **Parent Talk-Track (Socratic Guiding Questions)** (What to say instead of giving the answer, fostering self-correction)\n4. **Common Tangled Spots & Quick Fixes**\n5. **Fun 2-Minute Kitchen Counter Real-World Analogy**\n\nHomework Problem & Method:\n${primaryInput}`,
        college_funding: `You are a Certified Financial Planner (CFP) and college financial aid strategist.\nRoadmap: ${selectedOption}\n${
          secondaryInput ? `Income / Aid Concerns: ${secondaryInput}\n` : ""
        }\nDeliver an actionable, clear college savings and financial aid blueprint:\n1. **FAFSA & Student Aid Index (SAI) Demystifier** (How family income, parent assets, and student assets are calculated)\n2. **529 Plan & Savings Growth Projections Table** (Monthly contribution scenarios, tax-free growth, eligible expense rules)\n3. **Merit vs Need-Based Aid Strategy Matrix** (How to target schools where the student qualifies for institutional discounts)\n4. **The Net Price Calculator Audit Checklist**\n5. **Timeline of Action Items by Grade (Freshman, Sophomore, Junior, Senior year deadlines)**\n\nFamily & Student Profile:\n${primaryInput}`,
      };

      const response = await generateContentWithFallback({
        preferredModel: "gemini-4-hydrogen",
        contents: promptMap[toolId] || primaryInput,
        config: {
          systemInstruction:
            "You are ULTIMATE AI Power Suite. Produce structured, immediately usable, high-signal markdown with clean tables and zero filler.",
        },
      });
      outputMarkdown = (response.text || "").trim();
    }

    const id = newId("suite");
    const ts = nowIso();
    const inputs = { primaryInput: primaryInput.slice(0, 2000), secondaryInput: secondaryInput.slice(0, 1000), option: selectedOption };

    db.prepare(
      `INSERT INTO power_suite_runs (id, user_id, tool_id, title, inputs_json, output_markdown, output_meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, userId, toolId, title, JSON.stringify(inputs), outputMarkdown, JSON.stringify(meta), ts);

    logUsage(userId, `suite_${toolId}`, "gemini", "gemini-4-hydrogen", 0, Math.ceil(outputMarkdown.length / 4), Date.now() - startedAt, "ok");

    return res.status(201).json({
      run: {
        id,
        tool_id: toolId,
        title,
        inputs,
        output_markdown: outputMarkdown,
        meta,
        created_at: ts,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: formatGeminiError(err) });
  }
});
