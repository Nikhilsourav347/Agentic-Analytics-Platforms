import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import {
  RunEvent,
  RunEventType,
  RunSummary,
  StepLLMUsage,
  StepSource,
  TraceStep,
} from './events.js';
import { runStore } from './runStore.js';

export type EventSink = (event: RunEvent) => void;

export interface StepMeta {
  agent: string;
  action: string;
  tool?: string;
}

/** Handle given to the code running inside a step. */
export interface StepHandle {
  readonly id: string;
  /** Attach key/value details shown in the UI. Merged across calls. */
  detail(values: Record<string, unknown>): void;
  setSource(source: StepSource): void;
  /** Mark the step failed without throwing (e.g. a tool returned success: false). */
  fail(message: string): void;
}

interface Scope {
  tracer: Tracer;
  stepId: string;
}

const scopeStorage = new AsyncLocalStorage<Scope>();

export function newRunId(): string {
  return `run_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

/**
 * Records what each agent really did, with measured timings. Steps nest automatically when a step
 * is started inside another one. Each state change is emitted as a RunEvent.
 */
export class Tracer {
  private steps = new Map<string, TraceStep>();
  private seq = 0;
  private eventSeq = 0;
  private summary: RunSummary;

  constructor(
    public readonly runId: string,
    meta: { question?: string; sessionId?: string } = {},
    private readonly sink: EventSink = (e) => runStore.append(e)
  ) {
    this.summary = {
      runId,
      question: meta.question,
      sessionId: meta.sessionId,
      status: 'running',
      startedAt: Date.now(),
    };
    this.emit('run.started');
  }

  public async step<T>(meta: StepMeta, fn: (step: StepHandle) => Promise<T> | T): Promise<T> {
    const parent = scopeStorage.getStore();
    const step: TraceStep = {
      id: `s${++this.seq}`,
      seq: this.seq,
      parentId: parent && parent.tracer === this ? parent.stepId : undefined,
      agent: meta.agent,
      action: meta.action,
      tool: meta.tool,
      status: 'running',
      startedAt: Date.now(),
      durationMs: 0,
    };
    this.steps.set(step.id, step);
    this.emit('step.started', step);
    const t0 = performance.now();

    const handle: StepHandle = {
      id: step.id,
      detail: (values) => {
        step.details = { ...(step.details ?? {}), ...values };
        this.emit('step.updated', step);
      },
      setSource: (source) => {
        step.source = source;
        this.emit('step.updated', step);
      },
      fail: (message) => {
        step.error = message;
      },
    };

    try {
      const result = await scopeStorage.run({ tracer: this, stepId: step.id }, () => fn(handle));
      const failed = step.error !== undefined;
      this.close(step, t0, failed ? 'failed' : 'completed');
      this.emit(failed ? 'step.failed' : 'step.completed', step);
      return result;
    } catch (err: any) {
      step.error = err?.message ?? String(err);
      this.close(step, t0, 'failed');
      this.emit('step.failed', step);
      throw err;
    }
  }

  /** Called by the LLM client; attributes usage to the step that is currently running. */
  public recordLLM(usage: Omit<StepLLMUsage, 'calls' | 'cachedCalls'> & { cached: boolean }): void {
    const scope = scopeStorage.getStore();
    const step = scope && scope.tracer === this ? this.steps.get(scope.stepId) : undefined;
    if (!step) return;
    const current: StepLLMUsage = step.llm ?? {
      calls: 0,
      cachedCalls: 0,
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: 0,
    };
    step.llm = {
      ...current,
      calls: current.calls + 1,
      cachedCalls: current.cachedCalls + (usage.cached ? 1 : 0),
      promptTokens: current.promptTokens + usage.promptTokens,
      completionTokens: current.completionTokens + usage.completionTokens,
      latencyMs: current.latencyMs + usage.latencyMs,
      provider: usage.provider ?? current.provider,
      model: usage.model ?? current.model,
    };
    this.emit('step.updated', step);
  }

  public recordLLMValidation(content: string, validSchema: boolean): void {
    const scope = scopeStorage.getStore();
    const usage = scope?.tracer === this ? this.steps.get(scope.stepId)?.llm : undefined;
    if (!usage) return;
    let valid = false;
    try { JSON.parse(content); valid = true; } catch { /* Count strict JSON before extracting fenced replies. */ }
    usage.responses = (usage.responses ?? 0) + 1;
    usage.validJson = (usage.validJson ?? 0) + Number(valid);
    usage.validSchema = (usage.validSchema ?? 0) + Number(validSchema);
  }

  public getSteps(): TraceStep[] {
    return [...this.steps.values()].sort((a, b) => a.seq - b.seq).map((s) => ({ ...s }));
  }

  public getSummary(): RunSummary {
    return { ...this.summary };
  }

  public finish(error?: string): void {
    this.summary.endedAt = Date.now();
    this.summary.durationMs = this.summary.endedAt - this.summary.startedAt;
    this.summary.status = error ? 'failed' : 'completed';
    if (error) this.summary.error = error;
    this.emit(error ? 'run.failed' : 'run.completed');
  }

  private close(step: TraceStep, t0: number, status: 'completed' | 'failed'): void {
    step.status = status;
    step.durationMs = Math.max(0, Math.round(performance.now() - t0));
    step.endedAt = Date.now();
  }

  private emit(type: RunEventType, step?: TraceStep): void {
    const event: RunEvent = {
      runId: this.runId,
      seq: ++this.eventSeq,
      ts: Date.now(),
      type,
      // Snapshot so later mutation of the step does not rewrite history in the store.
      step: step ? JSON.parse(JSON.stringify(step)) : undefined,
      run: { ...this.summary },
    };
    this.sink(event);
  }
}

/** The tracer whose step is currently executing, if any. */
export function currentTracer(): Tracer | undefined {
  return scopeStorage.getStore()?.tracer;
}
