import { DatasetConfig, DatasetField, STANDARD_TIME_RANGES, standardIntents } from '../../config/dataset.js';

/**
 * Turns an uploaded CSV file into a dataset: parses it, infers each column's role and builds a
 * DatasetConfig plus documents to insert. Rules:
 * - date: the first column where at least 90% of values parse as dates (required; trends and
 *   "last month" need one).
 * - metric: numeric columns, except id-like ones (name ends in "id", or every value is unique).
 * - dimension: repeated categorical text or recognized category columns with up to 50 values. Other text is kept but not
 *   offered for grouping (free text, names, emails).
 */

export const CSV_LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 50_000, maxColumns: 30 };

export interface InferredColumn {
  header: string;
  field: string;
  role: 'date' | 'metric' | 'dimension' | 'ignored';
  reason: string;
  distinct?: number;
}

export interface CsvDataset {
  dataset: DatasetConfig;
  documents: Record<string, unknown>[];
  columns: InferredColumn[];
  skippedRows: number;
}

/** RFC 4180-style parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (quoted) throw new Error('CSV_INVALID_QUOTES: close the quoted field before the end of the file.');
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** "Order Value (₹)" -> "orderValue". Safe as a MongoDB field name. */
export function toFieldName(header: string, used: Set<string>): string {
  const words = header
    .normalize('NFKD')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let name = words.map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join('') || 'column';
  if (/^\d/.test(name)) name = `c${name}`;
  let unique = name;
  for (let n = 2; used.has(unique) || ['_id', 'createdAt', 'updatedAt', 'constructor', 'prototype'].includes(unique); n++) unique = `${name}${n}`;
  used.add(unique);
  return unique;
}

function parseNumber(value: string): number | undefined {
  const cleaned = value.trim().replace(/^[₹$€£¥]\s?/, '').replace(/,/g, '').replace(/%$/, '');
  if (cleaned === '' || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(cleaned)) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function calendarDate(year: number, month: number, day: number): Date | undefined {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : undefined;
}

function parseDate(value: string): Date | undefined {
  const v = value.trim();
  if (!v) return undefined;
  let m = v.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?(?:[T ].*)?$/);
  if (m) return calendarDate(+m[1], +m[2], m[3] ? +m[3] : 1);
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // day/month/year (common outside the US)
  if (m) {
    const [a, b] = [+m[1], +m[2]];
    const [day, month] = a > 12 ? [a, b] : b > 12 ? [b, a] : [a, b];
    return calendarDate(+m[3], month, day);
  }
  if (/[a-z]{3}/i.test(v)) {
    const d = new Date(`${v} UTC`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return undefined;
}

const share = (values: string[], ok: (v: string) => boolean) => {
  const present = values.filter((v) => v.trim() !== '');
  return present.length ? present.filter(ok).length / present.length : 0;
};

const CURRENCY_WORDS = /(revenue|sales|amount|price|cost|payroll|salary|spend|income|profit|value|fee|budget|gmv|mrr|arr)/i;
const CATEGORY_COLUMNS = /^(?:payment(?:Method|Mode|Type|Channel|Status)?|modeOfPayment|transaction(?:Type|Status)|orderStatus|category|region|channel|segment|status)$/i;

export function buildCsvDataset(name: string, text: string, opts: { currencySymbol?: string; locale?: string } = {}): CsvDataset {
  if (Buffer.byteLength(text, 'utf8') > CSV_LIMITS.maxBytes) throw new Error(`CSV_TOO_LARGE: the file must be under ${CSV_LIMITS.maxBytes / 1024 / 1024} MB.`);
  const table = parseCsv(text);
  if (table.length < 2) throw new Error('CSV_EMPTY: the file needs a header row and at least one data row.');
  const [headers, ...body] = table;
  if (body.some((row) => row.length !== headers.length)) throw new Error('CSV_INVALID_ROW: every row must have the same number of columns as the header.');
  if (headers.length > CSV_LIMITS.maxColumns) throw new Error(`CSV_TOO_WIDE: at most ${CSV_LIMITS.maxColumns} columns are supported.`);
  if (body.length > CSV_LIMITS.maxRows) throw new Error(`CSV_TOO_LONG: at most ${CSV_LIMITS.maxRows.toLocaleString()} rows are supported.`);

  const used = new Set<string>();
  const columns: InferredColumn[] = headers.map((header) => ({ header: header.trim() || 'column', field: toFieldName(header || 'column', used), role: 'ignored', reason: '' }));
  const valuesOf = (i: number) => body.map((r) => r[i] ?? '');

  let dateIndex = -1;
  columns.forEach((col, i) => {
    const values = valuesOf(i);
    const present = values.filter((v) => v.trim() !== '');
    const distinct = new Set(present.map((v) => v.trim())).size;
    col.distinct = distinct;
    if (present.length === 0) {
      col.reason = 'empty column';
      return;
    }
    if (dateIndex === -1 && share(values, (v) => !!parseDate(v)) >= 0.9 && share(values, (v) => parseNumber(v) !== undefined) < 0.9) {
      dateIndex = i;
      col.role = 'date';
      col.reason = 'values are dates';
      return;
    }
    if (share(values, (v) => parseNumber(v) !== undefined) >= 0.95) {
      const idLike = /(^id$|_id$|id$)/i.test(col.header.replace(/\s/g, '')) || (distinct === present.length && present.length > 20 && present.every((v) => /^\d+$/.test(v.trim())));
      col.role = idLike ? 'ignored' : 'metric';
      col.reason = idLike ? 'looks like an identifier' : 'values are numbers';
      return;
    }
    const categorical = CATEGORY_COLUMNS.test(col.field) || (distinct >= 2 && distinct < present.length);
    if (categorical && distinct <= 50 && present.every((v) => v.length <= 100 && !/[\r\n\t]/.test(v))) {
      col.role = 'dimension';
      col.reason = `${distinct} distinct values`;
      return;
    }
    col.reason = distinct < 2 ? 'only one distinct value' : `too many distinct values (${distinct}) to group by`;
  });

  if (dateIndex === -1) throw new Error('CSV_NO_DATE: no date column was found. Trends and "last month" need one column of dates (for example 2026-09-15).');
  const metrics = columns.filter((c) => c.role === 'metric');
  if (!metrics.length) throw new Error('CSV_NO_METRIC: no numeric column was found to analyze.');

  const documents: Record<string, unknown>[] = [];
  let skippedRows = 0;
  for (const row of body) {
    const date = parseDate(row[dateIndex] ?? '');
    if (!date) {
      skippedRows++;
      continue;
    }
    const doc: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      const raw = (row[i] ?? '').trim();
      if (col.role === 'date') doc[col.field] = date;
      else if (col.role === 'metric') doc[col.field] = parseNumber(raw) ?? 0;
      else if (raw !== '') doc[col.field] = raw;
    });
    documents.push(doc);
  }
  if (!documents.length) throw new Error('CSV_NO_ROWS: no row had a readable date.');

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'data';
  const id = `upload_${slug}`;
  const label = (c: InferredColumn) => c.header.replace(/\s*\(.*\)\s*$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
  const dateField = columns[dateIndex].field;
  const dims = columns.filter((c) => c.role === 'dimension');
  const fields: DatasetField[] = [
    { name: '_id', type: 'objectId', role: 'id' },
    { name: dateField, type: 'date', role: 'date', label: label(columns[dateIndex]) },
    ...dims.map((c) => {
      const values = [...new Set(documents.map((d) => d[c.field]).filter((v): v is string => typeof v === 'string'))].sort();
      const l = label(c).toLowerCase();
      return { name: c.field, type: 'string' as const, role: 'dimension' as const, label: l, aliases: [l, `${l}s`, ...(c.field === 'expenseCategory' ? ['category', 'categories'] : [])], values };
    }),
    ...metrics.map((c) => {
      const l = label(c);
      const currency = CURRENCY_WORDS.test(c.header) || /[₹$€£]/.test(c.header);
      return { name: c.field, type: 'number' as const, role: 'metric' as const, label: l.charAt(0).toUpperCase() + l.slice(1), unit: currency ? ('currency' as const) : ('number' as const), aliases: [l.toLowerCase(), ...(l.toLowerCase().startsWith('overtime ') ? ['overtime'] : []), ...(l.toLowerCase() === 'amount' ? ['expense', 'expenses', 'spend'] : []), ...(c.field === 'stockReceived' ? ['received'] : [])] };
    }),
    ...columns.filter((c) => c.role === 'ignored' && c.distinct).map((c) => ({ name: c.field, type: 'string' as const, role: 'system' as const })),
  ];

  const firstMetric = metrics[0] ? label(metrics[0]).toLowerCase() : 'value';
  const firstDim = dims[0] ? label(dims[0]).toLowerCase() : undefined;
  const dataset: DatasetConfig = {
    id,
    title: name.trim().slice(0, 60) || 'Uploaded data',
    description: `Uploaded CSV with ${documents.length} rows: ${metrics.map(label).join(', ')}${dims.length ? ` by ${dims.map(label).join(', ')}` : ''}.`,
    currencySymbol: opts.currencySymbol ?? '₹',
    locale: opts.locale ?? 'en-IN',
    source: 'upload',
    primaryCollection: id,
    collections: { [id]: { description: 'Rows from the uploaded CSV file.', dateField, fields } },
    intents: standardIntents(dims.map((c) => ({ name: c.field })), dateField),
    timeRanges: STANDARD_TIME_RANGES,
    sampleQuestions: [
      `What was total ${firstMetric} last month?`,
      `Show monthly ${firstMetric} for the last 12 months`,
      ...(firstDim ? [`Which ${firstDim} has the highest ${firstMetric}?`] : []),
      `Why did ${firstMetric} drop last month?`,
      `Forecast ${firstMetric} for next month`,
    ],
  };
  return { dataset, documents, columns, skippedRows };
}
