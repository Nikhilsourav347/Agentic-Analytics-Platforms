import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Actor, getActor, RequestError } from '../../auth/accounts.js';
import { MongoService } from '../database/mongoService.js';
import type { DatasetConfig } from '../../config/dataset.js';

export interface HubSource {
  id: string;
  title: string;
  kind: 'dataset' | 'table' | 'document' | 'mongo' | 'connected';
  datasetId?: string;
  config?: DatasetConfig;
  digest?: string;
  secret?: string;
  database?: string;
  checkedAt?: Date;
  configs?: DatasetConfig[];
  ownerId?: string;
  provider?: string;
  status?: 'ready' | 'error';
}

export interface Hub {
  _id: string;
  ownerId: string;
  teamId: string | null;
  memberIds: string[];
  name: string;
  description: string;
  icon: 'briefcase' | 'chart' | 'folder';
  instructions: string;
  archived: boolean;
  revision: number;
  sources: HubSource[];
  savedQuestions: string[];
  updatedAt: Date;
}

export const hubInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(400).default(''),
  icon: z.enum(['briefcase', 'chart', 'folder']).default('briefcase'),
  instructions: z.string().trim().max(1000).default(''),
});

export const hubDb = () => MongoService.getInstance().getNativeDb();
export const hubs = async () => (await hubDb()).collection<Hub>('insight_hubs');

export const canCreateHub = (actor: Actor) => actor.role === 'ADMIN' || actor.role === 'TEAM_LEADER' && !!actor.teamId;

export const canManageHub = (actor: Actor, hub: Hub) =>
  actor.role === 'ADMIN' || actor.role === 'TEAM_LEADER' && !!actor.teamId && hub.teamId === actor.teamId && hub.ownerId === actor._id;

export const canReadHub = (actor: Actor, hub: Hub) =>
  canManageHub(actor, hub) || !hub.archived && !!actor.teamId && actor.teamId === hub.teamId && hub.memberIds.includes(actor._id);

export const canReadSource = (actor: Actor, source: HubSource) => !source.ownerId || source.ownerId === actor._id;

export async function requireHub(actor: Actor, id: string, manage = false) {
  const hub = await (await hubs()).findOne({ _id: id });
  if (!hub || !canReadHub(actor, hub)) throw new RequestError(404, 'Hub is unavailable to this account.');
  if (manage && !canManageHub(actor, hub)) throw new RequestError(403, 'Hub management access is required.');
  return hub;
}

export async function listHubs(actor: Actor, activeOnly = false) {
  const scope = actor.role === 'ADMIN' ? {} : {
    teamId: actor.teamId ?? '__no_team__',
    $or: [
      { memberIds: actor._id, archived: false },
      ...(actor.role === 'TEAM_LEADER' ? [{ ownerId: actor._id }] : []),
    ],
  };
  return (await (await hubs()).find({ ...scope, ...(activeOnly ? { archived: false } : {}) })
    .sort({ updatedAt: -1 }).limit(100).toArray()).filter((hub) => canReadHub(actor, hub));
}

export async function createHub(actor: Actor, input: z.infer<typeof hubInput>, teamId: string | null) {
  if (!canCreateHub(actor)) throw new RequestError(403, 'Hub creation access is required.');
  const hub: Hub = {
    ...input, _id: randomUUID(), ownerId: actor._id, teamId, memberIds: [], sources: [], savedQuestions: [],
    revision: 0, updatedAt: new Date(), archived: false,
  };
  await (await hubs()).insertOne(hub);
  await auditHub(actor, hub._id, 'hub.create');
  return hub;
}

export async function confirmHub(actor: Actor, snapshot: Hub, manage = false) {
  const fresh = await getActor(actor._id);
  if (!fresh || fresh.credentialVersion !== actor.credentialVersion) throw new RequestError(401, 'Session is no longer valid.');
  const current = await requireHub(fresh, snapshot._id, manage);
  if (current.revision !== snapshot.revision) throw new RequestError(409, 'Hub changed. Refresh and try again.');
  return current;
}

export async function updateHub(actor: Actor, hub: Hub, change: Partial<Pick<Hub, 'name' | 'description' | 'icon' | 'instructions' | 'archived' | 'memberIds' | 'sources' | 'savedQuestions'>>, action: string) {
  await confirmHub(actor, hub, true);
  const updated = await (await hubs()).findOneAndUpdate({ _id: hub._id, revision: hub.revision }, {
    $set: { ...change, updatedAt: new Date() },
    $inc: { revision: 1 },
  }, { returnDocument: 'after' });
  if (!updated) throw new RequestError(409, 'Hub changed. Refresh and try again.');
  await auditHub(actor, hub._id, action);
  return updated;
}

export async function auditHub(actor: Actor, hubId: string, action: string) {
  try {
    await (await hubDb()).collection('insight_hub_audit').insertOne({ actorId: actor._id, hubId, action, at: new Date() });
  } catch {
    console.warn('Hub audit write failed.');
  }
}
