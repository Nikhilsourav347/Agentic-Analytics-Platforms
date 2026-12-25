/** Mirrors backend/src/observability/events.ts. See docs/realtime-trace.md. */

export type StepStatus = 'running' | 'completed' | 'failed';
export type StepSource = 'llm' | 'repaired' | 'fallback' | 'session' | 'rules' | 'template' | 'cache' | 'user' | 'engine' | 'tool';

export interface StepLLMUsage {
  calls: number;
  cachedCalls: number;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  provider?: string;
  model?: string;
}

export interface TraceStep {
  id: string;
  seq: number;
  parentId?: string;
  agent: string;
  action: string;
  tool?: string;
  status: StepStatus;
  source?: StepSource;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  details?: Record<string, unknown>;
  error?: string;
  llm?: StepLLMUsage;
}

export interface RunSummary {
  runId: string;
  question?: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  error?: string;
}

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
  seq: number;
  ts: number;
  type: RunEventType;
  step?: TraceStep;
  run?: RunSummary;
}

const EVENT_TYPES: RunEventType[] = [
  'run.started',
  'step.started',
  'step.updated',
  'step.completed',
  'step.failed',
  'run.completed',
  'run.failed',
];

export function newRunId(): string {
  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `run_${random}`;
}

/**
 * Open the SSE stream for a run. Safe to call before the run starts: the server replays events
 * and the stream closes itself after run.completed / run.failed. Returns a function that closes it.
 */
export function subscribeToRun(
  baseUrl: string,
  runId: string,
  onEvent: (event: RunEvent) => void,
  onError?: () => void,
  datasetId?: string
): () => void {
  const source = new EventSource(`${baseUrl}/api/analytics/runs/${runId}/stream${datasetId ? '?datasetId=' + encodeURIComponent(datasetId) : ''}`);
  let finished = false;

  for (const type of EVENT_TYPES) {
    source.addEventListener(type, (message) => {
      const event = JSON.parse((message as MessageEvent).data) as RunEvent;
      onEvent(event);
      if (type === 'run.completed' || type === 'run.failed') {
        finished = true;
        source.close();
      }
    });
  }

  // EventSource reconnects on its own; only report when the connection is truly gone.
  source.onerror = () => {
    if (!finished && source.readyState === EventSource.CLOSED) onError?.();
  };

  return () => {
    finished = true;
    source.close();
  };
}

/** Steps grouped by parent, in sequence order. Root steps have no parent. */
export function buildTree(steps: TraceStep[]): Map<string | undefined, TraceStep[]> {
  const tree = new Map<string | undefined, TraceStep[]>();
  for (const step of [...steps].sort((a, b) => a.seq - b.seq)) {
    const key = step.parentId;
    tree.set(key, [...(tree.get(key) ?? []), step]);
  }
  return tree;
}
