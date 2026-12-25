import { RunEvent, RunSummary, TraceStep } from './events.js';

type Listener = (event: RunEvent) => void;

interface RunRecord {
  runId: string;
  summary?: RunSummary;
  events: RunEvent[];
  listeners: Set<Listener>;
  createdAt: number;
  claimed?: boolean;
}

/**
 * In-memory store of recent runs with pub/sub. A client can subscribe to a runId before the run
 * starts (the record is created lazily), then receives replayed past events and live ones.
 */
export class RunStore {
  private runs = new Map<string, RunRecord>();

  constructor(private readonly maxRuns = 50) {}

  private ensure(runId: string): RunRecord {
    let record = this.runs.get(runId);
    if (!record) {
      record = { runId, events: [], listeners: new Set(), createdAt: Date.now() };
      this.runs.set(runId, record);
      this.evict();
    }
    return record;
  }

  private evict(): void {
    if (this.runs.size <= this.maxRuns) return;
    for (const [id, record] of this.runs) {
      if (this.runs.size <= this.maxRuns) break;
      // Never drop a run that someone is still watching.
      if (record.listeners.size === 0) this.runs.delete(id);
    }
  }

  public claim(runId: string): boolean {
    const record = this.ensure(runId);
    if (record.claimed || record.summary) return false;
    record.claimed = true;
    return true;
  }

  public append(event: RunEvent): void {
    const record = this.ensure(event.runId);
    record.events.push(event);
    if (event.run) record.summary = event.run;
    for (const listener of [...record.listeners]) {
      try {
        listener(event);
      } catch {
        // A broken subscriber must not break the run.
      }
    }
  }

  /** Replays existing events to the listener, then delivers new ones. Returns an unsubscribe function. */
  public subscribe(runId: string, listener: Listener): () => void {
    const record = this.ensure(runId);
    for (const event of record.events) listener(event);
    record.listeners.add(listener);
    return () => {
      record.listeners.delete(listener);
    };
  }

  public getEvents(runId: string): RunEvent[] {
    return this.runs.get(runId)?.events ?? [];
  }

  public getSummary(runId: string): RunSummary | undefined {
    return this.runs.get(runId)?.summary;
  }

  /** Latest state of every step in a run, ordered by sequence. */
  public getSteps(runId: string): TraceStep[] {
    const latest = new Map<string, TraceStep>();
    for (const event of this.getEvents(runId)) {
      if (event.step) latest.set(event.step.id, event.step);
    }
    return [...latest.values()].sort((a, b) => a.seq - b.seq);
  }

  public isFinished(runId: string): boolean {
    const status = this.getSummary(runId)?.status;
    return status === 'completed' || status === 'failed';
  }

  public list(limit = 20): RunSummary[] {
    return [...this.runs.values()]
      .map((r) => r.summary)
      .filter((s): s is RunSummary => !!s)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, limit);
  }
}

export const runStore = new RunStore();
