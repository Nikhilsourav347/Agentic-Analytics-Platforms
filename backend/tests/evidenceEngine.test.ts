import { describe, expect, it } from 'vitest';
import { EvidenceEngine } from '../src/services/analytics/evidenceEngine.js';

const rcaIntent = { intent: 'root_cause_analysis', requiresRCA: true, metric: 'revenue' };

describe('EvidenceEngine RCA', () => {
  it('computes the overall change from monthly rows without inventing contributors', () => {
    const result = EvidenceEngine.analyzeQueryResult(
      [
        { _id: '2026-08', revenue: 1000 },
        { _id: '2026-09', revenue: 750 },
      ],
      rcaIntent,
      'Why did sales decrease?'
    );

    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0]).toMatchObject({
      label: 'Overall Revenue Change (2026-08 to 2026-09)',
      change: '-25.0%',
      type: 'FACT',
    });
    expect(result.summary).toContain('-25.0%');
    expect(result.summary).not.toMatch(/South|Product A|Electronics/);
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThan(0.8);
  });

  it('computes contributors from granular month and dimension rows', () => {
    const rows = [
      { _id: { month: '2026-08', region: 'North', product: 'Product A', category: 'Hardware', customerSegment: 'Retail' }, revenue: 600 },
      { _id: { month: '2026-08', region: 'South', product: 'Product B', category: 'Software', customerSegment: 'Enterprise' }, revenue: 400 },
      { _id: { month: '2026-09', region: 'North', product: 'Product A', category: 'Hardware', customerSegment: 'Retail' }, revenue: 540 },
      { _id: { month: '2026-09', region: 'South', product: 'Product B', category: 'Software', customerSegment: 'Enterprise' }, revenue: 160 },
    ];
    const result = EvidenceEngine.analyzeQueryResult(rows, rcaIntent, 'Why did revenue decrease?');

    expect(result.evidence[0].change).toBe('-30.0%');
    expect(result.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'South Region Decline', change: '-60.0%', type: 'EVIDENCE' }),
        expect.objectContaining({ label: 'Product B Decline', change: '-60.0%', type: 'POSSIBLE CONTRIBUTION' }),
        expect.objectContaining({ label: 'Software Category Decline', change: '-60.0%', type: 'POSSIBLE CONTRIBUTION' }),
        expect.objectContaining({ label: 'Enterprise Customer Segment Decline', change: '-60.0%', type: 'POSSIBLE CONTRIBUTION' }),
      ])
    );
    expect(result.summary).toContain('South');
    expect(result.summary).toContain('possible contributing factor');
    expect(result.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('uses absolute revenue drop to select the largest observed contributor', () => {
    const rows = [
      { _id: { month: '2026-08', region: 'Large' }, revenue: 1000 },
      { _id: { month: '2026-08', region: 'Small' }, revenue: 100 },
      { _id: { month: '2026-09', region: 'Large' }, revenue: 700 }, // -30%, -300
      { _id: { month: '2026-09', region: 'Small' }, revenue: 20 }, // -80%, -80
    ];
    const result = EvidenceEngine.analyzeQueryResult(rows, rcaIntent, 'Why did revenue decrease?');
    expect(result.evidence).toContainEqual(expect.objectContaining({ label: 'Large Region Decline', change: '-30.0%' }));
  });

  it('returns insufficient evidence for only one period', () => {
    const result = EvidenceEngine.analyzeQueryResult([{ _id: '2026-09', revenue: 750 }], rcaIntent, 'Why?');
    expect(result).toMatchObject({ summary: 'Insufficient evidence to compare periods.', evidence: [], confidence: 0 });
  });

  it('handles a zero previous value without claiming a percentage', () => {
    const result = EvidenceEngine.analyzeQueryResult(
      [
        { _id: '2026-08', revenue: 0 },
        { _id: '2026-09', revenue: 100 },
      ],
      rcaIntent,
      'Why did revenue change?'
    );
    expect(result.evidence[0].change).toBe('N/A');
    expect(result.confidence).toBeLessThan(0.5);
  });
});

describe('EvidenceEngine grounding', () => {
  const evidence = [
    { label: 'Overall Revenue Change (2026-08 to 2026-09)', change: '-25.0%', type: 'FACT' as const, value: '₹750 (prev ₹1,000)' },
  ];

  it('accepts summaries whose percentages and currency values appear in evidence', () => {
    expect(EvidenceEngine.isSummaryGrounded('Evidence suggests revenue changed -25.0%, from ₹1,000 to ₹750.', evidence)).toBe(true);
  });

  it('rejects an invented percentage or currency value', () => {
    expect(EvidenceEngine.isSummaryGrounded('Revenue fell 31% to ₹690.', evidence)).toBe(false);
  });
});

describe('EvidenceEngine default analysis', () => {
  it('uses returned data and derives a non-constant coverage score', () => {
    const one = EvidenceEngine.analyzeQueryResult(
      [
        { _id: 'North', revenue: 100 },
        { _id: 'South', revenue: 80 },
      ],
      { intent: 'regional_analysis' }
    );
    const four = EvidenceEngine.analyzeQueryResult(
      [
        { _id: 'North', revenue: 100 },
        { _id: 'South', revenue: 80 },
        { _id: 'East', revenue: 70 },
        { _id: 'West', revenue: 60 },
      ],
      { intent: 'regional_analysis' }
    );
    expect(one.evidence[0].value).toBe('₹100');
    expect(one.confidence).not.toBe(0.95);
    expect(four.confidence).toBeGreaterThan(one.confidence);
  });

  it('summarizes a single total row with the period and companion metrics', () => {
    const result = EvidenceEngine.analyzeQueryResult(
      [{ _id: null, revenue: 313508, unitsSold: 420 }],
      { intent: 'kpi', metric: 'revenue' },
      'What was total revenue last month?',
      { periodLabel: '2026-09' }
    );
    expect(result.summary).toBe('Total revenue was ₹3,13,508 in 2026-09, and total units sold was 420 units.');
    expect(result.summary).not.toContain('"result"');
    expect(result.kpis.map((k) => k.value)).toEqual(['₹3,13,508', '420 units']);
  });

  it('describes a monthly trend by total, peak, low and latest change, not by "first ranked" row', () => {
    const result = EvidenceEngine.analyzeQueryResult(
      [
        { _id: '2026-07', revenue: 100000 },
        { _id: '2026-08', revenue: 160000 },
        { _id: '2026-09', revenue: 120000 },
      ],
      { intent: 'sales_trend', metric: 'revenue' },
      'Show monthly sales'
    );
    expect(result.summary).toBe(
      'Revenue totalled ₹3,80,000 across 3 months (2026-07 to 2026-09). It peaked in 2026-08 at ₹1,60,000 and was lowest in 2026-07 at ₹1,00,000. 2026-09 came in at ₹1,20,000, -25.0% versus 2026-08.'
    );
    expect(result.kpis[1]).toMatchObject({ value: '₹1,20,000', change: '-25.0%' });
    expect(EvidenceEngine.checkSummary(result.summary, result.evidence)).toBeUndefined();
  });

  it('ranks a breakdown by value even when rows arrive unsorted, with shares of the total', () => {
    const result = EvidenceEngine.analyzeQueryResult(
      [
        { _id: 'Product B', unitsSold: 50 },
        { _id: 'Product A', unitsSold: 150 },
        { _id: 'Product C', unitsSold: 100 },
      ],
      { intent: 'top_products', metric: 'unitsSold' },
      'Top products by units',
      { periodLabel: '2026-09' }
    );
    expect(result.summary).toBe(
      'Product A led units sold in 2026-09 with 150 units, 50.0% of the 300 units total across all 3 products. Product C was second with 100 units. Product B was lowest with 50 units (16.7%).'
    );
    expect(result.kpis.find((k) => k.label === 'Top product')?.value).toBe('Product A');
    expect(EvidenceEngine.checkSummary(result.summary, result.evidence)).toBeUndefined();
  });

  it('says totals cover only the shown rows when the pipeline used $limit', () => {
    const result = EvidenceEngine.analyzeQueryResult(
      [
        { _id: 'Product A', revenue: 300 },
        { _id: 'Product B', revenue: 100 },
      ],
      { intent: 'top_products', metric: 'revenue' },
      'Top 2 products',
      { limited: true }
    );
    expect(result.summary).toContain('across the 2 products shown');
  });
});

describe('EvidenceEngine.checkSummary', () => {
  const evidence = [
    { label: '#1 Product A', change: '50.0% share', type: 'FACT' as const, value: '₹1,50,000' },
    { label: '#2 Product C', change: '33.3% share', type: 'FACT' as const, value: '₹1,00,000' },
  ];
  const entities = ['Product A', 'Product B', 'Product C', 'North', 'South'];

  it('accepts natural phrasing built only from evidence facts', () => {
    expect(EvidenceEngine.checkSummary('Product A is the clear leader at ₹1,50,000, half again ahead of Product C.', evidence, entities)).toMatch(/spelled-out/);
    expect(EvidenceEngine.checkSummary('Product A is the clear leader at ₹1,50,000, a 50.0% share, ahead of Product C at ₹1,00,000.', evidence, entities)).toBeUndefined();
  });

  it('rejects entities, numbers and causal claims that the evidence does not support', () => {
    expect(EvidenceEngine.checkSummary('Product B led with ₹1,50,000.', evidence, entities)).toMatch(/Product B/);
    expect(EvidenceEngine.checkSummary('Product A led with ₹2,00,000.', evidence, entities)).toMatch(/currency/);
    expect(EvidenceEngine.checkSummary('Product A led with a 61.0% share.', evidence, entities)).toMatch(/percentage/);
    expect(EvidenceEngine.checkSummary('Product A led because of a campaign.', evidence, entities)).toMatch(/causal/);
  });
});
