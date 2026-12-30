import { Router } from 'express';
import mongoose from 'mongoose';
const { MongoClient } = mongoose.mongo;
import { z } from 'zod';
import { Account, accountSchema, changeAccount, createAccount, idSchema, listAccounts, passwordSchema, RequestError } from '../auth/accounts.js';
import { datasetTeams, hasTeam, listTeams, saveTeam, setDatasetTeam } from '../auth/access.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import { findDataset } from '../config/dataset.js';
import { getConfig } from '../config/env.js';
import { AuditLogger } from '../security/auditLogger.js';
import { MongoService } from '../services/database/mongoService.js';
import { discoverAtlasDatasets } from '../services/datasets/atlasDatasets.js';

export const adminRouter = Router();
async function validateAssignments(input: Partial<Pick<Account, 'teamId' | 'datasetIds'>>) {
  if (input.teamId && !await hasTeam(input.teamId)) throw new RequestError(400, 'Choose an existing team.');
  if (input.datasetIds?.some((id) => !findDataset(id))) throw new RequestError(400, 'Choose existing datasets.');
}

const collection = async () => (await MongoService.getInstance().getNativeDb()).collection('insightai_settings');
async function log(userId: string, action: string, subject: string) {
  await (await MongoService.getInstance().getNativeDb()).collection('security_audit').insertOne({ userId, action, subject, at: new Date() });
}

adminRouter.get('/users', asyncRoute(async (_req, res) => {
  res.json({ users: await listAccounts(), teams: await listTeams(), datasetTeams: Object.fromEntries(await datasetTeams()) });
}));
adminRouter.post('/users', asyncRoute(async (req, res) => {
  const { password, ...input } = accountSchema.extend({ password: passwordSchema }).parse(req.body);
  await validateAssignments(input);
  const user = await createAccount(input, password);
  await log(actorOf(res)._id, 'user.created', user._id);
  res.status(201).json({ user });
}));
adminRouter.patch('/users/:id', asyncRoute(async (req, res) => {
  const { password, ...input } = accountSchema.partial().extend({ password: passwordSchema.optional() }).parse(req.body);
  const id = idSchema.parse(req.params.id);
  await validateAssignments(input);
  const user = await changeAccount(id, input, password);
  await log(actorOf(res)._id, 'user.updated', id);
  res.json({ user });
}));
adminRouter.put('/teams/:id', asyncRoute(async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const { name } = z.object({ name: z.string().trim().min(1).max(80) }).parse(req.body);
  await saveTeam(id, name);
  await log(actorOf(res)._id, 'team.saved', id);
  res.status(204).end();
}));
adminRouter.put('/datasets/:id/team', asyncRoute(async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const { teamId } = z.object({ teamId: idSchema.nullable() }).parse(req.body);
  if (!findDataset(id)) throw new RequestError(404, 'Dataset was not found.');
  await validateAssignments({ teamId });
  await setDatasetTeam(id, teamId);
  await log(actorOf(res)._id, 'dataset.team.updated', id);
  res.status(204).end();
}));

const modelSettings = z.object({
  mode: z.enum(['optimized', 'multi-agent']),
  allowFallback: z.boolean(),
  timeoutMs: z.number().int().min(5000).max(180000),
});
type Settings = z.infer<typeof modelSettings>;
function apply(settings: Settings) {
  const config = getConfig();
  config.fastPath = settings.mode === 'optimized';
  config.allowFallback = settings.allowFallback;
  config.llm.timeoutMs = settings.timeoutMs;
}
export async function restoreModelSettings() {
  const stored = await (await collection()).findOne({ key: 'models' });
  const result = modelSettings.safeParse(stored?.settings);
  if (result.success) apply(result.data);
}

adminRouter.get('/settings', (_req, res) => {
  const config = getConfig();
  res.json({ settings: { mode: config.fastPath ? 'optimized' : 'multi-agent', allowFallback: config.allowFallback, timeoutMs: config.llm.timeoutMs } });
});
adminRouter.put('/settings', asyncRoute(async (req, res) => {
  const settings = modelSettings.parse(req.body);
  await (await collection()).updateOne({ key: 'models' }, { $set: { settings } }, { upsert: true });
  apply(settings);
  await log(actorOf(res)._id, 'models.settings.updated', 'local Ollama');
  res.json({ settings });
}));
adminRouter.get('/database', asyncRoute(async (_req, res) => {
  const database = await MongoService.getInstance().getNativeDb();
  await database.command({ ping: 1 });
  res.json({ connected: true, database: database.databaseName });
}));
adminRouter.get('/database/atlas', asyncRoute(async (_req, res) => {
  const atlas = getConfig().atlas;
  if (!atlas) throw new RequestError(404, 'Configure the Atlas data source in backend/.env first.');
  try {
    if (!atlas.datasets || !atlas.dbName) {
      const result = await discoverAtlasDatasets();
      res.json({
        connected: true,
        mode: result.mode,
        host: atlas.host,
        database: result.databases.join(', ') || 'none',
        databases: result.databases,
        collections: result.discovered,
        skipped: result.skipped,
      });
      return;
    }
    const database = await MongoService.getInstance().getAtlasDb(atlas.dbName);
    const configured = atlas.datasets.map(({ collection }) => collection);
    const configuredSet = new Set(configured);
    const found = (await database.listCollections(
      { type: 'collection' },
      { nameOnly: true, authorizedCollections: true, maxTimeMS: 3000 }
    ).toArray()).filter(({ name }) => configuredSet.has(name));
    const available = new Set(found.map(({ name }) => name));
    const missing = configured.filter((name) => !available.has(name));
    if (missing.length) throw new RequestError(400, `Check the configured collection names and access: ${missing.join(', ')}.`);
    await Promise.all(configured.map((name) => database.collection(name).findOne({}, { projection: { _id: 1 }, maxTimeMS: 3000 })));
    res.json({ connected: true, mode: 'allowlist', host: atlas.host, database: atlas.dbName, databases: [atlas.dbName], collections: configured.length });
  } catch (error) {
    if (error instanceof RequestError) throw error;
    const msg = (error as Error)?.message;
    if (msg?.startsWith('ATLAS_UNAVAILABLE:')) throw new RequestError(503, msg.replace(/^ATLAS_UNAVAILABLE:\s*/, ''));
    throw new RequestError(503, 'Atlas did not respond to the read test. Check credentials, database permissions, and the IP access list.');
  }
}));
adminRouter.post('/database/probe', asyncRoute(async (req, res) => {
  const { uri } = z.object({ uri: z.string().max(250) }).parse(req.body);
  let url: URL;
  try { url = new URL(uri); } catch { throw new RequestError(400, 'Use a local mongodb:// URI.'); }
  if (url.protocol !== 'mongodb:' || !['127.0.0.1', 'localhost', '[::1]', 'mongo'].includes(url.hostname) ||
      url.search || url.hash || !/^\/?[a-z0-9_-]*$/i.test(url.pathname)) {
    throw new RequestError(400, 'Use a local mongodb:// URI with an optional database name.');
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000, directConnection: true });
  try {
    await client.connect();
    await client.db().command({ ping: 1 });
    res.json({ connected: true });
  } catch { throw new RequestError(400, 'MongoDB did not respond to the connection test.'); }
  finally { await client.close(); }
}));
adminRouter.get('/audit', asyncRoute(async (_req, res) => {
  const database = await MongoService.getInstance().getNativeDb();
  const events = await database.collection('security_audit').find().sort({ at: -1 }).limit(100).toArray();
  res.json({ events, queries: await AuditLogger.getLogs() });
}));
