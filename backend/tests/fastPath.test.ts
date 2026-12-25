import { describe, expect, it } from 'vitest';
import { salesDataset } from '../src/config/dataset.js';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { CachingMCPClient } from '../src/mcp/cachingClient.js';
import { QueryGuardian } from '../src/security/queryGuardian.js';
import { classifyByRules } from '../src/services/analytics/ruleClassifier.js';
import { buildTemplatePlan } from '../src/services/query/queryTemplates.js';
import { buildTimeContext } from '../src/services/query/timeContext.js';
import { FakeMCP, FakeProvider, llmServiceWith, testConfig } from './helpers/fakes.js';

const time = buildTimeContext({ anchor: 'latest-data', dataStart: new Date('2025-10-01'), dataEnd: new Date('2026-09-28') });
const rules = (q: string) => classifyByRules(q, salesDataset)?.intent;

describe('classifyByRules', () => {
  it('classifies clear questions', () => {
    expect(rules('What was total revenue last month?')).toMatchObject({ intent: 'kpi', metric: 'revenue', timeRange: 'last_month', dimensions: [] });
    expect(rules('Show monthly sales for the last 12 months')).toMatchObject({ intent: 'sales_trend', timeRange: 'last_12_months' });
    expect(rules('Which region has the highest sales?')).toMatchObject({ intent: 'regional_analysis', dimensions: ['region'] });
    expect(rules('Show units sold by customer segment')).toMatchObject({ intent: 'customer_segment_analysis', metric: 'unitsSold' });
    expect(rules('Top 3 products by revenue last quarter')).toMatchObject({ intent: 'top_products', timeRange: 'last_3_months' });
    expect(rules('Why did revenue drop in the North region?')).toMatchObject({ intent: 'root_cause_analysis', filters: { region: 'North' }, timeRange: 'last_2_months' });
  });

  it('leaves unclear or unusual questions to the model', () => {
    for (const q of [
      'Show sales by region and product', // two dimensions
      'What was average order value last month?', // average
      'Revenue in August 2026', // named month
      'Compare North vs South revenue', // two filter values
      'Which region is doing best?', // no metric named
      'How is the business doing?',
      'Revenue for the last 5 months', // unsupported range
      'Why?', // nothing to explain
    ]) {
      expect(rules(q), q).toBeUndefined();
    }
  });
});

describe('buildTemplatePlan', () => {
  it('builds guardian-approved pipelines with exact date ranges', () => {
    const plan = buildTemplatePlan(rules('Top 3 products by units last month')!, 'Top 3 products by units last month', salesDataset, time)!;
    expect(plan.supported).toBe(true);
    expect(plan.pipeline).toEqual([
      { $match: { date: { $gte: '2026-09-01T00:00:00.000Z', $lt: '2026-10-01T00:00:00.000Z' } } },
      { $group: { _id: '$product', revenue: { $sum: '$revenue' }, unitsSold: { $sum: '$unitsSold' } } },
      { $sort: { unitsSold: -1 } },
      { $limit: 3 },
    ]);
    expect(QueryGuardian.validate(plan.collection, plan.pipeline).valid).toBe(true);
  });

  it('marks a template unsupported when the question needs something it cannot build', () => {
    const plan = buildTemplatePlan({ intent: 'kpi', metric: 'revenue', timeRange: 'last_month' }, 'What was the average order revenue last month?', salesDataset, time)!;
    expect(plan.supported).toBe(false);
    expect(plan.reason).toMatch(/calculation/);
  });
});

describe('fast path end to end', () => {
  it('answers a clear question with one model call (the summary)', async () => {
    const provider = new FakeProvider(() => JSON.stringify({ insight: { summary: 'Total revenue was ₹70,000 in 2026-09.' } }));
    const mcp = new FakeMCP([{ _id: null, revenue: 70000, unitsSold: 350 }]);
    const res = await runAnalytics({ question: 'What was total revenue last month?', sessionId: `fast-${Date.now()}` }, { llm: llmServiceWith(provider), mcp, config: testConfig() });

    expect(res.success).toBe(true);
    expect(res.metrics.llmCalls).toBe(1);
    expect(res.metrics.fallbackSteps).toBe(0);
    expect(res.trace.find((s) => s.action === 'Classify intent')?.source).toBe('rules');
    expect(res.trace.find((s) => s.action === 'Generate aggregation pipeline')?.source).toBe('template');
    expect(res.insight?.summary).toMatch(/^Total revenue was ₹70,000 in 2026-09/);
  });

  it('still asks the model for questions the rules do not cover', async () => {
    const provider = new FakeProvider((messages) =>
      messages[0].content.includes('Orchestrator Agent')
        ? JSON.stringify({ intent: 'regional_analysis', metric: 'revenue', dimensions: ['region'] })
        : messages[0].content.includes('AnalyticsQueryAgent')
          ? JSON.stringify({ collection: 'sales', pipeline: [{ $group: { _id: '$region', revenue: { $sum: '$revenue' } } }], explanation: 'x' })
          : JSON.stringify({ insight: { summary: 'ok' } })
    );
    const res = await runAnalytics({ question: 'Which region is doing best?', sessionId: `fast2-${Date.now()}` }, {
      llm: llmServiceWith(provider),
      mcp: new FakeMCP([{ _id: 'South', revenue: 2 }, { _id: 'North', revenue: 1 }]),
      config: testConfig(),
    });
    expect(res.trace.find((s) => s.action === 'Classify intent')?.source).toBe('llm');
    // The intent is standard, so the query itself still comes from the template.
    expect(res.trace.find((s) => s.action === 'Generate aggregation pipeline')?.source).toBe('template');
  });
});

describe('CachingMCPClient', () => {
  it('serves repeated schema reads and identical queries from memory', async () => {
    const inner = new FakeMCP();
    let schemaReads = 0;
    const counting = { getSchema: () => (schemaReads++, inner.getSchema()), executeQuery: inner.executeQuery.bind(inner) };
    const cache = new CachingMCPClient(counting, 60_000);

    await cache.getSchema();
    expect((await cache.getSchema()).cached).toBe(true);
    expect(schemaReads).toBe(1);

    const pipeline = [{ $group: { _id: null, revenue: { $sum: '$revenue' } } }];
    expect((await cache.executeQuery('sales', pipeline)).cached).toBeUndefined();
    expect((await cache.executeQuery('sales', pipeline)).cached).toBe(true);
    await cache.executeQuery('sales', [{ $limit: 1 }]);
    expect(inner.executed).toHaveLength(2);
  });

  it('does not cache failures and is disabled with a TTL of 0', async () => {
    let calls = 0;
    const failing = { getSchema: async () => ({ collections: [] }), executeQuery: async () => (calls++, { success: false, error: 'boom' }) };
    const cache = new CachingMCPClient(failing, 60_000);
    await cache.executeQuery('sales', []);
    await cache.executeQuery('sales', []);
    expect(calls).toBe(2);

    const inner = new FakeMCP();
    const off = new CachingMCPClient(inner, 0);
    await off.executeQuery('sales', []);
    await off.executeQuery('sales', []);
    expect(inner.executed).toHaveLength(2);
  });
});
