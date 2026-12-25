/**
 * Checks that executed rows have the shape the intent asked for. A pipeline can be safe and still
 * answer a different question (two months for "total last month", one region for "by region").
 * Returns undefined when the shape fits, otherwise a reason the query agent can repair against.
 */

import { getDataset } from '../../config/dataset.js';
import { dimensionOfIntent } from '../../config/semantics.js';

const MONTH = /^\d{4}-\d{2}/;

function keyOf(row: Record<string, any>): unknown {
  return row._id ?? row.month;
}

export function checkResultShape(
  intent: { intent?: string; metric?: string; filters?: Record<string, unknown> } | undefined,
  rows: Record<string, any>[],
  question = ''
): string | undefined {
  if (!intent?.intent || rows.length === 0) return undefined;
  const name = intent.intent;
  const metric = intent.metric;

  if (metric && !rows.some((row) => typeof row[metric] === 'number')) {
    return `Each row must include the numeric field "${metric}" (the requested metric). Use { "${metric}": { "$sum": "$${metric}" } } in $group.`;
  }

  if (name === 'kpi' && rows.length !== 1) {
    return `A single total was requested but ${rows.length} rows came back. Use { "$group": { "_id": null, ... } } so exactly one row is returned.`;
  }

  const monthly = rows.every((row) => MONTH.test(String(keyOf(row) ?? '')));
  if (['sales_trend', 'comparison', 'root_cause_analysis', 'forecast'].includes(name) && !monthly) {
    return 'A month-by-month result was requested. Group by { "$dateToString": { "format": "%Y-%m", "date": "$date" } } as _id and sort by _id ascending.';
  }
  if (name === 'forecast' && rows.length < 3) {
    return 'A forecast needs at least 3 months of history. Group by month over the last 12 months.';
  }
  if (name === 'root_cause_analysis' && rows.length < 2) {
    return 'Root-cause analysis needs the previous month and the last month (2 rows). Use the "last 2 months" range.';
  }

  const field = dimensionOfIntent(getDataset(), name);
  if (field) {
    if (monthly) return `A breakdown by "${field}" was requested, not by month. Group by "$${field}".`;
    // "Which region is highest" may legitimately return one row; "sales by region" should return all.
    const asksForOne = /\b(highest|lowest|top|best|worst|most|least|largest|smallest|leading)\b/i.test(question);
    const filteredToOne = intent.filters && field in intent.filters;
    if (rows.length === 1 && !asksForOne && !filteredToOne) {
      return `A breakdown by "${field}" was requested but only 1 row came back. Group by "$${field}" and do not $limit to 1.`;
    }
  }
  return undefined;
}
