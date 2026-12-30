import { afterEach, describe, expect, it } from 'vitest';
import { registerDataset, salesDataset, setDataset } from '../src/config/dataset.js';
import { loadConfig } from '../src/config/env.js';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { buildOrchestratorPrompt } from '../src/prompts/orchestrator.prompt.js';
import { buildQueryAgentPrompt } from '../src/prompts/query-agent.prompt.js';
import { QueryGuardian } from '../src/security/queryGuardian.js';
import { normalizeIntent } from '../src/services/analytics/intentNormalizer.js';
import { classifyByRules } from '../src/services/analytics/ruleClassifier.js';
import { atlasDatasetConfigs, inferAtlasDataset } from '../src/services/datasets/atlasDatasets.js';
import { FakeMCP, llmServiceWith, testConfig } from './helpers/fakes.js';

const VALID_URI = 'mongodb+srv://user:pass@cluster0.example.mongodb.net/?retryWrites=true&w=majority';
const VALID_DATASETS = JSON.stringify([
  {
    collection: 'orders',
    title: 'Atlas Orders',
    metrics: ['revenue', 'units'],
    dimensions: { region: ['North', 'South'], category: [] },
    dateField: 'orderDate',
    currencySymbol: '$',
  },
]);
const DATELESS_DATASETS = JSON.stringify([
  {
    collection: 'products',
    title: 'Atlas Catalog',
    metrics: ['price', 'stock'],
    dimensions: { category: ['Books', 'Games'] },
  },
]);

afterEach(() => setDataset(salesDataset));

describe('Atlas configuration validation', () => {
  it('accepts valid Atlas settings alongside local MongoDB when OFFLINE_MODE=false', () => {
    const config = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: VALID_URI,
      ATLAS_DB_NAME: 'analytics',
      ATLAS_DATASETS: VALID_DATASETS,
    });
    expect(config.offlineMode).toBe(false);
    expect(config.mongoUri).toBe('mongodb://127.0.0.1:27017/insightai');
    expect(config.atlas).toMatchObject({
      host: 'cluster0.example.mongodb.net',
      dbName: 'analytics',
    });
    expect(config.atlas?.datasets).toHaveLength(1);
  });

  it('rejects Atlas when OFFLINE_MODE is true', () => {
    expect(() =>
      loadConfig({
        OFFLINE_MODE: 'true',
        ATLAS_MONGODB_URI: VALID_URI,
        ATLAS_DB_NAME: 'analytics',
        ATLAS_DATASETS: VALID_DATASETS,
      })
    ).toThrow(/OFFLINE_MODE=false/);
  });

  it('accepts URI-only Atlas settings for auto-discovery when OFFLINE_MODE=false', () => {
    const config = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: VALID_URI,
    });
    expect(config.offlineMode).toBe(false);
    expect(config.atlas).toMatchObject({
      host: 'cluster0.example.mongodb.net',
    });
    expect(config.atlas?.dbName).toBeUndefined();
    expect(config.atlas?.datasets).toBeUndefined();

    const withPathDb = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/sales_db?retryWrites=true',
    });
    expect(withPathDb.atlas?.dbName).toBe('sales_db');
    expect(withPathDb.atlas?.datasets).toBeUndefined();
  });

  it('requires ATLAS_MONGODB_URI when other ATLAS_* vars are set and ATLAS_DB_NAME when ATLAS_DATASETS is set', () => {
    expect(() =>
      loadConfig({
        OFFLINE_MODE: 'false',
        ATLAS_DB_NAME: 'analytics',
      })
    ).toThrow(/Set ATLAS_MONGODB_URI/);

    expect(() =>
      loadConfig({
        OFFLINE_MODE: 'false',
        ATLAS_MONGODB_URI: VALID_URI,
        ATLAS_DATASETS: VALID_DATASETS,
      })
    ).toThrow(/Set ATLAS_DB_NAME/);
  });

  it('rejects unsafe or invalid Atlas URIs', () => {
    const badUris = [
      'mongodb://user:pass@cluster0.example.mongodb.net/',
      'mongodb+srv://user:pass@evil.example.org/',
      'mongodb+srv://cluster0.example.mongodb.net/',
      'mongodb+srv://user:pass@cluster0.example.mongodb.net/?tls=false',
      'mongodb+srv://user:pass@cluster0.example.mongodb.net/?ssl=false',
      'mongodb+srv://user:pass@cluster0.example.mongodb.net/?proxyHost=1.2.3.4',
      'not-a-uri',
    ];
    for (const uri of badUris) {
      expect(
        () =>
          loadConfig({
            OFFLINE_MODE: 'false',
            ATLAS_MONGODB_URI: uri,
            ATLAS_DB_NAME: 'analytics',
            ATLAS_DATASETS: VALID_DATASETS,
          }),
        uri
      ).toThrow(/Atlas SRV/);
    }
  });

  it('rejects reserved field names, duplicate collections, or duplicate fields', () => {
    const badSpecs = [
      [{ collection: 'orders', metrics: ['_id'] }],
      [{ collection: 'orders', metrics: ['__proto__'] }],
      [{ collection: 'orders', metrics: [] }],
      [
        { collection: 'orders', metrics: ['revenue'] },
        { collection: 'orders', metrics: ['units'] },
      ],
      [{ collection: 'orders', metrics: ['revenue'], dimensions: { revenue: [] } }],
      [{ collection: 'orders', metrics: ['revenue'], dateField: 'revenue' }],
    ];
    for (const spec of badSpecs) {
      expect(() =>
        loadConfig({
          OFFLINE_MODE: 'false',
          ATLAS_MONGODB_URI: VALID_URI,
          ATLAS_DB_NAME: 'analytics',
          ATLAS_DATASETS: JSON.stringify(spec),
        })
      ).toThrow(/ATLAS_DATASETS/);
    }
  });
});

describe('Atlas dataset configs and analytics', () => {
  it('builds deterministic dataset configs for dated and dateless collections', () => {
    const config = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: VALID_URI,
      ATLAS_DB_NAME: 'analytics',
      ATLAS_DATASETS: JSON.stringify([...JSON.parse(VALID_DATASETS), ...JSON.parse(DATELESS_DATASETS)]),
    });
    const [dated, dateless] = atlasDatasetConfigs(config.atlas);
    expect(dated.id).toMatch(/^atlas_[a-f0-9]{24}$/);
    expect(dated.source).toBe('atlas');
    expect(dated.collections.orders.dateField).toBe('orderDate');
    expect(dated.timeRanges).toContain('last_12_months');
    expect(dated.intents.map((i) => i.id)).toContain('sales_trend');

    expect(dateless.id).toMatch(/^atlas_[a-f0-9]{24}$/);
    expect(dateless.id).not.toBe(dated.id);
    expect(dateless.collections.products.dateField).toBeUndefined();
    expect(dateless.timeRanges).toEqual(['all_time']);
    expect(dateless.intents.map((i) => i.id)).toEqual(['category_analysis', 'kpi']);
  });

  it('does not invent a date field in prompts or intent normalization for dateless Atlas datasets', () => {
    const config = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: VALID_URI,
      ATLAS_DB_NAME: 'analytics',
      ATLAS_DATASETS: DATELESS_DATASETS,
    });
    const [dateless] = atlasDatasetConfigs(config.atlas);
    const orchPrompt = buildOrchestratorPrompt(dateless);
    expect(orchPrompt).toContain('"timeRange": "all_time"');
    expect(orchPrompt).toContain('"dimensions": []');

    const queryPrompt = buildQueryAgentPrompt(dateless, 'TIME RULES: This dataset has no date field.');
    expect(queryPrompt).not.toContain('"$dateToString"');
    expect(queryPrompt).not.toContain('"date"');
    expect(queryPrompt).toContain('"$category"');

    const normalized = normalizeIntent(
      { intent: 'kpi', metric: 'price', dimensions: [], filters: {}, timeRange: 'last_12_months', requiresComparison: false, requiresRCA: false },
      dateless
    );
    expect(normalized.intent.timeRange).toBe('all_time');
  });

  it('answers questions end-to-end on a dated Atlas dataset with Guardian validation', async () => {
    const config = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: VALID_URI,
      ATLAS_DB_NAME: 'analytics',
      ATLAS_DATASETS: VALID_DATASETS,
    });
    const [dated] = atlasDatasetConfigs(config.atlas);
    registerDataset(dated);
    setDataset(dated);

    expect(classifyByRules('Show revenue by region', dated)?.intent).toMatchObject({
      intent: 'region_analysis',
      metric: 'revenue',
      dimensions: ['region'],
    });
    const res = await runAnalytics(
      { question: 'Show revenue by region', sessionId: `atlas-${Math.random()}` },
      {
        llm: llmServiceWith(undefined),
        mcp: new FakeMCP([
          { _id: 'North', revenue: 1200, units: 12 },
          { _id: 'South', revenue: 800, units: 8 },
        ]),
        config: testConfig(),
        dataset: dated,
      }
    );
    expect(res.success).toBe(true);
    expect(QueryGuardian.validate('orders', res.query!.pipeline).valid).toBe(true);
    expect(res.insight?.summary).toContain('North');
  });

  it('answers breakdown questions end-to-end on a dateless Atlas dataset', async () => {
    const config = loadConfig({
      OFFLINE_MODE: 'false',
      ATLAS_MONGODB_URI: VALID_URI,
      ATLAS_DB_NAME: 'analytics',
      ATLAS_DATASETS: DATELESS_DATASETS,
    });
    const [dateless] = atlasDatasetConfigs(config.atlas);
    registerDataset(dateless);
    setDataset(dateless);

    const res = await runAnalytics(
      { question: 'Show stock by category', sessionId: `atlas-dateless-${Math.random()}` },
      {
        llm: llmServiceWith(undefined),
        mcp: new FakeMCP([
          { _id: 'Books', price: 20, stock: 50 },
          { _id: 'Games', price: 60, stock: 30 },
        ]),
        config: testConfig(),
        dataset: dateless,
      }
    );
    expect(res.success).toBe(true);
    expect(QueryGuardian.validate('products', res.query!.pipeline).valid).toBe(true);
    expect(res.insight?.summary).toContain('Books');
  });

  it('infers Atlas dataset schemas from sample documents and skips non-numeric collections', () => {
    const docs = [
      { _id: '1', orderId: 101, orderDate: new Date('2026-01-10'), region: 'North', amount: 250, email: 'a@example.com' },
      { _id: '2', orderId: 102, orderDate: new Date('2026-02-10'), region: 'South', amount: 400, email: 'b@example.com' },
      { _id: '3', orderId: 103, orderDate: new Date('2026-03-10'), region: 'North', amount: 150, email: 'c@example.com' },
    ];
    const inferred = inferAtlasDataset('cluster0.example.mongodb.net', 'shop', 'orders_data', docs, true);
    expect(inferred).toBeDefined();
    expect(inferred?.atlasDbName).toBe('shop');
    expect(inferred?.title).toBe('Orders data (shop)');
    expect(inferred?.collections.orders_data.dateField).toBe('orderDate');
    const names = inferred?.collections.orders_data.fields.map((f) => `${f.name}:${f.role}`);
    expect(names).toContain('amount:metric');
    expect(names).toContain('region:dimension');
    expect(names).toContain('orderDate:date');
    expect(names?.join(',')).not.toContain('orderId');
    expect(names?.join(',')).not.toContain('email');

    expect(inferAtlasDataset('cluster0.example.mongodb.net', 'shop', 'notes', [{ text: 'hello' }])).toBeUndefined();
    expect(inferAtlasDataset('cluster0.example.mongodb.net', 'shop', 'empty', [])).toBeUndefined();
  });
});
