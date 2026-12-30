import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getActor, idSchema, RequestError } from '../auth/accounts.js';
import { authorizeDataset, hasTeam, listTeams } from '../auth/access.js';
import { actorOf, asyncRoute, currentSession } from '../auth/http.js';
import { InProcessMCPClient } from '../core/context.js';
import { authorizedSources, runHubAnalysis, withHubDataset } from '../services/hubs/hubAnalytics.js';
import { collectionName, connectionInput, discoverSource, discoverUriTree, openSecret, sealSecret } from '../services/hubs/connections.js';
import { auditHub, canCreateHub, canManageHub, canReadSource, confirmHub, createHub, Hub, HubSource, hubDb, hubInput, hubs, listHubs, requireHub, updateHub } from '../services/hubs/hubStore.js';
import { previewDocument, purgeHubSource, reindexDocument, storeHubFile } from '../services/hubs/knowledge.js';
import { retrieveHubEvidence } from '../mcp/tools/hubKnowledgeTools.js';
import { listHubAnalyses, openHubAnalysis, removeHubAnalysis, renameHubAnalysis } from '../services/hubs/hubHistory.js';

export const hubRouter = Router();
const question = z.string().trim().min(1).max(500);
const hubId = (id: string) => z.string().uuid().parse(id);
const sourceId = hubId;
const managerHub = (actor: ReturnType<typeof actorOf>, id: string) => requireHub(actor, hubId(id), true);
const readHub = (actor: ReturnType<typeof actorOf>, id: string) => requireHub(actor, hubId(id));
const publicSource = (source: HubSource) => ({
  id: source.id, title: source.title, kind: source.kind, datasetId: source.datasetId, checkedAt: source.checkedAt,
  database: source.database, collections: (source.configs ?? (source.config ? [source.config] : [])).map((config) => ({
    name: config.primaryCollection, fields: config.collections[config.primaryCollection]?.fields.map(({ name, type, role }) => ({ name, type, role })),
  })),
  private: !!source.ownerId, provider: source.provider, status: source.status,
});

async function view(actor: ReturnType<typeof actorOf>, hub: Hub) {
  const authorized = await authorizedSources(actor, hub);
  const allowed = new Set(authorized.map(({ source }) => source.id));
  const sources = hub.sources.filter((source) =>
    canReadSource(actor, source) && (source.kind !== 'dataset' || allowed.has(source.id)));
  return {
    id: hub._id, name: hub.name, description: hub.description, icon: hub.icon, instructions: hub.instructions,
    teamId: hub.teamId, archived: hub.archived, updatedAt: hub.updatedAt, canManage: canManageHub(actor, hub),
    members: canManageHub(actor, hub) ? hub.memberIds : undefined,
    sources: sources.map(publicSource), savedQuestions: hub.savedQuestions,
  };
}

const limited = (limit: number) => rateLimit({
  windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Request limit reached. Try again shortly.' },
});

hubRouter.get('/', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  res.json({
    canCreate: canCreateHub(actor),
    teams: actor.role === 'ADMIN' ? await listTeams() : [],
    hubs: await Promise.all((await listHubs(actor)).map((hub) => view(actor, hub))),
  });
}));

hubRouter.post('/', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const { teamId: selectedTeam, ...input } = hubInput.extend({ teamId: idSchema.nullable().optional() }).parse(req.body);
  const teamId = actor.role === 'ADMIN' ? selectedTeam ?? null : actor.teamId;
  if (teamId && !await hasTeam(teamId)) throw new RequestError(400, 'Select an existing team.');
  res.status(201).json(await view(actor, await createHub(actor, input, teamId)));
}));

hubRouter.post('/ask', limited(10), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const { question: text, ...scope } = z.object({
    question, mode: z.enum(['selected', 'all', 'automatic']),
    hubIds: z.array(z.string().uuid()).max(12).default([]),
    sourceIds: z.array(z.string().uuid()).max(24).default([]),
  }).parse(req.body);
  const result = await runHubAnalysis(actor, text, scope, async () => !!await currentSession(req));
  for (const hub of result.hubs) await auditHub(actor, hub.id, 'hub.query');
  res.json(result);
}));

hubRouter.get('/history', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const id = typeof req.query.hubId === 'string' ? hubId(req.query.hubId) : undefined;
  if (id) await readHub(actor, id);
  res.json({ analyses: await listHubAnalyses(actor, id) });
}));

hubRouter.get('/history/:analysisId', asyncRoute(async (req, res) => {
  const answer = await openHubAnalysis(actorOf(res), hubId(req.params.analysisId));
  if (!await currentSession(req)) throw new RequestError(401, 'Session is no longer valid.');
  res.json(answer);
}));

hubRouter.patch('/history/:analysisId', asyncRoute(async (req, res) => {
  const title = z.string().trim().min(1).max(100).parse(req.body.title);
  await renameHubAnalysis(actorOf(res), hubId(req.params.analysisId), title);
  res.status(204).end();
}));

hubRouter.delete('/history/:analysisId', asyncRoute(async (req, res) => {
  await removeHubAnalysis(actorOf(res), hubId(req.params.analysisId));
  res.status(204).end();
}));

hubRouter.get('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  res.json(await view(actor, await readHub(actor, req.params.id)));
}));

hubRouter.patch('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const change = hubInput.partial().extend({ archived: z.boolean().optional() }).parse(req.body);
  res.json(await view(actor, await updateHub(actor, hub, change, 'hub.update')));
}));

hubRouter.put('/:id/members', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const memberIds = [...new Set(z.array(idSchema).max(50).parse(req.body.memberIds))];
  const members = await Promise.all(memberIds.map(getActor));
  if (members.some((member) => !member || !hub.teamId || member.teamId !== hub.teamId)) {
    throw new RequestError(400, 'Assign existing members from the Hub team.');
  }
  res.json(await view(actor, await updateHub(actor, hub, { memberIds }, 'hub.members')));
}));

hubRouter.put('/:id/questions', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const savedQuestions = [...new Set(z.array(question).max(20).parse(req.body.questions))];
  res.json(await view(actor, await updateHub(actor, hub, { savedQuestions }, 'hub.questions')));
}));

hubRouter.delete('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const archived = hub.archived ? hub : await updateHub(actor, hub, { archived: true }, 'hub.archive');
  await confirmHub(actor, archived, true);
  if (archived.sources.length) throw new RequestError(409, 'Remove linked sources and files before deleting this Hub.');
  const deleted = await (await hubs()).deleteOne({ _id: archived._id, revision: archived.revision });
  if (!deleted.deletedCount) throw new RequestError(409, 'Hub changed. Refresh and try again.');
  await auditHub(actor, archived._id, 'hub.delete');
  res.status(204).end();
}));

function writableHub(hub: Hub) {
  if (hub.archived) throw new RequestError(409, 'Restore the Hub before adding or refreshing sources.');
  if (hub.sources.length >= 50) throw new RequestError(409, 'This Hub has reached its 50-source limit.');
}

hubRouter.post('/:id/datasets', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  writableHub(hub);
  const dataset = await authorizeDataset(actor, idSchema.parse(req.body.datasetId));
  if (hub.sources.some((source) => source.datasetId === dataset.id)) throw new RequestError(409, 'Dataset is already linked.');
  const entry: HubSource = { id: randomUUID(), title: dataset.title, kind: 'dataset', datasetId: dataset.id };
  res.status(201).json(await view(actor, await updateHub(actor, hub, { sources: [...hub.sources, entry] }, 'hub.dataset.link')));
}));

hubRouter.post('/:id/mongo/discover', limited(8), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const { uri, database } = z.object({
    uri: z.string().min(10).max(1024),
    database: z.string().regex(/^[\w-]{1,63}$/).optional(),
  }).parse(req.body);
  const tree = await discoverUriTree(uri, database);
  await confirmHub(actor, hub, true);
  await auditHub(actor, hub._id, 'hub.mongo.discover');
  res.json(tree);
}));

hubRouter.post('/:id/mongo/test', limited(8), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const input = connectionInput.parse(req.body);
  const result = await discoverSource(input.uri, input.database);
  await confirmHub(actor, hub, true);
  await auditHub(actor, hub._id, 'hub.mongo.test');
  res.json({ collections: result.available });
}));

hubRouter.post('/:id/mongo', limited(8), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  writableHub(hub);
  const { title, uri, database, collections } = connectionInput.extend({
    collections: z.array(collectionName).min(1).max(8),
  }).parse(req.body);
  const id = randomUUID();
  const secret = sealSecret(uri, `${hub._id}:${id}`);
  const { configs } = await discoverSource(uri, database, [...new Set(collections)]);
  if (!configs.length) throw new RequestError(400, 'The sampled collections have no supported numeric metrics.');
  const entry: HubSource = { id, title, database, kind: 'mongo', secret, configs, checkedAt: new Date() };
  res.status(201).json(await view(actor, await updateHub(actor, hub, { sources: [...hub.sources, entry] }, 'hub.mongo.link')));
}));

hubRouter.post('/:id/mongo/:sourceId/refresh', limited(8), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  if (hub.archived) throw new RequestError(409, 'Restore this Hub before refreshing.');
  const source = hub.sources.find((entry) => entry.id === sourceId(req.params.sourceId) && entry.kind === 'mongo');
  if (!source?.secret || !source.database) throw new RequestError(404, 'Connection is unavailable.');
  const uri = openSecret(source.secret, `${hub._id}:${source.id}`);
  const { configs } = await discoverSource(uri, source.database, source.configs?.map((config) => config.primaryCollection));
  if (!configs.length) throw new RequestError(400, 'The selected collections have no supported numeric metrics.');
  const sources = hub.sources.map((entry) => entry.id === source.id ? { ...entry, configs, checkedAt: new Date() } : entry);
  res.json(await view(actor, await updateHub(actor, hub, { sources }, 'hub.mongo.refresh')));
}));

hubRouter.post('/:id/files', limited(30), express.json({ limit: '7mb', inflate: false }), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  writableHub(hub);
  const input = z.object({ path: z.string().max(260), content: z.string().max(7_000_000) }).parse(req.body);
  const source = await storeHubFile(hub._id, input, hub.sources);
  let updated: Hub;
  try {
    updated = await updateHub(actor, hub, { sources: [...hub.sources, source] }, 'hub.file.import');
  } catch (error) {
    await purgeHubSource(hub._id, source);
    throw error;
  }
  res.status(201).json(await view(actor, updated));
}));

hubRouter.get('/:id/sources/:sourceId/preview', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await readHub(actor, req.params.id);
  if (hub.archived) throw new RequestError(404, 'Archived Hub sources are unavailable.');
  const entry = (await authorizedSources(actor, hub)).find(({ source }) => source.id === sourceId(req.params.sourceId));
  if (!entry) throw new RequestError(404, 'Source is unavailable.');
  const preview = entry.config
    ? await withHubDataset(actor, entry, () => new InProcessMCPClient().executeQuery(entry.config!.primaryCollection, [{ $limit: 5 }]))
    : { excerpt: await previewDocument(hub._id, entry.source.id) };
  if (!await currentSession(req)) throw new RequestError(401, 'Session is no longer valid.');
  await confirmHub(actor, hub);
  if (entry.source.datasetId && await authorizeDataset(actor, entry.source.datasetId) !== entry.config) throw new RequestError(409, 'Dataset changed.');
  await auditHub(actor, hub._id, 'hub.source.preview');
  res.json(preview);
}));

hubRouter.post('/:id/files/:sourceId/reindex', limited(10), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  if (hub.archived) throw new RequestError(409, 'Restore this Hub before reindexing.');
  const source = hub.sources.find((entry) => entry.id === sourceId(req.params.sourceId) && entry.kind === 'document');
  if (!source) throw new RequestError(404, 'Document is unavailable.');
  await reindexDocument(hub._id, source.id);
  const updated = await updateHub(actor, hub, {
    sources: hub.sources.map((entry) => entry.id === source.id ? { ...entry, checkedAt: new Date() } : entry),
  }, 'hub.document.reindex');
  res.json(await view(actor, updated));
}));

hubRouter.get('/:id/search', limited(30), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await readHub(actor, req.params.id);
  if (hub.archived) throw new RequestError(404, 'Archived Hub sources are unavailable.');
  const hits = await retrieveHubEvidence(actor, hub, question.parse(req.query.q));
  if (!await currentSession(req)) throw new RequestError(401, 'Session is no longer valid.');
  await confirmHub(actor, hub);
  await auditHub(actor, hub._id, 'hub.search');
  res.json({ hits });
}));

hubRouter.delete('/:id/sources/:sourceId', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const hub = await managerHub(actor, req.params.id);
  const id = sourceId(req.params.sourceId);
  const source = hub.sources.find((entry) => entry.id === id && canReadSource(actor, entry));
  if (!source) throw new RequestError(404, 'Source is unavailable.');
  const updated = await updateHub(actor, hub, { sources: hub.sources.filter((entry) => entry.id !== id) }, 'hub.source.remove');
  try { await purgeHubSource(hub._id, source); } catch {
    await (await hubDb()).collection('insight_hub_cleanup').insertOne({ hubId: hub._id, source, queuedAt: new Date() });
    throw new RequestError(503, 'Source access was removed. Local cleanup is pending.');
  }
  res.json(await view(actor, updated));
}));
