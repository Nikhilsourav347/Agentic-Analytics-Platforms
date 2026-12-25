import mongoose from 'mongoose';
import { MongoService } from '../src/services/database/mongoService.js';

export interface SalesTruth {
  prevMonth: string;
  currMonth: string;
  overallChangePct: number;
  /** Region with the largest percentage decline between the last two months. */
  worstRegion: { name: string; changePct: number };
  worstProduct: { name: string; changePct: number };
  /** The latest month in the data, which the evals treat as "now". */
  latestMonth: string;
  latestMonthRevenue: number;
  last2MonthsRevenue: Record<string, number>;
  last3MonthsRevenue: Record<string, number>;
  regionAug2026: Record<string, number>;
  topProductSep2026: string;
  topProductByUnits: string;
  topSegment: string;
  southByMonth: Record<string, number>;
}

async function monthlyBy(field: 'region' | 'product' | null) {
  await MongoService.getInstance().connect();
  const db = mongoose.connection.db!;
  const rows = await db
    .collection('sales')
    .aggregate([
      {
        $group: {
          _id: { month: { $dateToString: { format: '%Y-%m', date: '$date' } }, key: field ? `$${field}` : 'all' },
          revenue: { $sum: '$revenue' },
        },
      },
    ])
    .toArray();
  return rows.map((r: any) => ({ month: r._id.month as string, key: r._id.key as string, revenue: r.revenue as number }));
}

function worstChange(rows: { month: string; key: string; revenue: number }[], prev: string, curr: string) {
  const keys = [...new Set(rows.map((r) => r.key))];
  const changes = keys.map((key) => {
    const p = rows.find((r) => r.month === prev && r.key === key)?.revenue ?? 0;
    const c = rows.find((r) => r.month === curr && r.key === key)?.revenue ?? 0;
    return { name: key, changePct: p > 0 ? ((c - p) / p) * 100 : 0 };
  });
  return changes.sort((a, b) => a.changePct - b.changePct)[0];
}

/** Compute the real answer to "why did sales decrease last month" straight from MongoDB. */
export async function computeSalesTruth(): Promise<SalesTruth> {
  const overall = await monthlyBy(null);
  const months = [...new Set(overall.map((r) => r.month))].sort();
  const prevMonth = months[months.length - 2];
  const currMonth = months[months.length - 1];
  const prev = overall.find((r) => r.month === prevMonth)!.revenue;
  const curr = overall.find((r) => r.month === currMonth)!.revenue;

  const last3 = months.slice(-3);
  const monthly = await oracleSumBy('month');
  const pick = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, monthly[k]]));

  return {
    prevMonth,
    currMonth,
    overallChangePct: ((curr - prev) / prev) * 100,
    worstRegion: worstChange(await monthlyBy('region'), prevMonth, currMonth),
    worstProduct: worstChange(await monthlyBy('product'), prevMonth, currMonth),
    latestMonth: currMonth,
    latestMonthRevenue: curr,
    last2MonthsRevenue: pick(months.slice(-2)),
    last3MonthsRevenue: pick(last3),
    regionAug2026: await oracleSumBy('region', { months: ['2026-08'] }),
    topProductSep2026: topKey(await oracleSumBy('product', { months: ['2026-09'] })),
    topProductByUnits: topKey(await oracleSumBy('product', { metric: 'unitsSold' })),
    topSegment: topKey(await oracleSumBy('customerSegment')),
    southByMonth: await oracleSumBy('month', { region: 'South' }),
  };
}

// ---------------------------------------------------------------------------
// Oracle: answers computed directly from MongoDB, independent of the agents.
// Eval cases compare agent output against these values.
// ---------------------------------------------------------------------------

export type OracleDimension = 'month' | 'region' | 'product' | 'category' | 'customerSegment' | null;

export interface OracleOptions {
  metric?: 'revenue' | 'unitsSold';
  /** Restrict to these "YYYY-MM" months. */
  months?: string[];
  region?: string;
}

/** Sum of a metric grouped by a dimension (or one total under the key "total"). */
export async function oracleSumBy(dimension: OracleDimension, options: OracleOptions = {}): Promise<Record<string, number>> {
  await MongoService.getInstance().connect();
  const db = mongoose.connection.db!;
  const metric = options.metric ?? 'revenue';
  const match: Record<string, unknown> = {};
  if (options.region) match.region = options.region;

  const rows = await db
    .collection('sales')
    .aggregate([
      { $addFields: { _month: { $dateToString: { format: '%Y-%m', date: '$date' } } } },
      ...(options.months ? [{ $match: { _month: { $in: options.months } } }] : []),
      { $match: match },
      {
        $group: {
          _id: dimension === null ? 'total' : dimension === 'month' ? '$_month' : `$${dimension}`,
          value: { $sum: `$${metric}` },
        },
      },
    ])
    .toArray();

  return Object.fromEntries(rows.map((r: any) => [String(r._id), r.value as number]));
}

/** The last `n` months present in the data, oldest first. */
export async function oracleLatestMonths(n: number): Promise<string[]> {
  const byMonth = await oracleSumBy('month');
  return Object.keys(byMonth).sort().slice(-n);
}

export function topKey(values: Record<string, number>): string {
  return Object.entries(values).sort((a, b) => b[1] - a[1])[0][0];
}
