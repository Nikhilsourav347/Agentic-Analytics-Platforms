import { DatasetConfig, getDataset } from '../../config/dataset.js';
import { dimensionLabel, dimensionOfIntent, dimensionPlural, metricFields, metricWord, nextDimension } from '../../config/semantics.js';

/**
 * Follow-up questions derived from the answer, so the next click explores what was just shown.
 * Every suggestion is phrased so the session follow-up parser or the rules classifier can answer
 * it without a model call. Field words come from the dataset config.
 */

type Row = Record<string, any>;

function labelOf(row: Row): string | undefined {
  return typeof row?._id === 'string' ? row._id : undefined;
}

/** "Use units sold instead": switch to the other metric when the dataset has one. */
function switchMetric(ds: DatasetConfig, metric?: string): string | undefined {
  const other = metricFields(ds).find((f) => f.name !== metric);
  return other ? `Use ${metricWord(ds, other.name)} instead` : undefined;
}

export function suggestFollowUps(
  intent: { intent?: string; metric?: string; filters?: Record<string, unknown>; aggregation?: string; timeRange?: string } | undefined,
  rows: Row[],
  evidence: Array<{ label: string; change: string }> = [],
  ds: DatasetConfig = getDataset()
): string[] {
  if (!intent?.intent) return [];
  const metric = intent.metric ?? metricFields(ds)[0]?.name;
  const word = metricWord(ds, metric);
  const out: Array<string | undefined> = [];
  const dim = dimensionOfIntent(ds, intent.intent);
  // Keep a filter ("South") in time-based suggestions so the next question stays in scope.
  const filterValue = Object.values(intent.filters ?? {}).find((v): v is string => typeof v === 'string');
  const scope = filterValue ? ` for ${filterValue}` : '';
  if (!rows.length || intent.aggregation) {
    const measure = metricWord(ds, metricFields(ds).find((field) => /^total sales$|^revenue$|^amount$/i.test(metricWord(ds, field.name)))?.name ?? metricFields(ds)[0]?.name);
    const available = ds.intents.filter((item) => item.dimension && !(item.dimension in (intent.filters ?? {})));
    const other = (available.find((item) => item.dimension === 'orderStatus') ?? available[0])?.dimension;
    return [
      ...(intent.timeRange !== 'all_time' && filterValue ? [`Count records${scope} overall`] : []),
      ...(other ? [rows.length && intent.aggregation === 'count' ? `Count records by ${dimensionLabel(ds, other)}${scope}` :
        `Show ${measure} by ${dimensionLabel(ds, other)}${rows.length ? scope : ''}`] : []),
      ...(rows.length && filterValue ? [`Show monthly ${measure}${scope}`] : []),
    ];
  }
  const firstDim = (except?: string) => dimensionOfIntent(ds, ds.intents.find((i) => i.dimension && i.dimension !== except)?.id);
  const byFirst = firstDim();
  const switchTo = switchMetric(ds, metric);

  if (dim) {
    const ranked = [...rows].filter(labelOf).sort((a, b) => Number(b[metric ?? ''] ?? 0) - Number(a[metric ?? ''] ?? 0));
    const top = labelOf(ranked[0]);
    const next = nextDimension(ds, dim);
    if (top && next) out.push(`Break ${top} down by ${dimensionLabel(ds, next)}`);
    if (top) out.push(`Show monthly ${word} for ${top}`);
    out.push(switchTo);
    if (next) out.push(`Show ${word} by ${dimensionLabel(ds, next)}`);
  } else if (intent.intent === 'sales_trend' || intent.intent === 'comparison') {
    const latest = evidence.find((e) => e.label.startsWith('Latest Month'));
    const verb = latest?.change.startsWith('-') ? 'drop' : 'change';
    out.push(filterValue ? `Why did ${word} ${verb}${scope}?` : `Why did ${word} ${verb} last month?`);
    const other = firstDim(Object.keys(intent.filters ?? {})[0]);
    if (other) out.push(filterValue ? `Show ${word} by ${dimensionLabel(ds, other)}${scope}` : `Show ${word} by ${dimensionLabel(ds, other)} last month`);
    if (other) out.push(`Top 3 ${dimensionPlural(ds, other)} by ${word} last month${scope}`);
    out.push(switchTo);
  } else if (intent.intent === 'root_cause_analysis') {
    const next = nextDimension(ds, byFirst ?? '');
    if (next) out.push(`Break that down by ${dimensionLabel(ds, next)}`);
    out.push(filterValue ? `Show monthly ${word}${scope}` : `Show monthly ${word} for the last 12 months`);
    out.push(switchTo);
  } else if (intent.intent === 'forecast') {
    out.push(`Show monthly ${word} for the last 12 months`);
    out.push(`Why did ${word} drop last month?`);
    const other = metricFields(ds).find((f) => f.name !== metric);
    if (other) out.push(`Forecast ${metricWord(ds, other.name)} for next month`);
  } else if (intent.intent === 'kpi') {
    out.push(`Show monthly ${word} for the last 12 months`);
    if (byFirst) out.push(`Show ${word} by ${dimensionLabel(ds, byFirst)} last month`);
    out.push(`Why did ${word} change last month?`);
    out.push(switchTo);
  }
  return [...new Set(out.filter((q): q is string => !!q))].slice(0, 4);
}

/** Question for clicking a bar in a breakdown chart. Undefined for time-series charts. */
export function drillDownTemplate(intent: { intent?: string } | undefined, ds: DatasetConfig = getDataset()): string | undefined {
  const dim = dimensionOfIntent(ds, intent?.intent);
  const next = dim ? nextDimension(ds, dim) : undefined;
  return next ? `Break {value} down by ${dimensionLabel(ds, next)}` : undefined;
}
