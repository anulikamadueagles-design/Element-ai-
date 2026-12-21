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
  category: "Business" | "Career" | "Content" | "Technical" | "Research" | "Productivity";
  tagline: string;
  primaryLabel: string;
  primaryPlaceholder: string;
  secondaryLabel?: string;
  secondaryPlaceholder?: string;
  optionLabel?: string;
  options?: string[];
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
