# InsightAI implementation report · original local inference release

For the authenticated workspace and current tests, see [README.md](../README.md).

## Repository review

The existing application already had a React/Vite frontend, an Express API, a MongoDB dataset registry, a Query Guardian, an Evidence Engine, a live server-sent events trace, and an in-process and stdio MCP boundary. The most consequential gaps were cloud-first inference, a two-tier model interface, missing local model diagnostics, weak query shape checks, and partial dataset workflows. The original environment example also contained an API credential. The new example contains only local configuration.

## Implementation

| Area | Files and decisions |
| --- | --- |
| Configuration | `backend/src/config/env.ts` and `backend/.env.example` configure role-specific tags, timeouts, contexts, queue length, keep-alive, CPU retry, backend binding, and execution mode. `LLM_PROVIDER=none` is available for measurements with inference disabled. Native MongoDB uses the configured database name and never changes databases when a connection fails. |
| Inference | `backend/src/services/llm/ollamaProvider.ts` performs native JSON chat, inventories installed GGUF models, inspects loaded models, and serializes inference in a bounded queue. A context limit or timeout is reported through the trace. An allocation error can retry the same tag with CPU placement. `llmService.ts` handles role-aware caching, schema validation, one corrective reply, and observed inference measurements. |
| Intent and query | The orchestrator uses its existing system prompt with active schema and session state. In optimized mode, supported questions use rules and templates. In multi-agent mode, both planning models run before validation. If a supported query returns different rows from the deterministic reference, the trace records the mismatch and the app uses verified template rows. |
| Query boundary | `queryGuardian.ts`, `dateCoercion.ts`, and `mcp/tools/mongoTools.ts` enforce exact collection selection, stage and operator rules, stage-local fields, calendar-valid dates, server execution time, and row/byte limits. The MCP tool includes a server-owned projection. Active-dataset state is scoped to the request so concurrent dataset changes do not silently redirect an existing run. |
| Evidence and summaries | `evidenceEngine.ts` computes KPI values, comparisons, rankings, possible contributors, and forecast values. The Insights agent receives the original system prompt plus verified data. Ollama's output schema constrains the model to engine-authored wording, including a shorter verified choice for multi-month trends when appropriate. The application independently validates the returned text and restores the engine summary on a deviation. |
| Dataset lifecycle | `sample-datasets/` includes four seeded synthetic CSVs and the generator. `sampleDatasets.ts` and `datasetService.ts` load them into separate collections and infer schema. CSV upload stages a new collection before updating metadata. Data Management shows previews and inferred fields and asks for confirmation before replacing or deleting an upload. |
| HTTP and MCP | `app.ts`, `analyticsRoutes.ts`, `datasetRoutes.ts`, and the MCP packages provide local health, a selectable execution mode, sample import, previews and stdio dataset discovery. Traces preserve the difference between model responses, cached data, rules, deterministic calculations, and replacement plans. |
| Frontend | The existing dashboard, interactive charts, evidence details, audit view and trace were retained. `App.tsx`, the shared header/sidebar, Ask AI, Data, Settings, and Accuracy now use the InsightAI identity and a responsive light/dark palette. Fonts and assets are local. The question form uses typed input because default browser speech recognition can require a remote service. |
| Startup and deployment | `Start-InsightAI.ps1` checks local services and configured tags. `docker-compose.yml` keeps published ports on loopback, uses host Ollama, and mounts samples and evaluation reports. The original seed commands remain available for the legacy built-in collections. |
| Tests and measurements | Backend tests cover the local provider, CPU retry logic, queueing, exact date handling, query restrictions, inference validation, SSE and the core workflow. `backend/evals/local.cjs` checks actual HTTP queries against independently aggregated CSV rows. It also verifies sample loading, previews, a temporary upload, deletion of that test upload, and invalid CSV rejection. Reports feed the Accuracy page. |

## Verification environment

The host reported an NVIDIA GeForce RTX 3050 Laptop GPU with 4,094 MiB. Ollama listed all three role-specific models as local Q4_K_M GGUFs at approximately 986 MB each. MongoDB Community 8.0.30 ran from a workspace-local portable installation with diagnostic collection disabled. The benchmark used the separate `insightai_benchmark` database. The interactive app used `insightai`.

While sampling Ollama's running models during the benchmark, the maximum observed residency was one model. The Orchestrator and Query models each reported 1,105,419,304 bytes in VRAM at context 2048. Insights reported 1,166,236,712 bytes in VRAM at context 4096.

The stdio smoke test registered all four MCP tools, verified active dataset discovery and schema, matched the Sales total to the source CSV, and rejected a request for an internal collection.

The independent model probes returned valid intent, aggregation, and insight response shapes at 13.30 s, 17.25 s, and 5.95 s respectively, including startup and model loading. The query probe passed Query Guardian. Initial prompt usage was 434, 533, and 468 tokens respectively. Model latency varies with warm state and competing processes.

The full multi-agent run passed all 16 CSV-derived result checks and all 16 grounding checks. All 49 model replies were valid JSON. Mean end-to-end time was 21.70 s, with 6.95 s of measured model latency per reply on average. The engine replaced 11 intent outputs and 13 query results. Every question used at least one of those fallbacks. The constrained Insights replies all passed validation. The maximum observed combined prompt and completion sizes were 530 tokens for the Orchestrator, 1,731 for Query, and 1,178 for Insights.

With inference disabled, all 16 questions passed against the same independent expected values, averaging 40.8 ms end to end. The benchmark records the disabled Insights step as a deterministic fallback. It rejects application HTTP requests to non-loopback hosts.

Optimized mode with Ollama also passed all 16 result checks and all 16 grounding checks. It averaged 6.74 s end to end and 6.56 s per model call, with 16 of 16 valid JSON replies and no fallback cases. The three reports are stored in `backend/evals/results/`. The Accuracy API serves the most recent full run.

In Edge, sample loading showed 960 Sales, 960 HR, 864 Inventory and 900 Expenses rows. The Sales preview displayed database rows and inferred types. A monthly Sales question rendered 12 chart points, a verified revenue total of ₹12,81,15,269, KPI cards and the actual execution trace. The theme switch and the Settings model inventory were exercised.

The automated suite passed 122 tests across 17 files. Both production builds passed. Vite reported a roughly 715 kB JavaScript bundle before compression, including the charting stack. A live upload check confirmed that a different name with the same normalized ID returns HTTP 400 and leaves the original rows intact.

If you need to restart the portable MongoDB instance used for verification, run this from the project root before launching InsightAI.

```powershell
& .\.local-test-runtime\mongodb-win32-x86_64-windows-8.0.30\bin\mongod.exe --dbpath .\.local-test-runtime\data --bind_ip 127.0.0.1 --port 27017 --wiredTigerCacheSizeGB 0.25 --setParameter diagnosticDataCollectionEnabled=false
```

## Limits and operating assumptions

InsightAI is a single-user loopback application with one selected dataset per backend. Charts, results, conversation state and audit records can be retained locally. Browser dashboard history is stored in local storage. A remote MCP client may transmit the results it receives, so private data workflows should use local clients.

The models can disagree with the schema or requested scope, especially on data unlike their training examples. The benchmark measures application accuracy with safeguards enabled. It also tracks model usage, fallback events and strict JSON validity separately. Root-cause results describe observed contributions and forecasts estimate from a straight-line trend. The results do not measure forecasting accuracy on future observations.

Docker Desktop startup, live GPU memory exhaustion and hardware failure injection are separate from the native Windows and simulated CPU-retry checks.
