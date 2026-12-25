import { describe, expect, it } from 'vitest';
import { salesDataset } from '../src/config/dataset.js';
import { normalizeIntent } from '../src/services/analytics/intentNormalizer.js';

const base = { intent: 'sales_trend', metric: 'revenue', dimensions: ['month'], filters: {}, timeRange: 'last_12_months', requiresComparison: false, requiresRCA: false };

describe('normalizeIntent', () => {
  it('leaves a valid intent unchanged', () => {
    const { intent, corrections } = normalizeIntent(base, salesDataset);
    expect(intent).toEqual(base);
    expect(corrections).toEqual([]);
  });

  it('maps metric, dimension, time-range and filter aliases to dataset names', () => {
    const { intent, corrections } = normalizeIntent(
      { ...base, intent: 'regional_analysis', metric: 'units', dimensions: ['regions'], timeRange: 'last_quarter', filters: { Product: 'product a' } },
      salesDataset
    );
    expect(intent).toMatchObject({ metric: 'unitsSold', dimensions: ['region'], timeRange: 'last_3_months', filters: { product: 'Product A' } });
    expect(corrections.length).toBeGreaterThan(0);
  });

  it('drops unknown metrics, dimensions and filter values instead of passing them on', () => {
    const { intent, corrections } = normalizeIntent(
      { ...base, metric: 'profit', dimensions: ['month', 'salesperson'], timeRange: 'next_week', filters: { region: 'Mars', store: 'X' } },
      salesDataset
    );
    expect(intent).toMatchObject({ metric: 'revenue', dimensions: ['month'], timeRange: 'last_12_months', filters: {} });
    expect(corrections.join(' | ')).toMatch(/profit.*salesperson.*next_week.*Mars.*store/);
  });

  it('keeps flags and dimensions consistent with the intent', () => {
    expect(normalizeIntent({ ...base, intent: 'root_cause_analysis', dimensions: [], timeRange: 'last_12_months' }, salesDataset).intent).toMatchObject({
      requiresRCA: true,
      timeRange: 'last_2_months',
      dimensions: ['month'],
    });
    expect(normalizeIntent({ ...base, intent: 'top_products', dimensions: ['month'] }, salesDataset).intent.dimensions).toEqual(['product']);
    expect(normalizeIntent({ ...base, intent: 'kpi', dimensions: ['month'] }, salesDataset).intent.dimensions).toEqual([]);
    expect(normalizeIntent({ ...base, intent: 'regional_analysis', dimensions: ['region'], requiresRCA: true }, salesDataset).intent.requiresRCA).toBe(false);
  });
});
