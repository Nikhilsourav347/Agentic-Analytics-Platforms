import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Actor, idSchema, RequestError, selectDataset } from '../auth/accounts.js';
import { accessibleDatasets, authorizeDataset } from '../auth/access.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import { MongoService } from '../services/database/mongoService.js';
import { AnalyticsApiResponse } from '../types/analytics.js';

interface Turn {
  id: string;
  question: string;
  at: number;
  status: 'done' | 'error';
  edited?: boolean;
  response?: AnalyticsApiResponse;
  error?: string;
}
interface Conversation {
  _id: string;
  ownerId: string;
  datasetId: string;
  title: string;
  updatedAt: Date;
  turns: Turn[];
}
const collection = async () => (await MongoService.getInstance().getNativeDb()).collection<Conversation>('conversations');
const view = ({ _id: id, datasetId, title, updatedAt, turns }: Conversation) => ({ id, datasetId, title, updatedAt, turns });

export async function ownedConversation(actor: Actor, id: string) {
  const conversation = idSchema.safeParse(id).success && await (await collection()).findOne({ _id: id, ownerId: actor._id });
  if (!conversation) throw new RequestError(404, 'Conversation was not found.');
  await authorizeDataset(actor, conversation.datasetId);
  return conversation;
}

export async function saveTurn(actor: Actor, id: string, turn: Turn) {
  if (turn.response) {
    const clean = structuredClone(turn.response);
    if (Buffer.byteLength(JSON.stringify(clean)) > 260_000) {
      clean.trace = [];
      clean.execution.trace = [];
      clean.execution.steps = [];
      if (clean.data) clean.data.rows = clean.data.rows.slice(0, 100);
      if (Buffer.byteLength(JSON.stringify(clean)) > 260_000) {
        if (clean.data) clean.data.rows = [];
        clean.query = undefined;
      }
    }
    turn.response = Buffer.byteLength(JSON.stringify(clean)) <= 260_000 ? clean : undefined;
  }
  await (await collection()).updateOne({ _id: id, ownerId: actor._id }, {
    $push: { turns: { $each: [turn], $slice: -30 } },
    $set: { updatedAt: new Date() },
  });
}

export const conversationRouter = Router();
const title = z.string().trim().min(1).max(100);
conversationRouter.get('/', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const datasetIds = (await accessibleDatasets(actor)).map(({ id }) => id);
  const conversations = await (await collection()).find({ ownerId: actor._id, datasetId: { $in: datasetIds } })
    .project({ turns: 0 }).sort({ updatedAt: -1 }).limit(180).toArray();
  res.json({ conversations: conversations.map((item) => ({ id: item._id, title: item.title, datasetId: item.datasetId, updatedAt: item.updatedAt })) });
}));
conversationRouter.post('/', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const input = z.object({ datasetId: idSchema, title }).parse(req.body);
  await authorizeDataset(actor, input.datasetId);
  const entry: Conversation = { _id: randomUUID(), ownerId: actor._id, datasetId: input.datasetId, title: input.title, updatedAt: new Date(), turns: [] };
  await (await collection()).insertOne(entry);
  res.status(201).json({ conversation: view(entry) });
}));
conversationRouter.get('/dashboard', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const datasets = await accessibleDatasets(actor);
  const byId = new Map(datasets.map((dataset) => [dataset.id, dataset.title]));
  const results = await (await collection()).aggregate([
    { $match: { ownerId: actor._id, datasetId: { $in: [...byId.keys()] } } },
    { $unwind: '$turns' }, { $match: { 'turns.status': 'done', 'turns.response.success': true } },
    { $sort: { 'turns.at': -1 } }, { $limit: 12 },
    { $project: { _id: 0, at: '$turns.at', response: '$turns.response', datasetId: 1 } },
  ], { maxTimeMS: 3000 }).toArray();
  res.json({ results: results.map((result) => ({ ...result, datasetTitle: byId.get(result.datasetId) })) });
}));
conversationRouter.get('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const conversation = await ownedConversation(actor, req.params.id);
  await selectDataset(actor, conversation.datasetId);
  res.json({ conversation: view(conversation) });
}));
conversationRouter.patch('/:id', asyncRoute(async (req, res) => {
  const { title: next } = z.object({ title }).parse(req.body);
  const actor = actorOf(res);
  await ownedConversation(actor, req.params.id);
  await (await collection()).updateOne({ _id: req.params.id, ownerId: actor._id }, { $set: { title: next, updatedAt: new Date() } });
  res.status(204).end();
}));
conversationRouter.delete('/:id', asyncRoute(async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) throw new RequestError(404, 'Conversation was not found.');
  const removed = await (await collection()).deleteOne({ _id: req.params.id, ownerId: actorOf(res)._id });
  if (!removed.deletedCount) throw new RequestError(404, 'Conversation was not found.');
  res.status(204).end();
}));
