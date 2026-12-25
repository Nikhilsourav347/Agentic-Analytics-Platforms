/**
 * Number formatting shared by charts and the dashboard. The backend sends a format per chart
 * (currency prefix, unit suffix, locale) from the dataset config. Without one, revenue is shown
 * in rupees for older saved dashboard items.
 */

export interface ValueFormat {
  prefix?: string;
  suffix?: string;
  locale?: string;
  label?: string;
}

const legacyFormat = (metric?: string): ValueFormat =>
  metric === 'revenue' ? { prefix: '₹', locale: 'en-IN' } : metric === 'unitsSold' ? { locale: 'en-IN' } : { locale: 'en-IN' };

export function formatMetricValue(value: unknown, metric?: string, format?: ValueFormat): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return String(value ?? '—');
  const f = format ?? legacyFormat(metric);
  const text = value.toLocaleString(f.locale ?? 'en-IN', { maximumFractionDigits: 2 });
  return `${f.prefix ?? ''}${text}${f.suffix ? ` ${f.suffix}` : ''}`;
}

/** Compact axis ticks: ₹4.9L, ₹1.2Cr for en-IN currency; 8.0k / 1.2M otherwise. */
export function formatAxisTick(value: unknown, metric?: string, format?: ValueFormat): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return '';
  const f = format ?? legacyFormat(metric);
  const prefix = f.prefix ?? '';
  const abs = Math.abs(value);
  if (prefix && (f.locale ?? 'en-IN') === 'en-IN') {
    if (abs >= 1e7) return `${prefix}${(value / 1e7).toFixed(1)}Cr`;
    if (abs >= 1e5) return `${prefix}${(value / 1e5).toFixed(1)}L`;
  }
  if (abs >= 1e6) return `${prefix}${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${prefix}${(value / 1e3).toFixed(prefix ? 0 : 1)}k`;
  return `${prefix}${value}`;
}

export function metricLabel(metric?: string, format?: ValueFormat): string {
  if (metric === 'forecast') return 'Forecast';
  if (format?.label) return format.label;
  if (metric === 'unitsSold') return 'Units sold';
  if (metric === 'revenue') return 'Revenue';
  return (metric ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

/** "+12.3%" -> up, "-4.0%" -> down, anything else -> neutral. */
export function changeDirection(change?: string): 'up' | 'down' | 'neutral' {
  if (!change) return 'neutral';
  const match = change.match(/^([+-])?\d+(?:\.\d+)?%$/);
  if (!match) return 'neutral';
  return match[1] === '-' ? 'down' : Number.parseFloat(change) === 0 ? 'neutral' : 'up';
}
