/**
 * Trace data model. These shapes are the contract for the live "agent orchestra" view and pop-up:
 * the same TraceStep objects appear in the HTTP response, in the run store, and in the SSE stream.
 */

export type StepStatus = 'running' | 'completed' | 'failed';

/**
 * Where a step's output came from:
 * - llm: produced by the model
 * - repaired: model output after a correction attempt
 * - fallback: deterministic keyword/template fallback (the LLM was unavailable or unusable)
 * - session: derived from earlier turns of the conversation
 * - engine: deterministic computation (evidence engine, chart rules)
 * - tool: result of a tool call (MCP, guardian)
 */
export type StepSource = 'llm' | 'repaired' | 'fallback' | 'session' | 'rules' | 'template' | 'cache' | 'user' | 'engine' | 'tool';

export interface StepLLMUsage {
  calls: number;
  cachedCalls: number;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  provider?: string;
  model?: string;
  responses?: number;
  validJson?: number;
  validSchema?: number;
}

export interface TraceStep {
  id: string;
  seq: number;
  parentId?: string;
  /** Agent or component that owns the step, e.g. "Orchestrator Agent", "Query Guardian", "MCP Server". */
  agent: string;
  action: string;
  tool?: string;
  status: StepStatus;
  source?: StepSource;
  /** Epoch milliseconds. */
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  details?: Record<string, unknown>;
  error?: string;
  llm?: StepLLMUsage;
}

export type RunStatus = 'running' | 'completed' | 'failed';

export type RunEventType =
  | 'run.started'
  | 'step.started'
  | 'step.updated'
  | 'step.completed'
  | 'step.failed'
  | 'run.completed'
  | 'run.failed';

export interface RunEvent {
  runId: string;
  /** Monotonic per run, starting at 1. Lets a client detect gaps or replay from a point. */
  seq: number;
  ts: number;
  type: RunEventType;
  step?: TraceStep;
  run?: RunSummary;
}

export interface RunSummary {
  runId: string;
  sessionId?: string;
  question?: string;
  status: RunStatus;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  error?: string;
}
