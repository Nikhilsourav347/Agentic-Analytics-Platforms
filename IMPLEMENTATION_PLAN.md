# InsightAI 2.0 Implementation Plan

Reference checkpoint: `feature/insightai-v2` (post auth-fix commit `8c418e5`; legacy v1 preserved on `legacy/insightai-v1` and tag `v1.0-stable` at `ddf25e4`).

## Phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Inspect state, verify login HTTP 500 fix & create plan docs | Done (`8c418e5`) |
| 2 | Strengthen hierarchical RBAC, Team Leader scoping, profile/password, notifications | Done |
| 3 | Final navigation (exact sidebar, expandable More), profile dropdown, bell, Settings + About/Architecture | Done |
| 4 | Insight Hubs single MongoDB URI discovery tree (DBs/collections/fields), connection status & activity | Done |
| 5 | Ask Agent plus-menu (photos/OCR notice, files, Connect Hubs tick panel with NO chips in input/messages), pin/flow/schedule/export | Done |
| 6 | Integrations status/freshness & RAG metadata/prompt-injection boundaries | Done (OAuth live sync requires provider credentials) |
| 7 | Reusable declarative Insight Flows (manual, NL draft, conversation conversion, params, versions, history, sharing) | Done |
| 8 | Ask Schedule Agent (NL draft → edit → preview → save → schedule confirmation) & durable persistent scheduler | Done |
| 9 | Personalized Home dashboard (real KPIs, pinned widgets, reports, schedules, Flows, alerts) & Reports API | Done |
| 10 | AI Models telemetry persistence, real usage charts, host RAM/VRAM readings & admin test | Done |
| 11 | Optional Insight Research (plan-first, internal Hubs + optional web search provider, zero hallucination) | Done (web search requires external keys) |
| 12 | Unit tests, live RBAC/v2 integration tests, typechecks & production builds | Done |
| 13 | Documentation, secret check, Git commits on `feature/insightai-v2` | Done (push checked below) |
