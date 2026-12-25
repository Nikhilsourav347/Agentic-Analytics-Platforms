import { MCPGetSchemaResponse } from '../../mcp/schemas/mcpSchemas.js';

export interface TimeRange {
  label: string;
  /** Inclusive start, ISO timestamp (UTC). */
  start: string;
  /** Exclusive end, ISO timestamp (UTC). Use with $lt. */
  end: string;
}

export interface TimeContext {
  anchor: 'latest-data' | 'wall-clock';
  /** "YYYY-MM" treated as "last month". */
  lastMonth: string;
  dataStart?: string;
  dataEnd?: string;
  ranges: TimeRange[];
}

const iso = (d: Date) => d.toISOString();
const monthStart = (year: number, month: number) => new Date(Date.UTC(year, month, 1));
const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

function monthsAgo(from: Date, n: number): Date {
  return monthStart(from.getUTCFullYear(), from.getUTCMonth() - n);
}

/**
 * Pure function: turns the data's newest date (or today) into exact, unambiguous ranges.
 * "last month" is the calendar month that contains `dataEnd` in latest-data mode, and the month
 * before today's month in wall-clock mode. "Last N months" always end with that month.
 */
export function buildTimeContext(opts: {
  anchor: 'latest-data' | 'wall-clock';
  dataStart?: Date;
  dataEnd?: Date;
  now?: Date;
}): TimeContext {
  const now = opts.now ?? new Date();
  const reference = opts.anchor === 'latest-data' && opts.dataEnd ? opts.dataEnd : now;
  const lastMonthStart =
    opts.anchor === 'latest-data' && opts.dataEnd
      ? monthStart(reference.getUTCFullYear(), reference.getUTCMonth())
      : monthsAgo(monthStart(reference.getUTCFullYear(), reference.getUTCMonth()), 1);
  const endExclusive = monthsAgo(lastMonthStart, -1);

  const range = (label: string, months: number): TimeRange => ({
    label,
    start: iso(monthsAgo(lastMonthStart, months - 1)),
    end: iso(endExclusive),
  });

  return {
    anchor: opts.anchor,
    lastMonth: monthKey(lastMonthStart),
    dataStart: opts.dataStart && iso(opts.dataStart),
    dataEnd: opts.dataEnd && iso(opts.dataEnd),
    ranges: [
      range('last month', 1),
      { label: 'previous month (the month before last month)', start: iso(monthsAgo(lastMonthStart, 1)), end: iso(lastMonthStart) },
      range('last 2 months', 2),
      range('last 3 months', 3),
      range('last 6 months', 6),
      range('last 12 months', 12),
    ],
  };
}

/** Reads the date range reported by the MCP get_schema tool and builds the time context. */
export function timeContextFromSchema(
  schema: MCPGetSchemaResponse | undefined,
  collection: string,
  anchor: 'latest-data' | 'wall-clock',
  now?: Date
): TimeContext {
  const range = schema?.collections?.find((c) => c.name === collection)?.dateRange;
  return buildTimeContext({
    anchor,
    dataStart: range ? new Date(range.min) : undefined,
    dataEnd: range ? new Date(range.max) : undefined,
    now,
  });
}

const RANGE_LABELS: Record<string, string> = {
  last_month: 'last month',
  last_2_months: 'last 2 months',
  last_3_months: 'last 3 months',
  last_6_months: 'last 6 months',
  last_12_months: 'last 12 months',
};

/**
 * Turns an intent time range into the months it covers, e.g. "2026-09" or "2025-10 to 2026-09".
 * Returns undefined for ranges without fixed bounds (all_time, specific_period).
 */
/** Exact bounds for an intent time range, or undefined for all_time / specific_period. */
export function resolveRange(timeRange: string | undefined, ctx: TimeContext): TimeRange | undefined {
  const label = timeRange ? RANGE_LABELS[timeRange] : undefined;
  return label ? ctx.ranges.find((r) => r.label === label) : undefined;
}

export function describePeriod(timeRange: string | undefined, ctx: TimeContext): string | undefined {
  const range = resolveRange(timeRange, ctx);
  if (!range) return undefined;
  // Never describe months before the data starts ("last 12 months" of 9 months of data).
  const dataStartMonth = ctx.dataStart?.slice(0, 7);
  const requestedStart = range.start.slice(0, 7);
  const startMonth = dataStartMonth && dataStartMonth > requestedStart ? dataStartMonth : requestedStart;
  const end = new Date(range.end);
  end.setUTCMonth(end.getUTCMonth() - 1);
  const endMonth = end.toISOString().slice(0, 7);
  return startMonth === endMonth ? startMonth : `${startMonth} to ${endMonth}`;
}

/** Text block for the system prompt. */
export function formatTimeContext(ctx: TimeContext, dateField: string): string {
  const lines = [
    'TIME RULES (do all date reasoning with these exact values; never compute dates yourself):',
    ctx.dataStart && ctx.dataEnd
      ? `- Data covers ${ctx.dataStart.slice(0, 10)} to ${ctx.dataEnd.slice(0, 10)}.`
      : '- The data range is unknown.',
    ctx.anchor === 'latest-data'
      ? `- "Now" is the newest month with data (${ctx.lastMonth}). "Last month", "this month" and "latest month" all mean ${ctx.lastMonth}.`
      : `- "Last month" means ${ctx.lastMonth}, relative to today.`,
    ...ctx.ranges.map((r) => `- ${r.label}: ${dateField} >= "${r.start}" and ${dateField} < "${r.end}"`),
    '- A named month (e.g. "August 2026"): from the 1st of that month (inclusive) to the 1st of the next month (exclusive).',
    `- Write dates ONLY as ISO strings inside $match, for example { "${dateField}": { "$gte": "2026-08-01T00:00:00.000Z", "$lt": "2026-09-01T00:00:00.000Z" } }.`,
    '- They are converted to real dates automatically. Do NOT use $date, $dateFromString, $dateSubtract, $expr, $$NOW or any date arithmetic.',
    '- To group by month use { "$dateToString": { "format": "%Y-%m", "date": "$' + dateField + '" } }.',
  ];
  return lines.join('\n');
}
