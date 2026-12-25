import { describe, expect, it } from 'vitest';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { runStore } from '../src/observability/runStore.js';
import { FakeMCP, FakeProvider, llmServiceWith, testConfig } from './helpers/fakes.js';

const GOOD_PIPELINE = [
  { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, revenue: { $sum: '$revenue' } } },
  { $sort: { _id: 1 } },
];

/** Scripted model: answers each agent by recognising its system prompt. */
function scriptedModel(overrides: { plan?: any; summary?: string } = {}) {
  return new FakeProvider((messages) => {
    const system = messages[0].content;
    if (system.includes('Orchestrator Agent')) {
      return JSON.stringify({ intent: 'sales_trend', metric: 'revenue', dimensions: ['month'], timeRange: 'last_12_months' });
    }
    if (system.includes('AnalyticsQueryAgent')) {
      return JSON.stringify(overrides.plan ?? { collection: 'sales', pipeline: GOOD_PIPELINE, explanation: 'monthly revenue' });
    }
    return JSON.stringify({ insight: { summary: overrides.summary ?? 'Revenue fell across the last three months.' } });
  });
}

/** The all-model path (FAST_PATH=false): every step is planned by the model. */
const modelPath = (env: Record<string, string> = {}) => testConfig({ FAST_PATH: 'false', ...env });

let counter = 0;
const params = (question: string) => ({ question, sessionId: `test-session-${++counter}` });

describe('runAnalytics', () => {
  it('runs the full pipeline through the LLM and reports real sources, timings and usage', async () => {
    const provider = scriptedModel();
    const mcp = new FakeMCP();
    const res = await runAnalytics(params('Show monthly sales for the last 12 months'), {
      llm: llmServiceWith(provider),
      mcp,
      config: modelPath(),
    });

    expect(res.success).toBe(true);
    expect(res.visualization?.type).toBe('line');
    // "three months" is a spelled-out quantity that cannot be verified, so the engine summary wins.
    expect(res.insight?.summary).not.toBe('Revenue fell across the last three months.');
    expect(res.insight?.summary).toMatch(/^Revenue totalled ₹/);
    expect(res.insight?.kpis.length).toBeGreaterThan(0);
    const summaryStep = res.trace.find((s) => s.action === 'Write insight summary')!;
    expect(summaryStep.source).toBe('engine');
    expect(summaryStep.details?.rejectedLLMSummary).toMatch(/spelled-out quantity/);
    expect(mcp.executed[0].collection).toBe('sales');

    const bySource = (agent: string, action: string) =>
      res.trace.find((s) => s.agent === agent && s.action === action);
    expect(bySource('Orchestrator Agent', 'Classify intent')?.source).toBe('llm');
    expect(bySource('Analytics Query Agent', 'Generate aggregation pipeline')?.source).toBe('llm');
    expect(bySource('Query Guardian', 'Validate pipeline is read-only')?.status).toBe('completed');
    expect(res.metrics.fallbackSteps).toBe(0);
    expect(res.metrics.llmCalls).toBe(3);
    expect(res.metrics.promptTokens).toBe(30);
    expect(res.metrics.mcpCalls).toBe(3);
    expect(res.metrics.mongoExecutionTimeMs).toBe(8);

    // Hierarchy: everything hangs under the orchestrator's root step.
    const root = res.trace.find((s) => s.action === 'Process question')!;
    expect(root.parentId).toBeUndefined();
    expect(res.trace.filter((s) => s.id !== root.id).every((s) => s.parentId)).toBe(true);
  });

  it('gives the query agent exact date ranges anchored to the newest data', async () => {
    const provider = scriptedModel();
    await runAnalytics(params('What was total revenue last month?'), { llm: llmServiceWith(provider), mcp: new FakeMCP(), config: modelPath() });

    const planPrompt = provider.calls.find((m) => m[0].content.includes('AnalyticsQueryAgent'))!;
    expect(planPrompt[0].content).toContain('last month: date >= "2026-09-01T00:00:00.000Z" and date < "2026-10-01T00:00:00.000Z"');
    expect(planPrompt[1].content).toContain('Guidance for intent "kpi"');
  });

  it('never caches query plans, so a rejected plan cannot be replayed', async () => {
    const service = llmServiceWith(scriptedModel(), { LLM_CACHE_TTL_MS: '60000' });
    const run = () => runAnalytics(params('Show monthly sales'), { llm: service, mcp: new FakeMCP(), config: modelPath() });
    await run();
    const second = await run();
    const plan = second.trace.find((s) => s.action === 'Generate aggregation pipeline')!;
    expect(plan.llm?.cachedCalls).toBe(0);
    const intent = second.trace.find((s) => s.action === 'Classify intent')!;
    expect(intent.llm?.cachedCalls).toBe(1);
  });

  it('streams the same run through the run store', async () => {
    const res = await runAnalytics({ ...params('Show monthly sales'), runId: 'run_client_0001' }, {
      llm: llmServiceWith(scriptedModel()),
      mcp: new FakeMCP(),
      config: testConfig(),
    });

    expect(res.runId).toBe('run_client_0001');
    expect(runStore.isFinished('run_client_0001')).toBe(true);
    expect(runStore.getSteps('run_client_0001').map((s) => s.id)).toEqual(res.trace.map((s) => s.id));
  });

  it('uses the keyword fallback and says so when the LLM is disabled', async () => {
    const res = await runAnalytics(params('Show monthly sales for the last 12 months'), {
      llm: llmServiceWith(undefined),
      mcp: new FakeMCP(),
      config: modelPath(),
    });

    expect(res.success).toBe(true);
    expect(res.metrics.llmEnabled).toBe(false);
    expect(res.metrics.fallbackSteps).toBeGreaterThanOrEqual(3);
    expect(res.trace.find((s) => s.action === 'Classify intent')?.details?.llmError).toMatchObject({ kind: 'disabled' });
  });

  it('fails visibly instead of falling back when ALLOW_FALLBACK=false', async () => {
    const res = await runAnalytics(params('Show monthly sales'), {
      llm: llmServiceWith(undefined),
      mcp: new FakeMCP(),
      config: testConfig({ ALLOW_FALLBACK: 'false' }),
    });

    expect(res.success).toBe(false);
    expect(res.error).toMatch(/LLM_FAILED/);
    expect(res.trace.some((s) => s.status === 'failed')).toBe(true);
  });

  it('blocks a write pipeline from the model, repairs it, and never executes the bad one', async () => {
    let planCalls = 0;
    const provider = new FakeProvider((messages) => {
      const system = messages[0].content;
      if (system.includes('Orchestrator Agent')) return JSON.stringify({ intent: 'sales_trend' });
      if (system.includes('AnalyticsQueryAgent')) {
        planCalls++;
        return JSON.stringify(
          planCalls === 1
            ? { collection: 'sales', pipeline: [{ $match: {} }, { $out: 'stolen' }], explanation: 'bad' }
            : { collection: 'sales', pipeline: GOOD_PIPELINE, explanation: 'repaired' }
        );
      }
      return JSON.stringify({ insight: { summary: 'ok' } });
    });
    const mcp = new FakeMCP();
    const res = await runAnalytics(params('Show monthly sales'), { llm: llmServiceWith(provider), mcp, config: modelPath() });

    expect(res.success).toBe(true);
    expect(mcp.executed).toHaveLength(2);
    expect(JSON.stringify(mcp.executed[0].pipeline)).not.toContain('$out');
    const guards = res.trace.filter((s) => s.agent === 'Query Guardian');
    expect(guards.map((g) => g.status)).toEqual(['failed', 'completed']);
    expect(res.trace.find((s) => s.action === 'Repair pipeline')?.source).toBe('repaired');
  });

  it('asks for clarification on ambiguous input without calling the model or database', async () => {
    const provider = scriptedModel();
    const mcp = new FakeMCP();
    const res = await runAnalytics(params('analyze'), { llm: llmServiceWith(provider), mcp, config: testConfig() });

    expect(res.success).toBe(false);
    expect(res.requiresClarification).toBe(true);
    expect(provider.calls).toHaveLength(0);
    expect(mcp.executed).toHaveLength(0);
  });

  it('rejects an invalid intent from the model and falls back to rules', async () => {
    const provider = new FakeProvider((messages) =>
      messages[0].content.includes('Orchestrator Agent')
        ? JSON.stringify({ intent: 'make_coffee' })
        : JSON.stringify({ collection: 'sales', pipeline: GOOD_PIPELINE, explanation: 'x', insight: { summary: 's' } })
    );
    const res = await runAnalytics(params('Show sales by region'), { llm: llmServiceWith(provider), mcp: new FakeMCP(), config: modelPath() });

    const classify = res.trace.find((s) => s.action === 'Classify intent')!;
    expect(classify.source).toBe('fallback');
    expect((classify.details?.llmError as any).kind).toBe('validation');
    expect((res.intent as any).intent).toBe('regional_analysis');
  });
  it('rejects model-written insight numbers that are absent from verified evidence', async () => {
    const provider = new FakeProvider((messages) => {
      const system = messages[0].content;
      if (system.includes('Orchestrator Agent')) {
        return JSON.stringify({ intent: 'root_cause_analysis', metric: 'revenue', dimensions: ['month'], timeRange: 'last_2_months', requiresRCA: true });
      }
      if (system.includes('AnalyticsQueryAgent')) {
        return JSON.stringify({ collection: 'sales', pipeline: GOOD_PIPELINE, explanation: 'two months' });
      }
      return JSON.stringify({ insight: { summary: 'Evidence suggests revenue fell 99% to ₹1, which is a possible contributing factor.' } });
    });

    const res = await runAnalytics(params('Why did revenue decrease?'), {
      llm: llmServiceWith(provider),
      mcp: new FakeMCP(),
      config: testConfig(),
    });

    expect(res.success).toBe(true);
    expect(res.insight?.summary).not.toContain('99%');
    expect(res.insight?.summary).toContain('-22.2%');
    const summaryStep = res.trace.find((step) => step.action === 'Write insight summary')!;
    expect(summaryStep.source).toBe('engine');
    expect(summaryStep.details?.rejectedLLMSummary).toMatch(/not present in verified evidence/);
    const insightPrompt = provider.calls.find((messages) => messages[0].content.includes('VERIFIED EVIDENCE'))!;
    expect(insightPrompt[1].content).toContain('Verified Evidence');
    expect(insightPrompt[1].content).not.toContain('Data Rows');
  });

  it('derives varied follow-ups from session context without exact phrase matching', async () => {
    const sessionId = `followup-${Date.now()}`;
    const deps = { llm: llmServiceWith(undefined), mcp: new FakeMCP(), config: testConfig() };
    await runAnalytics({ question: 'Show sales by region', sessionId }, deps);

    const breakdown = await runAnalytics({ question: 'Break that down by product', sessionId }, deps);
    expect((breakdown.intent as any)).toMatchObject({ intent: 'top_products', metric: 'revenue', dimensions: ['product'] });
    expect(breakdown.trace.find((step) => step.action === 'Classify intent')?.source).toBe('session');

    const metricSwitch = await runAnalytics({ question: 'Use units instead', sessionId }, deps);
    expect((metricSwitch.intent as any)).toMatchObject({ intent: 'top_products', metric: 'unitsSold', dimensions: ['product'] });

    const why = await runAnalytics({ question: 'Why?', sessionId }, deps);
    expect((why.intent as any)).toMatchObject({ intent: 'root_cause_analysis', requiresRCA: true, timeRange: 'last_2_months' });
  });

  it('collects a deterministic supplemental RCA breakdown without another model call', async () => {
    const monthly = [
      { _id: '2026-08', revenue: 1000, unitsSold: 100 },
      { _id: '2026-09', revenue: 700, unitsSold: 70 },
    ];
    const granular = [
      { _id: { month: '2026-08', region: 'North', product: 'A', category: 'Hardware', customerSegment: 'Retail' }, revenue: 600, unitsSold: 60 },
      { _id: { month: '2026-08', region: 'South', product: 'B', category: 'Software', customerSegment: 'Enterprise' }, revenue: 400, unitsSold: 40 },
      { _id: { month: '2026-09', region: 'North', product: 'A', category: 'Hardware', customerSegment: 'Retail' }, revenue: 540, unitsSold: 54 },
      { _id: { month: '2026-09', region: 'South', product: 'B', category: 'Software', customerSegment: 'Enterprise' }, revenue: 160, unitsSold: 16 },
    ];
    const calls: any[][] = [];
    const mcp = {
      async getSchema() {
        return {
          collections: [{
            name: 'sales',
            fields: [{ name: 'date', type: 'date' }],
            dateRange: { field: 'date', min: '2025-10-01T00:00:00.000Z', max: '2026-09-28T00:00:00.000Z' },
          }],
        };
      },
      async executeQuery(collection: string, pipeline: any[]) {
        calls.push(pipeline);
        const detailed = pipeline.some((stage) => stage.$group?._id?.region);
        const rows = detailed ? granular : monthly;
        return { success: true, collection, rows, data: rows, columns: Object.keys(rows[0]), rowCount: rows.length, executionTimeMs: 1 };
      },
    };

    const res = await runAnalytics(params('Why did revenue decrease last month?'), {
      llm: llmServiceWith(undefined),
      mcp,
      config: testConfig(),
    });

    expect(res.success).toBe(true);
    expect(calls).toHaveLength(2);
    expect(res.data?.rows).toEqual(monthly); // chart data stays small
    expect(res.insight?.evidence).toContainEqual(
      expect.objectContaining({ label: 'South Region Decline', change: '-60.0%' })
    );
    expect(res.trace.find((step) => step.action === 'Collect RCA evidence')).toMatchObject({ status: 'completed' });
    expect(res.metrics.llmCalls).toBe(0);
  });

});
