import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import mongoose from 'mongoose';
import { z } from 'zod';
import { RequestError } from '../../auth/accounts.js';
import { getConfig } from '../../config/env.js';
import { inferAtlasDataset } from '../datasets/atlasDatasets.js';

export const collectionName = z.string().regex(/^[a-zA-Z_][\w-]{0,79}$/);
export const connectionInput = z.object({
  title: z.string().trim().min(1).max(80),
  uri: z.string().max(1024),
  database: z.string().regex(/^[\w-]{1,63}$/),
});
const safeError = () => new RequestError(400, 'MongoDB requires an approved endpoint, reachable database and a verified read-only account.');
const dns = new Resolver({ timeout: 2000, tries: 1 });
const special = new BlockList();
for (const [range, mask] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) special.addSubnet(range, mask);

function key() {
  const value = process.env.INSIGHTAI_SECRET_KEY ?? '';
  if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new RequestError(503, 'Configure INSIGHTAI_SECRET_KEY before connecting external sources.');
  return Buffer.from(value, 'hex');
}

export function sealSecret(value: string, scope: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), nonce);
  cipher.setAAD(Buffer.from(scope));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
}

export function openSecret(value: string, scope: string) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(scope));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

export function approvedEndpoint(raw: string, database: string) {
  let uri: URL;
  try { uri = new URL(raw); } catch { throw safeError(); }
  const srv = uri.protocol === 'mongodb+srv:';
  const host = uri.hostname.toLowerCase();
  const port = uri.port || '27017';
  const atlas = /^[a-z0-9][a-z0-9.-]*\.mongodb\.net$/.test(host);
  const numeric = isIP(host) === 4 && host.split('.').every((part) => /^(0|[1-9]\d{0,2})$/.test(part));
  const isLocal = numeric && host.startsWith('127.');
  const approved = new Set((process.env.HUB_MONGO_ENDPOINTS ?? '').split(',').map((entry) => entry.trim().toLowerCase()));
  const authority = srv ? host : `${host}:${port}`;
  if ((!srv && uri.protocol !== 'mongodb:') || (srv && (!atlas || !!uri.port)) ||
      (!atlas && !numeric) || !approved.has(authority) || +port < 1 || +port > 65535 || uri.hash ||
      !uri.username || !uri.password || (getConfig().offlineMode && !isLocal) ||
      ['admin', 'local', 'config', getConfig().dbName].includes(database)) throw safeError();
  const params = [...uri.searchParams];
  if (params.some(([name, value]) => !(
    name === 'authSource' && /^[\w-]{1,63}$/.test(value) || name === 'tls' && ['true', 'false'].includes(value)
  )) || new Set(params.map(([name]) => name)).size !== params.length ||
      (!numeric && uri.searchParams.get('tls') === 'false') || (!isLocal && !atlas && special.check(host) && host.startsWith('169.254.'))) throw safeError();
  if (uri.pathname && uri.pathname !== '/' && !/^\/[\w-]{1,63}$/.test(uri.pathname)) throw safeError();
  return { uri, host, atlas, srv, port, tls: !isLocal || uri.searchParams.get('tls') === 'true' };
}

export async function withMongoSource<T>(raw: string, database: string, operation: (db: NonNullable<typeof mongoose.connection.db>) => Promise<T>): Promise<T> {
  const { uri, host, atlas, srv, port, tls } = approvedEndpoint(raw, database);
  let client: InstanceType<typeof mongoose.mongo.MongoClient> | undefined;
  try {
    const target = srv ? (await dns.resolveSrv(`_mongodb._tcp.${host}`)).slice(0, 10)
      .find(({ name, port: targetPort }) => name.endsWith('.mongodb.net') && targetPort === 27017) : undefined;
    if (srv && !target) throw safeError();
    const targetHost = target?.name ?? host;
    const address = atlas ? (await dns.resolve4(targetHost)).filter((ip) => !special.check(ip))[0] : targetHost;
    if (!address) throw safeError();
    const authSource = uri.searchParams.get('authSource') ?? (atlas ? 'admin' : uri.pathname.slice(1) || database);
    const connection = `mongodb://${uri.username}:${uri.password}@${targetHost}:${target?.port ?? port}/${database}?authSource=${authSource}`;
    client = new mongoose.mongo.MongoClient(connection, {
      tls, directConnection: true, readPreference: 'secondaryPreferred', minPoolSize: 0, maxPoolSize: 2,
      serverSelectionTimeoutMS: 3500, socketTimeoutMS: 5000, connectTimeoutMS: 2500, retryReads: false,
      ...(atlas ? {
        autoSelectFamily: false,
        lookup: (_hostname: string, _options: unknown, callback: (err: null, address: string, family: number) => void) => callback(null, address, 4),
      } : {}),
    });
    const db = client.db(database);
    const { authInfo } = await db.command({ connectionStatus: 1 }, { timeoutMS: 4000 });
    const roles = authInfo?.authenticatedUserRoles;
    if (!Array.isArray(roles) || !roles.length || roles.some((role) => role.role !== 'read' || role.db !== database)) throw safeError();
    return await operation(db);
  } catch {
    throw safeError();
  } finally {
    await client?.close().catch(() => undefined);
  }
}

export async function discoverSource(raw: string, database: string, selected?: string[]) {
  return withMongoSource(raw, database, async (db) => {
    const available: string[] = [];
    const catalog = db.listCollections({ type: 'collection' }, {
      nameOnly: true, authorizedCollections: true, timeoutMS: 4000, batchSize: 25,
    });
    let scanned = 0;
    try {
      for await (const { name } of catalog) {
        if (collectionName.safeParse(name).success) available.push(name);
        if (++scanned >= 100 || available.length >= 50) break;
      }
    } finally {
      await catalog.close();
    }
    if (selected?.some((name) => !available.includes(name))) throw safeError();
    const configs = [];
    for (const name of selected ?? []) {
      const rows = [];
      const sample = db.collection(name).find({}, { limit: 25, batchSize: 2, maxTimeMS: 1500 });
      try {
        for await (const row of sample) {
          if (Buffer.byteLength(JSON.stringify(row)) <= 128 * 1024) rows.push(row);
        }
      } finally {
        await sample.close();
      }
      const inferred = inferAtlasDataset('hub-source', database, name, rows);
      if (!inferred) continue;
      inferred.currencySymbol = '';
      for (const field of inferred.collections[name].fields) delete field.values;
      configs.push(inferred);
    }
    return { available, configs };
  });
}

/** Discovers accessible databases and collections from a single mongodb:// or mongodb+srv:// URI. */
export async function discoverUriTree(raw: string, fallbackDb?: string) {
  let uri: URL;
  try { uri = new URL(raw); } catch { throw safeError(); }
  const pathDb = decodeURIComponent(uri.pathname.replace(/^\/+/, '')).trim();
  const initialDb = (fallbackDb?.trim() || pathDb || 'admin');
  if (!/^[\w-]{1,63}$/.test(initialDb)) throw safeError();

  // Check endpoint allowlist, SSRF rules, TLS, and offline constraints using the target DB (or dummy non-system label when URI omits path).
  const checkDb = ['admin', 'local', 'config'].includes(initialDb) ? '__discover__' : initialDb;
  const { atlas, srv, host, port, tls } = approvedEndpoint(raw, checkDb);
  let client: InstanceType<typeof mongoose.mongo.MongoClient> | undefined;
  try {
    const target = srv ? (await dns.resolveSrv(`_mongodb._tcp.${host}`)).slice(0, 10)
      .find(({ name, port: targetPort }) => name.endsWith('.mongodb.net') && targetPort === 27017) : undefined;
    if (srv && !target) throw safeError();
    const targetHost = target?.name ?? host;
    const address = atlas ? (await dns.resolve4(targetHost)).filter((ip) => !special.check(ip))[0] : targetHost;
    if (!address) throw safeError();
    const authSource = uri.searchParams.get('authSource') ?? (atlas ? 'admin' : pathDb || 'admin');
    const connection = `mongodb://${uri.username}:${uri.password}@${targetHost}:${target?.port ?? port}/${pathDb || 'admin'}?authSource=${authSource}`;
    client = new mongoose.mongo.MongoClient(connection, {
      tls, directConnection: true, readPreference: 'secondaryPreferred', minPoolSize: 0, maxPoolSize: 2,
      serverSelectionTimeoutMS: 3500, socketTimeoutMS: 5000, connectTimeoutMS: 2500, retryReads: false,
      ...(atlas ? {
        autoSelectFamily: false,
        lookup: (_hostname: string, _options: unknown, callback: (err: null, address: string, family: number) => void) => callback(null, address, 4),
      } : {}),
    });

    const systemDbs = new Set(['admin', 'local', 'config', getConfig().dbName]);
    let dbNames: string[] = [];
    let listDenied = false;
    try {
      const listed = await client.db('admin').admin().listDatabases({ nameOnly: true });
      dbNames = listed.databases.map((d) => d.name).filter((n) => !systemDbs.has(n) && /^[\w-]{1,63}$/.test(n)).slice(0, 20);
    } catch {
      listDenied = true;
      if (fallbackDb && !systemDbs.has(fallbackDb)) dbNames = [fallbackDb];
      else if (pathDb && !systemDbs.has(pathDb)) dbNames = [pathDb];
    }

    const databases: Array<{ name: string; collections: Array<{ name: string }> }> = [];
    for (const dbName of dbNames) {
      const db = client.db(dbName);
      const colls: Array<{ name: string }> = [];
      try {
        const cursor = db.listCollections({ type: 'collection' }, { nameOnly: true, authorizedCollections: true, timeoutMS: 3000 });
        try {
          for await (const { name } of cursor) {
            if (collectionName.safeParse(name).success) colls.push({ name });
            if (colls.length >= 50) break;
          }
        } finally { await cursor.close(); }
      } catch {
        continue;
      }
      databases.push({ name: dbName, collections: colls.sort((a, b) => a.name.localeCompare(b.name)) });
    }
    return { databases, listDenied, suggestedDatabase: pathDb && !systemDbs.has(pathDb) ? pathDb : undefined };
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw safeError();
  } finally {
    await client?.close().catch(() => undefined);
  }
}
