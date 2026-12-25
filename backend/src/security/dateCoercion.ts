import { DatasetConfig } from '../config/dataset.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const COMPARISON_OPERATORS = new Set(['$eq', '$ne', '$gt', '$gte', '$lt', '$lte']);
const LOGICAL_OPERATORS = new Set(['$and', '$or', '$nor']);

export function dateFieldsOf(dataset: DatasetConfig, collection: string): Set<string> {
  const fields = dataset.collections[collection]?.fields ?? [];
  return new Set(fields.filter((f) => f.type === 'date').map((f) => f.name));
}

export function isIsoDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value) || Number.isNaN(Date.parse(toParsable(value)))) return false;
  const day = value.slice(0, 10);
  return new Date(day + 'T00:00:00Z').toISOString().startsWith(day);
}

/** Date-only strings are read as UTC midnight, never as local time. */
function toParsable(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value.replace(' ', 'T') + (/Z$|[+-]\d{2}:?\d{2}$/.test(value) ? '' : 'Z');
}

export function toDate(value: string): Date {
  return new Date(toParsable(value));
}

/** A Mongo extended-JSON date literal: { "$date": "2026-09-01" }. */
export function isDateLiteral(value: unknown): value is { $date: string } {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value as object).length === 1 &&
    isIsoDateString((value as { $date?: unknown }).$date)
  );
}

function coerceCondition(condition: unknown): unknown {
  if (isIsoDateString(condition)) return toDate(condition);
  if (typeof condition === 'string') throw new Error('INVALID_DATE: Use a real calendar date in ISO format.');
  if (Array.isArray(condition)) return condition.map(coerceCondition);
  if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [op, value] of Object.entries(condition as Record<string, unknown>)) {
      out[op] = COMPARISON_OPERATORS.has(op) || op === '$in' || op === '$nin' ? coerceCondition(value) : value;
    }
    return out;
  }
  return condition;
}

function coerceMatch(match: unknown, dateFields: Set<string>): unknown {
  if (!match || typeof match !== 'object' || Array.isArray(match)) return match;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(match as Record<string, unknown>)) {
    if (LOGICAL_OPERATORS.has(key) && Array.isArray(value)) {
      out[key] = value.map((v) => coerceMatch(v, dateFields));
    } else if (key === '$expr') {
      out[key] = coerceExpr(value, dateFields);
    } else if (dateFields.has(key.split('.')[0])) {
      out[key] = coerceCondition(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** In aggregation expressions, a comparison like ["$date", "2026-09-01"] needs a real Date on the right. */
function coerceExpr(expr: unknown, dateFields: Set<string>): unknown {
  if (Array.isArray(expr)) {
    const refsDateField = expr.some((e) => typeof e === 'string' && e.startsWith('$') && dateFields.has(e.slice(1).split('.')[0]));
    return expr.map((e) => refsDateField && typeof e === 'string' && !e.startsWith('$')
      ? coerceCondition(e) : coerceExpr(e, dateFields));
  }
  if (expr && typeof expr === 'object' && !(expr instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(expr as Record<string, unknown>)) out[k] = coerceExpr(v, dateFields);
    return out;
  }
  return expr;
}

/** Replace { "$date": "..." } literals anywhere in the pipeline with real Dates. */
function resolveLiterals(node: unknown): unknown {
  if (isDateLiteral(node)) return toDate(node.$date);
  if (Array.isArray(node)) return node.map(resolveLiterals);
  if (node && typeof node === 'object' && !(node instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = resolveLiterals(v);
    return out;
  }
  return node;
}

/**
 * Convert ISO date strings that agents write into real Dates before the pipeline runs:
 * - values compared against date fields in $match (including inside $and/$or and $expr)
 * - { "$date": "..." } literals anywhere
 * Strings elsewhere (for example group keys or labels) are left alone.
 */
export function coerceDates(pipeline: any[], dateFields: Set<string>): any[] {
  return pipeline.map((stage) => {
    if (stage && typeof stage === 'object' && '$match' in stage) {
      return { ...stage, $match: resolveLiterals(coerceMatch(stage.$match, dateFields)) };
    }
    return resolveLiterals(stage);
  });
}
