import { DatasetConfig, DatasetField, dimensionNames, metricNames } from '../../config/dataset.js';
import { aliasesOf, dimensionFields, dimensionOfIntent, metricFields, RECORD_COUNT_METRIC } from '../../config/semantics.js';
import { Intent } from '../../types/contracts.js';

/**
 * Makes an intent consistent with the dataset, whoever produced it (model, session or keyword rules).
 * Unknown metrics, dimensions, time ranges and filters are corrected or dropped instead of being
 * passed to the query agent. Every change is reported so the trace shows what was fixed.
 */

const MONTH_ALIASES = new Set(['month', 'months', 'date', 'monthly', 'time']);

/** Field name for something the model wrote ("Units", "customer_segment"), using dataset aliases. */
function lookup(fields: DatasetField[], raw: unknown): string | undefined {
  const k = key(raw);
  const compact = k.replace(/_/g, '');
  const spaced = k.replace(/_/g, ' ');
  return fields.find((f) => f.name.toLowerCase() === compact || aliasesOf(f).some((a) => a === spaced || a.replace(/\s+/g, '') === compact))?.name;
}

const TIME_ALIASES: Record<string, string> = {
  last_1_month: 'last_month',
  previous_month: 'last_month',
  this_month: 'last_month',
  latest_month: 'last_month',
  last_two_months: 'last_2_months',
  last_quarter: 'last_3_months',
  last_three_months: 'last_3_months',
  last_six_months: 'last_6_months',
  last_year: 'last_12_months',
  past_year: 'last_12_months',
  last_twelve_months: 'last_12_months',
  all: 'all_time',
};

const key = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');

export interface NormalizedIntent {
  intent: Intent;
  corrections: string[];
}

export function normalizeIntent(raw: Intent, dataset: DatasetConfig): NormalizedIntent {
  const corrections: string[] = [];
  const metrics = metricNames(dataset);
  const dims = dimensionNames(dataset);
  const fields = dataset.collections[dataset.primaryCollection]?.fields ?? [];

  // Metric
  const aggregation = raw.aggregation === 'count' || (raw.aggregation === 'average' && raw.intent === 'kpi')
    ? raw.aggregation
    : undefined;
  let metric = aggregation === 'count' ? RECORD_COUNT_METRIC : lookup(metricFields(dataset), raw.metric);
  if (!metric || (aggregation !== 'count' && !metrics.includes(metric))) {
    metric = metrics[0] ?? 'revenue';
    corrections.push(`metric "${raw.metric}" is not in the dataset; using "${metric}"`);
  } else if (metric !== raw.metric) {
    corrections.push(`metric "${raw.metric}" mapped to "${metric}"`);
  }

  // Dimensions: known fields plus "month" for time series. Unknown ones are dropped.
  const dimensions: string[] = [];
  for (const d of raw.dimensions ?? []) {
    const mapped = MONTH_ALIASES.has(key(d)) ? 'month' : lookup(dimensionFields(dataset), d);
    if (mapped && (mapped === 'month' || dims.includes(mapped))) {
      if (!dimensions.includes(mapped)) dimensions.push(mapped);
    } else {
      corrections.push(`dropped unknown dimension "${d}"`);
    }
  }

  // Time range
  let timeRange = dataset.timeRanges.includes(raw.timeRange) ? raw.timeRange : TIME_ALIASES[key(raw.timeRange)];
  if (!timeRange || !dataset.timeRanges.includes(timeRange)) {
    timeRange = dataset.timeRanges.includes('last_12_months') ? 'last_12_months' : 'all_time';
    corrections.push(`time range "${raw.timeRange}" is not supported; using "${timeRange}"`);
  }

  // Filters: only known dimension fields, with values matched to the dataset's spelling.
  const filters: Record<string, string> = {};
  for (const [rawField, rawValue] of Object.entries(raw.filters ?? {})) {
    const fieldName = lookup(dimensionFields(dataset), rawField);
    const field = fields.find((f) => f.name === fieldName && f.role === 'dimension');
    if (!field) {
      corrections.push(`dropped filter on unknown field "${rawField}"`);
      continue;
    }
    if (typeof rawValue !== 'string' && typeof rawValue !== 'number') {
      corrections.push(`dropped non-scalar filter on "${rawField}"`);
      continue;
    }
    const value = String(rawValue).trim();
    const known = field.values?.find((v) => v.toLowerCase() === value.toLowerCase());
    if (field.values && !known) {
      corrections.push(`dropped filter ${field.name}="${value}" (not a known value)`);
      continue;
    }
    filters[field.name] = known ?? value;
  }

  // Consistency between intent and the flags/dimensions it implies.
  const intent = raw.intent;
  let requiresRCA = !!raw.requiresRCA;
  let requiresComparison = !!raw.requiresComparison;
  if (intent === 'root_cause_analysis') {
    if (!requiresRCA) corrections.push('root-cause intent implies requiresRCA');
    requiresRCA = true;
    if (!['last_2_months', 'specific_period'].includes(timeRange)) {
      corrections.push(`root-cause analysis compares two months; time range "${timeRange}" changed to "last_2_months"`);
      timeRange = 'last_2_months';
    }
    if (!dimensions.includes('month')) dimensions.unshift('month');
  } else if (requiresRCA && intent !== 'root_cause_analysis') {
    // Only the RCA path can produce contributor evidence; a stray flag would mislead the insight agent.
    corrections.push(`requiresRCA ignored for intent "${intent}"`);
    requiresRCA = false;
  }
  if (intent === 'comparison') {
    requiresComparison = true;
    if (!dimensions.includes('month')) dimensions.unshift('month');
  }
  if (intent === 'forecast') {
    // The projection needs a run of past months, not the single month a question might mention.
    if (!['last_6_months', 'last_12_months', 'all_time'].includes(timeRange)) {
      corrections.push(`forecast uses past months; time range "${timeRange}" changed to "last_12_months"`);
      timeRange = 'last_12_months';
    }
    dimensions.splice(0, dimensions.length, 'month');
  }
  if (intent === 'sales_trend' && !dimensions.includes('month')) {
    dimensions.unshift('month');
  }
  const breakdown = dimensionOfIntent(dataset, intent);
  if (breakdown && !dimensions.includes(breakdown)) {
    corrections.push(`intent "${intent}" groups by "${breakdown}"`);
    dimensions.splice(0, dimensions.length, breakdown);
  }
  if (intent === 'kpi' && dimensions.length > 0) {
    corrections.push('kpi returns one total; dimensions cleared');
    dimensions.length = 0;
  }

  return {
    intent: { intent, metric, dimensions, filters, timeRange, requiresComparison, requiresRCA, ...(aggregation ? { aggregation } : {}) },
    corrections,
  };
}
