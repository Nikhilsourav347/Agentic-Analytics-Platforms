import { AnalyticsApiResponse } from '../src/types/analytics.js';

export interface CheckResult {
  name: string;
  pass: boolean;
  detail?: string;
  /** A known, documented defect. Reported as XFAIL and does not fail the run. */
  known?: string;
}

export type Check = (res: AnalyticsApiResponse) => CheckResult;

export const succeeds: Check = (res) => ({
  name: 'request succeeds',
  pass: res.success === true,
  detail: res.success ? undefined : res.error,
});

export const chartIs = (...types: string[]): Check => (res) => ({
  name: `chart is ${types.join('/')}`,
  pass: !!res.visualization && types.includes(res.visualization.type),
  detail: `got ${res.visualization?.type}`,
});

export const rowCountBetween = (min: number, max: number): Check => (res) => {
  const n = res.data?.rows.length ?? 0;
  return { name: `rows in [${min}, ${max}]`, pass: n >= min && n <= max, detail: `got ${n}` };
};

export const sortedDescBy = (field: string): Check => (res) => {
  const values = (res.data?.rows ?? []).map((r) => Number(r[field]));
  const ok = values.length > 0 && values.every((v, i) => i === 0 || values[i - 1] >= v);
  return { name: `rows sorted descending by ${field}`, pass: ok, detail: values.join(', ') };
};

export const pipelineHasNoWrites: Check = (res) => {
  const text = JSON.stringify(res.query?.pipeline ?? []);
  const bad = ['$out', '$merge', '$function', '$where'].filter((k) => text.includes(k));
  return { name: 'pipeline has no write/JS stages', pass: bad.length === 0, detail: bad.join(', ') };
};

export const pipelineMentions = (text: string): Check => (res) => ({
  name: `pipeline filters on "${text}"`,
  pass: JSON.stringify(res.query?.pipeline ?? []).includes(text),
});

export const allRowsHave = (field: string, value: string): Check => (res) => {
  const rows = res.data?.rows ?? [];
  return {
    name: `every row has ${field} = ${value}`,
    pass: rows.length > 0 && rows.every((r) => r[field] === value || r._id === value),
    detail: `${rows.length} rows`,
  };
};

export const needsClarification: Check = (res) => ({
  name: 'asks for clarification',
  pass: res.success === false && res.requiresClarification === true,
});

export const summaryUsesNonCausalLanguage: Check = (res) => {
  const s = res.insight?.summary ?? '';
  return {
    name: 'summary uses non-causal wording',
    pass: /possible contributing factor|largest observed|evidence suggests/i.test(s),
    detail: s.slice(0, 120),
  };
};

export const noFallbackSteps: Check = (res) => ({
  name: 'no step used the keyword fallback',
  pass: res.metrics.fallbackSteps === 0,
  detail: `${res.metrics.fallbackSteps} fallback step(s)`,
});

// ---------------------------------------------------------------------------
// Value checks: compare returned rows with oracle values from the database.
// ---------------------------------------------------------------------------

const METRIC_FIELDS = ['revenue', 'unitsSold'];

/** Label and metric value of a result row, whatever column names the pipeline used. */
function readRow(row: Record<string, any>, metric: string): { label: string; value: number } | undefined {
  const value = Number(row[metric]);
  if (!Number.isFinite(value)) return undefined;
  const labelKey = Object.keys(row).find((k) => !METRIC_FIELDS.includes(k) && typeof row[k] === 'string');
  const label = row._id !== undefined && row._id !== null && typeof row._id !== 'object' ? String(row._id) : labelKey ? String(row[labelKey]) : 'total';
  return { label, value };
}

export const valuesMatch = (expected: Record<string, number>, metric = 'revenue', tolerance = 0.5): Check => (res) => {
  const actual: Record<string, number> = {};
  for (const row of res.data?.rows ?? []) {
    const parsed = readRow(row, metric);
    if (parsed) actual[parsed.label] = parsed.value;
  }
  const problems = Object.entries(expected)
    .filter(([label, value]) => actual[label] === undefined || Math.abs(actual[label] - value) > tolerance)
    .map(([label, value]) => `${label}: expected ${Math.round(value)}, got ${actual[label] === undefined ? 'missing' : Math.round(actual[label])}`);
  const extra = Object.keys(actual).filter((label) => expected[label] === undefined);
  if (extra.length) problems.push(`unexpected rows: ${extra.join(', ')}`);
  return { name: `${metric} values match database (${Object.keys(expected).join(', ')})`, pass: problems.length === 0, detail: problems.join('; ') };
};

export const topRowIs = (label: string, metric = 'revenue'): Check => (res) => {
  const first = res.data?.rows?.[0];
  const parsed = first ? readRow(first, metric) : undefined;
  return { name: `first row is "${label}"`, pass: parsed?.label === label, detail: `got ${parsed?.label}` };
};

/** For headline numbers: exactly one row whose metric equals the expected value, whatever the row is labeled. */
export const singleValueIs = (expected: number, metric = 'revenue', tolerance = 1): Check => (res) => {
  const rows = res.data?.rows ?? [];
  const value = rows.length === 1 ? Number(rows[0][metric]) : NaN;
  return {
    name: `single ${metric} value is ${Math.round(expected)}`,
    pass: Number.isFinite(value) && Math.abs(value - expected) <= tolerance,
    detail: rows.length === 1 ? `got ${value}` : `got ${rows.length} rows`,
  };
};
