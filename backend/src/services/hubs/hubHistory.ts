import { randomUUID } from 'node:crypto';
import { Actor, RequestError } from '../../auth/accounts.js';
import { authorizeDataset } from '../../auth/access.js';
import { hubDb, requireHub, Hub } from './hubStore.js';
import type { runHubAnalysis } from './hubAnalytics.js';

type Answer = Awaited<ReturnType<typeof runHubAnalysis>>;
interface SavedAnalysis {
  _id: string;
  ownerId: string;
  title: string;
  answer: Answer;
  hubs: { id: string; revision: number }[];
  datasetIds: string[];
  updatedAt: Date;
}
const records = async () => (await hubDb()).collection<SavedAnalysis>('insight_hub_analyses');

export async function saveHubAnalysis(actor: Actor, answer: Answer, scope: Hub[], datasetIds: string[]) {
  const store = await records();
  await store.createIndex({ ownerId: 1, updatedAt: -1 });
  await store.createIndex({ updatedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
  const _id = randomUUID();
  await store.insertOne({
    _id, ownerId: actor._id, title: answer.question.slice(0, 100), answer,
    hubs: scope.map((hub) => ({ id: hub._id, revision: hub.revision })),
    datasetIds: [...new Set(datasetIds)], updatedAt: new Date(),
  });
  return _id;
}

async function canOpen(actor: Actor, analysis: Pick<SavedAnalysis, 'hubs' | 'datasetIds'>) {
  try {
    for (const requested of analysis.hubs) {
      const hub = await requireHub(actor, requested.id);
      if (hub.archived || hub.revision !== requested.revision) return false;
    }
    await Promise.all(analysis.datasetIds.map((id) => authorizeDataset(actor, id)));
    return true;
  } catch (error) {
    if (error instanceof RequestError && error.status === 404) return false;
    throw error;
  }
}

export async function listHubAnalyses(actor: Actor, hubId?: string) {
  const rows = await (await records()).find({ ownerId: actor._id, ...(hubId ? { 'hubs.id': hubId } : {}) },
    { projection: { answer: 0 } }).sort({ updatedAt: -1 }).limit(20).toArray();
  const result = [];
  for (const row of rows) {
    if (await canOpen(actor, row)) result.push({ id: row._id, title: row.title, updatedAt: row.updatedAt, hubCount: row.hubs.length });
  }
  return result;
}

export async function openHubAnalysis(actor: Actor, id: string) {
  const row = await (await records()).findOne({ _id: id, ownerId: actor._id });
  if (!row || !await canOpen(actor, row)) throw new RequestError(404, 'Analysis is unavailable.');
  return { ...row.answer, id: row._id };
}

export async function renameHubAnalysis(actor: Actor, id: string, title: string) {
  await openHubAnalysis(actor, id);
  const result = await (await records()).updateOne({ _id: id, ownerId: actor._id }, { $set: { title } });
  if (!result.matchedCount) throw new RequestError(404, 'Analysis is unavailable.');
}

export async function removeHubAnalysis(actor: Actor, id: string) {
  const result = await (await records()).deleteOne({ _id: id, ownerId: actor._id });
  if (!result.deletedCount) throw new RequestError(404, 'Analysis is unavailable.');
}
