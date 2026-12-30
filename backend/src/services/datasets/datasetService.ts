import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { applySampleMetricOrder, readSample, sampleDatasets } from './sampleDatasets.js';
import { CsvDataset } from './csvDataset.js';
import { DatasetConfig, findDataset, getDataset, listDatasets, registerDataset, setDataset, unregisterDataset } from '../../config/dataset.js';
import { MongoService } from '../database/mongoService.js';
import { buildCsvDataset, InferredColumn } from './csvDataset.js';
import { discoverAtlasDatasets, registerAtlasDatasets } from './atlasDatasets.js';
import { getConfig } from '../../config/env.js';

/**
 * Manages the datasets the app can answer questions about: built-in ones (sales, HR) and CSV
 * uploads. Upload configs are stored in "dataset_configs" so they survive restarts; their rows go
 * into a collection named after the dataset id ("upload_<name>").
 *
 * One dataset is active at a time for the whole backend. That suits a single-user demo; a hosted,
 * multi-user version would pass the dataset per request instead.
 */

const CONFIGS = 'dataset_configs';

export interface DatasetSummary {
  id: string;
  title: string;
  description: string;
  source: NonNullable<DatasetConfig['source']>;
  active: boolean;
  rows?: number;
  metrics: string[];
  dimensions: string[];
  sampleQuestions: string[];
  importFile?: DatasetConfig['importFile'];
}

async function db() {
  return MongoService.getInstance().getNativeDb();
}

async function rowCount(dataset: DatasetConfig): Promise<number | undefined> {
  if (mongoose.connection.readyState !== 1) return undefined;
  try {
    // Listing datasets and signing in must remain quick when Atlas is offline.
    if (dataset.source === 'atlas') return undefined;
    return await (await db()).collection(dataset.primaryCollection).estimatedDocumentCount();
  } catch {
    return undefined;
  }
}

export async function summarize(dataset: DatasetConfig): Promise<DatasetSummary> {
  const fields = dataset.collections[dataset.primaryCollection]?.fields ?? [];
  return {
    id: dataset.id,
    title: dataset.title,
    description: dataset.description,
    source: dataset.source ?? 'builtin',
    active: getDataset().id === dataset.id,
    rows: await rowCount(dataset),
    metrics: fields.filter((f) => f.role === 'metric').map((f) => f.label ?? f.name),
    dimensions: fields.filter((f) => f.role === 'dimension').map((f) => f.label ?? f.name),
    sampleQuestions: dataset.sampleQuestions ?? [],
    importFile: dataset.importFile,
  };
}

export async function listDatasetSummaries(): Promise<DatasetSummary[]> {
  return Promise.all(listDatasets().map(summarize));
}

/** Loads saved upload configs and restores the last active dataset. Call once after connecting. */
export async function loadSavedDatasets(): Promise<void> {
  const database = await db();
  const docs = await database.collection(CONFIGS).find({}).toArray();
  for (const doc of docs) {
    if (doc.config?.id && doc.config.source !== 'atlas') {
      const config = doc.config as DatasetConfig;
      if (config.source === 'sample') applySampleMetricOrder(config);
      registerDataset(config);
    }
  }
  if (getConfig().atlas?.datasets) {
    registerAtlasDatasets();
  } else if (getConfig().atlas) {
    void discoverAtlasDatasets()
      .then((res) => console.log(`Atlas auto-discovery complete: ${res.discovered} dataset(s) across ${res.databases.length} database(s).`))
      .catch((err) => console.warn((err as Error).message));
  }
  const state = await database.collection(CONFIGS).findOne({ _id: 'active' as any });
  const saved = state?.datasetId ? findDataset(String(state.datasetId)) : undefined;
  if (saved && !process.env.DATASET) setDataset(saved);
}

let mutations: Promise<unknown> = Promise.resolve();

export function updateDatasets<T>(operation: () => Promise<T>): Promise<T> {
  const result = mutations.then(operation);
  mutations = result.catch(() => undefined);
  return result;
}

export async function activateDataset(id: string): Promise<DatasetConfig> {
  const dataset = findDataset(id);
  if (!dataset) throw new Error(`DATASET_NOT_FOUND: "${id}"`);
  if (mongoose.connection.readyState === 1) {
    await (await db()).collection(CONFIGS).updateOne({ _id: 'active' as any }, { $set: { datasetId: id } }, { upsert: true });
  }
  setDataset(dataset);
  return dataset;
}

export async function uploadCsvDataset(
  name: string,
  csv: string,
  opts: { currencySymbol?: string } = {},
  before?: (id: string, existing?: DatasetConfig) => Promise<void>
): Promise<{ dataset: DatasetConfig; columns: InferredColumn[]; inserted: number; skippedRows: number }> {
  const built = buildCsvDataset(name, csv, opts);
  const existing = findDataset(built.dataset.id);
  await before?.(built.dataset.id, existing);
  if (existing && (existing.source !== 'upload' || existing.title.toLowerCase() !== built.dataset.title.toLowerCase())) {
    throw new Error(`DATASET_NAME_TAKEN: "${name}" maps to an existing dataset. Choose a different name.`);
  }

  await insertDataset(built, existing);
  return { dataset: built.dataset, columns: built.columns, inserted: built.documents.length, skippedRows: built.skippedRows };
}

export async function importDataset(built: CsvDataset, meta: NonNullable<DatasetConfig['importFile']>, grant: (id: string) => Promise<void>) {
  built.dataset.id = `import_${randomUUID().replace(/-/g, '')}`;
  built.dataset.importFile = meta;
  await grant(built.dataset.id);
  await insertDataset(built);
  return built.dataset;
}

async function insertDataset(built: CsvDataset, existing?: DatasetConfig): Promise<void> {
  const database = await db();
  const { dataset, documents } = built;
  const original = dataset.primaryCollection;
  const target = existing || dataset.source === 'upload' ? `${dataset.id}_${randomUUID().slice(0, 12)}` : original;
  const spec = dataset.collections[original];
  dataset.collections = { [target]: spec };
  dataset.primaryCollection = target;

  // Create explicitly so an existing collection cannot accidentally be appended to.
  const collection = await database.createCollection(target);
  try {
    for (let i = 0; i < documents.length; i += 5000) {
      await collection.insertMany(documents.slice(i, i + 5000));
    }
    await collection.createIndex({ [spec.dateField!]: 1 });
    await database.collection(CONFIGS).updateOne({ _id: dataset.id as any }, { $set: { config: dataset, uploadedAt: new Date() } }, { upsert: true });
  } catch (err) {
    await collection.drop().catch(() => undefined);
    throw err;
  }
  registerDataset(dataset);
  // Remove a replaced upload after its complete replacement is registered.
  if (existing && existing.primaryCollection !== target) {
    await database.collection(existing.primaryCollection).drop().catch(() => undefined);
  }
}

export async function loadSampleDatasets(): Promise<DatasetConfig[]> {
  const loaded: DatasetConfig[] = [];
  for (const sample of sampleDatasets) {
    const existing = findDataset(sample.id);
    if (existing) { loaded.push(existing); continue; }
    const built = await readSample(sample);
    await insertDataset(built);
    loaded.push(built.dataset);
  }
  return loaded;
}

export async function previewDataset(id: string) {
  const dataset = findDataset(id);
  if (!dataset) throw new Error('DATASET_NOT_FOUND: Select an existing dataset.');
  const collection = dataset.collections[dataset.primaryCollection];
  const fields = collection.fields.filter((field) => field.role !== 'system' && field.role !== 'id');
  const projection = { ...Object.fromEntries(fields.map((field) => [field.name, 1])), _id: 0 };
  const rows = await MongoService.getInstance().getDatasetDb(dataset)
    .then((database) => database.collection(dataset.primaryCollection).find({}, { projection, limit: 12, maxTimeMS: 3000 }).toArray())
    .catch((error) => {
      if (dataset.source === 'atlas') {
        throw new Error('ATLAS_UNAVAILABLE: Could not preview the Atlas collection. Check its database name, permissions, and network access.');
      }
      throw error;
    });
  const visibleRows = dataset.source === 'atlas' ? rows.map((row) => Object.fromEntries(fields.map(({ name, type }) => {
    const value = row[name];
    if (type === 'date') return [name, value instanceof Date ? value : null];
    if (type === 'number' && (value?._bsontype === 'Decimal128' || value?._bsontype === 'Long')) return [name, value.toString()];
    return [name, typeof value === type ? value : null];
  }))) : rows;
  return { fields: fields.map(({ name, label, type, role }) => ({ name, label, type, role })), rows: visibleRows };
}

export async function deleteUploadedDataset(id: string): Promise<boolean> {
  const dataset = findDataset(id);
  if (!dataset || dataset.source !== 'upload') return false;
  const database = await db();
  await database.collection(dataset.primaryCollection).drop().catch((err) => {
    if (err?.code !== 26) throw err;
  });
  await database.collection(CONFIGS).deleteOne({ _id: id as any });
  const wasActive = getDataset().id === id;
  unregisterDataset(id);
  if (wasActive) await database.collection(CONFIGS).updateOne({ _id: 'active' as any }, { $set: { datasetId: getDataset().id } }, { upsert: true });
  return true;
}
