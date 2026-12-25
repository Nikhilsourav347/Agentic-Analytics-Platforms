/** CSV export and clipboard helpers for answers. */

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'object' ? Object.values(value as Record<string, unknown>).join(' · ') : String(value);
  if (typeof value !== 'number' && /^[\s\uFEFF]*[=+@-]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows to CSV. A grouped `_id` object ({ month, region }) is split into one column per key. */
export function toCsv(rows: Record<string, any>[], columns?: string[]): string {
  if (!rows.length) return '';
  const idKeys = [...new Set(rows.flatMap((r) => (r._id && typeof r._id === 'object' ? Object.keys(r._id) : [])))];
  const base = (columns?.length ? columns : Object.keys(rows[0])).filter((c) => !(c === '_id' && idKeys.length));
  const header = [...idKeys, ...base.map((c) => (c === '_id' ? 'group' : c))];
  const lines = rows.map((r) => [...idKeys.map((k) => cell(r._id?.[k])), ...base.map((c) => cell(r[c]))].join(','));
  return [header.map(cell).join(','), ...lines].join('\n');
}

export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function fileNameFor(question: string): string {
  const slug = question.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'result';
  return `${slug}.csv`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
