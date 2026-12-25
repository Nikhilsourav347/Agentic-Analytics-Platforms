import { afterEach, describe, expect, it } from 'vitest';
import { registerDataset, salesDataset, setDataset } from '../src/config/dataset.js';
import { hrDataset } from '../src/config/hrDataset.js';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { QueryGuardian } from '../src/security/queryGuardian.js';
import { classifyByRules } from '../src/services/analytics/ruleClassifier.js';
import { buildCsvDataset, parseCsv, toFieldName } from '../src/services/datasets/csvDataset.js';
import { FakeMCP, llmServiceWith, testConfig } from './helpers/fakes.js';

afterEach(() => setDataset(salesDataset));

const run = (question: string, rows: Record<string, any>[], dataset = hrDataset) =>
  runAnalytics({ question, sessionId: `ds-${Math.random()}` }, { llm: llmServiceWith(undefined), mcp: new FakeMCP(rows), config: testConfig(), dataset });

describe('HR dataset (no HR-specific code)', () => {
  it('classifies HR questions from the dataset vocabulary', () => {
    expect(classifyByRules('Which department has the highest payroll?', hrDataset)?.intent).toMatchObject({ intent: 'department_analysis', metric: 'payroll' });
    expect(classifyByRules('Show monthly overtime for the last 12 months', hrDataset)?.intent).toMatchObject({ intent: 'sales_trend', metric: 'overtimeHours' });
    expect(classifyByRules('Why did hires drop in Sales?', hrDataset)?.intent).toMatchObject({ intent: 'root_cause_analysis', metric: 'hires', filters: { department: 'Sales' } });
  });

  it('answers a breakdown with HR wording, units and a guardian-approved template', async () => {
    setDataset(hrDataset);
    const res = await run('Show payroll by department', [
      { _id: 'Engineering', payroll: 900, hires: 5, overtimeHours: 40 },
      { _id: 'Sales', payroll: 300, hires: 2, overtimeHours: 10 },
    ]);
    expect(res.success).toBe(true);
    expect(res.trace.find((s) => s.action === 'Generate aggregation pipeline')?.source).toBe('template');
    expect(QueryGuardian.validate('hr_monthly', res.query!.pipeline).valid).toBe(true);
    expect(res.insight?.summary).toMatch(/^Engineering led payroll with ₹900, 75\.0% of the ₹1,200 total across all 2 departments/);
    expect(res.visualization?.title).toMatch(/^Payroll by department/);
    expect(res.followUps).toContain('Break Engineering down by location');
  });

  it('formats count metrics with their unit label', async () => {
    setDataset(hrDataset);
    const res = await run('What was total hires last month?', [{ _id: null, payroll: 10, hires: 42, overtimeHours: 7 }]);
    expect(res.insight?.summary).toMatch(/^Total hires was 42 hires/);
  });
});

describe('CSV upload inference', () => {
  const csv = [
    'Order ID,Order Date,Store,Channel,Order Value (₹),Items,Notes',
    ...Array.from({ length: 30 }, (_, i) =>
      [1000 + i, `2026-0${(i % 3) + 7}-${String((i % 27) + 1).padStart(2, '0')}`, ['Koramangala', 'Indiranagar'][i % 2], ['Online', 'Walk-in', 'Phone'][i % 3], `"${(1500 + i * 10).toLocaleString('en-US')}"`, (i % 5) + 1, `note ${i}`].join(',')
    ),
  ].join('\n');

  it('parses quotes, commas and newlines inside quotes', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"\nthere']]);
    expect(toFieldName('Order Value (₹)', new Set())).toBe('orderValue');
  });

  it('infers date, metrics and dimensions, and ignores ids and free text', () => {
    const built = buildCsvDataset('Cafe orders', csv);
    const roles = Object.fromEntries(built.columns.map((c) => [c.field, c.role]));
    expect(roles).toEqual({ orderId: 'ignored', orderDate: 'date', store: 'dimension', channel: 'dimension', orderValue: 'metric', items: 'metric', notes: 'ignored' });
    expect(built.dataset.id).toBe('upload_cafe_orders');
    expect(built.documents[0]).toMatchObject({ orderValue: 1500, items: 1, store: 'Koramangala' });
    expect(built.documents[0].orderDate).toBeInstanceOf(Date);
    const value = built.dataset.collections.upload_cafe_orders.fields.find((f) => f.name === 'orderValue');
    expect(value).toMatchObject({ unit: 'currency', label: 'Order Value' });
    expect(built.dataset.intents.map((i) => i.id)).toContain('store_analysis');
  });

  it('answers questions about the uploaded data end to end', async () => {
    const { dataset } = buildCsvDataset('Cafe orders', csv);
    registerDataset(dataset);
    setDataset(dataset);
    expect(classifyByRules('Which store has the highest order value?', dataset)?.intent).toMatchObject({ intent: 'store_analysis', metric: 'orderValue' });
    const res = await run('Which store has the highest order value?', [{ _id: 'Koramangala', orderValue: 30000, items: 40 }, { _id: 'Indiranagar', orderValue: 20000, items: 30 }], dataset);
    expect(res.success).toBe(true);
    expect(QueryGuardian.validate(dataset.primaryCollection, res.query!.pipeline).valid).toBe(true);
    expect(res.insight?.summary).toMatch(/^Koramangala led order value/);
  });

  it('rejects files it cannot analyze', () => {
    expect(() => buildCsvDataset('x', 'a,b\n1,2\n')).toThrow(/CSV_NO_DATE/);
    expect(() => buildCsvDataset('x', 'when,who\n2026-01-01,a\n2026-01-02,b\n')).toThrow(/CSV_NO_METRIC/);
    expect(() => buildCsvDataset('x', 'only header\n')).toThrow(/CSV_EMPTY/);
  });
});
