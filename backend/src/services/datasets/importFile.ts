import { readSheet } from 'read-excel-file/node';
import { fromBuffer } from 'yauzl';
import { RequestError } from '../../auth/accounts.js';
import { buildCsvDataset, CSV_LIMITS } from './csvDataset.js';

export const MAX_IMPORT_BYTES = CSV_LIMITS.maxBytes;
export const MAX_BATCH_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_BYTES = 28 * 1024 * 1024;

export function safePath(value: string) {
  const parts = value.split('/');
  if (value.length > 260 || parts.length > 12 || parts.some((part) =>
    !part || part.length > 100 || part === '.' || part === '..' || /[\\:*?"<>|\u0000-\u001f\u007f]/.test(part))) {
    throw new RequestError(400, 'Invalid file or folder path.');
  }
  return value;
}

const scalar = (value: unknown) => value == null || ['string', 'number', 'boolean'].includes(typeof value);
function csvCell(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  if (value == null) return '';
  return '"' + String(value).replace(/"/g, '""') + '"';
}

function jsonRows(text: string): unknown[][] {
  const value: unknown = JSON.parse(text);
  const records: unknown = Array.isArray(value) ? value : (value as { records?: unknown } | null)?.records;
  if (!Array.isArray(records) || !records.length || records.length > CSV_LIMITS.maxRows ||
      records.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || Object.values(row).some((cell) => !scalar(cell)))) {
    throw new Error('JSON requires an array of flat records with scalar values.');
  }
  const fields = [...new Set(records.flatMap((row) => Object.keys(row)))];
  if (fields.length < 2 || fields.length > CSV_LIMITS.maxColumns) throw new Error('JSON column count is outside the supported limits.');
  return [fields, ...records.map((row) => fields.map((field) => Object.hasOwn(row, field) ? row[field] : null))];
}

function checkWorkbook(buffer: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error) { reject(error); return; }
      let unpacked = 0;
      let count = 0;
      let worksheet = false;
      const seen = new Set<string>();
      const fail = (failure: Error) => { zip.close(); reject(failure); };
      zip.once('error', fail);
      zip.once('end', () => worksheet ? resolve() : reject(new Error('No worksheet was found.')));
      zip.on('entry', (entry) => {
        const name = entry.fileName.toLowerCase();
        unpacked += entry.uncompressedSize;
        if (++count > 150 || unpacked > MAX_ZIP_BYTES || seen.has(name) ||
            /vbaproject|^xl\/externallinks\//i.test(name) || (entry.generalPurposeBitFlag & 1)) {
          fail(new Error('Workbook contains unsupported or oversized content.'));
          return;
        }
        seen.add(name);
        if (name.startsWith('xl/worksheets/') && name.endsWith('.xml')) worksheet = true;
        if (name.endsWith('/')) { zip.readEntry(); return; }
        zip.openReadStream(entry, (err, stream) => {
          if (err) { fail(err); return; }
          stream.once('error', fail);
          stream.once('end', () => zip.readEntry());
          stream.resume();
        });
      });
      zip.readEntry();
    });
  });
}

export async function parseImport(file: { path: string; content: string }) {
  const path = safePath(file.path);
  const name = path.split('/').at(-1)!;
  const suffix = name.match(/\.(csv|json|xlsx)$/i)?.[1].toLowerCase();
  if (!suffix) throw new RequestError(400, 'Choose a CSV, JSON or XLSX file.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(file.content) || file.content.length % 4 ||
      file.content.length > Math.ceil(MAX_IMPORT_BYTES / 3) * 4) {
    throw new RequestError(400, 'Invalid file encoding or file exceeds 5 MB.');
  }
  const data = Buffer.from(file.content, 'base64');
  if (data.length > MAX_IMPORT_BYTES) throw new RequestError(400, 'File exceeds 5 MB.');
  try {
    let csv: string;
    if (suffix === 'xlsx') {
      await checkWorkbook(data);
      const rows = await readSheet(data, 1);
      if (rows.length > CSV_LIMITS.maxRows + 1 || rows.some((row) => row.length > CSV_LIMITS.maxColumns)) {
        throw new Error('Worksheet exceeds the row or column limit.');
      }
      csv = rows.map((row) => row.map(csvCell).join(',')).join('\n');
    } else {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
      if (text.includes('\0')) throw new Error('Invalid UTF-8 text file.');
      csv = suffix === 'json' ? jsonRows(text).map((row) => row.map(csvCell).join(',')).join('\n') : text;
    }
    const built = buildCsvDataset(name.replace(/\.[^.]+$/, ''), csv);
    built.dataset.description = `${suffix.toUpperCase()} import · ${built.documents.length.toLocaleString()} records`;
    return { built, path, suffix };
  } catch (err) {
    const detail = (err as Error).message;
    throw new RequestError(400, `${name}: ${detail.startsWith('CSV_') ? detail : 'Invalid or unsupported ' + suffix.toUpperCase() + ' data.'}`);
  }
}
