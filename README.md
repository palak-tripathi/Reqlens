# ReqLens — Verified Requirements & Traceability Workspace

ReqLens is a standalone, full-stack SaaS requirements engineering platform that turns stakeholder meeting transcripts and audio recordings into structured, line-traceable specifications—extracting **Functional**, **Non-Functional**, and **Compliance** requirements, flagging **Contradictions & Conflicts**, surfacing **Requirement Gaps**, and generating **User Stories**, **Open Questions**, and **Stakeholder** profiles anchored to exact transcript lines (`L1`, `L2`, …) with `.docx`, `.json`, and signed webhook delivery.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Motion (`motion/react`), Lucide Icons |
| **Backend API** | Node.js (`v22+`), Express 4, Zod validation, `tsx` runtime, `docx` specification builder |
| **Database & ORM** | PostgreSQL (`pg`), Drizzle ORM (`drizzle-orm` + `drizzle-kit`) |
| **AI Engine** | Server-side `@google/genai` SDK (`gemini-4-hydrogen` primary + fast fallback, `gemini-3.5-transcribe` audio) |
| **Auth & Security** | HttpOnly session cookies, `scrypt` password hashing, HMAC-SHA256 tokens, `rql_live_` API keys, optional Firebase Google Sign-In |
| **Testing** | Node native test runner (`node:test` + `tsx --test`) with in-memory Drizzle adapter |

---

## Key Capabilities

- **3-Stage SaaS Entry Flow**:
  1. **Animated Splash Intro (`SplashScreen`)**: Clean, glow-free architectural logo intro (`ReqLensLogo`) on an obsidian `#121018` stage with smooth progress animation and automatic transition into the app.
  2. **Authentication Gate (`AuthScreen`)**: Strong-password Email/Password sign-in & sign-up, password reset flow, an easily editable/removable `DEMO_USER` test block (`shared/demoUser.ts`), session persistence, and optional Google Sign-In via Firebase.
  3. **Authenticated Workspace (`WorkspaceShell`)**: Collapsible glass/clay sidebar with soft lavender/violet active state, theme toggle (Dark Obsidian / Light Paper), Dashboard overview, Project directory, Transcript/Audio upload, Live extraction pipeline, Split-pane Review Workspace, Activity feed, Settings & Profile, and Support.
- **Contradiction & Gap Intelligence**:
  - Cross-transcript conflict detection (`CONF-01`, etc.) capturing conflicting stakeholder statements with dual-line citations and clarification prompts.
  - Clear separation between missing details (`missing_info`) and inferred engineering suggestions (`inferred_suggestion`).
- **Source-Line Traceability & Human Review**:
  - Every artifact is verified against transcript bounds `L1..LN`; ungrounded entries are flagged `unverified`.
  - Split-pane review supports click-to-highlight source lines, **Approve**, **Reject**, **Inline Edit**, and **Reopen** (`pending`).
- **On-Demand Audio Transcription**:
  - Microphone permissions are requested strictly when the user starts recording inside **New Transcript** (never on initial page load).
- **Subtle GPU Cursor (`CursorEffect`)**:
  - Lightweight `translate3d` cursor follower disabled automatically on touch screens and when `prefers-reduced-motion` is enabled.

---

## Complete Project Structure

```text
├── server/                           # Clean, layered Express backend
│   ├── config.ts                     # Validated environment & rate-limit config
│   ├── middleware/
│   │   ├── auth.ts                   # Auth resolution (API Key, Bearer JWT, HttpOnly cookie + CSRF)
│   │   ├── errorHandler.ts           # Typed AppErrors + Zod/PG constraint error mapping
│   │   └── rateLimit.ts              # Trust-proxy IP / user rate limiter with bucket pruning
│   ├── repositories/                 # Parameterized Drizzle queries scoped strictly by userId
│   │   ├── apiKeyRepository.ts
│   │   ├── dashboardRepository.ts
│   │   ├── itemRepository.ts
│   │   ├── projectRepository.ts
│   │   ├── transcriptRepository.ts
│   │   ├── userRepository.ts
│   │   └── webhookRepository.ts
│   ├── routes/                       # Modular Express routers mounted under /api/*
│   │   ├── agentRoutes.ts            # Authenticated Ask AI Agent endpoint (/api/agent/ask)
│   │   ├── apiKeyRoutes.ts           # Personal rql_live_ REST API key CRUD
│   │   ├── authRoutes.ts             # Signup, login, logout, profile, password reset, Google session
│   │   ├── dashboardRoutes.ts        # Workspace KPIs & activity feed
│   │   ├── healthRoutes.ts           # Non-sensitive liveness check
│   │   ├── itemRoutes.ts             # Extracted item edit / approve / reject
│   │   ├── projectRoutes.ts          # Project CRUD & transcript listing
│   │   ├── publicRoutes.ts           # Rate-limited public sandbox preview
│   │   ├── transcriptRoutes.ts       # Audio transcribe, extract, DOCX/JSON export, executive brief
│   │   └── webhookRoutes.ts          # HTTPS webhook CRUD & HMAC-SHA256 dispatch
│   ├── schemas/
│   │   └── apiSchemas.ts             # Strict Zod schemas with control-char stripping
│   ├── services/
│   │   ├── agentGroundingService.ts  # Quote-level L-line proof checker & safe Mermaid builder
│   │   ├── exportService.ts          # Word (.docx) specification generator
│   │   ├── extractionService.ts      # Grounding verification, compliance auto-tagging & locks
│   │   ├── itemService.ts            # Transactional item update validation
│   │   └── llmService.ts             # Singleton Gemini client, timeouts, fallback & test seams
│   └── utils/
│       ├── security.ts               # scrypt hashing, timingSafeEqual, HS256 JWT, filename sanitizers
│       ├── textProcessing.ts         # Line normalization, L1..LN formatting, bounds checks
│       └── webhookSecurity.ts        # AES-256-GCM secret encryption & DNS-checked SSRF blocker
├── src/                              # React 19 + TypeScript + Tailwind v4 frontend
│   ├── components/
│   │   ├── AgentChartView.tsx        # Interactive SVG breakdown chart & PNG/SVG exporter
│   │   ├── AgentMarkdownRenderer.tsx # Pure-React Markdown table, code & L-line renderer
│   │   ├── AgentMindmapView.tsx      # Interactive SVG mindmap, PNG & Mermaid exporter
│   │   ├── AgentVisualImageView.tsx  # Free-tier 800x480 studio vector image/PNG generator
│   │   ├── AskAgentModal.tsx         # Two-pane trained AI Agent workspace (PDF, Voice, Chats, KB)
│   │   ├── AuthScreen.tsx            # Login, Signup, Forgot/Reset password, Google Sign-In
│   │   ├── CursorEffect.tsx          # Desktop-only GPU translate3d cursor follower
│   │   ├── ExportModal.tsx           # .docx / .json download & webhook dispatch dialog
│   │   ├── MainDashboard.tsx         # Workspace KPI cards & recent projects/activity
│   │   ├── NewTranscriptScreen.tsx   # Paste text, .txt dropzone, on-demand mic/audio transcribe
│   │   ├── ProcessingScreen.tsx      # Extraction status & retry view
│   │   ├── ProjectWorkspace.tsx      # Project transcript history & quick actions
│   │   ├── ProjectsDashboard.tsx     # Debounced searchable & sortable project directory
│   │   ├── ReqLensLogo.tsx           # Custom geometric aperture + node SVG logo
│   │   ├── ReviewWorkspace.tsx       # Split-pane transcript & extracted artifacts reviewer
│   │   ├── SecondaryViews.tsx        # Activity feed, Settings & Profile, Support
│   │   ├── SplashScreen.tsx          # Clean auto-transition intro screen (~1.1s)
│   │   └── WorkspaceShell.tsx        # Collapsible sidebar, global search, theme switcher
├── shared/
│   └── demoUser.ts                   # Editable/removable test login block (Test User)
│   ├── context/
│   │   ├── AuthContext.tsx           # Session hydration, lazy Firebase Auth, auth actions
│   │   └── ThemeContext.tsx          # Dark Obsidian / Light Paper theme state
│   ├── db/
│   │   ├── drizzle.config.ts         # Drizzle Kit PostgreSQL configuration
│   │   ├── index.ts                  # pg.Pool singleton + test seam
│   │   └── schema.ts                 # PostgreSQL tables & Drizzle relations
│   ├── hooks/
│   │   ├── useDebounce.ts
│   │   ├── useMountedRef.ts
│   │   └── useSpeechVoice.ts         # Browser Web Speech STT/TTS hook with graceful fallback
│   ├── lib/
│   │   ├── apiClient.ts              # Typed fetch client with CSRF header & in-memory cache
│   │   ├── firebase-admin.ts         # Server-side Firebase ID token verifier + test seam
│   │   └── firebase.ts               # Lazy client-side Firebase loader
│   ├── services/
│   │   └── agentStorage.ts           # IndexedDB persistence for chats, PDFs/summaries & KB
│   ├── styles/
│   │   └── theme.css                 # Obsidian/plum tokens, glass/clay/neu surfaces
│   ├── types/
│   │   └── reqlens.ts                # Shared frontend/API domain interfaces
│   ├── utils/
│   │   ├── offlineFallback.ts        # Optional demo fallback when backend is unavailable
│   │   ├── pdfParser.ts              # Client-side pdfjs-dist L-line extractor & brief exporter
│   │   ├── sanitize.ts               # Display sanitization & URL helpers
│   │   └── transcript.ts             # Transcript parsing & formatting helpers
│   ├── App.tsx                       # Code-split 3-stage state machine & idle prefetch
│   └── main.tsx                      # React root mount
├── tests/
│   ├── inMemoryDrizzle.ts            # Lightweight SQL query simulator for fast tests
│   └── reqlens.test.ts               # 26 automated end-to-end API & security tests
├── server.ts                         # Unified Express + Vite dev/production entrypoint
├── package.json                      # Scripts & dependencies
├── .env.example                      # Safe template environment file
└── vite.config.ts                    # Chunk-split Vite 8 build configuration
```

---

## Local Setup in VS Code

### 1. Prerequisites

- **Node.js**: `v22.12.0` or newer
- **npm**: `v10+`
- **PostgreSQL**: Local PostgreSQL 15+ (or Cloud SQL / Neon / Supabase Postgres)
- **Gemini API Key**: Server-side `GEMINI_API_KEY` for `@google/genai` extraction & transcription

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Update `.env` with your local credentials:

```env
GEMINI_API_KEY="your_gemini_api_key_here"
GEMINI_MODEL="gemini-4-hydrogen"
GEMINI_TRANSCRIBE_MODEL="gemini-3.5-transcribe"

APP_URL="http://localhost:3000"
ALLOWED_ORIGINS="http://localhost:3000,http://127.0.0.1:3000"
AUTH_SECRET="replace_with_at_least_32_random_characters_in_production"

SQL_HOST="127.0.0.1"
SQL_DB_NAME="reqlens"
SQL_USER="postgres"
SQL_PASSWORD="your_postgres_password"
SQL_ADMIN_USER="postgres"
SQL_ADMIN_PASSWORD="your_postgres_password"
```

Optional client-side variables:
- `VITE_API_BASE_URL="/api"` (uses same-origin Express API on `http://localhost:3000`)
- `VITE_OFFLINE_DEMO="false"` (set `"true"` only for static frontend previews without Postgres)
- `VITE_FIREBASE_*` & `FIREBASE_PROJECT_ID` (optional; only needed if enabling Google Sign-In)

> **Security Note**: `.gitignore` ignores `.env` and `.env*` while keeping `.env.example` tracked. Never commit real credentials.

### 4. Push Database Schema & Start Development Server

```bash
npm run db:push
npm run dev
```

Open **`http://localhost:3000`** in your browser.

### 5. Type-Check, Test, and Production Build

```bash
npm run lint     # TypeScript type-check (tsc --noEmit)
npm test         # Automated test suite (27 tests covering auth, extraction, agent grounding, visuals, security)
npm run build    # Build production frontend bundle into dist/
npm start        # Run production Express server on port 3000
```

---

## Pushing to GitHub

From the project root in VS Code's terminal:

```bash
git init
git add .
git status   # Confirm .env is NOT listed before committing
git commit -m "chore: standalone ReqLens SaaS release"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Security Architecture

- **Server-Side Secret Isolation**: `GEMINI_API_KEY`, PostgreSQL credentials, and `AUTH_SECRET` remain strictly on the backend (`server/config.ts`).
- **Authentication & CSRF Protection**: Sessions support signed `HttpOnly` cookies (with `SameSite` + strict `Origin`/`Host`/`X-Requested-With` verification on state-changing requests), Bearer JWTs, and personal `rql_live_` REST API keys stored only as SHA-256 hashes. Passwords use random 16-byte salted `scrypt` with timing-safe comparison.
- **Strict CORS & Headers**: Credentialed CORS allows only configured origins (`APP_URL`, `ALLOWED_ORIGINS`, localhost, or strict same-host `.run.app` origins); `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-DNS-Prefetch-Control: off`, and restrictive `Permissions-Policy` are enforced.
- **User-Scoped Queries & Input Hygiene**: Every project, transcript, extracted item, API key, and webhook query filters by `userId = req.authUser.id`; Zod schemas strip control characters; webhooks require `https://`, encrypt secrets with AES-256-GCM, sign payloads with HMAC-SHA256, and resolve DNS to block loopback/private/metadata SSRF targets.
