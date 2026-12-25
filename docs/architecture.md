# Architecture

The diagram of the workflow is in [architecture-workflow.png](architecture-workflow.png) (source: `architecture-workflow.svg`). This document describes the same design in words, with the file that implements each part.

## Layers

| Layer | What it does | Where |
|---|---|---|
| Frontend (React, Vite) | Ask AI thread, Dashboard, Data, Accuracy, Settings, Help | `frontend/src` |
| HTTP API (Express) | Analytics, dataset, health and eval routes; rate limits; CORS | `backend/src/app.ts`, `backend/src/routes` |
| Orchestration | Runs one question through the agents and builds the answer | `backend/src/core/runAnalytics.ts`, `backend/src/agents` |
| MCP boundary | `get_schema` and `execute_query`, behind a cache | `backend/src/mcp` |
| Security | Query Guardian (read-only checks) and audit log | `backend/src/security` |
| Analytics services | Rules, templates, evidence engine, follow-ups, briefing, forecasts, result-shape check | `backend/src/services/analytics`, `backend/src/services/query` |
| Model access | Provider, retries, timeouts, call budget, prompt cache, fast model | `backend/src/services/llm` |
| Persistence | Sessions, audit records, run summaries, uploaded datasets | `backend/src/services/persistence`, `backend/src/services/datasets` |
| Data | Sales and HR collections, uploaded collections | MongoDB |

## Workflow for one question

1. **Orchestrator** (`orchestratorAgent.ts`) discovers the schema through MCP, then classifies the intent. Order of attempts:
   - session follow-up ("Break that down by product"),
   - rules (`ruleClassifier.ts`), which handle clear questions without a model call,
   - the model, for unclear questions, with a rules fallback if the model fails.

   The result is checked against the dataset's fields and ranges (`intentNormalizer.ts`).
2. **Query agent** (`analyticsQueryAgent.ts`) builds the pipeline. Standard intents use a template (`queryTemplates.ts`). Other questions go to the model with a compact schema. A failed guardian check, execution error or wrong result shape gets one repair attempt.
3. **Query Guardian** (`queryGuardian.ts`) checks every pipeline: allowed stages and operators, the active dataset's collection, known fields, and no write or JavaScript stages. Edited queries are checked the same way.
4. **MCP tool** (`mongoTools.ts` through `cachingClient.ts`) runs the pipeline and caches the schema and successful results.
5. **Insight agent** (`insightAgent.ts`) runs the Evidence Engine (`evidenceEngine.ts`), which computes totals, rankings, changes, contributors, forecasts and headline numbers. The model may rewrite the summary. `EvidenceEngine.checkSummary` rejects any number, place, month or causal claim that is not in the evidence, and the engine's summary is used instead.
6. **Response** carries the summary, KPIs, evidence, chart, query description (`describePipeline.ts`), follow-up questions and the trace. The frontend shows it and streams the trace while the run is in progress (`observability`).

Live details for each step are in [realtime-trace.md](realtime-trace.md).

## Design decisions

- **The MCP tool boundary is the only data path.** Agents never call MongoDB directly. A standalone MCP server (`backend/src/mcp/stdioServer.ts`) exposes the same tools to other MCP clients.
- **Rules and templates first.** Most answers need one model call, for the wording. With `FAST_PATH=false`, the model plans every step.
- **Numbers come from code.** The model writes words; the evidence engine supplies every figure and checks the wording against them.
- **One active dataset per backend.** Datasets are described in config (`dataset.ts`, `hrDataset.ts`) or inferred from an uploaded CSV (`csvDataset.ts`). The rules, templates, evidence and prompts read the field vocabulary from the active config (`semantics.ts`).
- **Degrade, don't fail.** Without a model, or when it fails, the app answers from the rules and templates and labels the steps `Fallback`. `ALLOW_FALLBACK=false` makes failures visible instead.

## Not built

- Authentication and per-user data access.
- Several datasets active at once.
- A model-side SQL or query-language translator beyond MongoDB aggregation pipelines.
