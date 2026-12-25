import { describe, expect, it } from 'vitest';
import { salesDataset } from '../src/config/dataset.js';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { EvidenceEngine } from '../src/services/analytics/evidenceEngine.js';
import { classifyByRules } from '../src/services/analytics/ruleClassifier.js';
import { describePipeline } from '../src/services/query/describePipeline.js';
import { compactSchema } from '../src/prompts/query-agent.prompt.js';
import { FakeMCP, llmServiceWith, testConfig } from './helpers/fakes.js';

const linear = [100, 110, 120, 130].map((revenue, i) => ({ _id: `2026-0${i + 6}`, revenue }));

describe('forecast', () => {
  it('projects a straight-line trend one month ahead with a range', () => {
    const result = EvidenceEngine.analyzeQueryResult(linear, { intent: 'forecast', metric: 'revenue' });
    expect(result.forecast).toMatchObject({ month: '2026-10', value: 140, low: 140, high: 140, basedOnMonths: 4 });
    expect(result.summary).toMatch(/^Revenue for 2026-10 is projected at about ₹140/);
    expect(EvidenceEngine.checkSummary(result.summary, result.evidence)).toBeUndefined();
  });

  it('refuses to forecast from fewer than 3 months', () => {
    const result = EvidenceEngine.analyzeQueryResult(linear.slice(0, 2), { intent: 'forecast', metric: 'revenue' });
    expect(result.evidence).toEqual([]);
    expect(result.summary).toMatch(/at least 3 months/);
  });

  it('classifies forecast questions and adds the projected month to the chart', async () => {
    expect(classifyByRules('Forecast revenue for next month', salesDataset)?.intent).toMatchObject({ intent: 'forecast', timeRange: 'last_12_months' });
    expect(classifyByRules('What will revenue be next month?', salesDataset)?.intent.intent).toBe('forecast');

    const res = await runAnalytics({ question: 'Forecast revenue for next month', sessionId: `fc-${Date.now()}` }, {
      llm: llmServiceWith(undefined),
      mcp: new FakeMCP(linear),
      config: testConfig(),
    });
    expect(res.visualization?.type).toBe('line');
    const rows = res.data!.rows;
    expect(rows[rows.length - 1]).toMatchObject({ _id: '2026-10', forecast: 140, isForecast: true });
    expect(rows[rows.length - 2]).toMatchObject({ revenue: 130, forecast: 130 });
    expect(res.insight?.forecast?.value).toBe(140);
  });
});

describe('describePipeline', () => {
  it('explains each stage in plain English', () => {
    expect(
      describePipeline([
        { $match: { date: { $gte: '2026-09-01T00:00:00.000Z', $lt: '2026-10-01T00:00:00.000Z' }, region: 'South' } },
        { $group: { _id: '$product', revenue: { $sum: '$revenue' } } },
        { $sort: { revenue: -1 } },
        { $limit: 3 },
      ])
    ).toEqual([
      'Keep records where date from 2026-09-01 up to (not including) 2026-10-01, and region is "South".',
      'For each product, calculate total revenue.',
      'Sort by revenue (highest first).',
      'Keep only the first 3 rows.',
    ]);
    expect(describePipeline([{ $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, n: { $sum: 1 } } }])[0]).toBe(
      'For each month, calculate the number of records (as "n").'
    );
  });

  it('is returned with every answer', async () => {
    const res = await runAnalytics({ question: 'Show revenue by region', sessionId: `d-${Date.now()}` }, { llm: llmServiceWith(undefined), mcp: new FakeMCP(), config: testConfig() });
    expect(res.query?.description?.length).toBeGreaterThan(0);
  });
});

describe('edited pipeline re-run', () => {
  it('runs the edited pipeline with the given intent and marks the step as user-edited', async () => {
    const mcp = new FakeMCP([{ _id: 'South', revenue: 5 }, { _id: 'North', revenue: 3 }]);
    const pipeline = [{ $group: { _id: '$region', revenue: { $sum: '$revenue' } } }, { $sort: { revenue: -1 } }];
    const res = await runAnalytics(
      { question: 'Show revenue by region', sessionId: `e-${Date.now()}`, pipeline, intent: { intent: 'regional_analysis', metric: 'revenue', dimensions: ['region'] } },
      { llm: llmServiceWith(undefined), mcp, config: testConfig() }
    );
    expect(res.success).toBe(true);
    expect(mcp.executed[0].pipeline.slice(0, 2)).toEqual(pipeline);
    expect(res.trace.find((s) => s.action === 'Generate aggregation pipeline')?.source).toBe('user');
    expect(res.trace.find((s) => s.action === 'Classify intent')).toBeUndefined();
  });

  it('rejects an edited write stage without trying to repair it', async () => {
    const mcp = new FakeMCP();
    const res = await runAnalytics(
      { question: 'x revenue', sessionId: `e2-${Date.now()}`, pipeline: [{ $out: 'stolen' }], intent: { intent: 'kpi', metric: 'revenue' } },
      { llm: llmServiceWith(undefined), mcp, config: testConfig() }
    );
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/SECURITY_REJECTION/);
    expect(mcp.executed).toHaveLength(0);
    expect(res.trace.find((s) => s.action === 'Repair pipeline')).toBeUndefined();
  });
});

describe('compactSchema', () => {
  it('summarizes the schema in one line', () => {
    expect(
      compactSchema({ collections: [{ name: 'sales', fields: [{ name: '_id', type: 'objectId' }, { name: 'revenue', type: 'number' }], dateRange: { field: 'date', min: '2025-10-01T00:00:00.000Z', max: '2026-09-28T00:00:00.000Z' } }] })
    ).toBe('sales (revenue:number; date from 2025-10-01 to 2026-09-28)');
  });
});
