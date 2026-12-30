/**
 * Dataset config: the single place that describes the business data the platform answers
 * questions about. Prompts, the Query Guardian allowlist and intent validation are generated from it.
 * To point the app at a new dataset, add a config here and set DATASET=<id>.
 */

export type FieldType = 'string' | 'number' | 'date' | 'objectId';
export type FieldRole = 'dimension' | 'metric' | 'date' | 'id' | 'system';

import { AsyncLocalStorage } from 'node:async_hooks';

export interface DatasetField {
  name: string;
  type: FieldType;
  role: FieldRole;
  description?: string;
  /** Optional known categorical values, used for deterministic follow-up filters. */
  values?: string[];
  /** Display name, e.g. "Units sold" or "customer segment". Defaults to the field name. */
  label?: string;
  /** Plural for dimensions, e.g. "regions". */
  plural?: string;
  /** Words users say for this field ("sales" for revenue, "segment" for customerSegment). */
  aliases?: string[];
  /** Metrics: how values are shown. currency uses the dataset currency symbol. */
  unit?: 'currency' | 'count' | 'number';
  /** Suffix for count metrics, e.g. "units" or "employees". */
  unitLabel?: string;
}

export interface DatasetCollection {
  description: string;
  fields: DatasetField[];
  /** Field used for time-based analysis. */
  dateField?: string;
}

export interface DatasetIntent {
  id: string;
  description: string;
  /** Extra guidance given to the query agent when the question has this intent. */
  queryHint?: string;
  /** Breakdown intents: the dimension they group by. */
  dimension?: string;
}

export interface DatasetConfig {
  id: string;
  title: string;
  description: string;
  currencySymbol: string;
  primaryCollection: string;
  collections: Record<string, DatasetCollection>;
  intents: DatasetIntent[];
  timeRanges: string[];
  /** Number formatting locale, e.g. "en-IN". */
  locale?: string;
  /** Example questions shown in the UI. */
  sampleQuestions?: string[];
  /** builtin: defined in code; upload: created from a CSV file; atlas: read-only remote collection. */
  source?: 'builtin' | 'upload' | 'sample' | 'atlas';
  /** Database name on Atlas when auto-discovered across multiple databases. */
  atlasDbName?: string;
  importFile?: { path: string; batchId: string; format: string };
}

export const salesDataset: DatasetConfig = {
  id: 'sales',
  title: 'Sales',
  description: 'Monthly sales transactions by region, product, category and customer segment.',
  currencySymbol: '₹',
  primaryCollection: 'sales',
  collections: {
    sales: {
      description: 'One document per sales record.',
      dateField: 'date',
      fields: [
        { name: '_id', type: 'objectId', role: 'id' },
        { name: 'date', type: 'date', role: 'date', description: 'Transaction date' },
        { name: 'region', type: 'string', role: 'dimension', description: 'North, South, East or West', values: ['North', 'South', 'East', 'West'], label: 'region', plural: 'regions', aliases: ['region', 'regions', 'regional'] },
        { name: 'product', type: 'string', role: 'dimension', values: ['Product A', 'Product B', 'Product C', 'Product D'], label: 'product', plural: 'products', aliases: ['product', 'products'] },
        { name: 'category', type: 'string', role: 'dimension', values: ['Electronics', 'Software', 'Services'], label: 'category', plural: 'categories', aliases: ['category', 'categories'] },
        { name: 'customerSegment', type: 'string', role: 'dimension', description: 'Retail, Enterprise or SMB', values: ['Retail', 'Enterprise', 'SMB'], label: 'customer segment', plural: 'segments', aliases: ['customer segments', 'customer segment', 'segments', 'segment'] },
        { name: 'revenue', type: 'number', role: 'metric', label: 'Revenue', unit: 'currency', aliases: ['revenue', 'sales', 'income', 'turnover', 'earnings'] },
        { name: 'unitsSold', type: 'number', role: 'metric', label: 'Units sold', unit: 'count', unitLabel: 'units', aliases: ['units sold', 'units', 'unit', 'quantity', 'volume', 'sold'] },
        { name: 'createdAt', type: 'date', role: 'system' },
        { name: 'updatedAt', type: 'date', role: 'system' },
      ],
    },
  },
  intents: [
    {
      id: 'sales_trend',
      description: 'metric over time',
      queryHint: 'Group by month ({ "$dateToString": { "format": "%Y-%m", "date": "$date" } } as _id), sort by _id ascending, restrict $match to the requested range.',
    },
    {
      id: 'regional_analysis',
      dimension: 'region',
      description: 'metric broken down by region',
      queryHint: 'Group by "$region". Return all regions unless asked for one. Apply any requested time range in $match.',
    },
    {
      id: 'top_products',
      dimension: 'product',
      description: 'ranking of products',
      queryHint: 'Group by "$product", sort the metric descending, and $limit to the requested N (default 5). Apply any requested time range in $match.',
    },
    {
      id: 'category_analysis',
      dimension: 'category',
      description: 'metric broken down by category',
      queryHint: 'Group by "$category". Apply any requested time range in $match.',
    },
    {
      id: 'customer_segment_analysis',
      dimension: 'customerSegment',
      description: 'metric broken down by customer segment',
      queryHint: 'Group by "$customerSegment". Apply any requested time range in $match.',
    },
    {
      id: 'comparison',
      description: 'compare periods',
      queryHint: 'Group by month ({ "$dateToString": { "format": "%Y-%m", "date": "$date" } } as _id), sort ascending, and restrict $match to ONLY the months being compared, using the exact ranges from the TIME RULES.',
    },
    {
      id: 'root_cause_analysis',
      description: 'explain why a metric changed',
      queryHint: 'Group by month (_id = "%Y-%m") with revenue and unitsSold, sort ascending, and restrict $match to the previous month plus the last month (the "last 2 months" range) so two rows come back. Do NOT restrict to a single month.',
    },
    {
      id: 'forecast',
      description: 'project the metric for next month from the monthly trend',
      queryHint: 'Group by month (_id = "%Y-%m") with revenue and unitsSold over the last 12 months, sorted ascending. The forecast itself is calculated by code from these rows.',
    },
    {
      id: 'kpi',
      description: 'single headline number',
      queryHint: 'Use a single { "$group": { "_id": null, ... } } so exactly one row is returned. Apply any requested time range in $match.',
    },
  ],
  timeRanges: ['last_month', 'last_2_months', 'last_3_months', 'last_6_months', 'last_12_months', 'specific_period', 'all_time'],
  locale: 'en-IN',
  source: 'builtin',
  sampleQuestions: [
    'What was total revenue last month?',
    'Show monthly sales for the last 12 months',
    'Which region has the highest sales?',
    'Why did revenue drop in the North region?',
    'Forecast revenue for next month',
    'Show units sold by customer segment',
  ],
};

/**
 * Standard intents for any dataset: trend, comparison, root cause, forecast, total, and one
 * breakdown per dimension. Used by the HR sample and by uploaded CSV datasets.
 */
export function standardIntents(dimensions: Array<{ name: string; label?: string }>, dateField = 'date'): DatasetIntent[] {
  const monthGroup = `{ "$dateToString": { "format": "%Y-%m", "date": "$${dateField}" } }`;
  return [
    { id: 'sales_trend', description: 'metric over time', queryHint: `Group by month (${monthGroup} as _id), sort by _id ascending, restrict $match to the requested range.` },
    ...dimensions.map((d) => ({
      id: `${d.name}_analysis`,
      dimension: d.name,
      description: `metric broken down by ${d.label ?? d.name}`,
      queryHint: `Group by "$${d.name}". Sort the metric descending. Apply any requested time range in $match.`,
    })),
    { id: 'comparison', description: 'compare periods', queryHint: 'Group by month, sort ascending, and restrict $match to ONLY the months being compared.' },
    { id: 'root_cause_analysis', description: 'explain why a metric changed', queryHint: 'Group by month with every metric, restricted to the "last 2 months" range so two rows come back.' },
    { id: 'forecast', description: 'project the metric for next month from the monthly trend', queryHint: 'Group by month over the last 12 months, sorted ascending.' },
    { id: 'kpi', description: 'single headline number', queryHint: 'Use a single { "$group": { "_id": null, ... } } so exactly one row is returned.' },
  ];
}

export const STANDARD_TIME_RANGES = ['last_month', 'last_2_months', 'last_3_months', 'last_6_months', 'last_12_months', 'specific_period', 'all_time'];

const datasetScope = new AsyncLocalStorage<DatasetConfig>();

export function withDataset<T>(dataset: DatasetConfig, operation: () => T): T {
  return datasetScope.run(dataset, operation);
}

const REGISTRY = new Map<string, DatasetConfig>([[salesDataset.id, salesDataset]]);

let active: DatasetConfig | undefined;
const listeners = new Set<(dataset: DatasetConfig) => void>();

export function getDataset(): DatasetConfig {
  const scoped = datasetScope.getStore();
  if (scoped) return scoped;
  if (!active) {
    const id = process.env.DATASET?.trim() || 'sales';
    const found = REGISTRY.get(id);
    if (!found) {
      throw new Error(`Unknown DATASET "${id}". Available: ${[...REGISTRY.keys()].join(', ')}`);
    }
    active = found;
  }
  return active;
}

/** For tests or programmatic switching. Notifies listeners (caches) when the dataset changes. */
export function setDataset(dataset: DatasetConfig | undefined): void {
  const changed = dataset?.id !== active?.id;
  active = dataset;
  if (changed && dataset) listeners.forEach((listener) => listener(dataset));
}

export function registerDataset(dataset: DatasetConfig): void {
  REGISTRY.set(dataset.id, dataset);
  if (active?.id === dataset.id) active = dataset;
}

export function unregisterDataset(id: string): boolean {
  if (REGISTRY.get(id)?.source !== 'upload') return false;
  REGISTRY.delete(id);
  if (active?.id === id) setDataset(salesDataset);
  return true;
}

export function findDataset(id: string): DatasetConfig | undefined {
  return REGISTRY.get(id);
}

export function listDatasets(): DatasetConfig[] {
  return [...REGISTRY.values()];
}

/** Called whenever the active dataset changes, e.g. to clear caches. Returns an unsubscribe. */
export function onDatasetChange(listener: (dataset: DatasetConfig) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function datasetFieldNames(dataset: DatasetConfig, collection: string): string[] {
  return (dataset.collections[collection]?.fields ?? []).map((f) => f.name);
}

export function metricNames(dataset: DatasetConfig, collection = dataset.primaryCollection): string[] {
  return (dataset.collections[collection]?.fields ?? []).filter((f) => f.role === 'metric').map((f) => f.name);
}

export function dimensionNames(dataset: DatasetConfig, collection = dataset.primaryCollection): string[] {
  return (dataset.collections[collection]?.fields ?? []).filter((f) => f.role === 'dimension').map((f) => f.name);
}
