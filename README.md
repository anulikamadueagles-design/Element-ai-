# ULTIMATE AI — Unified Intelligence Platform

ULTIMATE AI is a full-stack, multi-model AI workspace built with React, TypeScript, Tailwind CSS, Express, WebSockets, SQLite (`node:sqlite`), and the `@google/genai` SDK alongside modular adapters for xAI Grok, Groq, OpenRouter (`:free`), Cerebras, Hugging Face Inference, GitHub Models, Mistral, OpenAI, Anthropic Claude, DeepSeek, and Together AI.

## Architecture Overview

- **Frontend (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 (dark & light themes) with KaTeX math rendering, `highlight.js` syntax highlighting, Web Audio API PCM streaming for real-time voice, and modular workspaces.
- **Backend (`server.ts`, `server/`)**: Express REST + SSE streaming server with WebSocket bridge (`/ws/live`), `scrypt` password hashing, `Bearer` + `HttpOnly; Secure; SameSite=None; Partitioned` cookie authentication, CSRF validation, rate limiting, and backend-enforced RBAC.
- **Database (`server/db.ts`)**: Persistent SQLite database (`data/ultimate_ai.db`) storing users, sessions, projects, conversations, messages, vector-indexed RAG memories, uploaded file metadata, agent definitions/runs, media jobs, research reports, productivity items, education items, social drafts, usage logs, audit logs, and billing records.

## Implemented Capabilities

1. **Multi-Model Intelligence Engine**: Auto-router + manual selection across Google Gemini (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-argon`) and external adapters (OpenAI, Anthropic, Groq, DeepSeek, Mistral, Together, OpenRouter), plus side-by-side model comparison.
2. **Conversational AI Engine**: SSE streaming, Stop & Continue, Edit & Resend, Regenerate, Markdown/GFM tables, LaTeX math, syntax-highlighted code with download, Pin/Archive/Search, Share links with expiration, Export (Markdown/JSON), Tone & Length controls, and Temporary Chats.
3. **Private Account Memory & RAG**: User-controlled consent toggles, semantic vector search (`gemini-embedding-2`), add/edit/delete/clear, and strict per-user isolation.
4. **Web Search & Deep Research**: Quick Search (`googleSearch` + `urlContext`) and multi-stage Deep Research (Plan -> Subtopic Searches -> Verified Synthesis) with real grounded citations.
5. **Visual & Video Studios**: Image generation/editing (`gemini-3.1-flash-lite-image`, `gemini-nano-banana-2.1`), multi-image OCR/analysis, video generation (`gemini-omni-1.2-flash`), storyboarding, video analysis/subtitles, and Lyria music generation.
6. **Real-Time Voice & Speech**: Bidirectional WebSocket voice assistant (`gemini-3.8-live`), real-time speech translation (`gemini-3.5-live-translate-preview`), live transcription (`gemini-3.5-transcribe-live`), audio transcription (`gemini-3.5-transcribe`), and TTS (`gemini-3.8-flash-lite-tts`).
7. **Document, Code, Data, Writing, Education, Social & Productivity Studios**: Secure file uploads (PDF, DOCX, XLSX, CSV, JSON, code, media), isolated Node VM JavaScript sandbox + HTML preview, statistical spreadsheet diagnostics + charts, 15 built-in AI agents + custom agent builder with human-in-the-loop approval gates, student/teacher workspaces, multilingual translation (including Nigerian languages), billing, and admin console.

## Credentials & Environment Setup

Copy `.env.example` or configure secrets in **Settings > Secrets**:

- **Works immediately with `GEMINI_API_KEY` (Free Tier compatible)**:
  - Chat (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`), Web Search Grounding, Deep Research pipeline, Document/Image/Video Analysis, Voice Live & TTS/STT, Embeddings, Coding IDE, Data Lab, Writing, Education, Productivity, Translation, Agents.
- **Requires a Paid `GEMINI_API_KEY` (Billing enabled in AI Studio Secrets)**:
  - `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-argon`, `gemini-3.1-flash-lite-image`, `gemini-nano-banana-2.1`, `gemini-omni-1.2-flash`, `lyria-3-clip-preview`.
- **Optional Free-Tier & External Provider Keys (add in Settings > Secrets)**:
  - `XAI_API_KEY` (xAI Grok — Grok 3 Mini, Grok 3, Grok 2 Vision), `GROQ_API_KEY` (Groq Free Tier), `OPENROUTER_API_KEY` (OpenRouter `:free` models), `CEREBRAS_API_KEY` (Cerebras Free Tier), `HUGGINGFACE_API_KEY` (Hugging Face Inference Free Tier), `GITHUB_TOKEN` (GitHub Models Free Tier), `MISTRAL_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `TOGETHER_API_KEY`.
- **Optional Payment Gateways**:
  - `STRIPE_SECRET_KEY`, `PAYSTACK_SECRET_KEY`.

## Running & Testing

```bash
npm install
npm run dev       # Starts Express + Vite on port 3000
npm run lint      # TypeScript type-check
npm run build     # Production Vite bundle
node --test tests/api.test.ts   # Run automated backend & security tests
```

## Security Practices

- All AI provider keys remain strictly on the server (`process.env`).
- Passwords hashed via `crypto.scryptSync` with 16-byte random salts.
- File paths confined via `path.resolve` + trailing `path.sep` checks; outbound URLs checked against SSRF loopback/private IP ranges.
- Administrator endpoints verify `role === 'admin'` on the backend (`requireAdmin` middleware).
