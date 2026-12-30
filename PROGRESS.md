# InsightAI 2.0 Progress Log

## Checkpoint 2 — InsightAI 2.0 Enterprise Upgrade (2026-12-30)

Built directly on `feature/insightai-v2` after the verified authentication fix (`8c418e5`). Legacy v1 remains untouched on `legacy/insightai-v1` and tag `v1.0-stable` (`ddf25e4`).

### Implemented Features
- **Phase 2 — Hierarchical RBAC, Profile & Notifications:**
  - Extended `Account` with optional `email`, `avatarUrl`, `createdAt`, `lastLoginAt`, `preferences` (`backend/src/auth/accounts.ts`, `backend/src/auth/http.ts`).
  - Added Team Leader scoped routes (`backend/src/routes/teamRoutes.ts`): list own team, create/manage Workers **only** inside own team and own team's datasets, view team activity; strictly denies Admin/Team Leader creation, role changes, and cross-team access.
  - Added profile, password-change (invalidates active sessions via `credentialVersion`), team roster, cache clear, and notifications API (`backend/src/routes/profileRoutes.ts`, `backend/src/services/notifications/notificationService.ts`).
- **Phase 3 — Final Navigation, Profile Dropdown & Settings:**
  - Exact sidebar navigation (`frontend/src/components/Sidebar.tsx`): **Home**, **Ask Agent**, **Insight Hubs**, **Integrations**, expandable **More** (**Flows**, **Research**, **Schedules**), **AI Models**, **Administration** (Admin + Team Leader only), **Settings**.
  - Top-right notifications bell popover and profile avatar dropdown (`frontend/src/components/Header.tsx`).
  - Profile, Team & Security pages (`frontend/src/components/ProfileView.tsx`).
  - Settings page with Light/Dark/System theme, currency/locale/timezone, privacy/cache, Admin-only system settings, **About InsightAI** with interactive architecture diagram (`WorkspaceArchitecture`), and Help & Troubleshooting (`frontend/src/components/SettingsView.tsx`).
  - Role-aware Administration view (`frontend/src/components/AdminView.tsx`): full org panel for `ADMIN`, scoped team Worker panel for `TEAM_LEADER`.
- **Phase 4 — Insight Hubs Single MongoDB URI Discovery Tree:**
  - Added `discoverUriTree` (`backend/src/services/hubs/connections.ts`) and `POST /api/hubs/:id/mongo/discover` (`backend/src/routes/hubRoutes.ts`) accepting a single `mongodb://` or `mongodb+srv://` URI, preserving SSRF protection, TLS, endpoint allowlist, read-only enforcement, and AES-256-GCM encryption.
  - Upgraded Hub MongoDB UI (`frontend/src/components/InsightHubs.tsx`) with expandable folder-like database/collection tree and fallback database input when `listDatabases` is denied.
- **Phase 5 — Ask Agent Plus-Menu & Clean Hub Selection:**
  - Unified Ask Agent (`frontend/src/components/AskAgentView.tsx`) with a `+` menu beside the chat input offering: **Add photos** (honest local OCR text-extraction notice), **Add files** (CSV/XLSX/JSON/PDF/DOCX/TXT), and **Connect Hubs** (tick-mark selection panel with single/multi-select, Select all, Clear all).
  - Enforces the UI requirement: **no** individual selected Hub names, cards, or chips appear inside the chat input or conversation messages — only tick marks in the menu and a compact `"N Hubs selected"` counter.
  - Added Pin to Home, Save as Flow, Create Schedule, and Export Report actions on answers.
- **Phase 6 — Integrations & Local RAG:**
  - Existing OAuth 2.0 connectors (Gmail, Outlook, Google Drive, OneDrive, Google Calendar) and local feature-hashing vector RAG preserved. Live cloud sync remains gated on provider credentials.
- **Phase 7 — Reusable Insight Flows:**
  - Declarative JSON validated Flows (`backend/src/services/flows/flowEngine.ts`, `backend/src/routes/flowRoutes.ts`, `frontend/src/components/FlowsView.tsx`) with allowlisted operations, NL draft generator, dynamic parameters, step builder, edit/duplicate/delete/share, version history, execution history, and automatic report generation.
- **Phase 8 — Ask Schedule Agent & Persistent Scheduler:**
  - Durable MongoDB scheduler (`backend/src/services/scheduler/scheduler.ts`, `backend/src/routes/scheduleRoutes.ts`, `frontend/src/components/SchedulesView.tsx`) with NL parsing, editable Flow draft, test preview, explicit confirmation gate, timezone-aware relative periods (`today`, `yesterday`, `previous_week`, `previous_month`, `current_month`, `last_30_days`, `custom`), job locking, idempotency, bounded retries, missed-run recovery policy, pause/resume/Run Now, owner permission revalidation on every execution, notifications, and offline host notice. Daemon starts automatically in `backend/src/server.ts`.
- **Phase 9 — Personalized Home Dashboard & Reports:**
  - Reports & pinned widgets API (`backend/src/services/reports/reportService.ts`, `backend/src/routes/reportRoutes.ts`) with Markdown, CSV, and JSON downloads.
  - Personalized Home dashboard (`frontend/src/components/HomeView.tsx`) showing real authorized KPIs/pinned charts (zero hardcoded sales numbers), Hubs, recent & scheduled reports (open/download/delete), recent conversations, upcoming schedules, saved Flows, notifications, and connection alerts.
- **Phase 10 — AI Models Monitoring & Real Telemetry:**
  - Real MongoDB-persisted inference telemetry (`backend/src/services/llm/telemetry.ts`) hooked into `OllamaProvider` (no prompts logged, no fabricated values), `backend/src/routes/modelsRoutes.ts`, and `frontend/src/components/ModelsView.tsx` with Recharts usage charts (`24h`/`7d`/`30d`), host RAM/CPU metrics, and optional `nvidia-smi` GPU/VRAM readings.
- **Phase 11 — Optional Insight Research:**
  - Plan-first Research service & UI (`backend/src/services/research/researchService.ts`, `backend/src/routes/researchRoutes.ts`, `frontend/src/components/ResearchView.tsx`) searching authorized internal Hubs and transparently reporting when public web search is unconfigured (`INSIGHTAI_WEB_SEARCH_URL` / `INSIGHTAI_WEB_SEARCH_KEY`).

### Verification Results (Actual Executed)
- `npm.cmd run typecheck` (backend + frontend): **PASS** (`0`).
- `npm.cmd run build` (backend + frontend): **PASS** (`0`, Vite built `dist/assets/index-DU47kdQ_.js`).
- `backend/tests/platformV2.test.ts`: **6/6 PASS** (unauthenticated 401 on all v2 routes, Flow RBAC boundaries, timezone-aware relative periods, recurrence & `endDate`, Markdown/CSV report rendering, honest web-search status).
- `backend/tests/app.test.ts`: **5/5 PASS**.
- `backend/tests/hubFeatures.test.ts`: **9/9 PASS** standalone (note: Tinypool PDF worker exit intermittently triggers 1 unhandled error when run in parallel with other test files).
- `node.exe evals/v2.cjs` (isolated disposable DB, dropped cleanly): **PASS** (`V2_EXIT=0`):
  - TEST F (hierarchical RBAC, Team Leader scoping, Worker isolation)
  - TEST A/B (Hub scoping & verified Sales revenue `128115269`)
  - TEST D (Flow NL draft, save, private ownership, run & Markdown export)
  - TEST E (Ask Schedule Agent, confirmation gate, Run Now, notifications & Home reports)
  - TEST H/I (Models status, host hardware telemetry, pinned widgets & honest Research)
- `node.exe evals/access.cjs` (isolated disposable DB, dropped cleanly): **PASS** (`ACCESS_EXIT=0`) — full login/logout, role rejection, SSE trace, imports, MCP isolation, revocation, and account disablement.
- Ollama check: Currently offline during the post-restart check (`OLLAMA_ERR: fetch failed`); start Ollama before running live 3-model inference. No models were modified or deleted.

### Remaining / Blocked / Optional Items
- Live OAuth 2.0 sync (Gmail, Drive, Outlook, OneDrive, Calendar) requires real Google/Microsoft client IDs/secrets, `INSIGHTAI_OAUTH_ORIGIN`, `INSIGHTAI_SECRET_KEY`, and `OFFLINE_MODE=false`.
- Public web search in Insight Research requires `INSIGHTAI_WEB_SEARCH_URL` and `INSIGHTAI_WEB_SEARCH_KEY`.
- Full client-side image OCR binary (e.g., Tesseract) is not bundled; photo uploads honestly report text-only model limitations.
- Fresh screenshots of the new v2 views (`Home`, `Ask Agent` plus menu, `Flows`, `Schedules`, `AI Models`, `Settings`) were not captured in this automated run.
- Live browser login test with `insightai-local-admin`'s real password awaits user sign-in.

## Auth HTTP 500 Fix Checkpoint (Earlier — `8c418e5`)
- Root cause: `tsx watch` child process was not listening on port `5000` (`ECONNREFUSED`), causing Vite's default `/api` proxy to return an empty HTTP `500`. Fixed in `backend/src/auth/http.ts`, `backend/src/auth/accounts.ts`, `backend/src/server.ts`, `frontend/vite.config.ts`, `frontend/src/services/workspace.ts`, and `backend/tests/app.test.ts`.
