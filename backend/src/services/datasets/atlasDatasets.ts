import { createHash } from 'node:crypto';
import { DatasetConfig, DatasetField, registerDataset, standardIntents, STANDARD_TIME_RANGES } from '../../config/dataset.js';
import { AppConfig, getConfig } from '../../config/env.js';
import { dimensionLabel, metricWord } from '../../config/semantics.js';
import { MongoService } from '../database/mongoService.js';

const SYSTEM_DBS = new Set(['admin', 'local', 'config']);
const SENSITIVE_COLLECTIONS = /^(?:users?|accounts?|sessions?|auth_.*|auditlogs?|tokens?|credentials?|passwords?|secrets?)$/i;
const IGNORED_FIELDS = new Set(['_id', '__v', 'createdAt', 'updatedAt', '__proto__', 'constructor', 'prototype']);
const SAFE_FIELD = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const SAFE_COLLECTION = /^[a-zA-Z_][\w-]{0,79}$/;
const ID_LIKE_NUMBER = /(?:^id$|[a-z]Id$|_id$)/;
const MAX_DATABASES = 10;
const MAX_COLLECTIONS = 25;
const SAMPLE_SIZE = 50;

function titleize(name: string): string {
  const spaced = name.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : name;
}

function isNumericBson(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value);
  const bson = (value as { _bsontype?: string } | null)?.['_bsontype'];
  return bson === 'Decimal128' || bson === 'Int32' || bson === 'Long' || bson === 'Double';
}

function buildAtlasConfig(params: {
  host: string;
  dbName: string;
  collection: string;
  title: string;
  description: string;
  metrics: DatasetField[];
  dimensions: DatasetField[];
  dateField?: string;
  currencySymbol?: string;
}): DatasetConfig {
  const { host, dbName, collection, title, description, metrics, dimensions, dateField, currencySymbol } = params;
  const id = createHash('sha256').update(JSON.stringify([host, dbName, collection])).digest('hex').slice(0, 24);
  const fields: DatasetField[] = [
    ...metrics,
    ...dimensions,
    ...(dateField ? [{ name: dateField, type: 'date' as const, role: 'date' as const }] : []),
  ];
  const intents = standardIntents(dimensions, dateField);
  const dataset: DatasetConfig = {
    id: `atlas_${id}`,
    title,
    description,
    source: 'atlas',
    atlasDbName: dbName,
    primaryCollection: collection,
    currencySymbol: currencySymbol ?? '',
    collections: { [collection]: { description: 'Allowlisted Atlas fields', dateField, fields } },
    intents: dateField ? intents : intents.filter((intent) => intent.id === 'kpi' || intent.dimension),
    timeRanges: dateField ? STANDARD_TIME_RANGES : ['all_time'],
  };
  const measure = metricWord(dataset, metrics[0].name);
  dataset.sampleQuestions = [
    `Show total ${measure}`,
    ...dimensions.slice(0, 3).map((field) => `Show ${measure} by ${dimensionLabel(dataset, field.name)}`),
  ];
  return dataset;
}

export function atlasDatasetConfigs(atlas: AppConfig['atlas']): DatasetConfig[] {
  if (!atlas || !atlas.datasets || !atlas.dbName) return [];
  const dbName = atlas.dbName;
  return atlas.datasets.map((spec) => {
    const dimensions: DatasetField[] = Object.entries(spec.dimensions).map(([name, values]) => ({
      name, values: values.length ? values : undefined, type: 'string', role: 'dimension',
    }));
    const metrics: DatasetField[] = spec.metrics.map((name) => ({ name, type: 'number', role: 'metric' }));
    return buildAtlasConfig({
      host: atlas.host,
      dbName,
      collection: spec.collection,
      title: spec.title ?? spec.collection,
      description: `Read-only MongoDB Atlas collection (${dbName}.${spec.collection}).`,
      metrics,
      dimensions,
      dateField: spec.dateField,
      currencySymbol: spec.currencySymbol,
    });
  });
}

/** Infers a read-only DatasetConfig from a bounded sample of Atlas documents. */
export function inferAtlasDataset(
  host: string,
  dbName: string,
  collection: string,
  sampleDocs: Record<string, unknown>[],
  includeDbInTitle = false
): DatasetConfig | undefined {
  if (!sampleDocs.length || !SAFE_COLLECTION.test(collection)) return undefined;

  const stats = new Map<string, { numbers: number; dates: number; strings: number; other: number; values: Set<string>; longString: boolean }>();
  for (const doc of sampleDocs) {
    if (!doc || typeof doc !== 'object') continue;
    for (const [name, value] of Object.entries(doc)) {
      if (IGNORED_FIELDS.has(name) || !SAFE_FIELD.test(name) || value === null || value === undefined) continue;
      let entry = stats.get(name);
      if (!entry) {
        entry = { numbers: 0, dates: 0, strings: 0, other: 0, values: new Set(), longString: false };
        stats.set(name, entry);
      }
      if (value instanceof Date) entry.dates++;
      else if (isNumericBson(value)) entry.numbers++;
      else if (typeof value === 'string') {
        entry.strings++;
        const trimmed = value.trim();
        if (trimmed.length > 100 || /@|https?:\/\//i.test(trimmed)) entry.longString = true;
        else if (trimmed && entry.values.size <= 50) entry.values.add(trimmed);
      } else entry.other++;
    }
  }

  const metrics: DatasetField[] = [];
  const dimensions: DatasetField[] = [];
  let dateField: string | undefined;

  for (const [name, entry] of stats) {
    if (metrics.length + dimensions.length + (dateField ? 1 : 0) >= 50) break;
    const total = entry.numbers + entry.dates + entry.strings + entry.other;
    if (!total) continue;
    if (entry.dates > 0 && entry.dates >= total * 0.7) {
      if (!dateField) dateField = name;
    } else if (entry.numbers > 0 && entry.numbers >= total * 0.7) {
      if (!ID_LIKE_NUMBER.test(name)) metrics.push({ name, type: 'number', role: 'metric' });
    } else if (entry.strings > 0 && entry.strings >= total * 0.7 && !entry.longString) {
      const distinct = entry.values.size;
      // Avoid grouping on high-cardinality free text or unique identifiers.
      const likelyUnique = entry.strings >= 10 && distinct >= entry.strings;
      if (distinct >= 1 && distinct <= 50 && !likelyUnique) {
        dimensions.push({ name, type: 'string', role: 'dimension', values: distinct <= 25 ? [...entry.values].sort() : undefined });
      }
    }
  }

  if (!metrics.length) return undefined;

  return buildAtlasConfig({
    host,
    dbName,
    collection,
    title: includeDbInTitle ? `${titleize(collection)} (${dbName})` : titleize(collection),
    description: `Read-only MongoDB Atlas collection (${dbName}.${collection}).`,
    metrics: metrics.slice(0, 25),
    dimensions: dimensions.slice(0, 20),
    dateField,
  });
}

export function registerAtlasDatasets(): DatasetConfig[] {
  const configs = atlasDatasetConfigs(getConfig().atlas);
  for (const dataset of configs) registerDataset(dataset);
  return configs;
}

export interface AtlasDiscoveryResult {
  mode: 'allowlist' | 'auto';
  databases: string[];
  discovered: number;
  skipped: number;
}

let inFlight: Promise<AtlasDiscoveryResult> | undefined;

export async function discoverAtlasDatasets(): Promise<AtlasDiscoveryResult> {
  const atlas = getConfig().atlas;
  if (!atlas) return { mode: 'auto', databases: [], discovered: 0, skipped: 0 };
  if (atlas.datasets && atlas.dbName) {
    const configs = registerAtlasDatasets();
    return { mode: 'allowlist', databases: [atlas.dbName], discovered: configs.length, skipped: 0 };
  }
  if (inFlight) return inFlight;
  inFlight = runDiscovery(atlas).finally(() => { inFlight = undefined; });
  return inFlight;
}

async function runDiscovery(atlas: NonNullable<AppConfig['atlas']>): Promise<AtlasDiscoveryResult> {
  const client = await MongoService.getInstance().getAtlasClient();
  let databases: string[];
  if (atlas.dbName) {
    databases = [atlas.dbName];
  } else {
    try {
      const listed = await client.db('admin').admin().listDatabases({ nameOnly: true });
      databases = listed.databases
        .map((db) => db.name)
        .filter((name) => !SYSTEM_DBS.has(name) && /^[\w-]{1,63}$/.test(name))
        .slice(0, MAX_DATABASES);
    } catch {
      throw new Error('ATLAS_UNAVAILABLE: Could not list databases on Atlas. Set ATLAS_DB_NAME in backend/.env or grant read privileges.');
    }
  }

  let discovered = 0;
  let skipped = 0;
  const includeDb = databases.length > 1;
  const foundConfigs: DatasetConfig[] = [];

  for (const dbName of databases) {
    if (foundConfigs.length + skipped >= MAX_COLLECTIONS * 2 || foundConfigs.length >= MAX_COLLECTIONS) break;
    const db = client.db(dbName);
    let colls: Array<{ name: string }> = [];
    try {
      colls = await db.listCollections(
        { type: 'collection' },
        { nameOnly: true, authorizedCollections: true, maxTimeMS: 4000 }
      ).toArray();
    } catch {
      continue;
    }
    for (const { name } of colls) {
      if (foundConfigs.length >= MAX_COLLECTIONS) break;
      if (name.startsWith('system.') || !SAFE_COLLECTION.test(name) || SENSITIVE_COLLECTIONS.test(name)) {
        if (SENSITIVE_COLLECTIONS.test(name)) skipped++;
        continue;
      }
      try {
        const docs = await db.collection(name).find({}, { limit: SAMPLE_SIZE, maxTimeMS: 3000 }).toArray();
        const inferred = inferAtlasDataset(atlas.host, dbName, name, docs, includeDb);
        if (inferred) {
          foundConfigs.push(inferred);
          discovered++;
        } else {
          skipped++;
        }
      } catch {
        skipped++;
      }
    }
  }

  for (const dataset of foundConfigs) registerDataset(dataset);
  return { mode: 'auto', databases, discovered, skipped };
}
