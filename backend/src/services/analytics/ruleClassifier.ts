import { DatasetConfig } from '../../config/dataset.js';
import { Intent } from '../../types/contracts.js';
import { aliasesOf, breakdownIntentFor, defaultMetric, dimensionFields, metricFields, metricInText, wordPattern } from '../../config/semantics.js';

/**
 * Classifies clear questions without a model call. It answers only when exactly one reading is
 * plausible; anything else (named months, several dimensions, averages, thresholds...) returns
 * undefined and goes to the model. The result still passes through normalizeIntent.
 */

export interface RuleMatch {
  intent: Intent;
  /** Which phrases decided the classification, for the trace. */
  matched: string[];
}

/** Phrases the templates cannot answer, so the model must plan the query. */
export const UNSUPPORTED_PHRASES =
  /\b(average|avg|mean|median|per (day|week|order|transaction|customer)|count of|number of|how many (orders|transactions|records|customers|sales\b(?! units))|transactions?|orders?|daily|weekly|quarterly|by (day|week|quarter|year)|year over year|yoy|growth rate|more than|less than|greater than|fewer than|above|below|between|except|excluding|without|ratio|margin|profit|price|cost|percent(age)? of|next year|next quarter|next week)\b/i;

/**
 * True when the question asks for something templates cannot build. Words that are field names in
 * this dataset ("order value", "cost" in a cost dataset) are removed first, so they do not count.
 */
export function asksUnsupported(question: string, dataset: DatasetConfig): boolean {
  let text = question.toLowerCase().replace(/\bbetween periods\b/, 'across months');
  for (const f of [...metricFields(dataset), ...dimensionFields(dataset)]) {
    for (const alias of aliasesOf(f)) text = text.replace(new RegExp(wordPattern(alias).source, 'gi'), ' ');
  }
  return UNSUPPORTED_PHRASES.test(text);
}

/** Named months, years and quarters are specific periods; the model handles those. */
export const SPECIFIC_PERIOD =
  /\b(jan(uary)?|feb(ruary)?|march|apr(il)?|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?|q[1-4]|20\d\d|since|from .* to|until)\b/i;

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, six: 6, twelve: 12 };

export function timeRangeOf(q: string): { range?: string; phrase?: string } {
  if (/\b(last|this|latest|previous|past) month\b/.test(q)) return { range: 'last_month', phrase: 'last month' };
  const n = q.match(/\b(?:last|past|previous) (\d+|one|two|three|six|twelve) months\b/);
  if (n) {
    const count = Number(n[1]) || NUMBER_WORDS[n[1]];
    const map: Record<number, string> = { 1: 'last_month', 2: 'last_2_months', 3: 'last_3_months', 6: 'last_6_months', 12: 'last_12_months' };
    return map[count] ? { range: map[count], phrase: n[0] } : { phrase: n[0] }; // e.g. "last 5 months": unsupported
  }
  if (/\b(last|past|previous) quarter\b/.test(q)) return { range: 'last_3_months', phrase: 'last quarter' };
  if (/\b(last|past) year\b|\b12 months\b/.test(q)) return { range: 'last_12_months', phrase: 'last year' };
  if (/\b(all time|ever|overall|in total)\b/.test(q)) return { range: 'all_time', phrase: 'all time' };
  return {};
}

export function classifyByRules(question: string, dataset: DatasetConfig): RuleMatch | undefined {
  const q = question.toLowerCase().replace(/\s+/g, ' ').trim();
  if (q.length < 6 || asksUnsupported(q, dataset) || SPECIFIC_PERIOD.test(q)) return undefined;

  const matched: string[] = [];

  // Metric: the question must name one, otherwise the reading is a guess.
  let metric = metricInText(dataset, q);
  // Drill-down phrasing from a chart click ("Break South down by product") means the default metric.
  if (!metric && (/^break .+ down by /.test(q) || /^(?:compare|comparison) (?:the )?(?:last|previous|past) (?:two|2) months/.test(q))) {
    metric = defaultMetric(dataset);
  }
  if (!metric) return undefined;
  matched.push(`metric=${metric}`);

  // Filters: exact known values, e.g. "North" or "Product A".
  const filters: Record<string, string> = {};
  let rest = q;
  for (const field of dimensionFields(dataset)) {
    const hits = (field.values ?? []).filter((v) => wordPattern(v).test(q));
    if (hits.length > 1) return undefined; // "North vs South" is a comparison the templates don't build
    if (hits.length === 1) {
      filters[field.name] = hits[0];
      rest = rest.replace(new RegExp(wordPattern(hits[0]).source, 'gi'), ' ');
    }
  }
  if (Object.keys(filters).length) matched.push(`filters=${JSON.stringify(filters)}`);

  // Dimensions named as a breakdown ("by region"), excluding ones already fixed by a filter.
  // Look for dimension words outside the filter values ("Product A" must not mean "by product").
  const dims = dimensionFields(dataset)
    .filter((f) => !(f.name in filters) && aliasesOf(f).some((alias) => wordPattern(alias).test(rest)))
    .map((f) => f.name);
  if (dims.length > 1) return undefined; // "by region and product"

  const time = timeRangeOf(q);
  if (time.phrase && !time.range) return undefined;
  if (time.phrase) matched.push(`time=${time.phrase}`);

  const why = /\bwhy\b|root cause|what caused|reason for|explain the (drop|decline|decrease|change)/.test(q);
  const change = /\b(decrease|decreased|drop|dropped|decline|declined|fall|fell|down|change|changed|increase|increased|rise|rose|grow|grew)\b/.test(q);
  const trend = /\b(monthly|trend|over time|by month|each month|per month|month by month|month-by-month)\b/.test(q);
  const compare = /\b(compare|comparison|versus|vs\.?)\b/.test(q);
  const total = /^(what (was|is|were|are)|how much|how many|total|give me (the )?total|show (me )?(the )?total)\b/.test(q) || /\btotal\b/.test(q);

  const forecast = /\b(forecast|predict|prediction|projected|projection|next month|expect(ed)? .*next)\b/.test(q);

  let intent: string | undefined;
  let timeRange = time.range;
  if (forecast) {
    if (dims.length) return undefined; // "forecast by region" needs several projections
    intent = 'forecast';
    timeRange = 'last_12_months';
    matched.push('forecast');
  } else if (why && change) {
    intent = 'root_cause_analysis';
    timeRange = 'last_2_months';
    matched.push('why + change');
  } else if (why) {
    return undefined; // "why" without a change to explain
  } else if (dims.length === 1) {
    intent = breakdownIntentFor(dataset, dims[0]);
    if (!intent) return undefined;
    matched.push(`breakdown=${dims[0]}`);
  } else if (trend) {
    intent = 'sales_trend';
    matched.push('trend');
  } else if (compare && /\b(months?|periods)\b/.test(q)) {
    intent = 'comparison';
    timeRange = 'last_2_months';
    matched.push('compare months');
  } else if (total && !compare) {
    intent = 'kpi';
    matched.push('total');
  }
  if (!intent) return undefined;
  if (intent === 'root_cause_analysis' && dims.length) return undefined; // "why did product sales drop" is ambiguous

  return {
    intent: {
      intent,
      metric,
      dimensions: dims.length ? [dims[0]] : intent === 'kpi' ? [] : ['month'],
      filters,
      timeRange: timeRange ?? (intent === 'kpi' || dims.length ? 'all_time' : 'last_12_months'),
      requiresComparison: intent === 'comparison',
      requiresRCA: intent === 'root_cause_analysis',
    },
    matched,
  };
}
