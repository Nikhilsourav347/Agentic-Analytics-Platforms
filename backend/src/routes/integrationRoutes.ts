import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getActor, RequestError } from '../auth/accounts.js';
import { actorOf, asyncRoute, currentSession } from '../auth/http.js';
import { getConfig } from '../config/env.js';
import { openSecret, sealSecret } from '../services/hubs/connections.js';
import { auditHub, canCreateHub, confirmHub, hubDb, hubs, HubSource, requireHub, updateHub } from '../services/hubs/hubStore.js';
import { purgeHubSource, storeProviderRecords } from '../services/hubs/knowledge.js';
import { authorizationUrl, exchangeToken, providerConfig, providerIdentity, providerIds, ProviderId, revokeGoogle, syncRecords } from '../services/hubs/providers.js';

interface Flow {
  _id: string;
  browser: string;
  ownerId: string;
  credentialVersion: number;
  provider: ProviderId;
  verifier: string;
  expiresAt: Date;
}

interface Account {
  _id: string;
  ownerId: string;
  provider: ProviderId;
  subject: string;
  name: string;
  secret: string;
  connectedAt: Date;
  lastSync?: Date;
  links: { hubId: string; sourceId: string; resource: string }[];
}

const providerSchema = z.enum(providerIds);
const flows = async () => (await hubDb()).collection<Flow>('insight_provider_flows');
const accounts = async () => (await hubDb()).collection<Account>('insight_provider_accounts');
const hash = (value: string) => createHash('sha256').update(value).digest('base64url');
const secret = () => randomBytes(32).toString('base64url');
const cookie = 'insightai_oauth_browser';
const cookieValue = (value: string | undefined) => value?.split(';').map((part) => part.trim()).find((part) => part.startsWith(cookie + '='))?.slice(cookie.length + 1) ?? '';
const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, path: '/api/integrations' };
const accountKey = (owner: string, provider: ProviderId) => owner + ':' + provider;
const flowLimit = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
const syncLimit = rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: true, legacyHeaders: false });
const pending = new Set<string>();

function enabled() {
  if (getConfig().offlineMode) throw new RequestError(409, 'Set OFFLINE_MODE=false to enable provider access.');
}

async function exclusive<T>(id: string, task: () => Promise<T>) {
  if (pending.has(id)) throw new RequestError(409, 'A connection operation is already running.');
  pending.add(id);
  try { return await task(); } finally { pending.delete(id); }
}

export const integrationRouter = Router();
export const integrationCallbackRouter = Router();

integrationRouter.get('/', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const saved = await (await accounts()).find({ ownerId: actor._id }).toArray();
  res.json({
    offline: getConfig().offlineMode, allowed: canCreateHub(actor),
    providers: providerIds.map((provider) => {
      let configured = true;
      try { providerConfig(provider); } catch { configured = false; }
      const account = saved.find((entry) => entry.provider === provider);
      return { provider, configured, account: account ? { name: account.name, connectedAt: account.connectedAt, lastSync: account.lastSync, links: account.links } : undefined };
    }),
  });
}));

integrationRouter.post('/:provider/connect', flowLimit, asyncRoute(async (req, res) => {
  enabled();
  const actor = actorOf(res);
  if (!canCreateHub(actor)) throw new RequestError(403, 'This account cannot connect external providers.');
  const provider = providerSchema.parse(req.params.provider);
  const state = secret();
  const browser = secret();
  const verifier = secret();
  const url = authorizationUrl(provider, state, hash(verifier));
  const store = await flows();
  await store.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await store.insertOne({
    _id: hash(state), browser: hash(browser), ownerId: actor._id, credentialVersion: actor.credentialVersion, provider,
    verifier: sealSecret(verifier, hash(state)), expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  res.cookie(cookie, browser, { ...cookieOptions, secure: req.secure, maxAge: 5 * 60_000 });
  res.json({ url });
}));

integrationCallbackRouter.get('/:provider/callback', flowLimit, asyncRoute(async (req, res) => {
  const provider = providerSchema.parse(req.params.provider);
  const destination = new URL('/', providerConfig(provider).redirectUri);
  destination.searchParams.set('view', 'integrations');
  try {
    enabled();
    const { state, code } = z.object({
      state: z.string().regex(/^[\w-]{43}$/), code: z.string().min(1).max(4000),
    }).parse(req.query);
    const browser = cookieValue(req.get('Cookie'));
    if (!/^[\w-]{43}$/.test(browser)) throw new RequestError(403, 'OAuth browser validation failed.');
    const id = hash(state);
    const flow = await (await flows()).findOneAndDelete({ _id: id, browser: hash(browser), provider, expiresAt: { $gt: new Date() } });
    if (!flow) throw new RequestError(403, 'This connection attempt expired or was already used.');
    const actor = await getActor(flow.ownerId);
    if (!actor || actor.credentialVersion !== flow.credentialVersion || !canCreateHub(actor)) throw new RequestError(403, 'Provider access is unavailable.');
    const key = accountKey(actor._id, provider);
    await exclusive(key, async () => {
      const cfg = providerConfig(provider);
      const tokens = await exchangeToken(provider, new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, code_verifier: openSecret(flow.verifier, id),
      }));
      const identity = await providerIdentity(provider, tokens.access_token);
      const store = await accounts();
      const previous = await store.findOne({ _id: key });
      if (previous && previous.subject !== identity.subject) throw new RequestError(409, 'Disconnect the previous account before connecting a different account.');
      const refresh = tokens.refresh_token ?? (previous ? openSecret(previous.secret, key) : '');
      if (!refresh) throw new RequestError(409, 'Provider did not grant offline access.');
      const current = await getActor(flow.ownerId);
      if (!current || current.credentialVersion !== flow.credentialVersion || !canCreateHub(current)) throw new RequestError(403, 'Provider access is unavailable.');
      await store.updateOne({ _id: key }, { $set: {
        ownerId: actor._id, provider, subject: identity.subject, name: identity.name,
        secret: sealSecret(refresh, key), connectedAt: new Date(),
      }, $setOnInsert: { links: [] } }, { upsert: true });
      await auditHub(actor, '-', 'integration.connect.' + provider);
    });
    destination.searchParams.set('oauth', 'connected');
  } catch {
    destination.searchParams.set('oauth', 'failed');
  }
  res.clearCookie(cookie, { ...cookieOptions, secure: req.secure });
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.redirect(303, destination.toString());
}));

integrationRouter.post('/:provider/sync', syncLimit, asyncRoute(async (req, res) => {
  enabled();
  const actor = actorOf(res);
  const provider = providerSchema.parse(req.params.provider);
  const input = z.object({ hubId: z.string().uuid(), resource: z.string().trim().max(240).default('') }).parse(req.body);
  const key = accountKey(actor._id, provider);
  const result = await exclusive(key, async () => {
    const hub = await requireHub(actor, input.hubId, true);
    if (hub.archived) throw new RequestError(409, 'Restore this Hub before synchronizing.');
    const store = await accounts();
    const account = await store.findOne({ _id: key, ownerId: actor._id });
    if (!account) throw new RequestError(404, 'Connect this provider account first.');
    const previous = account.links.find((link) => link.hubId === hub._id && link.resource === input.resource);
    if (!previous && account.links.length >= 30) throw new RequestError(409, 'This provider account has reached its source limit.');
    const retained = previous && hub.sources.find((source) => source.id === previous.sourceId);
    if (!retained && hub.sources.length >= 50) throw new RequestError(409, 'This Hub has reached its source limit.');
    const tokens = await exchangeToken(provider, new URLSearchParams({
      grant_type: 'refresh_token', refresh_token: openSecret(account.secret, key),
    }));
    if (tokens.refresh_token) await store.updateOne({ _id: key }, { $set: { secret: sealSecret(tokens.refresh_token, key) } });
    const records = await syncRecords(provider, tokens.access_token, input.resource);
    if (!await currentSession(req)) throw new RequestError(401, 'Session is no longer valid.');
    await confirmHub(actor, hub, true);
    const digest = hash(JSON.stringify(records));
    if (retained?.digest === digest) {
      const checkedAt = new Date();
      await store.updateOne({ _id: key }, { $set: { lastSync: checkedAt } });
      return { records: records.length, lastSync: checkedAt };
    }
    const source: HubSource = {
      id: randomUUID(), kind: 'connected', ownerId: actor._id, provider, checkedAt: new Date(), status: 'ready',
      title: provider + ' · ' + (input.resource || 'default resource'), digest,
    };
    await storeProviderRecords(hub._id, source.id, records);
    const links = account.links.filter((link) => link !== previous);
    try {
      await updateHub(actor, hub, { sources: [...hub.sources.filter((entry) => entry.id !== retained?.id), source] }, 'integration.sync.' + provider);
    } catch (error) {
      await purgeHubSource(hub._id, source);
      throw error;
    }
    await store.updateOne({ _id: key }, { $set: {
      lastSync: source.checkedAt, links: [...links, { hubId: hub._id, sourceId: source.id, resource: input.resource }],
    } });
    if (retained) await purgeHubSource(hub._id, retained);
    return { records: records.length, lastSync: source.checkedAt };
  });
  res.json(result);
}));

integrationRouter.delete('/:provider', syncLimit, asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const provider = providerSchema.parse(req.params.provider);
  const key = accountKey(actor._id, provider);
  const result = await exclusive(key, async () => {
    const store = await accounts();
    const account = await store.findOne({ _id: key, ownerId: actor._id });
    if (!account) throw new RequestError(404, 'Provider account is unavailable.');
    const hubStore = await hubs();
    const criterion = { ownerId: actor._id, provider, kind: 'connected' as const };
    const cursor = hubStore.find({ sources: { $elemMatch: criterion } });
    for await (const hub of cursor) {
      const sources = (hub.sources as HubSource[]).filter((source) =>
        source.ownerId === actor._id && source.provider === provider && source.kind === 'connected');
      await hubStore.updateOne({ _id: hub._id }, { $pull: { sources: criterion }, $inc: { revision: 1 } });
      for (const source of sources) await purgeHubSource(String(hub._id), source);
    }
    let revoked = false;
    if (!getConfig().offlineMode) {
      try { revoked = await revokeGoogle(provider, openSecret(account.secret, key)); } catch { /* Local deletion remains available offline. */ }
    }
    await store.deleteOne({ _id: key, ownerId: actor._id });
    await auditHub(actor, '-', 'integration.disconnect.' + provider);
    return { revoked };
  });
  res.json(result);
}));
