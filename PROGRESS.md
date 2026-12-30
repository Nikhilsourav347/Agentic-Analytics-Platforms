# InsightAI Progress Log

## Authentication HTTP 500 Fix (2026-12-30)

### Root Cause
1. **Primary cause of login HTTP 500:** The backend Express API was not listening on `127.0.0.1:5000` (`ECONNREFUSED`), while the Vite dev server (`127.0.0.1:3000`, PID `12312`), MongoDB (`127.0.0.1:27017`, PID `22588`), and Ollama (`127.0.0.1:11434`, PID `27088`) were all running. The watcher process `tsx watch src/server.ts` (PID `8812`) had no active child `node` process.
2. When `POST http://127.0.0.1:3000/api/auth/login` was sent through Vite, Vite's default `/api` proxy failed with `ECONNREFUSED` and returned HTTP `500` (`text/plain`, empty body `""`).
3. `frontend/src/services/workspace.ts` fell back to Axios's `error.message` (`"Request failed with status code 500"`) whenever `error.response.data.error` was missing.
4. **Account verification:** The `insightai-local-admin` account already exists in `insightai.auth_users` with `role: "ADMIN"`, `enabled: true`, and a valid `scrypt` password hash format (`scrypt:<32-hex-salt>:<128-hex-hash>`). No database migration or account reset was needed.

### Secondary Hardening Fixed
- `backend/src/auth/http.ts`: Tightened the `/api/auth/login` Zod schema (`username` trimmed min 1, `password` min 1, optional `role` enum) and returned HTTP `400` instead of `401` for malformed payloads. Kept `401` for invalid credentials or role mismatch (role continues to be verified strictly against the database record `actor.role`), `429` for rate limiting (`skipSuccessfulRequests: true`), and `503` for MongoDB unavailability.
- `backend/src/auth/accounts.ts`: Guarded `passwordHash` format parsing in `checkCredentials` so a corrupted hash in MongoDB cannot throw a `RangeError` (HTTP `500`) in `timingSafeEqual`; it logs a safe warning without secrets and returns `undefined` (HTTP `401`).
- `backend/src/server.ts`: Added a `server.on('error', ...)` handler so listen failures (e.g. `EADDRINUSE`) log a clear diagnostic message and set `process.exitCode = 1`.
- `frontend/vite.config.ts`: Added a `/api` proxy `error` handler that returns HTTP `503` JSON (`{ success: false, error: ... }`) when the backend is unreachable instead of an empty `500 text/plain`.
- `frontend/src/services/workspace.ts`: Updated `message(error)` to surface safe, actionable messages for `429`, `502`/`503`/`504`, and empty-body `500` proxy failures instead of Axios's raw status error text.
- `backend/tests/app.test.ts`: Updated login hardening test to assert `400` on malformed payloads (`{}` and invalid role enum) and `429` on repeated failed attempts.

### Modified Files
- `backend/src/auth/http.ts`
- `backend/src/auth/accounts.ts`
- `backend/src/server.ts`
- `frontend/vite.config.ts`
- `frontend/src/services/workspace.ts`
- `backend/tests/app.test.ts`
- `PROGRESS.md` (added)

### Verification Results
- `npm.cmd run typecheck` (backend + frontend): **PASS** (exit 0).
- `npm.cmd run build` (backend + frontend): **PASS** (exit 0).
- Live `tsx watch` backend reload check: Ports `3000`, `5000`, `27017`, `11434` all **OPEN**.
- Live HTTP checks via Vite proxy (`http://127.0.0.1:3000`):
  - `POST /api/auth/login` with `{}` -> `400` JSON (`Enter a valid username, password, and account type.`).
  - `POST /api/auth/login` with invalid `role: "SUPERADMIN"` -> `400` JSON.
  - `POST /api/auth/login` with dummy wrong password for `insightai-local-admin` -> `401` JSON (`Invalid username or password for the selected role.`).
  - `GET /api/auth/me` (unauthenticated) -> `401` JSON.
  - `GET /api/health` (unauthenticated) -> `401` JSON.
- Ollama check (`GET http://127.0.0.1:11434/api/tags`): **PASS** (`200`). All three custom models present and untouched: `insightai-orchestrator:1.5b`, `insightai-query:1.5b`, `insightai-insights:1.5b`.
- `npm.cmd --prefix backend test -- --run tests/app.test.ts`: **PASS** (5/5).
- `npm.cmd --prefix backend test -- --run tests/hubFeatures.test.ts`: **PASS** (9/9).
- Full `npm.cmd --prefix backend test`: **139 passed, 2 skipped** across 18 passed test files; 1 unhandled Tinypool worker exit error occurred during parallel run (`tests/hubFeatures.test.ts` passed 9/9 standalone).
- `node.exe evals/access.cjs` (from `backend/`, isolated disposable `insightai_rbac_*` DB, dropped automatically): **PASS** — Admin/Team Leader/Worker login, invalid password rejection, Worker-as-Admin rejection, `HttpOnly`/`SameSite=Strict` cookies, logout & session invalidation, account disablement, team isolation, CSV/JSON/XLSX folder imports/deletion, SSE live trace, persisted conversation history, and stdio MCP scoping all passed.
- **Not executed (requires user's private password):** Live login as `insightai-local-admin` with the real password in the browser UI.

## Git Repository State
- Workspace root (`AgenticAnalyticsPlatform-main`) is **not** a `.git` repository (appears to be extracted from a ZIP).
- The actual Git clone used by Codex exists at `.local-test-runtime/publish`, pointing to `https://github.com/Nikhilsourav347/Agentic-Analytics-Platforms.git`.
- Branches present in `.local-test-runtime/publish`:
  - `feature/insightai-v2` (current, previously at `9c87e64`)
  - `legacy/insightai-v1` (preserved)
  - `main`
- Tag present: `v1.0-stable` (preserved at `ddf25e4`).
- The auth fix and `PROGRESS.md` are committed locally on `feature/insightai-v2` only (not pushed to GitHub).

## InsightAI 2.0 Implementation Status (Observed)
### Implemented in Codebase
- Insight Hubs workspace, CRUD, membership, archiving, revision conflict checks (`backend/src/services/hubs/hubStore.ts`, `backend/src/routes/hubRoutes.ts`, `frontend/src/components/InsightHubs.tsx`).
- Dynamic MongoDB connections with AES-256-GCM credential encryption, endpoint allowlist, SSRF IP blocking, and read-only role checks (`backend/src/services/hubs/connections.ts`).
- File & folder uploads (CSV, JSON, XLSX analytics; PDF, DOCX, UTF-8 TXT text extraction) with bounded limits (`backend/src/services/hubs/knowledge.ts`, `backend/src/routes/hubRoutes.ts`).
- Local retrieval / RAG using bounded chunks with quantized feature-hashing vectors and term-overlap scoring (`backend/src/services/hubs/knowledge.ts`, `backend/src/mcp/tools/hubKnowledgeTools.ts`).
- Multi-Hub Ask, query planning, and cross-source data fusion (`backend/src/services/hubs/hubAnalytics.ts`, `backend/src/services/hubs/dataFusion.ts`, `backend/src/services/hubs/hubHistory.ts`, `frontend/src/components/HubAsk.tsx`).
- OAuth adapter scaffolding for Gmail, Outlook, Google Drive, OneDrive, and Google Calendar with private per-user source isolation (`backend/src/services/hubs/providers.ts`, `backend/src/routes/integrationRoutes.ts`, `frontend/src/components/ConnectedApps.tsx`).
- Role-based auth (`ADMIN`, `TEAM_LEADER`, `WORKER`), Hub/source permissions, audit logging, and interactive architecture view (`frontend/src/components/WorkspaceArchitecture.tsx`).

### Incomplete / Pending / Unverified
- Full email bodies, attachment retrieval, and provider delta sync for Gmail/Outlook (currently bounded preview snapshots per `docs/insight-hubs.md`).
- Full Google Drive/OneDrive file sync beyond supported text/doc exports and small files.
- Learned semantic embeddings and generative document synthesis (currently feature-hashing vectors + citation-backed excerpts).
- Live end-to-end verification of Google/Microsoft OAuth and cloud MongoDB Atlas requires real credentials and `OFFLINE_MODE=false` + `INSIGHTAI_SECRET_KEY` + `HUB_MONGO_ENDPOINTS` in `backend/.env` (note: `INSIGHTAI_SECRET_KEY`, `HUB_MONGO_ENDPOINTS`, Google/Microsoft OAuth vars are currently unset in `backend/.env`).
- Live browser login verification with `insightai-local-admin`'s real password.
- Workspace-level `IMPLEMENTATION_PLAN.md` does not exist.
