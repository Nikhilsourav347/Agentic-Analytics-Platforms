import { execFile } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { getConfig } from '../../config/env.js';
import { DatasetConfig } from '../../config/dataset.js';

const execFileAsync = promisify(execFile);
const ATLAS_HOST = /^[\w.-]+\.mongodb\.net\.?$/i;

async function resolveAtlasUriViaWindowsDns(rawUri: string): Promise<string> {
  const uri = new URL(rawUri);
  if (uri.protocol !== 'mongodb+srv:' || !ATLAS_HOST.test(uri.hostname)) {
    throw new Error('Invalid Atlas hostname for DNS fallback.');
  }
  const ps = async (command: string) =>
    (await execFileAsync('powershell.exe', ['-NoProfile', '-Command', command], { timeout: 6000 })).stdout.trim();
  const srvOut = await ps(`Resolve-DnsName -Name '_mongodb._tcp.${uri.hostname}' -Type SRV | Select-Object NameTarget,Port | ConvertTo-Json -Compress`);
  const txtOut = await ps(`Resolve-DnsName -Name '${uri.hostname}' -Type TXT | Select-Object -ExpandProperty Strings | ConvertTo-Json -Compress`).catch(() => '');
  const srvs = (JSON.parse(srvOut) as Array<{ NameTarget: string; Port: number }> | { NameTarget: string; Port: number });
  const records = Array.isArray(srvs) ? srvs : [srvs];
  const hosts = records.map(({ NameTarget, Port }) => {
    const host = String(NameTarget ?? '').replace(/\.$/, '');
    const port = Number(Port);
    if (!ATLAS_HOST.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Unexpected SRV target returned by DNS.');
    }
    return `${host}:${port}`;
  });
  if (!hosts.length) throw new Error('No Atlas SRV targets returned by DNS.');
  const txts = txtOut ? (JSON.parse(txtOut) as string | string[]) : [];
  const txtParams = (Array.isArray(txts) ? txts : [txts]).join('&');
  const params = new URLSearchParams(txtParams);
  for (const [key, value] of uri.searchParams) params.set(key, value);
  params.set('tls', 'true');
  return `mongodb://${uri.username}:${uri.password}@${hosts.join(',')}${uri.pathname || '/'}?${params.toString()}`;
}

export class MongoService {
  private static instance = new MongoService();
  private connecting?: Promise<void>;
  private atlasClient?: Promise<InstanceType<typeof mongoose.mongo.MongoClient>>;
  private readonly scopedDb = new AsyncLocalStorage<{ dataset: DatasetConfig; db: NonNullable<typeof mongoose.connection.db> }>();

  private constructor() {}

  public static getInstance(): MongoService {
    return this.instance;
  }

  public async connect(): Promise<void> {
    if (mongoose.connection.readyState === 1) return;
    const config = getConfig();
    this.connecting ??= mongoose.connect(config.mongoUri, {
      dbName: config.dbName,
      serverSelectionTimeoutMS: 3500,
      socketTimeoutMS: 12000,
      directConnection: config.offlineMode,
      maxPoolSize: 8,
    }).then(() => undefined).catch(() => {
      throw new Error('MONGODB_UNAVAILABLE: Start your local MongoDB server and check MONGODB_URI.');
    }).finally(() => {
      this.connecting = undefined;
    });
    await this.connecting;
  }

  public async getNativeDb() {
    await this.connect();
    if (!mongoose.connection.db) throw new Error('MONGODB_UNAVAILABLE: MongoDB has no active database connection.');
    return mongoose.connection.db;
  }

  public async getDatasetDb(dataset: DatasetConfig) {
    const scope = this.scopedDb.getStore();
    if (scope?.dataset === dataset) return scope.db;
    return dataset.source === 'atlas' ? this.getAtlasDb(dataset.atlasDbName) : this.getNativeDb();
  }

  public withScopedDb<T>(dataset: DatasetConfig, db: NonNullable<typeof mongoose.connection.db>, operation: () => T): T {
    return this.scopedDb.run({ dataset, db }, operation);
  }

  public async getAtlasClient() {
    const atlas = getConfig().atlas;
    if (!atlas) throw new Error('ATLAS_UNAVAILABLE: The Atlas data source is disabled.');
    this.atlasClient ??= this.connectAtlas(atlas.uri).catch(() => {
      this.atlasClient = undefined;
      throw new Error('ATLAS_UNAVAILABLE: Check the Atlas credentials and network access list.');
    });
    return this.atlasClient;
  }

  public async getAtlasDb(dbName?: string) {
    const atlas = getConfig().atlas;
    if (!atlas) throw new Error('ATLAS_UNAVAILABLE: The Atlas data source is disabled.');
    const target = dbName ?? atlas.dbName;
    if (!target) throw new Error('ATLAS_UNAVAILABLE: No Atlas database name is selected.');
    return (await this.getAtlasClient()).db(target);
  }

  private async connectAtlas(uri: string) {
    const open = async (target: string) => {
      const client = new mongoose.mongo.MongoClient(target, {
        tls: true, serverSelectionTimeoutMS: 6000, socketTimeoutMS: 12000, maxPoolSize: 5,
      });
      try {
        return await client.connect();
      } catch (error) {
        await client.close().catch(() => undefined);
        throw error;
      }
    };
    try {
      return await open(uri);
    } catch (error: any) {
      const isWindowsSrvError = process.platform === 'win32' && /querySrv/i.test(String(error?.message ?? ''));
      if (!isWindowsSrvError) throw error;
      const resolvedUri = await resolveAtlasUriViaWindowsDns(uri);
      return open(resolvedUri);
    }
  }

  public async closeAtlas() {
    const pending = this.atlasClient;
    this.atlasClient = undefined;
    if (pending) await pending.then((client) => client.close(), () => undefined).catch(() => undefined);
  }
}
