import { DatasetConfig, dimensionNames, metricNames } from '../../config/dataset.js';
import { asksUnsupported } from '../analytics/ruleClassifier.js';
import { dimensionOfIntent } from '../../config/semantics.js';
import { resolveRange, TimeContext } from './timeContext.js';

/**
 * Builds the aggregation pipeline for standard intents directly from the intent, without a model
 * call. The pipeline still goes through the Query Guardian and the result-shape check like any
 * model-written one.
 *
 * `supported` is false when the question asks for something the template cannot express (an
 * average, a threshold, a named month...). The query agent then asks the model, and only uses the
 * template as a fallback if the model fails.
 */

export interface TemplatePlan {
  collection: string;
  pipeline: Record<string, any>[];
  explanation: string;
  supported: boolean;
  /** Why the template is not a confident answer, when supported is false. */
  reason?: string;
}

const MONTHLY = new Set(['sales_trend', 'comparison', 'root_cause_analysis', 'forecast']);

function topN(question: string): number | undefined {
  if (/\b(highest|lowest|largest|smallest|most|least)\b/i.test(question)) return 1;
  const match = question.toLowerCase().match(/\b(?:top|best|bottom|worst)\s+(\d{1,2})\b/);
  if (match) return Number(match[1]);
  return /\btop [a-z]+s?\b/i.test(question) && !/\btop \d/.test(question) ? 5 : undefined;
}

export function buildTemplatePlan(
  intent: { intent?: string; metric?: string; dimensions?: string[]; filters?: Record<string, unknown>; timeRange?: string },
  question: string,
  dataset: DatasetConfig,
  time: TimeContext
): TemplatePlan | undefined {
  const collection = dataset.primaryCollection;
  const config = dataset.collections[collection];
  const dateField = config?.dateField;
  const name = intent.intent ?? '';
  const breakdown = dimensionOfIntent(dataset, name);
  if (!config || !dateField || (!MONTHLY.has(name) && !breakdown && name !== 'kpi')) return undefined;

  const metrics = metricNames(dataset);
  const dims = dimensionNames(dataset);
  const reasons: string[] = [];
  if (asksUnsupported(question, dataset)) reasons.push('question asks for a calculation the template does not build');
  if (intent.timeRange === 'specific_period') reasons.push('a specific period needs exact dates from the question');

  // $match: time range plus known scalar filters.
  const match: Record<string, any> = {};
  const range = resolveRange(intent.timeRange, time);
  if (range) match[dateField] = { $gte: range.start, $lt: range.end };
  else if (intent.timeRange !== 'all_time') reasons.push(`time range "${intent.timeRange}" has no fixed bounds`);
  for (const [field, value] of Object.entries(intent.filters ?? {})) {
    if (dims.includes(field) && (typeof value === 'string' || typeof value === 'number')) match[field] = value;
    else reasons.push(`filter "${field}" cannot be templated`);
  }

  // Always return every metric so a follow-up like "use units instead" has the data it needs.
  const sums = Object.fromEntries(metrics.map((m) => [m, { $sum: `$${m}` }]));
  const metric = intent.metric && metrics.includes(intent.metric) ? intent.metric : metrics[0];

  const pipeline: Record<string, any>[] = [];
  if (Object.keys(match).length) pipeline.push({ $match: match });
  let explanation: string;
  if (MONTHLY.has(name)) {
    pipeline.push({ $group: { _id: { $dateToString: { format: '%Y-%m', date: `$${dateField}` } }, ...sums } });
    pipeline.push({ $sort: { _id: 1 } });
    explanation = `Monthly totals of ${metrics.join(' and ')}`;
  } else if (breakdown) {
    pipeline.push({ $group: { _id: `$${breakdown}`, ...sums } });
    pipeline.push({ $sort: { [metric]: /\b(bottom|worst|lowest|smallest|least)\b/i.test(question) ? 1 : -1 } });
    const n = topN(question);
    if (n) pipeline.push({ $limit: n });
    explanation = `${metric} by ${breakdown}${n ? `, top ${n}` : ''}`;
  } else {
    pipeline.push({ $group: { _id: null, ...sums } });
    explanation = `Total ${metrics.join(' and ')}`;
  }
  const scope = [range ? `${range.start.slice(0, 10)} to ${range.end.slice(0, 10)} (exclusive)` : 'all data', ...Object.entries(intent.filters ?? {}).map(([k, v]) => `${k}=${v}`)];
  explanation += `, ${scope.join(', ')}. Built from the intent template.`;

  return { collection, pipeline, explanation, supported: reasons.length === 0, reason: reasons.join('; ') || undefined };
}
