import { EvidenceItem } from '../../types/contracts.js';
import { getDataset } from '../../config/dataset.js';
import { dimensionFields, dimensionLabel, dimensionOfIntent, dimensionPlural, formatValue, metricFields, metricLabel } from '../../config/semantics.js';

export type { EvidenceItem };

/** A headline number shown on the dashboard. `change` is a signed percentage when available. */
export interface Kpi {
  label: string;
  value: string;
  change?: string;
  detail?: string;
}

export interface EvidenceAnalysis {
  summary: string;
  evidence: EvidenceItem[];
  /** Evidence coverage score (0-1), not a probability that the conclusion is true. */
  confidence: number;
  /** Headline numbers for dashboards, computed from the same rows as the evidence. */
  kpis: Kpi[];
  /** Present for forecast questions: the projected next month. */
  forecast?: Forecast;
  summaryAlternatives?: string[];
}

export interface Forecast {
  month: string;
  value: number;
  low: number;
  high: number;
  basedOnMonths: number;
  method: string;
}

function nextMonthKey(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface AnalysisOptions {
  /** Human-readable period the query covered, e.g. "2026-09" or "2025-10 to 2026-09". */
  periodLabel?: string;
  /** True when the pipeline used $limit, so totals cover only the returned rows. */
  limited?: boolean;
}

// Field names and vocabulary come from the active dataset, so other datasets need no code changes.
const ds = () => getDataset();
const metricFieldNames = () => metricFields(ds()).map((f) => f.name);
const dimensionFieldNames = () => dimensionFields(ds()).map((f) => f.name);

function pickMetric(rows: Row[], intent: any): string | undefined {
  const present = (m: string) => rows.some((row) => Number.isFinite(Number(row[m])) && row[m] !== null && row[m] !== '');
  if (typeof intent?.metric === 'string' && present(intent.metric)) return intent.metric;
  const known = metricFieldNames().find(present);
  if (known) return known;
  return Object.keys(rows[0]).find((k) => k !== '_id' && typeof rows[0][k] === 'number');
}

function metricName(metric: string): string {
  return metricLabel(ds(), metric);
}

/** The category value that identifies a row: a dimension value, a month, or "Total" for _id null. */
function rowLabel(row: Row): string | undefined {
  if (row._id === null) return 'Total';
  if (typeof row._id === 'string' || typeof row._id === 'number') return String(row._id);
  for (const field of dimensionFieldNames()) {
    const value = dimensionOf(row, field);
    if (value) return value;
  }
  const id = idObject(row);
  const values = Object.values(id).filter((v) => v !== null && v !== undefined);
  if (values.length) return values.map(String).join(' · ');
  const text = Object.entries(row).find(([k, v]) => k !== '_id' && typeof v === 'string');
  return text ? String(text[1]) : undefined;
}

function groupName(intent: any, count: number): string {
  const dim = dimensionOfIntent(ds(), intent?.intent) ?? (Array.isArray(intent?.dimensions) ? intent.dimensions[0] : undefined);
  if (!dim || dim === 'month') return count === 1 ? 'group' : 'groups';
  return count === 1 ? dimensionLabel(ds(), dim) : dimensionPlural(ds(), dim);
}

function singular(noun: string): string {
  if (noun.endsWith('ies')) return noun.slice(0, -3) + 'y';
  return noun.endsWith('s') ? noun.slice(0, -1) : noun;
}

const periodEvidence = (periodLabel: string): EvidenceItem => ({ label: 'Period', change: 'Period', type: 'FACT', value: periodLabel });
const signedPercent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Row = Record<string, any>;
type Dimension = string;

const titleCase = (text: string) => text.replace(/\b\w/g, (c) => c.toUpperCase());
/** RCA breakdown dimensions. The first configured dimension counts as direct evidence. */
const rcaDimensions = (): Array<{ field: Dimension; label: string; type: EvidenceItem['type'] }> =>
  dimensionFields(ds()).map((f, i) => ({ field: f.name, label: titleCase(dimensionLabel(ds(), f.name)), type: i === 0 ? 'EVIDENCE' : 'POSSIBLE CONTRIBUTION' }));


const formatMetric = (value: number, metric: string) => formatValue(ds(), metric, value);
/** Matches amounts written with the dataset's currency symbol, e.g. ₹1,23,456 or $12.50. */
const currencyPattern = () => new RegExp(`${ds().currencySymbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s?[\\d,]+(?:\\.\\d+)?`, 'g');
const currencyNumber = (text: string) => Number(text.replace(/[^\d.]/g, ''));
const percent = (value: number) => `${value.toFixed(1)}%`;

function idObject(row: Row): Record<string, any> {
  return row._id && typeof row._id === 'object' && !Array.isArray(row._id) ? row._id : {};
}

function monthOf(row: Row): string | undefined {
  const id = idObject(row);
  const candidate = row.month ?? id.month ?? id.date ?? (typeof row._id === 'string' ? row._id : undefined);
  if (candidate === undefined || candidate === null) return undefined;
  const match = String(candidate).match(/^\d{4}-\d{2}/);
  return match?.[0];
}

function dimensionOf(row: Row, field: Dimension): string | undefined {
  const value = row[field] ?? idObject(row)[field];
  return value === undefined || value === null || value === '' ? undefined : String(value);
}

function numeric(row: Row, field: string): number {
  const value = Number(row[field]);
  return Number.isFinite(value) ? value : 0;
}

function sum(rows: Row[], metric: string): number {
  return rows.reduce((total, row) => total + numeric(row, metric), 0);
}

function isRCA(intent: any, question: string): boolean {
  const q = question.toLowerCase();
  return (
    intent?.requiresRCA ||
    intent?.intent === 'root_cause_analysis' ||
    q.includes('why') ||
    q.includes('decrease') ||
    q.includes('drop') ||
    q.includes('decline')
  );
}

interface Contributor {
  field: Dimension;
  name: string;
  label: string;
  type: EvidenceItem['type'];
  previous: number;
  current: number;
  delta: number;
  changePct: number;
}

/** Select by largest absolute drop, because this best explains contribution to the overall change. */
function largestDecline(
  rows: Row[],
  metric: string,
  previousMonth: string,
  currentMonth: string,
  field: Dimension,
  label: string,
  type: EvidenceItem['type']
): Contributor | undefined {
  const names = [...new Set(rows.map((row) => dimensionOf(row, field)).filter((v): v is string => !!v))];
  // One value (a filtered dimension, or data with a single segment) explains nothing: its change is
  // the overall change.
  if (names.length < 2) return undefined;
  const contributors = names
    .map((name) => {
      const previous = sum(rows.filter((r) => monthOf(r) === previousMonth && dimensionOf(r, field) === name), metric);
      const current = sum(rows.filter((r) => monthOf(r) === currentMonth && dimensionOf(r, field) === name), metric);
      return {
        field,
        name,
        label,
        type,
        previous,
        current,
        delta: current - previous,
        changePct: previous > 0 ? ((current - previous) / previous) * 100 : Number.NaN,
      };
    })
    .filter((item) => item.previous > 0 && item.delta < 0)
    .sort((a, b) => a.delta - b.delta);
  return contributors[0];
}

function evidenceNumbers(evidence: EvidenceItem[]): { percentages: Set<number>; currency: Set<number> } {
  const percentages = new Set<number>();
  const currencyValues = new Set<number>();
  for (const item of evidence) {
    const pct = String(item.change).match(/-?\d+(?:\.\d+)?%/g) ?? [];
    pct.forEach((value) => percentages.add(Number(value.replace('%', ''))));
    const money = String(item.value ?? '').match(currencyPattern()) ?? [];
    money.forEach((value) => currencyValues.add(currencyNumber(value)));
  }
  return { percentages, currency: currencyValues };
}

export class EvidenceEngine {
  public static analyzeQueryResult(rows: Row[], intent: any, question = '', options: AnalysisOptions = {}): EvidenceAnalysis {
    if (!Array.isArray(rows) || rows.length === 0) {
      return { summary: 'Insufficient evidence.', evidence: [], confidence: 0, kpis: [] };
    }

    if (intent?.intent === 'forecast') return this.analyzeForecast(rows, intent);
    if (isRCA(intent, question)) return this.analyzeRCA(rows, intent);
    return this.analyzeDefault(rows, intent, options);
  }

  private static analyzeRCA(rows: Row[], intent: any): EvidenceAnalysis {
    const metric = typeof intent?.metric === 'string' && intent.metric ? intent.metric : metricFieldNames()[0] ?? 'value';
    const months = [...new Set(rows.map(monthOf).filter((v): v is string => !!v))].sort();
    if (months.length < 2) {
      return { summary: 'Insufficient evidence to compare periods.', evidence: [], confidence: 0, kpis: [] };
    }

    const previousMonth = months[months.length - 2];
    const currentMonth = months[months.length - 1];
    const previous = sum(rows.filter((row) => monthOf(row) === previousMonth), metric);
    const current = sum(rows.filter((row) => monthOf(row) === currentMonth), metric);
    const changePct = previous > 0 ? ((current - previous) / previous) * 100 : Number.NaN;
    const metricLabel = titleCase(metricName(metric));

    const evidence: EvidenceItem[] = [
      {
        label: `Overall ${metricLabel} Change (${previousMonth} to ${currentMonth})`,
        change: Number.isFinite(changePct) ? percent(changePct) : 'N/A',
        type: 'FACT',
        value: `${formatMetric(current, metric)} (prev ${formatMetric(previous, metric)})`,
      },
    ];

    const contributors = rcaDimensions().map((dimension) =>
      largestDecline(rows, metric, previousMonth, currentMonth, dimension.field, dimension.label, dimension.type)
    ).filter((value): value is Contributor => !!value);

    for (const contributor of contributors) {
      evidence.push({
        label:
          contributor.name.toLowerCase().includes(contributor.label.toLowerCase())
            ? `${contributor.name} Decline`
            : `${contributor.name} ${contributor.label} Decline`,
        change: percent(contributor.changePct),
        type: contributor.type,
        value: `Largest observed ${contributor.label.toLowerCase()} drop: ${formatMetric(Math.abs(contributor.delta), metric)} (${formatMetric(contributor.previous, metric)} to ${formatMetric(contributor.current, metric)})`,
      });
    }

    const overallText = Number.isFinite(changePct)
      ? `${metricLabel.toLowerCase()} changed by ${percent(changePct)} in ${currentMonth} compared with ${previousMonth} (${formatMetric(current, metric)} vs ${formatMetric(previous, metric)})`
      : `${metricLabel.toLowerCase()} changed from ${formatMetric(previous, metric)} to ${formatMetric(current, metric)}, but a percentage cannot be calculated because the previous value is zero`;

    let summary = `Evidence suggests ${overallText}.`;
    if (contributors.length > 0) {
      const detail = contributors
        .map((item) => `${item.name.toLowerCase().includes(item.label.toLowerCase()) ? item.name : `${item.name} ${item.label.toLowerCase()}`} had the largest observed ${item.label.toLowerCase()} decline (${percent(item.changePct)}, a ${formatMetric(Math.abs(item.delta), metric)} drop)`)
        .join('; ');
      summary += ` ${detail}. These observations are possible contributing factors, not proof of causation.`;
    } else {
      summary += ' The returned data contains only period totals, so no dimensional possible contributing factor can be verified.';
    }

    // Coverage score: two comparable periods = .65; each supported breakdown adds .075 up to .95.
    // A zero baseline makes percentage comparisons weak and caps the score below .5.
    const confidence = previous <= 0 ? 0.35 : Math.min(0.95, 0.65 + contributors.length * 0.075);
    const kpis: Kpi[] = [
      { label: `${metricLabel} (${currentMonth})`, value: formatMetric(current, metric), change: Number.isFinite(changePct) ? signedPercent(changePct) : undefined, detail: `vs ${previousMonth}` },
      { label: `${metricLabel} (${previousMonth})`, value: formatMetric(previous, metric) },
      ...contributors.slice(0, 2).map((c) => ({
        label: `Largest ${c.label.toLowerCase()} decline`,
        value: c.name,
        change: percent(c.changePct),
        detail: `${formatMetric(Math.abs(c.delta), metric)} drop`,
      })),
    ];
    return { summary, evidence, confidence: Number(confidence.toFixed(2)), kpis };
  }

  /**
   * Straight-line (least squares) trend through the monthly totals, projected one month ahead.
   * The range is ± the typical distance of past months from the line (residual standard deviation).
   * It is a simple projection, labelled as an estimate, not a model of seasonality or causes.
   */
  private static analyzeForecast(rows: Row[], intent: any): EvidenceAnalysis {
    const metric = pickMetric(rows, intent) ?? metricFieldNames()[0] ?? 'value';
    const series = new Map<string, number>();
    for (const row of rows) {
      const month = monthOf(row);
      if (month) series.set(month, (series.get(month) ?? 0) + numeric(row, metric));
    }
    const points = [...series.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
    if (points.length < 3) {
      return { summary: 'Insufficient history to forecast: at least 3 months are needed.', evidence: [], confidence: 0, kpis: [] };
    }
    const n = points.length;
    const xs = points.map((_, i) => i);
    const ys = points.map(([, v]) => v);
    const meanX = (n - 1) / 2;
    const meanY = ys.reduce((a, b) => a + b, 0) / n;
    const slope = xs.reduce((acc, x, i) => acc + (x - meanX) * (ys[i] - meanY), 0) / xs.reduce((acc, x) => acc + (x - meanX) ** 2, 0);
    const intercept = meanY - slope * meanX;
    const residualSd = Math.sqrt(ys.reduce((acc, y, i) => acc + (y - (intercept + slope * i)) ** 2, 0) / Math.max(1, n - 2));
    const value = Math.max(0, Math.round(intercept + slope * n));
    const low = Math.max(0, Math.round(value - residualSd));
    const high = Math.round(value + residualSd);
    const lastMonth = points[n - 1][0];
    const month = nextMonthKey(lastMonth);
    const name = metricName(metric);
    const perMonth = Math.round(slope);
    const direction = perMonth >= 0 ? 'rising' : 'falling';
    const span = `${points[0][0]} to ${lastMonth}`;

    const evidence: EvidenceItem[] = [
      { label: `Forecast for ${month}`, change: 'Estimate', type: 'FACT', value: formatMetric(value, metric) },
      { label: 'Likely range', change: 'Range', type: 'FACT', value: `${formatMetric(low, metric)} to ${formatMetric(high, metric)}` },
      { label: `Trend per month (${span})`, change: direction, type: 'FACT', value: formatMetric(Math.abs(perMonth), metric) },
      { label: `Latest actual (${lastMonth})`, change: 'Actual', type: 'FACT', value: formatMetric(points[n - 1][1], metric) },
      { label: 'Months used', change: 'History', type: 'FACT', value: String(n) },
    ];
    const summary =
      `${name} for ${month} is projected at about ${formatMetric(value, metric)}, likely between ${formatMetric(low, metric)} and ${formatMetric(high, metric)}. ` +
      `The estimate follows the straight-line trend across ${n} months (${span}), ${direction} by about ${formatMetric(Math.abs(perMonth), metric)} per month; ` +
      `the latest actual month, ${lastMonth}, was ${formatMetric(points[n - 1][1], metric)}.`;
    const kpis: Kpi[] = [
      { label: `Forecast ${month}`, value: formatMetric(value, metric), detail: 'estimate' },
      { label: 'Likely range', value: `${formatMetric(low, metric)} to ${formatMetric(high, metric)}` },
      { label: `Latest actual (${lastMonth})`, value: formatMetric(points[n - 1][1], metric) },
      { label: 'Trend per month', value: `${perMonth >= 0 ? '+' : '-'}${formatMetric(Math.abs(perMonth), metric)}` },
    ];
    // Wider ranges relative to the forecast mean less certainty; never above 0.8 for a projection.
    const spread = value > 0 ? residualSd / value : 1;
    const confidence = Math.max(0.2, Math.min(0.8, 0.8 - spread));
    return {
      summary,
      evidence,
      confidence: Number(confidence.toFixed(2)),
      kpis,
      forecast: { month, value, low, high, basedOnMonths: n, method: 'linear trend (least squares)' },
    };
  }

  /** Routes non-RCA results to a trend, single-total or breakdown analysis based on row shape. */
  private static analyzeDefault(rows: Row[], intent: any, options: AnalysisOptions): EvidenceAnalysis {
    const metric = pickMetric(rows, intent);
    if (!metric) {
      return {
        summary: `The query returned ${rows.length} record(s) with no numeric metric to summarize.`,
        evidence: [],
        confidence: 0.3,
        kpis: [{ label: 'Records', value: rows.length.toLocaleString('en-IN') }],
      };
    }
    if (rows.length === 1) return this.analyzeSingle(rows[0], metric, options, intent?.aggregation);
    const monthly = rows.every((row) => !!monthOf(row));
    return monthly ? this.analyzeTrend(rows, metric, options) : this.analyzeBreakdown(rows, metric, intent, options);
  }

  private static analyzeSingle(row: Row, metric: string, options: AnalysisOptions, aggregation?: string): EvidenceAnalysis {
    const period = options.periodLabel ? ` in ${options.periodLabel}` : '';
    const label = rowLabel(row);
    const scope = label && label !== 'Total' ? ` (${label})` : '';
    const value = numeric(row, metric);
    const statistic = aggregation === 'average' ? `Average ${metricName(metric)} per record` : aggregation === 'count' ? metricName(metric) : `Total ${metricName(metric)}`;
    const headline = label && label !== 'Total' ? `${label} ${metricName(metric).toLowerCase()}` : statistic;
    const kpis: Kpi[] = [{ label: headline, value: formatMetric(value, metric), detail: options.periodLabel }];
    const evidence: EvidenceItem[] = [
      { label: statistic + scope, change: aggregation === 'average' ? 'Average' : aggregation === 'count' ? 'Count' : 'Total', type: 'FACT', value: formatMetric(value, metric) },
    ];
    // Report other metrics returned in the same row (e.g. units next to revenue).
    for (const other of metricFieldNames().filter((m) => m !== metric && Number.isFinite(Number(row[m])))) {
      const name = metricName(other);
      const label = /^total\b/i.test(name) ? name : `Total ${name}`;
      kpis.push({ label, value: formatMetric(numeric(row, other), other) });
      evidence.push({ label: label + scope, change: 'Total', type: 'FACT', value: formatMetric(numeric(row, other), other) });
    }
    if (options.periodLabel) evidence.push(periodEvidence(options.periodLabel));
    const extra = kpis.slice(1).map((k) => `${k.label.toLowerCase()} was ${k.value}`);
    // A single grouped row (e.g. the top region) names the group; a grand total (_id null) does not.
    const subject = label && label !== 'Total' ? `${label} had ${metricName(metric).toLowerCase()} of` :
      aggregation === 'count' ? 'Matching dataset records numbered' : statistic.charAt(0).toUpperCase() + statistic.slice(1).toLowerCase() + ' was';
    const summary =
      `${subject} ${formatMetric(value, metric)}${period}` + (extra.length ? `, and ${extra.join(', ')}.` : '.');
    return { summary, evidence, confidence: 0.85, kpis };
  }

  private static analyzeTrend(rows: Row[], metric: string, options: AnalysisOptions): EvidenceAnalysis {
    const series = new Map<string, number>();
    for (const row of rows) {
      const month = monthOf(row)!;
      series.set(month, (series.get(month) ?? 0) + numeric(row, metric));
    }
    const points = [...series.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, value }));
    const name = metricName(metric);
    const total = points.reduce((acc, p) => acc + p.value, 0);
    const first = points[0];
    const last = points[points.length - 1];
    const previous = points[points.length - 2];
    const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
    const low = points.reduce((a, b) => (b.value < a.value ? b : a));
    const latestChange = previous && previous.value > 0 ? ((last.value - previous.value) / previous.value) * 100 : Number.NaN;
    const overallChange = first.value > 0 ? ((last.value - first.value) / first.value) * 100 : Number.NaN;
    const span = `${first.month} to ${last.month}`;

    const evidence: EvidenceItem[] = [
      { label: `Total ${name} (${span})`, change: `${points.length} months`, type: 'FACT', value: formatMetric(total, metric) },
      { label: `Latest Month (${last.month}) vs ${previous.month}`, change: Number.isFinite(latestChange) ? signedPercent(latestChange) : 'N/A', type: 'FACT', value: `${formatMetric(last.value, metric)} (prev ${formatMetric(previous.value, metric)})` },
      { label: `Peak Month (${peak.month})`, change: 'Highest', type: 'FACT', value: formatMetric(peak.value, metric) },
      { label: `Lowest Month (${low.month})`, change: 'Lowest', type: 'FACT', value: formatMetric(low.value, metric) },
    ];
    if (points.length > 2 && Number.isFinite(overallChange)) {
      evidence.push({ label: `${first.month} to ${last.month} Change`, change: signedPercent(overallChange), type: 'FACT', value: `${formatMetric(first.value, metric)} to ${formatMetric(last.value, metric)}` });
    }

    const parts = [
      `${name} totalled ${formatMetric(total, metric)} across ${points.length} months (${span}).`,
      points.length > 2 ? `It peaked in ${peak.month} at ${formatMetric(peak.value, metric)} and was lowest in ${low.month} at ${formatMetric(low.value, metric)}.` : '',
      Number.isFinite(latestChange)
        ? `${last.month} came in at ${formatMetric(last.value, metric)}, ${signedPercent(latestChange)} versus ${previous.month}.`
        : `${last.month} came in at ${formatMetric(last.value, metric)}.`,
    ];

    const kpis: Kpi[] = [
      { label: `Total ${name}`, value: formatMetric(total, metric), detail: span },
      { label: `Latest month (${last.month})`, value: formatMetric(last.value, metric), change: Number.isFinite(latestChange) ? signedPercent(latestChange) : undefined, detail: `vs ${previous.month}` },
      { label: 'Peak month', value: peak.month, detail: formatMetric(peak.value, metric) },
      { label: 'Average per month', value: formatMetric(Math.round(total / points.length), metric) },
    ];
    evidence.push({ label: 'Average per Month', change: 'Average', type: 'FACT', value: formatMetric(Math.round(total / points.length), metric) });
    const confidence = Math.min(0.9, 0.6 + Math.min(points.length, 6) * 0.05);
    return {
      summary: parts.filter(Boolean).join(' '),
      summaryAlternatives: parts[1] ? [[parts[0], parts[2]].filter(Boolean).join(' ')] : undefined,
      evidence, confidence: Number(confidence.toFixed(2)), kpis,
    };
  }

  private static analyzeBreakdown(rows: Row[], metric: string, intent: any, options: AnalysisOptions): EvidenceAnalysis {
    const totals = new Map<string, number>();
    for (const row of rows) {
      const label = rowLabel(row) ?? 'Unknown';
      totals.set(label, (totals.get(label) ?? 0) + numeric(row, metric));
    }
    const ranked = [...totals.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const name = metricName(metric);
    const total = ranked.reduce((acc, r) => acc + r.value, 0);
    const top = ranked[0];
    const second = ranked[1];
    const bottom = ranked[ranked.length - 1];
    const share = (value: number) => (total > 0 ? `${((value / total) * 100).toFixed(1)}%` : 'N/A');
    const groupNoun = groupName(intent, ranked.length);
    const period = options.periodLabel ? ` in ${options.periodLabel}` : '';
    // A $limit (top N) means the total is the total of the returned rows, not the whole dataset.
    const scope = options.limited ? `the ${ranked.length} ${groupNoun} shown` : `all ${ranked.length} ${groupNoun}`;

    const evidence: EvidenceItem[] = ranked.map((r, i) => ({
      label: `#${i + 1} ${r.label}`,
      change: `${share(r.value)} share`,
      type: 'FACT' as const,
      value: formatMetric(r.value, metric),
    }));
    evidence.push({ label: `Total ${name} (${scope})`, change: 'Total', type: 'FACT', value: formatMetric(total, metric) });

    if (options.periodLabel) evidence.push(periodEvidence(options.periodLabel));

    let summary = `${top.label} led ${name.toLowerCase()}${period} with ${formatMetric(top.value, metric)}, ${share(top.value)} of the ${formatMetric(total, metric)} total across ${scope}.`;
    if (second && top.value > 0) {
      const gap = ((top.value - second.value) / top.value) * 100;
      evidence.push({ label: `Lead over ${second.label}`, change: `${gap.toFixed(1)}%`, type: 'FACT', value: formatMetric(top.value - second.value, metric) });
      summary += ` ${second.label} was second with ${formatMetric(second.value, metric)}.`;
    }
    if (ranked.length > 2) summary += ` ${bottom.label} was lowest with ${formatMetric(bottom.value, metric)} (${share(bottom.value)}).`;

    const kpis: Kpi[] = [
      { label: `Total ${name}`, value: formatMetric(total, metric), detail: scope },
      { label: `Top ${singular(groupNoun)}`, value: top.label, detail: `${formatMetric(top.value, metric)} · ${share(top.value)}` },
      { label: `Lowest ${singular(groupNoun)}`, value: bottom.label, detail: `${formatMetric(bottom.value, metric)} · ${share(bottom.value)}` },
      { label: groupNoun.charAt(0).toUpperCase() + groupNoun.slice(1), value: String(ranked.length) },
    ];
    const confidence = Math.min(0.9, 0.65 + Math.min(ranked.length, 5) * 0.05);
    return { summary, evidence, confidence: Number(confidence.toFixed(2)), kpis };
  }

  /**
   * Checks model-written prose against the verified evidence. Returns undefined when the summary is
   * acceptable, otherwise the reason it was rejected.
   *
   * Rules: every number must appear in evidence; every known dataset entity (region, product, ...)
   * and every month mentioned must appear in evidence; no spelled-out quantities; no causal claims.
   * Ordinary English is allowed, so the model can phrase facts naturally.
   */
  public static checkSummary(summary: string, evidence: EvidenceItem[], knownEntities: string[] = []): string | undefined {
    const evidenceText = JSON.stringify(evidence);
    const supported = evidenceNumbers(evidence);
    const percentages = (summary.match(/-?\d+(?:\.\d+)?%/g) ?? []).map((v) => Math.abs(Number(v.replace('%', ''))));
    const supportedPct = new Set([...supported.percentages].map(Math.abs));
    if (!percentages.every((value) => supportedPct.has(value))) return 'contains a percentage not present in verified evidence';
    const currencyValues = (summary.match(currencyPattern()) ?? []).map(currencyNumber);
    if (!currencyValues.every((value) => supported.currency.has(value))) return 'contains a currency value not present in verified evidence';

    const normalizeNumber = (value: string) => value.replace(/,/g, '').replace(/%$/, '').replace(/^[-+]/, '');
    const numberPattern = /[-+]?\d[\d,]*(?:\.\d+)?%?/g;
    const allowedNumbers = new Set((evidenceText.match(numberPattern) ?? []).map(normalizeNumber));
    const stripped = summary.replace(/\b\d{4}-\d{2}\b/g, (m) => (evidenceText.includes(m) ? '' : m));
    const unknown = (stripped.match(numberPattern) ?? []).map(normalizeNumber).find((n) => !allowedNumbers.has(n));
    if (unknown) return `contains a number not present in verified evidence (${unknown})`;

    if (/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|hundred|thousand|million|billion|lakh|crore|half|double|twice|triple)\b/i.test(summary)) {
      return 'contains a spelled-out quantity that cannot be verified';
    }
    if (/\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/i.test(summary)) {
      return 'writes a month name instead of the YYYY-MM month from evidence';
    }
    const entity = knownEntities.find(
      (name) => new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(summary) && !evidenceText.toLowerCase().includes(name.toLowerCase())
    );
    if (entity) return `mentions "${entity}", which is not in verified evidence`;
    if (/\b(because|due to|caused|causing|driven by|as a result of|led to|resulted in)\b/i.test(summary)) {
      return 'makes a causal claim that the data cannot prove';
    }
    return undefined;
  }

  /** Back-compatible boolean form of checkSummary. */
  public static isSummaryGrounded(summary: string, evidence: EvidenceItem[], knownEntities: string[] = []): boolean {
    return this.checkSummary(summary, evidence, knownEntities) === undefined;
  }

  public static enforceNonCausalLanguage(text: string): string {
    let sanitized = text;
    sanitized = sanitized.replace(/\bcaused\b/gi, 'was observed alongside');
    sanitized = sanitized.replace(/\bdue to\b/gi, 'coinciding with');
    sanitized = sanitized.replace(/\bbecause of\b/gi, 'alongside');
    sanitized = sanitized.replace(/\bthe main cause was\b/gi, 'the largest observed contributor was');
    if (!/evidence suggests/i.test(sanitized)) {
      sanitized = `Evidence suggests ${sanitized.charAt(0).toLowerCase()}${sanitized.slice(1)}`;
    }
    if (!/possible contributing factor/i.test(sanitized)) {
      sanitized += ' These observations are possible contributing factors, not proof of causation.';
    }
    return sanitized;
  }
}
