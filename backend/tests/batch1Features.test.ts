import { describe, expect, it } from 'vitest';
import { salesDataset } from '../src/config/dataset.js';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { buildBriefing } from '../src/services/analytics/briefing.js';
import { drillDownTemplate, suggestFollowUps } from '../src/services/analytics/followUps.js';
import { classifyByRules } from '../src/services/analytics/ruleClassifier.js';
import { FakeMCP, llmServiceWith, testConfig } from './helpers/fakes.js';

const regions = [
  { _id: 'South', revenue: 300, unitsSold: 3 },
  { _id: 'North', revenue: 200, unitsSold: 2 },
];

describe('suggestFollowUps', () => {
  it('suggests drilling into the top result and switching metric', () => {
    const out = suggestFollowUps({ intent: 'regional_analysis', metric: 'revenue' }, regions);
    expect(out).toEqual(['Break South down by product', 'Show monthly revenue for South', 'Use units sold instead', 'Show revenue by product']);
    expect(drillDownTemplate({ intent: 'regional_analysis' })).toBe('Break {value} down by product');
    expect(drillDownTemplate({ intent: 'sales_trend' })).toBeUndefined();
  });

  it('suggests a root-cause question after a falling trend', () => {
    const out = suggestFollowUps({ intent: 'sales_trend', metric: 'revenue' }, [{ _id: '2026-08' }, { _id: '2026-09' }], [
      { label: 'Latest Month (2026-09) vs 2026-08', change: '-49.0%' },
    ]);
    expect(out[0]).toBe('Why did revenue drop last month?');
  });

  it('only suggests questions that need no model call to classify (without session context)', () => {
    const standalone = [
      'Show monthly revenue for South',
      'Show revenue by product',
      'Why did revenue drop last month?',
      'Show revenue by region last month',
      'Top 3 products by revenue last month',
      'Show monthly revenue for the last 12 months',
      'Why did revenue drop for the South region?',
      'Why did revenue drop for Product A?',
      'Break South down by product',
    ];
    for (const q of standalone) expect(classifyByRules(q, salesDataset), q).toBeDefined();
    expect(classifyByRules('Break South down by product', salesDataset)?.intent).toMatchObject({ intent: 'top_products', filters: { region: 'South' } });
  });
});

describe('drill-down follow-up in a session', () => {
  it('filters to the clicked value and groups by the next dimension', async () => {
    const sessionId = `drill-${Date.now()}`;
    const deps = { llm: llmServiceWith(undefined), mcp: new FakeMCP(regions), config: testConfig() };
    const first = await runAnalytics({ question: 'Show revenue by region', sessionId }, deps);
    expect(first.drillDown).toBe('Break {value} down by product');
    const drill = await runAnalytics({ question: 'Break South down by product', sessionId }, deps);
    expect(drill.intent).toMatchObject({ intent: 'top_products', dimensions: ['product'], filters: { region: 'South' } });
  });
});

describe('buildBriefing', () => {
  it('reports the overall change and the largest decline and gain', async () => {
    const rows = [
      { _id: { month: '2026-08', region: 'South', product: 'Product A', category: 'Electronics', customerSegment: 'Retail' }, revenue: 600 },
      { _id: { month: '2026-08', region: 'West', product: 'Product B', category: 'Software', customerSegment: 'SMB' }, revenue: 400 },
      { _id: { month: '2026-09', region: 'South', product: 'Product A', category: 'Electronics', customerSegment: 'Retail' }, revenue: 300 },
      { _id: { month: '2026-09', region: 'West', product: 'Product B', category: 'Software', customerSegment: 'SMB' }, revenue: 500 },
    ];
    const briefing = await buildBriefing(new FakeMCP(rows), salesDataset, testConfig());
    expect(briefing?.period).toEqual({ previous: '2026-08', current: '2026-09' });
    const [overall, ...rest] = briefing!.cards;
    expect(overall).toMatchObject({ kind: 'overall', change: '-20.0%', question: 'Why did revenue drop last month?' });
    expect(rest.find((c) => c.kind === 'decline')).toMatchObject({ title: 'South region down 50.0%', question: 'Why did revenue drop for the South region?' });
    expect(rest.find((c) => c.kind === 'gain')).toMatchObject({ change: '+25.0%' });
    for (const card of briefing!.cards) expect(classifyByRules(card.question, salesDataset), card.question).toBeDefined();
  });
});

describe('agent model routing', () => {
  it('keeps a missing model error on the requested role', async () => {
    const { LLMError } = await import('../src/services/llm/provider.js');
    const { z } = await import('zod');
    const seen: string[] = [];
    const provider = {
      name: 'fake', model: 'planner',
      async chat(request: { role?: string }): Promise<never> {
        seen.push(request.role ?? '');
        throw new LLMError('missing_model', 'model does not exist', 404);
      },
      async ping() { return { ok: true }; },
    };
    const { LLMService } = await import('../src/services/llm/llmService.js');
    const client = new LLMService(provider, testConfig().llm).createClient();
    const result = await client.generateObject({ label: 't', system: 's', user: 'u', schema: z.object({ ok: z.boolean() }), role: 'insights' });
    expect(result).toMatchObject({ ok: false, error: { kind: 'missing_model' } });
    expect(seen).toEqual(['insights']);
  });
});

describe('filtered answers', () => {
  it('states the filter in the summary and evidence, and keeps it in follow-ups', async () => {
    const res = await runAnalytics({ question: 'Show monthly revenue for South', sessionId: `scope-${Date.now()}` }, {
      llm: llmServiceWith(undefined),
      mcp: new FakeMCP(),
      config: testConfig(),
    });
    expect(res.intent).toMatchObject({ filters: { region: 'South' } });
    expect(res.insight?.summary).toMatch(/^For South: revenue totalled/);
    expect(res.insight?.evidence[0]).toMatchObject({ label: 'Scope', value: 'region = South' });
    expect(res.followUps[0]).toBe('Why did revenue drop for South?');
    for (const q of res.followUps.filter((f) => !f.startsWith('Use '))) expect(classifyByRules(q, salesDataset)?.intent.filters, q).toEqual({ region: 'South' });
  });
});
