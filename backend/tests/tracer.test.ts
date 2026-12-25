import { describe, expect, it } from 'vitest';
import { RunEvent } from '../src/observability/events.js';
import { RunStore } from '../src/observability/runStore.js';
import { Tracer } from '../src/observability/tracer.js';

function setup() {
  const events: RunEvent[] = [];
  const tracer = new Tracer('run_test_0001', { question: 'q' }, (e) => events.push(e));
  return { tracer, events };
}

describe('Tracer', () => {
  it('records nested steps with measured durations', async () => {
    const { tracer } = setup();
    await tracer.step({ agent: 'A', action: 'outer' }, async () => {
      await tracer.step({ agent: 'B', action: 'inner' }, async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    });

    const [outer, inner] = tracer.getSteps();
    expect(inner.parentId).toBe(outer.id);
    expect(outer.parentId).toBeUndefined();
    expect(inner.durationMs).toBeGreaterThanOrEqual(10);
    expect(outer.durationMs).toBeGreaterThanOrEqual(inner.durationMs);
    expect(outer.status).toBe('completed');
  });

  it('emits ordered events with increasing seq', async () => {
    const { tracer, events } = setup();
    await tracer.step({ agent: 'A', action: 'work' }, async (s) => {
      s.setSource('engine');
      s.detail({ rows: 3 });
    });
    tracer.finish();

    expect(events.map((e) => e.type)).toEqual([
      'run.started',
      'step.started',
      'step.updated',
      'step.updated',
      'step.completed',
      'run.completed',
    ]);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(events.at(-1)!.run!.status).toBe('completed');
  });

  it('marks a step failed and rethrows when the callback throws', async () => {
    const { tracer, events } = setup();
    await expect(
      tracer.step({ agent: 'A', action: 'boom' }, async () => {
        throw new Error('nope');
      })
    ).rejects.toThrow('nope');

    const [step] = tracer.getSteps();
    expect(step.status).toBe('failed');
    expect(step.error).toBe('nope');
    expect(events.some((e) => e.type === 'step.failed')).toBe(true);
  });

  it('supports fail() without throwing', async () => {
    const { tracer } = setup();
    const result = await tracer.step({ agent: 'MCP', action: 'query' }, async (s) => {
      s.fail('rejected');
      return 42;
    });
    expect(result).toBe(42);
    expect(tracer.getSteps()[0]).toMatchObject({ status: 'failed', error: 'rejected' });
  });

  it('attributes LLM usage to the running step', async () => {
    const { tracer } = setup();
    await tracer.step({ agent: 'A', action: 'ask' }, async () => {
      tracer.recordLLM({ cached: false, promptTokens: 10, completionTokens: 4, latencyMs: 20, provider: 'groq', model: 'm' });
      tracer.recordLLM({ cached: true, promptTokens: 0, completionTokens: 0, latencyMs: 0 });
    });
    expect(tracer.getSteps()[0].llm).toMatchObject({ calls: 2, cachedCalls: 1, promptTokens: 10, latencyMs: 20, provider: 'groq' });
  });

  it('keeps concurrent steps separate', async () => {
    const { tracer } = setup();
    await Promise.all([
      tracer.step({ agent: 'A', action: 'one' }, async () => {
        await new Promise((r) => setTimeout(r, 5));
        tracer.recordLLM({ cached: false, promptTokens: 1, completionTokens: 1, latencyMs: 1 });
      }),
      tracer.step({ agent: 'B', action: 'two' }, async () => {}),
    ]);
    const [one, two] = tracer.getSteps();
    expect(one.llm?.calls).toBe(1);
    expect(two.llm).toBeUndefined();
  });
});

describe('RunStore', () => {
  it('replays past events and delivers live ones to a subscriber', () => {
    const store = new RunStore();
    const tracer = new Tracer('run_replay_01', {}, (e) => store.append(e));
    const seen: string[] = [];

    store.subscribe('run_replay_01', (e) => seen.push(e.type));
    expect(seen).toEqual(['run.started']);
    tracer.finish();
    expect(seen).toEqual(['run.started', 'run.completed']);
    expect(store.isFinished('run_replay_01')).toBe(true);
  });

  it('lets a client subscribe before the run exists', () => {
    const store = new RunStore();
    const seen: string[] = [];
    store.subscribe('run_early_001', (e) => seen.push(e.type));
    new Tracer('run_early_001', {}, (e) => store.append(e));
    expect(seen).toEqual(['run.started']);
  });

  it('stops delivering after unsubscribe and evicts old unwatched runs', () => {
    const store = new RunStore(2);
    const seen: string[] = [];
    const off = store.subscribe('run_a_000001', (e) => seen.push(e.type));
    off();
    new Tracer('run_a_000001', {}, (e) => store.append(e));
    expect(seen).toEqual([]);

    new Tracer('run_b_000001', {}, (e) => store.append(e));
    new Tracer('run_c_000001', {}, (e) => store.append(e));
    expect(store.getEvents('run_a_000001')).toHaveLength(0);
  });
});
