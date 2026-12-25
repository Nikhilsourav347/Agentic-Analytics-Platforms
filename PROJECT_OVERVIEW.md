# Historical overview · AgentVerse

This describes the original project. For the current InsightAI implementation, see [README.md](README.md).

Reference document for planning changes. It describes the project as found in the repo (single commit, "Initial commit of Agentic Analytics Platform"), not a target design.

## 1. Purpose

AgentVerse is a natural-language analytics app. A user types a business question ("Why did sales decrease last month?"). The system:

1. classifies the intent,
2. generates a MongoDB aggregation pipeline,
3. validates that the pipeline is read-only,
4. runs it through an MCP-style tool boundary,
5. computes evidence (month-over-month deltas, top contributors),
6. picks a chart and writes an insight,
7. shows it all in a React dashboard, with an agent trace.

It was built for a hackathon. The pitch is: a multi-agent AI that answers questions over business data safely, without the model touching the database directly, and explains why metrics moved (root cause analysis).

Demo questions (`docs/demo.md`):
- "Show monthly sales for the last 12 months." (line chart)
- "Show sales distribution by region." (bar chart)
- "Show the top 5 products by revenue." (bar chart)
- "Why did sales decrease last month?" (RCA: seeded data shows -18.4% total, South -31%, Product A -32%, Retail -21%)
- "Show only South region." (follow-up that reuses the previous intent through session memory)

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite 5 (port 3000, proxies `/api` to 5000), Tailwind CSS 3, Recharts, axios, lucide-react |
| Backend | Node 18+/20, Express 4, TypeScript (compiled with `tsc` to `dist/`, ES modules with `.js` import suffixes), Mongoose 8, dotenv, cors |
| Database | MongoDB (local, `mongodb://127.0.0.1:27017/agentverse`), one collection: `sales` |
| LLM | Local Ollama over HTTP (`/api/generate`), default model `qwen2.5:3b`, temperature 0.1, 30 s timeout |
| Tooling | No test runner. Tests are ad hoc scripts (`test*.js`) |

## 3. Repository layout

```
Agentic-Analytics-Platforms/
├── README.md                  Short intro, architecture diagram, quick start
├── docs/                      architecture.md, mcp.md, demo.md
├── backend/
│   ├── package.json           scripts: build, start, dev (tsc && node dist/server.js), seed
│   ├── test-api.js, scratch-test.ts
│   └── src/
│       ├── server.ts                      Express app, /api/health, mounts router
│       ├── routes/analyticsRoutes.ts      POST /query, GET /schema, GET /audit-logs
│       ├── agents/
│       │   ├── orchestrator/orchestratorAgent.ts   Pipeline coordinator + intent planning
│       │   ├── query/analyticsQueryAgent.ts        Intent -> Mongo pipeline
│       │   └── insight/insightAgent.ts             Evidence + chart + narrative
│       ├── prompts/                       System prompts for the three agents
│       ├── mcp/
│       │   ├── server/mcpServer.ts        Tool registry: get_schema, execute_query
│       │   ├── tools/mongoTools.ts        Tool implementations
│       │   └── schemas/mcpSchemas.ts      Types
│       ├── security/
│       │   ├── queryGuardian.ts           Pipeline validator
│       │   └── auditLogger.ts             In-memory audit log
│       ├── services/
│       │   ├── llm/llmService.ts          Ollama client (generate, generateStructured, testConnection)
│       │   ├── database/mongoService.ts   Mongoose connection singleton
│       │   ├── analytics/evidenceEngine.ts  MoM delta and contributor analysis
│       │   └── session/sessionManager.ts  Per-session conversation state
│       ├── utils/fallbackHandler.ts       Keyword-based plans when the LLM fails
│       ├── models/Sale.ts, types/analytics.ts
│       └── test*.js                       Manual test scripts (integration, RCA, conversation, reliability)
├── frontend/src/
│   ├── App.tsx, main.tsx
│   ├── services/api.ts                    axios client
│   ├── charts/DynamicChart.tsx            Renders KPI / line / bar / pie / table
│   └── components/                        AskAIView, DashboardView, InsightsView, SettingsView,
│                                          HelpGuideView, AgentTraceTimeline, ArchitectureBanner,
│                                          SchemaViewerModal, AuditLogsModal, Sidebar, Header, ...
└── database/
    ├── seed.js, config.js, models/Sale.js, testDb.js, README.md
    └── db/                                Raw MongoDB (WiredTiger) data files
```

## 4. Request flow

```
React UI --POST /api/analytics/query {question, sessionId}--> Express
  -> OrchestratorAgent.process()
       1. MCP get_schema (schema discovery)
       2. Intent: session follow-up shortcuts -> LLM structured JSON -> FallbackHandler (keywords)
       3. Save intent/filters/timeRange in SessionManager
  -> AnalyticsQueryAgent: build pipeline (LLM, or fallback templates)
  -> QueryGuardian.validate(): reject unsafe pipelines
  -> MCP execute_query(collection, pipeline) -> Mongoose aggregate
  -> InsightAgent: EvidenceEngine (MoM deltas, contributors) + chart selection + insight text
  -> AuditLogger.log()
  <- JSON: intent, query, data, visualization, insight, metrics, execution, trace
```

Intents: `sales_trend`, `regional_analysis`, `top_products`, `category_analysis`, `customer_segment_analysis`, `comparison`, `root_cause_analysis`, `kpi`.

### API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/analytics/query` | Body `{question, sessionId?}` (default `demo-session`). Returns the full result and agent trace |
| GET | `/api/analytics/schema` | Schema through the MCP `get_schema` tool |
| GET | `/api/analytics/audit-logs` | In-memory audit entries |
| GET | `/api/health` | DB and Ollama status |

### Security design

- Agents never query MongoDB directly. They call MCP tools (`get_schema`, `execute_query`).
- `QueryGuardian` allows only the `sales` collection and a whitelist of stages (`$match, $group, $project, $sort, $limit, $unwind, $count`) and operators. It blocks `$out`, `$merge` and other write or unsafe stages, and returns a risk level and violation list.
- Every request is audit-logged: question, pipeline, PASS/FAIL, rows, duration.

### Reliability design

The LLM is a 3B local model and often returns bad output. `FallbackHandler` provides deterministic keyword-based intents and pipelines, so the demo still works if Ollama is slow, down, or wrong.

## 5. Data model

`sales` collection (Mongoose model in `backend/src/models/Sale.ts` and `database/models/Sale.js`):
`date, region, product, category, revenue, unitsSold, customerSegment, createdAt, updatedAt`.

`seed.js` generates 12 months of data with an engineered revenue decline in the latest month, so the RCA demo has a clear story.

## 6. Running it

Prerequisites: Node 18+, local MongoDB, local Ollama with `qwen2.5:3b` (or `llama3.2:3b`).

```bash
cd backend && npm install && npm run seed   # seed data
cd backend && npm run dev                   # API on :5000 (tsc then node dist/server.js)
cd frontend && npm install && npm run dev   # UI on :3000
```

Environment variables (backend `.env`, not committed): `PORT`, `MONGODB_URI`, `OLLAMA_URL`, `LLM_MODEL`, `LLM_TIMEOUT_MS`.

## 7. Observations and gaps (candidates for the modification work)

These come from reading the code and need to be verified before acting on them.

**Architecture and claims**
- The "MCP server" is an in-process class with a tool registry. It does not speak the MCP protocol (no stdio/HTTP transport, no external client can connect). Docs call it a standardized boundary. A real MCP SDK server would make that claim true and make it reusable in other hackathons.
- `docs/mcp.md` documents `execute_analytics_query` and snake_case columns (`units_sold`, `customer_segment`). The code uses `execute_query` and camelCase (`unitsSold`, `customerSegment`). The docs and code disagree.
- README says "run `npm run seed` in backend" and "MERN". Naming is inconsistent (AgentVerse, Agentic-Analytics-Platforms, AgenticRAg). Despite the folder name, there is no retrieval/RAG component.
- Only one collection and one domain (sales) are supported. `ALLOWED_COLLECTIONS` is hardcoded to `['sales']`, and intents, prompts and fallbacks are sales-specific. Making the domain pluggable (schema-driven prompts, configurable collections and intents) is the main step toward reuse.

**Reliability and quality**
- Intent classification and fallback use string matching (`includes('region')`, etc.), and follow-up handling is hardcoded to specific phrasings.
- Only a local 3B model is supported. There is no provider abstraction for hosted models (OpenAI, Anthropic, Gemini, Bedrock), which hackathon sponsors often require.
- No streaming. The UI waits for the full response.
- No tests with a runner or assertions framework. `test*.js` scripts are manual.

**Operations and security**
- Audit logs and session state live in memory and are lost on restart.
- No authentication, rate limiting, or request size limits. `cors()` is open.
- The `database/db/` WiredTiger files (27 files), a `mongod.log` and `backend/scratch-test.ts` are committed to git. The raw DB files should be removed from version control and replaced with the seed script or a docker-compose service.
- No Dockerfile or compose file. Setup needs local MongoDB and Ollama installed by hand.
- No CI, no lint/format config, no `.env.example`.
- `npm run dev` does a full `tsc` build before every start (no watch mode).

## 8. Suggested directions for making it hackathon-reusable

Ordered roughly by payoff. Treat as a starting list to confirm with you.

1. One-command setup: docker-compose for MongoDB + backend + frontend, `.env.example`, remove committed DB files.
2. LLM provider abstraction with env-selected backend (Ollama, OpenAI-compatible, Bedrock, Gemini), keeping the deterministic fallback.
3. Pluggable data source: describe collections/fields in config, generate prompts and guardian allowlists from the discovered schema, support CSV upload or other databases.
4. Real MCP server (official SDK) exposing the same tools, so the app and external agents share one boundary.
5. Replace keyword intent routing with schema-aware LLM planning and add evals for the demo questions.
6. Persist sessions and audit logs (Mongo collection), add basic auth and rate limiting.
7. Streaming of agent trace steps to the UI (SSE) for a better live demo.
8. Add a real test suite (Vitest/Jest) around QueryGuardian, EvidenceEngine and the fallback planner.
9. Consistent naming and docs aligned with the code.

## 9. Other notes

- `.kiro/hooks/kironomics.json` exists inside the repo (Kiro usage tracking hook, unrelated to the app).
- Git: branch `main`, one commit, remote `origin`.
