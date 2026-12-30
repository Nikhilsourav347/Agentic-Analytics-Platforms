import { DatasetConfig, DatasetField } from './dataset.js';

/**
 * Dataset vocabulary for the deterministic parts of the app (rules, templates, evidence, follow-ups,
 * briefing). Everything that used to say "revenue", "region" or "₹" asks this module instead, so a
 * second dataset or an uploaded CSV works without code changes.
 */

const fieldsOf = (ds: DatasetConfig) => ds.collections[ds.primaryCollection]?.fields ?? [];
export const RECORD_COUNT_METRIC = '_recordCount';

export function metricFields(ds: DatasetConfig): DatasetField[] {
  return fieldsOf(ds).filter((f) => f.role === 'metric');
}

export function dimensionFields(ds: DatasetConfig): DatasetField[] {
  return fieldsOf(ds).filter((f) => f.role === 'dimension');
}

export function field(ds: DatasetConfig, name: string | undefined): DatasetField | undefined {
  return name ? fieldsOf(ds).find((f) => f.name === name) : undefined;
}

export function defaultMetric(ds: DatasetConfig): string {
  return metricFields(ds)[0]?.name ?? 'value';
}

/** Words that refer to a field: its aliases, its name and its label, longest first. */
export function aliasesOf(f: DatasetField): string[] {
  const split = f.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  const label = (f.label ?? '').toLowerCase();
  const paymentAliases = /^(?:payment (?:method|mode)|mode of payment)$/.test(split) ? ['payment method', 'payment mode', 'mode of payment'] : [];
  const words = [...(f.aliases ?? []), ...paymentAliases, f.name.toLowerCase(), split, label, (f.plural ?? '').toLowerCase(),
    ...(f.role === 'metric' && label.startsWith('total ') ? [label.slice(6)] : [])];
  return [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length);
}

const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const wordPattern = (word: string) => new RegExp(`\\b${escape(word.toLowerCase())}\\b`, 'i');

/** The metric a piece of text names, preferring the longest matching alias. */
export function metricInText(ds: DatasetConfig, text: string): string | undefined {
  let best: { name: string; length: number } | undefined;
  for (const f of metricFields(ds)) {
    for (const alias of aliasesOf(f)) {
      if (wordPattern(alias).test(text) && (!best || alias.length > best.length)) best = { name: f.name, length: alias.length };
    }
  }
  return best?.name;
}

/** Dimensions a piece of text names as a breakdown ("by region"). */
export function dimensionsInText(ds: DatasetConfig, text: string): string[] {
  return dimensionFields(ds)
    .filter((f) => aliasesOf(f).some((alias) => wordPattern(alias).test(text)))
    .map((f) => f.name);
}

export function metricLabel(ds: DatasetConfig, metric: string | undefined): string {
  if (metric === RECORD_COUNT_METRIC) return 'Matching records';
  const f = field(ds, metric);
  if (f?.label) return f.label;
  const name = metric ?? 'value';
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

/** Lower-case word for a metric in a sentence or question, e.g. "revenue", "units sold". */
export function metricWord(ds: DatasetConfig, metric: string | undefined): string {
  return metricLabel(ds, metric).toLowerCase();
}

export function dimensionLabel(ds: DatasetConfig, dim: string | undefined): string {
  const f = field(ds, dim);
  return f?.label ?? (dim ?? 'group').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

export function dimensionPlural(ds: DatasetConfig, dim: string | undefined): string {
  const f = field(ds, dim);
  if (f?.plural) return f.plural;
  const label = dimensionLabel(ds, dim);
  return label.endsWith('y') ? `${label.slice(0, -1)}ies` : label.endsWith('s') ? label : `${label}s`;
}

export function formatValue(ds: DatasetConfig, metric: string | undefined, value: number): string {
  const f = field(ds, metric);
  const locale = ds.locale ?? 'en-US';
  const text = Number.isInteger(value) ? value.toLocaleString(locale) : value.toLocaleString(locale, { maximumFractionDigits: 2 });
  if (f?.unit === 'currency') return `${ds.currencySymbol}${text}`;
  if (f?.unitLabel) return `${text} ${f.unitLabel}`;
  return text;
}

/** Formatting hints the frontend uses for chart axes and tooltips. */
export function valueFormat(ds: DatasetConfig, metric: string | undefined): { prefix?: string; suffix?: string; locale: string } {
  const f = field(ds, metric);
  return {
    prefix: f?.unit === 'currency' ? ds.currencySymbol : undefined,
    suffix: f?.unit !== 'currency' && f?.unitLabel ? f.unitLabel : undefined,
    locale: ds.locale ?? 'en-US',
  };
}

/** Breakdown intent id for a dimension, and the reverse. */
export function breakdownIntentFor(ds: DatasetConfig, dim: string): string | undefined {
  return ds.intents.find((i) => i.dimension === dim)?.id;
}

export function dimensionOfIntent(ds: DatasetConfig, intentId: string | undefined): string | undefined {
  return ds.intents.find((i) => i.id === intentId)?.dimension;
}

/** The dimension to drill into after this one (the next one in the config, wrapping around). */
export function nextDimension(ds: DatasetConfig, dim: string): string | undefined {
  const dims = dimensionFields(ds).map((f) => f.name);
  if (dims.length < 2) return undefined;
  return dims[(dims.indexOf(dim) + 1) % dims.length];
}

/** "Product A", "the South region": a value is named with its dimension unless it already says it. */
export function subjectPhrase(ds: DatasetConfig, dim: string, value: string): string {
  const label = dimensionLabel(ds, dim);
  return value.toLowerCase().includes(label.toLowerCase()) ? value : `the ${value} ${label}`;
}

export function valuePhrase(ds: DatasetConfig, dim: string, value: string): string {
  const label = dimensionLabel(ds, dim);
  return value.toLowerCase().includes(label.toLowerCase()) ? value : `${value} ${label}`;
}
