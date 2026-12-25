import { matchesDatasetScope } from '../auth/access.js';
import { getDataset } from '../config/dataset.js';
import { coerceDates, dateFieldsOf, isDateLiteral } from './dateCoercion.js';

export interface QueryValidationResult {
  valid: boolean;
  risk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  violations: string[];
  sanitizedPipeline?: any[];
  error?: string;
}

const stages = new Set(['$match', '$group', '$project', '$sort', '$limit', '$unwind', '$count']);
const operators = new Set([
  '$dateToString', '$sum', '$avg', '$min', '$max', '$count', '$first', '$last',
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$and', '$or', '$nor', '$not',
  '$cond', '$ifNull', '$multiply', '$divide', '$add', '$subtract', '$concat', '$substr', '$toUpper', '$toLower',
  '$size', '$type', '$arrayElemAt', '$expr', '$exists', '$dateFromString', '$dateAdd', '$dateSubtract',
  '$dateTrunc', '$dateDiff', '$year', '$month', '$dayOfMonth', '$round', '$abs', '$cmp',
]);
const reserved = new Set(['__proto__', 'constructor', 'prototype']);
const record = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const name = (value: string) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value) && !reserved.has(value);

export class QueryGuardian {
  static validate(collection: string, pipeline: any[] = []): QueryValidationResult {
    const dataset = getDataset();
    if (!matchesDatasetScope(dataset)) return { valid: false, risk: 'HIGH', violations: ['Dataset access denied.'] };
    const allowed = Object.keys(dataset.collections);
    const spec = allowed.includes(collection) ? dataset.collections[collection] : undefined;
    const violations: string[] = [];

    if (!spec) violations.push(`Unknown collection: "${collection}". Allowed collections: ${allowed.join(', ')}.`);
    if (!Array.isArray(pipeline) || pipeline.length < 1 || pipeline.length > 10) {
      violations.push('Use a pipeline with 1 to 10 aggregation stage objects.');
      return { valid: false, risk: 'HIGH', violations };
    }

    let fields = new Set((spec?.fields ?? []).filter((field) => field.role !== 'system').map((field) => field.name));
    let visited = 0;
    const checkField = (field: string) => {
      if (!fields.has(field)) violations.push(`Unknown field: "${field}".`);
    };

    function inspect(value: unknown, context: 'expression' | 'match' | 'condition', depth: number): void {
      if (++visited > 1500 || depth > 16) { violations.push('Pipeline expressions exceed the complexity limit.'); return; }
      if (typeof value === 'string' && context === 'expression' && value.startsWith('$')) {
        if (value !== '$$NOW') checkField(value.slice(1));
        return;
      }
      if (Array.isArray(value)) {
        for (const child of value) {
          if (visited > 1500) break;
          inspect(child, context, depth + 1);
        }
        return;
      }
      if (!record(value) || isDateLiteral(value)) return;
      for (const [key, child] of Object.entries(value)) {
        if (visited > 1500) break;
        if (reserved.has(key)) { violations.push(`Invalid key: "${key}".`); continue; }
        if (key.startsWith('$')) {
          if (!operators.has(key)) {
            violations.push(`Unrecognized operator: "${key}". Use only read-only operators and plain ISO dates.`);
            continue;
          }
          inspect(child, key === '$expr' ? 'expression' : context, depth + 1);
        } else if (context === 'match') {
          checkField(key);
          inspect(child, 'condition', depth + 1);
        } else {
          inspect(child, context, depth + 1);
        }
      }
    }

    for (const stage of pipeline) {
      if (!record(stage) || Object.keys(stage).length !== 1) { violations.push('Every stage must contain exactly one stage operator.'); continue; }
      const [op, value] = Object.entries(stage)[0];
      if (!stages.has(op)) { violations.push(`Unrecognized or forbidden stage: "${op}".`); continue; }

      if (op === '$limit') {
        if (!Number.isInteger(value) || value < 1 || value > 1000) violations.push('Limit must be an integer between 1 and 1000.');
      } else if (op === '$count') {
        if (typeof value !== 'string' || !name(value)) violations.push('Provide a valid count output field.');
        else fields = new Set([value]);
      } else if (op === '$unwind') {
        if (typeof value !== 'string' || !value.startsWith('$')) violations.push('Use a field path for $unwind.');
        else inspect(value, 'expression', 0);
      } else if (!record(value)) {
        violations.push(`${op} requires an object.`);
      } else if (op === '$match') {
        inspect(value, 'match', 0);
      } else if (op === '$sort') {
        for (const [key, direction] of Object.entries(value)) {
          checkField(key);
          if (direction !== 1 && direction !== -1) violations.push('Sort directions must be 1 or -1.');
        }
      } else {
        const output = new Set<string>();
        const exclusion = op === '$project' && Object.entries(value).every(([, expr]) => expr === 0 || expr === false);
        if (exclusion) for (const field of fields) output.add(field);
        if (op === '$project' && value._id !== 0 && value._id !== false && fields.has('_id')) output.add('_id');
        for (const [key, expression] of Object.entries(value)) {
          if (!name(key)) { violations.push(`Invalid output field: "${key}".`); continue; }
          if (op === '$project' && [1, 0, true, false].includes(expression)) {
            checkField(key);
            if (expression === 0 || expression === false) { output.delete(key); continue; }
          } else {
            inspect(expression, 'expression', 0);
          }
          output.add(key);
          if (record(expression) && Object.keys(expression).every((part) => name(part))) {
            Object.keys(expression).forEach((part) => output.add(`${key}.${part}`));
          }
        }
        fields = output;
      }
    }

    if (spec && !violations.length) {
      try { coerceDates(pipeline, dateFieldsOf(dataset, collection)); }
      catch (err) { violations.push((err as Error).message); }
    }
    const errors = [...new Set(violations)];
    return { valid: !errors.length, risk: errors.length ? 'HIGH' : 'LOW', violations: errors,
      sanitizedPipeline: errors.length ? undefined : pipeline, error: errors.join(' | ') || undefined };
  }
}
