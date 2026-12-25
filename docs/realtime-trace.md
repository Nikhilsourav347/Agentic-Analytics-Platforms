# Real-time agent trace (design and contract)

The backend already records every agent action as a measured trace step and publishes it as events.
The "agent orchestra" live view and the step pop-up only need to consume this contract.

## What exists today (backend)

| Piece | File |
|---|---|
| Step and event types | `backend/src/observability/events.ts` |
| Tracer (nesting, timing, LLM usage, events) | `backend/src/observability/tracer.ts` |
| In-memory run store with replay + pub/sub | `backend/src/observability/runStore.ts` |
| HTTP endpoints | `backend/src/routes/analyticsRoutes.ts` |

### Endpoints (all under `/api/analytics`)

| Method | Path | Purpose |
|---|---|---|
| POST | `/query` | Body `{ question, sessionId?, runId? }`. If `runId` (8-64 chars, `[A-Za-z0-9_-]`) is supplied it is used for the run, so the UI can open the stream first. The response contains `runId`, `trace` (all steps) and `metrics`. |
| GET | `/runs/:runId/stream` | Server-Sent Events. Replays past events, then live events, and closes after `run.completed` or `run.failed`. Works if opened before the POST. |
| GET | `/runs/:runId` | Snapshot: run summary and the latest state of every step. Steps exist only in memory, so a run from before a restart returns its stored summary with an empty step list. |
| GET | `/runs` | The 20 most recent runs. Read from MongoDB when connected, otherwise from memory. |

### Event envelope

```json
{ "runId": "run_ab12", "seq": 7, "ts": 1795973644790, "type": "step.completed",
  "step": { "...TraceStep" }, "run": { "...RunSummary" } }
```

Types: `run.started`, `step.started`, `step.updated`, `step.completed`, `step.failed`, `run.completed`, `run.failed`.
Every event carries the full step snapshot, so a client can replace by `step.id` without merging.

### TraceStep fields

`id`, `parentId` (hierarchy for the orchestra layout), `agent`, `action`, `tool`, `status` (`running|completed|failed`),
`source` (`llm`, `repaired`, `fallback`, `session`, `rules`, `template`, `cache`, `user`, `engine`, `tool`; meanings in the badge tooltips), `startedAt`, `endedAt`, `durationMs`, `details`, `error`,
`llm` (`calls`, `cachedCalls`, `promptTokens`, `completionTokens`, `latencyMs`, `provider`, `model`).

## Frontend (built)

| Piece | File |
|---|---|
| SSE subscription, types, tree helper | `frontend/src/services/trace.ts` |
| Hook: `start(runId)` before the POST, `finish(runId, trace)` after | `frontend/src/hooks/useRunTrace.ts` |
| Orchestra view (live-ticking cards, nested by `parentId`, source badges) | `frontend/src/components/trace/AgentOrchestra.tsx` |
| Step pop-up (details, error, LLM usage, final pipeline) | `frontend/src/components/trace/StepDetailModal.tsx` |
| Panel used in Ask AI (live while running, collapsed after) | `frontend/src/components/trace/AgentTracePanel.tsx` |

Flow in `App.tsx`: create `runId`, open the stream, POST `/query` with that `runId`, then replace the streamed steps with the
`trace` in the response so the view is complete even if events were dropped.

Ideas not built yet: a run history browser that reopens a past run's steps (the Ask AI thread covers the current session only), a graph layout instead of the nested list.

## Known limits

- Live trace events are kept in memory for the last 50 runs. Run summaries, audit records and sessions are saved to MongoDB, so they survive a restart; step detail does not.
- Prompts and raw model output are not recorded in steps, on purpose (they can contain data and secrets). Add an opt-in debug flag if the pop-up needs them.
- The stream requires a local session and dataset access. The server scopes replay and live events to the account, selected dataset, and run ID. A revoked session or removed assignment closes delivery.
