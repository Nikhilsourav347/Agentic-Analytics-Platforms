import { describe, expect, it } from 'vitest';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { checkResultShape } from '../src/services/analytics/resultShape.js';
import { FakeProvider, llmServiceWith, testConfig } from './helpers/fakes.js';

const months = [
  { _id: '2026-08', revenue: 614440 },
  { _id: '2026-09', revenue: 313508 },
];

describe('checkResultShape', () => {
  it('accepts results that match the intent', () => {
    expect(checkResultShape({ intent: 'kpi', metric: 'revenue' }, [{ _id: null, revenue: 1 }])).toBeUndefined();
    expect(checkResultShape({ intent: 'sales_trend', metric: 'revenue' }, months)).toBeUndefined();
    expect(checkResultShape({ intent: 'regional_analysis', metric: 'revenue' }, [{ _id: 'South', revenue: 1 }], 'Which region has the highest sales?')).toBeUndefined();
  });

  it('flags results that answer a different question', () => {
    expect(checkResultShape({ intent: 'kpi', metric: 'revenue' }, months)).toMatch(/single total/);
    expect(checkResultShape({ intent: 'sales_trend', metric: 'revenue' }, [{ _id: 'South', revenue: 1 }, { _id: 'North', revenue: 2 }])).toMatch(/month-by-month/);
    expect(checkResultShape({ intent: 'regional_analysis', metric: 'revenue' }, [{ _id: 'South', revenue: 1 }], 'Show sales by region')).toMatch(/only 1 row/);
    expect(checkResultShape({ intent: 'top_products', metric: 'unitsSold' }, [{ _id: 'Product A', revenue: 1 }, { _id: 'Product B', revenue: 2 }])).toMatch(/unitsSold/);
  });
});

describe('query agent result-shape repair', () => {
  it('repairs a pipeline whose rows do not fit the intent, then uses the repaired result', async () => {
    let planCalls = 0;
    const provider = new FakeProvider((messages) => {
      const system = messages[0].content;
      if (system.includes('Orchestrator Agent')) return JSON.stringify({ intent: 'kpi', metric: 'revenue', dimensions: [], timeRange: 'last_month' });
      if (system.includes('AnalyticsQueryAgent')) {
        planCalls++;
        const pipeline =
          planCalls === 1
            ? [{ $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, revenue: { $sum: '$revenue' } } }]
            : [{ $group: { _id: null, revenue: { $sum: '$revenue' } } }];
        return JSON.stringify({ collection: 'sales', pipeline, explanation: `plan ${planCalls}` });
      }
      return JSON.stringify({ insight: { summary: 'Total revenue was ₹3,13,508 in 2026-09.' } });
    });
    const mcp = {
      executed: [] as any[][],
      async getSchema() {
        return { collections: [{ name: 'sales', fields: [], dateRange: { field: 'date', min: '2025-10-01T00:00:00.000Z', max: '2026-09-28T00:00:00.000Z' } }] };
      },
      async executeQuery(collection: string, pipeline: any[]) {
        this.executed.push(pipeline);
        const rows = pipeline.find((stage) => stage.$group)?.$group._id === null ? [{ _id: null, revenue: 313508 }] : months;
        return { success: true, collection, rows, data: rows, columns: Object.keys(rows[0]), rowCount: rows.length, executionTimeMs: 1 };
      },
    };

    const res = await runAnalytics({ question: 'What was total revenue last month?', sessionId: `shape-${Date.now()}` }, { llm: llmServiceWith(provider), mcp, config: testConfig({ FAST_PATH: 'false' }) });

    expect(res.success).toBe(true);
    expect(mcp.executed).toHaveLength(3);
    expect(res.data?.rows).toEqual([{ _id: null, revenue: 313508 }]);
    expect(res.visualization?.type).toBe('kpi');
    expect(res.insight?.summary).toBe('Total revenue was ₹3,13,508 in 2026-09.');
    expect(res.trace.find((s) => s.action === 'Check result shape')?.details?.problem).toMatch(/single total/);
    expect(res.trace.find((s) => s.action === 'Repair pipeline')?.source).toBe('repaired');
  });
});
