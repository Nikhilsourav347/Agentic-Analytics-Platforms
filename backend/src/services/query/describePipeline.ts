/**
 * Plain-English description of an aggregation pipeline, one line per stage, so users can check
 * what was calculated without reading MongoDB syntax. Unknown shapes fall back to the raw JSON.
 */

const MONTH_FORMAT = '%Y-%m';

function fieldName(value: unknown): string | undefined {
  return typeof value === 'string' && value.startsWith('$') ? value.slice(1) : undefined;
}

function groupKey(id: unknown): string {
  if (id === null || id === undefined) return 'one overall total';
  const name = fieldName(id);
  if (name) return `each ${name}`;
  if (typeof id === 'object') {
    const obj = id as Record<string, any>;
    if (obj.$dateToString) return obj.$dateToString.format === MONTH_FORMAT ? 'each month' : `each ${obj.$dateToString.format} period`;
    const parts = Object.entries(obj).map(([key, value]) => (value?.$dateToString ? 'month' : fieldName(value) ?? key));
    return `each combination of ${parts.join(', ')}`;
  }
  return JSON.stringify(id);
}

function accumulator(name: string, spec: any): string {
  if (!spec || typeof spec !== 'object') return name;
  const [op, arg] = Object.entries(spec)[0] ?? [];
  const field = fieldName(arg);
  switch (op) {
    case '$sum':
      return arg === 1 ? `the number of records (as "${name}")` : `total ${field ?? JSON.stringify(arg)}${field === name ? '' : ` (as "${name}")`}`;
    case '$avg':
      return `average ${field ?? JSON.stringify(arg)} (as "${name}")`;
    case '$min':
      return `lowest ${field} (as "${name}")`;
    case '$max':
      return `highest ${field} (as "${name}")`;
    case '$count':
      return `the number of records (as "${name}")`;
    default:
      return `${name} = ${op}(${JSON.stringify(arg)})`;
  }
}

function condition(field: string, value: any): string {
  if (value === null || typeof value !== 'object') return `${field} is ${JSON.stringify(value)}`;
  if (Array.isArray(value)) return `${field} is ${JSON.stringify(value)}`;
  const parts: string[] = [];
  const day = (v: unknown) => String(v).slice(0, 10);
  if ('$gte' in value && '$lt' in value) parts.push(`${field} from ${day(value.$gte)} up to (not including) ${day(value.$lt)}`);
  else {
    if ('$gte' in value) parts.push(`${field} on or after ${day(value.$gte)}`);
    if ('$gt' in value) parts.push(`${field} after ${day(value.$gt)}`);
    if ('$lt' in value) parts.push(`${field} before ${day(value.$lt)}`);
    if ('$lte' in value) parts.push(`${field} on or before ${day(value.$lte)}`);
  }
  if ('$in' in value) parts.push(`${field} is one of ${(value.$in as unknown[]).join(', ')}`);
  if ('$nin' in value) parts.push(`${field} is not ${(value.$nin as unknown[]).join(', ')}`);
  if ('$eq' in value) parts.push(`${field} is ${value.$eq}`);
  if ('$ne' in value) parts.push(`${field} is not ${value.$ne}`);
  return parts.length ? parts.join(' and ') : `${field} matches ${JSON.stringify(value)}`;
}

export function describePipeline(pipeline: any[] = []): string[] {
  const lines: string[] = [];
  let groupedBy: 'month' | 'other' | undefined;
  for (const stage of pipeline) {
    const [op, spec] = Object.entries(stage ?? {})[0] ?? [];
    switch (op) {
      case '$match': {
        const conditions = Object.entries(spec as Record<string, any>).map(([f, v]) => condition(f, v));
        lines.push(conditions.length ? `Keep records where ${conditions.join(', and ')}.` : 'Use all records.');
        break;
      }
      case '$group': {
        const { _id, ...rest } = spec as Record<string, any>;
        groupedBy = _id && typeof _id === 'object' && (_id as any).$dateToString ? 'month' : 'other';
        const values = Object.entries(rest).map(([name, acc]) => accumulator(name, acc));
        lines.push(`For ${groupKey(_id)}, calculate ${values.join(' and ') || 'nothing'}.`);
        break;
      }
      case '$sort': {
        const keys = Object.entries(spec as Record<string, number>).map(([f, dir]) => {
          const label = f === '_id' || f.startsWith('_id.') ? f.replace(/^_id\.?/, '') || (groupedBy === 'month' ? 'month' : 'group') : f;
          if (label === 'month') return `month (${dir === -1 ? 'newest' : 'oldest'} first)`;
          return `${label} ${dir === -1 ? '(highest first)' : '(lowest first)'}`;
        });
        lines.push(`Sort by ${keys.join(', then ')}.`);
        break;
      }
      case '$limit':
        lines.push(spec === 1000 ? 'Return at most 1000 rows (safety limit).' : `Keep only the first ${spec} rows.`);
        break;
      case '$project':
        lines.push(`Return the fields ${Object.keys(spec as object).join(', ')}.`);
        break;
      case '$count':
        lines.push(`Count the records (as "${spec}").`);
        break;
      case '$unwind':
        lines.push(`Split each record by the values in ${String(typeof spec === 'string' ? spec : (spec as any).path).replace('$', '')}.`);
        break;
      default:
        lines.push(`${op}: ${JSON.stringify(spec)}`);
    }
  }
  return lines;
}
