# InsightAI · Local multi-agent analytics

InsightAI turns plain-English questions into MongoDB-backed charts, KPIs, forecasts, and evidence. It runs three specialized models locally with Ollama and protects datasets by role, team, and account.

![React](https://img.shields.io/badge/React-18-087EA4)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933)
![MongoDB](https://img.shields.io/badge/MongoDB-7%2B-00684A)
![Ollama](https://img.shields.io/badge/Ollama-Local%20inference-171717)
![MCP](https://img.shields.io/badge/MCP-Read--only-6554DD)

## Interface

### InsightAI 2.0 Enterprise Workspace

| Personalized Home Dashboard | Ask Agent (`+` Menu · Connect Hubs) |
| --- | --- |
| ![Personalized Home dashboard with real KPIs, pinned revenue chart, navigation, notifications, and profile menu](docs/screenshots/v2-home.png) | ![Ask Agent with plus-menu Connect Hubs tick panel and compact 2 Hubs selected indicator](docs/screenshots/v2-ask-agent-plus.png) |
| **Insight Flows** ![Insight Flows natural-language generator, step builder, saved Flows, and run history](docs/screenshots/v2-flows.png) | **Ask Schedule Agent & Schedules** ![Ask Schedule Agent wizard, active weekly schedule, and execution history](docs/screenshots/v2-schedules.png) |
| **Insight Research** ![Plan-first Insight Research with honest internal-only indicator when web search is unconfigured](docs/screenshots/v2-research.png) | **AI Models & Hardware Telemetry** ![AI Models monitoring showing real RAM, CPU, and RTX 3050 GPU/VRAM telemetry](docs/screenshots/v2-ai-models.png) |
| **Settings → About & Architecture** ![Settings About InsightAI tab with interactive question-to-evidence architecture diagram](docs/screenshots/v2-settings-about.png) | **Administration** ![Administration panel with hierarchical accounts, roles, teams, and dataset assignments](docs/screenshots/v2-admin.png) |

### Insight Hubs

| Insight Hubs | Multi-Hub Ask |
| --- | --- |
| ![Synthetic Sales, Finance, People and Operations Hubs](docs/screenshots/v2-insight-hubs.png) | ![Scoped Finance and Sales results with separate evidence](docs/screenshots/v2-multi-hub.png) |

The Hub workspace adds role-aware management, private source synchronization, read-only MongoDB connections, file and folder uploads, local knowledge retrieval, source citations and personal analytical history. [Hub setup, OAuth, and rollback](docs/insight-hubs.md)

| | |
|---|---|
| **Role-based sign-in** ![InsightAI sign-in with Admin, Team Leader, and Worker options](docs/screenshots/login.png) | **Ask Agent** ![Ask Agent with dataset prompts](docs/screenshots/ask-agent.png) |
| **Analytics dashboard** ![Dark-mode revenue dashboard with KPIs, a trend chart, and What changed cards](docs/screenshots/dashboard.png) | **Conversation history** ![A saved Sales conversation with history search](docs/screenshots/conversation-history.png) |
| **Files and folders** ![Dataset management with local file and folder import](docs/screenshots/dataset-management.png) | **User Management** ![Admin user and team management](docs/screenshots/user-management.png) |

Screenshots show the running application with synthetic data and demonstration accounts.

## What you can do

- **Personalized Home Dashboard:** Displays real authorized KPIs, pinned charts/answers, authorized Insight Hubs, recent and scheduled reports (open, view, download Markdown/CSV/JSON, delete), upcoming schedules, saved Flows, notifications, and connection alerts.
- **Ask Agent with `+` Menu Hub Selection:** Ask questions across one or multiple authorized Hubs with source citations, charts, tables, Pin to Home, Save as Flow, Create Schedule, and Export Report. The `+` menu beside the chat input holds **Add photos** (local OCR notice), **Add files** (CSV/XLSX/JSON/PDF/DOCX/TXT), and **Connect Hubs** (tick-mark selection panel — no Hub chips cluttering the chat input or message bubbles).
- **Insight Hubs:** Independent workspaces with datasets, file/folder uploads, local vector RAG search, and a single `mongodb://` / `mongodb+srv://` URI discovery tree showing accessible databases and collections (read-only, AES-256-GCM encrypted, SSRF-protected).
- **Integrations:** Official read-only OAuth 2.0 connectors for Gmail, Google Drive, Outlook, OneDrive, and Google Calendar with private-by-default isolation (requires provider client credentials and `OFFLINE_MODE=false`).
- **Insight Flows:** Reusable declarative JSON workflows (manual, natural-language drafted, or converted from Ask Agent) with dynamic input parameters (`month`, `year`, `date_range`, `region`, `product`, `department`), ordered visual steps, versioning, team sharing, execution history, and report generation.
- **Ask Schedule Agent & Persistent Scheduler:** Natural-language scheduling generating an editable Flow draft, preview run, explicit confirmation gate, timezone-aware relative periods (`today`, `yesterday`, `previous_week`, `previous_month`, `current_month`, `last_30_days`), job locking, idempotency, bounded retries, missed-run recovery, pause/resume/Run Now, owner permission revalidation, and Home report notifications.
- **Insight Research:** Plan-first research across authorized internal Hubs with optional configured web search (`INSIGHTAI_WEB_SEARCH_URL` / `INSIGHTAI_WEB_SEARCH_KEY`), never fabricating external competitors or sources.
- **AI Models Monitoring:** Live Ollama status and MongoDB-persisted telemetry (invocations, tokens, latency, success/fail/fallback rates, Recharts time series, host RAM/CPU and optional `nvidia-smi` GPU/VRAM metrics) without storing user prompts.
- **Hierarchical RBAC:** Deny-by-default `ADMIN`, `TEAM_LEADER` (scoped strictly to creating/managing `WORKER` accounts in their own team), and `WORKER` roles enforced server-side across APIs, MCP tools, Hubs, RAG search, Flows, Schedules, and Reports.
- **Exact Navigation:** Home · Ask Agent · Insight Hubs · Integrations · More (Flows, Research, Schedules) · AI Models · Administration (Admin/Team Leader) · Settings (Appearance, Preferences, Privacy, Admin System, About InsightAI + interactive Architecture diagram, Help).

### InsightAI 2.0 Logical Architecture

```text
UI → Auth & Authorization Gateway → Ask Agent / Flow Engine / Scheduler / Research
   → Orchestrator Agent → Multi-Hub Query Planner → Authorized Source Routing
   → Query Agent / Local RAG / Integration Tools / Research Tools
   → Query Guardian & MCP → Read-only Data Retrieval → Data Fusion Engine
   → Evidence Engine → Insights Agent → Output Validation → Charts, Reports & Home
```

### Latest Verification Results (`feature/insightai-v2`)

- `npm.cmd run typecheck` (backend + frontend): PASS (`0`)
- `npm.cmd run build` (backend + frontend): PASS (`0`)
- `backend/tests/platformV2.test.ts`: 6/6 PASS
- `backend/tests/app.test.ts`: 5/5 PASS
- `backend/tests/hubFeatures.test.ts`: 9/9 PASS (standalone)
- `node.exe evals/v2.cjs` (isolated MongoDB): PASS (`V2_EXIT=0`)
- `node.exe evals/access.cjs` (isolated MongoDB): PASS (`ACCESS_EXIT=0`)

## Version history

The verified legacy baseline is `ddf25e4`, available on `legacy/insightai-v1` and at `v1.0-stable`. InsightAI 2.0 development is on `feature/insightai-v2` (including auth fix `8c418e5`). Create separate worktrees to keep your current changes.

```powershell
git fetch origin --tags
git worktree add --detach ..\InsightAI-v1 v1.0-stable
git worktree add -b local/insightai-v2 ..\InsightAI-v2 origin/feature/insightai-v2
```

Version 2 adds Hub and provider collections. Back up MongoDB and save the configuration and encryption key separately. The recovery instructions restore a backup to a separate database before running v1. [Database compatibility and rollback](docs/insight-hubs.md#version-history-and-recovery)

## System architecture

```mermaid
flowchart LR
    UI["React workspace"] --> API["Express · session + role checks"]
    API --> Scope{"Dataset access"}
    Scope --> O["Orchestrator"]
    O --> Q["Query Agent"]
    Q --> G["Query Guardian"]
    G --> M["Read-only MCP tools"]
    M --> DB[("Authorized MongoDB dataset")]
    DB --> E["Evidence Engine"]
    E --> I["Insights Agent"]
    I --> R["Validated answer, charts, trace"]
    R --> UI
    API --> A[("Local accounts, teams, and history")]
    O -. local inference .-> L["Ollama"]
    Q -. local inference .-> L
    I -. local inference .-> L
```

Authentication and dataset authorization happen before an agent receives a schema or business context. The Orchestrator identifies intent. The Query Agent builds an aggregation. The Guardian checks its collection, fields, operators, and limits. MCP rechecks access and runs the query against MongoDB. The Evidence Engine computes figures and projections, and the Insights Agent selects wording backed by that evidence.

**Optimized mode** uses deterministic intent and query templates when they apply. **Multi-agent mode** calls the role-specific models on supported questions and records fallbacks in the trace.

### Local models

| Fine-tuned Qwen model | Responsibility |
|---|---|
| `insightai-orchestrator:1.5b` | Classify intent, metrics, dimensions and time ranges |
| `insightai-query:1.5b` | Produce read-only MongoDB aggregation JSON |
| `insightai-insights:1.5b` | Select summary wording from verified evidence |

The app uses the three existing Ollama tags. Their installed format is GGUF with Q4_K_M quantization. A typical QLoRA workflow trains low-rank adapters with a quantized base, merges the adapters into the base weights, then exports and quantizes the inference artifact to GGUF. The repository ships the deployment configuration. The training data, hyperparameters, and model weights are kept separately.

### Permissions

| Capability | Admin | Team leader | Worker |
|---|:---:|:---:|:---:|
| Query and preview datasets | All | Assigned team | Explicit assignment with team restrictions |
| Upload or delete imported files and folders | Yes | Own team | |
| Search and manage personal conversations | Yes | Yes | Yes |
| Manage accounts, teams, and dataset assignments | Yes | | |
| Manage model settings and view system audit logs | Yes | | |

Passwords use salted scrypt. Browser sessions use HTTP-only, SameSite cookies and MongoDB-backed revocation. Sign-out revokes the session. Account changes and dataset authorization are checked on protected requests, before model calls, and at MCP execution. Use loopback for native operation. Configure HTTPS and database access controls separately before considering a shared deployment.

## Run locally on Windows

Use Node.js 20+, MongoDB Community 7+, Ollama, and the three installed tags above. The previous model benchmark ran on an RTX 3050 laptop GPU with 4,094 MiB VRAM. Ollama reported one loaded model at a time, with a maximum observed model residency of approximately 1.17 GB. CPU inference is supported and will take longer.

From PowerShell at the project root:

```powershell
npm.cmd run install:all
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
# Start the local MongoDB service or mongod before continuing.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Initialize-InsightAIAdmin.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-InsightAI.ps1
```

The setup script prompts for an initial administrator and a password of at least 12 characters. It sends the password to the local bootstrap process through standard input.

### Sign in

Open [InsightAI](http://127.0.0.1:3000) and select **Admin**, **Team Leader**, or **Worker** using **Account type**. Enter the username and password for that role. The server verifies that the selected role matches the account.

For a first run, select **Admin** and use the credentials from the setup script. Load the samples from **Data**, then open **User Management** to create team leader and worker accounts and assign their datasets. Demo credentials are configured locally.

The backend defaults to `mongodb://127.0.0.1:27017/insightai` and Ollama at `http://127.0.0.1:11434`. Use `backend/.env` for the active MongoDB URI and the model endpoints and tags. Admins can probe a local MongoDB connection in the app. Active database changes require updating the environment and restarting. The startup script can launch Ollama with cloud features disabled. When starting Ollama separately, set `OLLAMA_NO_CLOUD=1` before launch. [Ollama local settings](https://docs.ollama.com/faq)

### MCP and privacy

The in-process MCP boundary and the optional stdio server share the Guardian and dataset permissions. For stdio, supply `MCP_USERNAME` and `MCP_PASSWORD` from a local secret store or process environment. Start with `npm.cmd --prefix backend run mcp`. Each tool can accept a dataset ID and checks the account. [MCP setup](docs/mcp.md)

Runtime inference and storage stay local. The frontend uses system fonts and requests the same local origin. Package installation, acquiring model weights, and publishing to GitHub are separate from offline operation.

## Verification

```powershell
npm.cmd run check
npm.cmd --prefix backend run test:access -- --live
npm.cmd run eval -- --rules
npm.cmd run eval
npm.cmd run eval -- --multi-agent
```

The authenticated upgrade passed 120 automated tests and both production builds. Local integration checks covered login/logout for all three roles, team and dataset isolation, persisted conversations, CSV/JSON/XLSX folder imports, protected SSE and MCP calls, and a verified Sales answer using all three Ollama roles. Chromium checks covered desktop and 390 px mobile views and Worker navigation and upload restrictions.

The existing December 25, 2026 benchmark compared answers with independently computed values from 16 synthetic questions. These are recorded results from the previous inference baseline, before this account-management upgrade.

| Mode | Correct answers | Valid model JSON | Mean end-to-end time |
|---|---:|---:|---:|
| Optimized with Ollama | 16/16 | 16/16 | 6.74 s |
| Multi-agent | 16/16 | 49/49 | 21.70 s |
| Inference disabled | 16/16 | — | 40.8 ms |

Every multi-agent case used at least one deterministic correction to the intent or query. These figures describe the sample benchmark. The Accuracy page shows the most recent local evaluation report when available.

## Current limits

- Import limits are 5 MB per file, 25 MB per batch, up to 20 files and 50,000 rows per file. JSON uses flat records. XLSX uses the first worksheet. Datasets need a detectable date and numeric metric.
- The application is designed for local use. Folder uploads depend on browser support for directory selection. Docker deployment uses the Compose services and requires host access to Ollama.
- Numeric outputs are checked against query results. Forecasts are straight-line estimates, and root-cause analyses describe observed contributions.
