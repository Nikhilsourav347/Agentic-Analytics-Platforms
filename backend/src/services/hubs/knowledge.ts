import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { fromBuffer } from 'yauzl';
import { RequestError } from '../../auth/accounts.js';
import { parseImport, safePath } from '../datasets/importFile.js';
import { hubDb, HubSource } from './hubStore.js';

export const MAX_HUB_FILE_BYTES = 5 * 1024 ** 2;
const MAX_TEXT = 120_000;
const VECTOR_SIZE = 128;
type Chunk = { text: string; vector: number[]; title?: string; location?: string; link?: string };
interface IndexedDocument { _id: string; hubId: string; chunks: Chunk[] }
const documents = async () => (await hubDb()).collection<IndexedDocument>('insight_hub_documents');

export function decodeContent(content: string) {
  if (content.length > Math.ceil(MAX_HUB_FILE_BYTES / 3) * 4 || content.length % 4 ||
      !/^[\w+/]+={0,2}$/.test(content) || content.includes('_')) throw new RequestError(400, 'Invalid file encoding or size.');
  const data = Buffer.from(content, 'base64');
  if (data.length > MAX_HUB_FILE_BYTES || data.toString('base64') !== content) throw new RequestError(400, 'Invalid file encoding or size.');
  return data;
}

export function terms(text: string) {
  return text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{2,40}/gu) ?? [];
}

export function featureVector(tokens: string[]) {
  const vector = Array<number>(VECTOR_SIZE).fill(0);
  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) hash = Math.imul(hash ^ token.charCodeAt(i), 16777619);
    vector[(hash >>> 0) % VECTOR_SIZE] += hash < 0 ? -1 : 1;
  }
  const magnitude = Math.hypot(...vector) || 1;
  return vector.map((value) => Math.round(value * 127 / magnitude));
}

export function makeChunks(text: string): Chunk[] {
  const normalized = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, MAX_TEXT);
  const chunks: Chunk[] = [];
  for (let start = 0; start < normalized.length; start += 780) {
    const excerpt = normalized.slice(start, start + 900);
    if (excerpt.trim()) chunks.push({ text: excerpt, vector: featureVector(terms(excerpt)) });
    if (start + 900 >= normalized.length) break;
  }
  return chunks;
}

function readDocx(data: Buffer): Promise<string> {
  return new Promise((resolve, reject) => fromBuffer(data, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (err, zip) => {
    if (err) return reject(err);
    let result = '';
    let entries = 0;
    let total = 0;
    const fail = (error: Error) => { zip.close(); reject(error); };
    zip.on('error', fail);
    zip.on('end', () => result ? resolve(result) : reject(new Error('Missing document text.')));
    zip.on('entry', (entry) => {
      const name = entry.fileName.toLowerCase();
      total += entry.uncompressedSize;
      if (++entries > 150 || total > 28 * 1024 ** 2 || /vbaproject|^word\/embeddings\//i.test(name) || entry.generalPurposeBitFlag & 1) {
        return fail(new Error('Unsupported archive content.'));
      }
      if (name !== 'word/document.xml') return zip.readEntry();
      if (result || entry.uncompressedSize > 2 * 1024 ** 2) return fail(new Error('Invalid document XML size.'));
      zip.openReadStream(entry, (error, stream) => {
        if (error) return fail(error);
        const buffers: Buffer[] = [];
        stream.on('error', fail);
        stream.on('data', (chunk: Buffer) => buffers.push(chunk));
        stream.on('end', () => {
          const xml = Buffer.concat(buffers).toString('utf8');
          if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return fail(new Error('Unsupported XML document.'));
          const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
          result = (xml.match(/<w:t(?:\s[^<>]*)?>[^<]*<\/w:t>/g) ?? [])
            .map((fragment) => fragment.replace(/^<[^>]*>|<\/w:t>$/g, '').replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => entities[entity]))
            .join(' ');
          zip.readEntry();
        });
      });
    });
    zip.readEntry();
  }));
}

export async function extractText(path: string, data: Buffer) {
  try {
    if (/\.docx$/i.test(path)) return await readDocx(data);
    if (/\.pdf$/i.test(path) && data.subarray(0, 5).toString() === '%PDF-') return await readPdf(data);
    if (/\.txt$/i.test(path)) {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
      if (!text.includes('\0')) return text;
    }
  } catch {
    throw new RequestError(400, 'The document is invalid or contains unsupported content.');
  }
  throw new RequestError(400, 'Choose a valid CSV, XLSX, JSON, PDF, DOCX or UTF-8 TXT file.');
}

function readPdf(data: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads');
      const { pathToFileURL } = require('node:url');
      (async () => {
        const { getDocument } = await import(pathToFileURL(workerData.modulePath).href);
        const task = getDocument({
          data: workerData.data, isEvalSupported: false, stopAtErrors: true,
          disableFontFace: true, useSystemFonts: false, useWorkerFetch: false
        });
        try {
          const document = await task.promise;
          if (document.numPages > 60) throw new Error('Too many pages.');
          let text = '';
          for (let page = 1; page <= document.numPages && text.length < workerData.limit; page++) {
            const current = await document.getPage(page);
            const contents = await current.getTextContent();
            const pageText = contents.items.map(item => item.str || '').join(' ').trim();
            if (pageText) text += 'Page ' + page + '\\n' + pageText + '\\n';
            current.cleanup();
          }
          parentPort.postMessage(text.slice(0, workerData.limit));
        } finally {
          await task.destroy();
        }
      })().catch(() => parentPort.postMessage(null));
    `, {
      eval: true, workerData: { modulePath: require.resolve('pdfjs-dist/legacy/build/pdf.mjs'), data: Uint8Array.from(data), limit: MAX_TEXT },
      resourceLimits: { maxOldGenerationSizeMb: 112, maxYoungGenerationSizeMb: 16 },
    });
    const timeout = setTimeout(() => {
      void worker.terminate();
      reject(new Error('PDF extraction timed out.'));
    }, 8000);
    worker.once('message', (result: unknown) => {
      clearTimeout(timeout);
      void worker.terminate();
      if (typeof result !== 'string' || !result.trim()) reject(new Error('PDF extraction failed.'));
      else resolve(result);
    });
    worker.once('error', (error) => { clearTimeout(timeout); reject(error); });
    worker.once('exit', () => { clearTimeout(timeout); reject(new Error('PDF extraction stopped.')); });
  });
}

export async function storeDocument(hubId: string, id: string, text: string) {
  const chunks = makeChunks(text);
  if (!chunks.length) throw new RequestError(400, 'The document has no indexable text.');
  await saveChunks(hubId, id, chunks);
}

export async function storeProviderRecords(hubId: string, id: string, records: { title: string; text: string; modified: string; link?: string }[]) {
  const chunks = records.flatMap((record) => makeChunks([record.title, record.text].join('\n')).map((chunk, index) => ({
    ...chunk, title: record.title, location: [record.modified, 'Excerpt ' + (index + 1)].filter(Boolean).join(' · '), link: record.link,
  })));
  if (chunks.length) await saveChunks(hubId, id, chunks);
}

async function saveChunks(hubId: string, id: string, chunks: Chunk[]) {
  await (await documents()).updateOne({ _id: id, hubId }, { $set: { chunks } }, { upsert: true });
}

export async function storeHubFile(hubId: string, file: { path: string; content: string }, existing: HubSource[]): Promise<HubSource> {
  const path = safePath(file.path);
  const data = decodeContent(file.content);
  const digest = createHash('sha256').update(data).digest('hex');
  if (existing.some((source) => source.digest === digest)) throw new RequestError(409, 'This file is already in the Hub.');
  const id = randomUUID();
  if (/\.(csv|xlsx|json)$/i.test(path)) {
    const { built } = await parseImport({ ...file, path });
    const collectionName = `hub_file_${id.replace(/-/g, '')}`;
    const { dataset, documents: rows } = built;
    dataset.id = id;
    dataset.collections = { [collectionName]: dataset.collections[dataset.primaryCollection] };
    dataset.primaryCollection = collectionName;
    dataset.currencySymbol = '';
    const collection = await (await hubDb()).createCollection(collectionName);
    try {
      for (let i = 0; i < rows.length; i += 1000) await collection.insertMany(rows.slice(i, i + 1000));
      const dateField = dataset.collections[collectionName].dateField;
      if (dateField) await collection.createIndex({ [dateField]: 1 });
    } catch (error) {
      await collection.drop().catch(() => undefined);
      throw error;
    }
    return { id, title: path, kind: 'table', config: dataset, digest };
  }
  await storeDocument(hubId, id, await extractText(path, data));
  return { id, title: path, kind: 'document', digest };
}

export async function purgeHubSource(hubId: string, source: HubSource) {
  if (source.kind === 'table' && source.config?.primaryCollection === `hub_file_${source.id.replace(/-/g, '')}`) {
    try {
      await (await hubDb()).collection(source.config.primaryCollection).drop();
    } catch (error) {
      if ((error as { code?: number }).code !== 26) throw error;
    }
  }
  if (source.kind === 'document' || source.kind === 'connected') {
    await (await documents()).deleteMany({ hubId, _id: source.id });
  }
}

export interface KnowledgeHit {
  sourceId: string;
  hubId: string;
  title: string;
  location: string;
  excerpt: string;
  score: number;
  link?: string;
}

export async function searchKnowledge(hubId: string, sources: HubSource[], question: string, limit = 5): Promise<KnowledgeHit[]> {
  const eligible = new Map(sources.filter((source) => source.kind === 'document' || source.kind === 'connected').map((source) => [source.id, source]));
  const keywords = new Set(terms(question));
  if (!eligible.size || !keywords.size) return [];
  const query = featureVector([...keywords]);
  const results: KnowledgeHit[] = [];
  const cursor = (await documents()).find({ hubId, _id: { $in: [...eligible.keys()] } }, { maxTimeMS: 4000, batchSize: 2 });
  try {
    for await (const doc of cursor) {
      for (const [index, chunk] of doc.chunks.entries()) {
        const overlap = [...new Set(terms(chunk.text))].filter((term) => keywords.has(term)).length;
        if (overlap === 0) continue;
        const similarity = query.reduce((sum, value, i) => sum + value * chunk.vector[i], 0) / 127 ** 2;
        results.push({ sourceId: doc._id, hubId, title: chunk.title ?? eligible.get(doc._id)!.title, link: chunk.link,
          location: chunk.location ?? `Excerpt ${index + 1}`, excerpt: chunk.text, score: overlap / keywords.size + Math.max(0, similarity) });
      }
      results.sort((a, b) => b.score - a.score);
      results.splice(limit);
    }
  } finally {
    await cursor.close();
  }
  return results;
}

export async function previewDocument(hubId: string, sourceId: string) {
  const doc = await (await documents()).findOne({ hubId, _id: sourceId }, { projection: { chunks: { $slice: 2 } } });
  return doc?.chunks.map(({ text }) => text).join('\n\n') ?? '';
}

export async function reindexDocument(hubId: string, sourceId: string) {
  const store = await documents();
  const filter = { hubId, _id: sourceId };
  const existing = await store.findOne(filter);
  if (!existing) throw new RequestError(404, 'The local document index is unavailable.');
  const chunks = existing.chunks.map((chunk) => ({ ...chunk, vector: featureVector(terms(chunk.text)) }));
  await store.updateOne(filter, { $set: { chunks } });
}
