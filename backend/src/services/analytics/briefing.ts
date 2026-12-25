import { AppConfig } from '../../config/env.js';
import { DatasetConfig, dimensionNames, metricNames } from '../../config/dataset.js';
import type { MCPClient } from '../../core/context.js';
import { resolveRange, timeContextFromSchema } from '../query/timeContext.js';
import { dimensionLabel, formatValue, metricLabel, metricWord, subjectPhrase } from '../../config/semantics.js';

/**
 * "What changed" briefing: the biggest movers between the previous month and the latest month,
 * computed in code from one aggregation (no model call). Each card carries a question that the
 * rules classifier can answer, so clicking it starts the investigation.
 */

export interface BriefingCard {
  kind: 'overall' | 'decline' | 'gain';
  title: string;
  detail: string;
  change: string;
  question: string;
}

export interface Briefing {
  period: { previous: string; current: string };
  metric: string;
  cards: BriefingCard[];
}

const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
/** For titles that already say up/down/fell/rose: no sign. */
const size = (v: number) => `${Math.abs(v).toFixed(1)}%`;


export async function buildBriefing(mcp: MCPClient, dataset: DatasetConfig, config: AppConfig): Promise<Briefing | undefined> {
  const collection = dataset.primaryCollection;
  const dateField = dataset.collections[collection]?.dateField;
  const metric = metricNames(dataset)[0];
  if (!dateField || !metric) return undefined;
  const money = (v: number) => formatValue(dataset, metric, Math.round(v));
  const label = (field: string) => dimensionLabel(dataset, field);
  const word = metricWord(dataset, metric);

  const schema = await mcp.getSchema();
  const time = timeContextFromSchema(schema, collection, config.timeAnchor);
  const range = resolveRange('last_2_months', time);
  if (!range) return undefined;

  const dims = dimensionNames(dataset);
  const pipeline = [
    { $match: { [dateField]: { $gte: range.start, $lt: range.end } } },
    {
      $group: {
        _id: { month: { $dateToString: { format: '%Y-%m', date: `$${dateField}` } }, ...Object.fromEntries(dims.map((d) => [d, `$${d}`])) },
        [metric]: { $sum: `$${metric}` },
      },
    },
    { $limit: 1000 },
  ];
  const result = await mcp.executeQuery(collection, pipeline);
  const rows = result.success ? result.rows ?? result.data ?? [] : [];
  const months = [...new Set(rows.map((r) => String(r._id?.month)))].sort();
  if (months.length < 2) return undefined;
  const [previous, current] = months.slice(-2);

  const total = (month: string, field?: string, value?: string) =>
    rows
      .filter((r) => r._id?.month === month && (!field || r._id?.[field] === value))
      .reduce((acc, r) => acc + Number(r[metric] ?? 0), 0);

  const cards: BriefingCard[] = [];
  const prevTotal = total(previous);
  const curTotal = total(current);
  if (prevTotal > 0) {
    const change = ((curTotal - prevTotal) / prevTotal) * 100;
    cards.push({
      kind: 'overall',
      title: `${metricLabel(dataset, metric)} ${change < 0 ? 'fell' : 'rose'} ${size(change)} in ${current}`,
      detail: `${money(curTotal)} versus ${money(prevTotal)} in ${previous}.`,
      change: pct(change),
      question: change < 0 ? `Why did ${word} drop last month?` : `Show monthly ${word} for the last 12 months`,
    });
  }

  // Largest absolute decline and gain per dimension, so the cards point at what moved the total most.
  const movers: Array<{ field: string; value: string; delta: number; change: number; prev: number; cur: number }> = [];
  for (const field of dims) {
    const values = [...new Set(rows.map((r) => r._id?.[field]).filter((v): v is string => typeof v === 'string'))];
    if (values.length < 2) continue; // a single value just repeats the overall change
    for (const value of values) {
      const prev = total(previous, field, value);
      const cur = total(current, field, value);
      if (prev > 0) movers.push({ field, value, delta: cur - prev, change: ((cur - prev) / prev) * 100, prev, cur });
    }
  }
  const declines = movers.filter((m) => m.delta < 0).sort((a, b) => a.delta - b.delta);
  const gains = movers.filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta);

  const seenFields = new Set<string>();
  for (const m of declines) {
    if (seenFields.has(m.field) || cards.filter((c) => c.kind === 'decline').length >= 2) continue;
    seenFields.add(m.field);
    cards.push({
      kind: 'decline',
      title: `${m.value.toLowerCase().includes(label(m.field)) ? m.value : `${m.value} ${label(m.field)}`} down ${size(m.change)}`,
      detail: `${money(Math.abs(m.delta))} lower than ${previous} (${money(m.prev)} to ${money(m.cur)}). Largest ${label(m.field)} decline.`,
      change: pct(m.change),
      question: `Why did ${word} drop for ${subjectPhrase(dataset, m.field, m.value)}?`,
    });
  }
  const gain = gains[0];
  if (gain) {
    cards.push({
      kind: 'gain',
      title: `${gain.value.toLowerCase().includes(label(gain.field)) ? gain.value : `${gain.value} ${label(gain.field)}`} up ${size(gain.change)}`,
      detail: `${money(gain.delta)} higher than ${previous} (${money(gain.prev)} to ${money(gain.cur)}). Largest gain.`,
      change: pct(gain.change),
      question: `Show monthly ${word} for ${gain.value}`,
    });
  }

  return { period: { previous, current }, metric, cards };
}
