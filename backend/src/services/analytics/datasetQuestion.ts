import { DatasetConfig } from '../../config/dataset.js';
import { aliasesOf, breakdownIntentFor, dimensionFields, metricFields, metricInText, RECORD_COUNT_METRIC, wordPattern } from '../../config/semantics.js';
import { Intent } from '../../types/contracts.js';
import { SPECIFIC_PERIOD, timeRangeOf } from './ruleClassifier.js';

function removePhrase(text: string, phrase: string): string {
  return text.replace(new RegExp(wordPattern(phrase).source, 'gi'), ' ');
}

/** Known categorical values are question terms even if the user never names their column. */
export function questionScope(question: string, dataset: DatasetConfig) {
  const fields = dimensionFields(dataset);
  const filters: Record<string, string> = {};
  let ambiguous = false;
  let rest = question;
  for (const field of fields) {
    let remaining = question;
    const hits: string[] = [];
    const values = [...(field.values ?? [])].sort((a, b) => b.length - a.length);
    for (const value of values) {
      if (!value || !wordPattern(value).test(remaining)) continue;
      if (!hits.some((hit) => hit.toLowerCase() === value.toLowerCase())) hits.push(value);
      remaining = removePhrase(remaining, value);
      rest = removePhrase(rest, value);
    }
    if (hits.length > 1) ambiguous = true;
    if (hits.length === 1) filters[field.name] = hits[0];
  }

  const dimensions = fields
    .filter((field) => !(field.name in filters) && aliasesOf(field).some((alias) => wordPattern(alias).test(rest)))
    .map((field) => field.name);
  const unknownFilter = rest.match(/\b(?:for|via)\s+(?:the\s+)?(?!\b(?:the|each|every|all|this|that|total|last|past|previous|next|overall|ever|by|for|during|in|and|using)\b)([a-z][\w-]*)/i);
  const vocabulary = [...metricFields(dataset), ...fields].flatMap(aliasesOf);
  const unmapped = rest
    .replace(/\b(?:CSV|JSON|XLSX|AI|KPI|YTD|MTD|QTD|YOY|USD|INR|EUR|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g, ' ');
  // Preserve acronyms that may be exact category values, including when a question also names a metric.
  const acronym = /[a-z]/.test(question) && unmapped.match(/\b[A-Z][A-Z0-9]{1,}\b/g)
    ?.find((value) => !vocabulary.some((alias) => alias.split(/\s+/).includes(value.toLowerCase())) &&
      !/^(SHOW|WHAT|HOW|TOTAL|TOP|LAST|BY|FOR|IN|OF|THE|ME|ALL|AND|WAS|IS|AVG|COUNT|VS|GIVE|WHY|MONTH|MONTHLY|RECORDS|ROWS|ORDERS|PAYMENT|METHOD)$/.test(value));
  const paymentWithoutField = !Object.keys(filters).length && /\bpayments?\b/i.test(rest) &&
    ![...fields, ...metricFields(dataset)].some((field) => /\bpayments?\b/i.test(aliasesOf(field).join(' ')));
  return { filters, dimensions, rest, ambiguous, unmatched: !!acronym || paymentWithoutField || (!!unknownFilter && !SPECIFIC_PERIOD.test(rest)) };
}

const COUNT = /\b(?:how many|count(?: of)?|number of)\s+(?:(?:matching|sales|payment)\s+)?(?:records|rows|orders?|transactions?|payments?)\b/i;
const AVERAGE = /\b(?:average|avg|mean)\b/i;
const MONTHLY_TREND = /\b(?:monthly|trend|over time|(?:by|each|per) month)\b/gi;

export function classifyDatasetQuestion(
  question: string,
  dataset: DatasetConfig,
  scope: ReturnType<typeof questionScope>
): Intent | undefined {
  if (scope.ambiguous || scope.unmatched || scope.dimensions.length > 1) return undefined;
  const metric = metricInText(dataset, scope.rest);
  const hasFilter = Object.keys(scope.filters).length > 0;
  let remainder = scope.rest.toLowerCase();
  const time = timeRangeOf(remainder);
  if (SPECIFIC_PERIOD.test(remainder) || (time.phrase && !time.range)) return undefined;
  if (time.phrase) remainder = removePhrase(remainder, time.phrase);
  const withoutTrend = remainder.replace(MONTHLY_TREND, ' ');
  const monthly = withoutTrend !== remainder;
  remainder = withoutTrend;
  remainder = remainder.replace(/\b(?:the )?(?:last|past|previous) (?:\d+|\w+) months?\b|\b(?:this|latest|previous|past) month\b/g, ' ');
  for (const field of [...metricFields(dataset), ...dimensionFields(dataset)]) {
    for (const alias of aliasesOf(field)) remainder = removePhrase(remainder, alias);
  }
  remainder = remainder.replace(/[^\p{L}\d]+/gu, ' ').trim();
  const extra = remainder.replace(/\b(?:what|is|are|was|were|how|many|show|give|find|list|me|the|a|an|all|matching|please|total|amount|sum|data|details|of|for|in|with|via|using|paid|and|by|across|grouped|count|number|average|avg|mean|order|orders|payment|payments|transaction|transactions|record|records|row|rows)\b/g, '').trim();
  if (extra || /\b(?:or|versus|vs|per|except|without|excluding)\b/i.test(scope.rest.replace(MONTHLY_TREND, ' '))) return undefined;

  const explicitCount = COUNT.test(scope.rest);
  const average = AVERAGE.test(scope.rest);
  const dimension = scope.dimensions[0];
  const count = explicitCount || (!metric && (hasFilter || !!dimension));
  if ((monthly && dimension) || (average && (!metric || dimension || count || monthly))) return undefined;
  if (explicitCount && !hasFilter && /\b(?:order|transaction|payment)s?\b/i.test(scope.rest) &&
      !/\b(?:order|transaction|payment)s?\b/i.test(dataset.description) &&
      !dimensionFields(dataset).some((field) => /\b(?:order|transaction|payment)s?\b/i.test(aliasesOf(field).join(' ')))) {
    return undefined;
  }
  const measure = count ? RECORD_COUNT_METRIC : metric;
  if (!measure) return undefined;
  return {
    intent: monthly ? 'sales_trend' : (dimension && breakdownIntentFor(dataset, dimension)) || 'kpi',
    metric: measure,
    dimensions: monthly ? ['month'] : dimension ? [dimension] : [],
    filters: scope.filters,
    timeRange: time.range ?? (monthly ? 'last_12_months' : 'all_time'),
    requiresComparison: false,
    requiresRCA: false,
    ...(count ? { aggregation: 'count' as const } : average ? { aggregation: 'average' as const } : {}),
  };
}
