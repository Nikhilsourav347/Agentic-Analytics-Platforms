import { AsyncLocalStorage } from 'node:async_hooks';
import { DatasetConfig, findDataset, getDataset, listDatasets, withDataset } from '../config/dataset.js';
import { MongoService } from '../services/database/mongoService.js';
import { Actor, getActor, RequestError } from './accounts.js';

interface DatasetGrant { _id: string; teamId: string }
export interface Team { _id: string; name: string }
const db = () => MongoService.getInstance().getNativeDb();
const grants = async () => (await db()).collection<DatasetGrant>('dataset_access');
const teams = async () => (await db()).collection<Team>('auth_teams');
const scope = new AsyncLocalStorage<{ actor: Actor; dataset: DatasetConfig; verify?: () => Promise<void> }>();

export async function listTeams() { return (await teams()).find().sort({ name: 1 }).limit(500).toArray(); }
export async function hasTeam(id: string) { return !!await (await teams()).findOne({ _id: id }); }
export async function saveTeam(id: string, name: string) {
  await (await teams()).updateOne({ _id: id }, { $set: { name } }, { upsert: true });
}

export async function datasetTeams() {
  return new Map((await (await grants()).find().toArray()).map((entry) => [entry._id, entry.teamId]));
}
export async function setDatasetTeam(id: string, teamId: string | null) {
  const store = await grants();
  if (teamId) await store.updateOne({ _id: id }, { $set: { teamId } }, { upsert: true });
  else await store.deleteOne({ _id: id });
}

export function canRead(actor: Actor, id: string, teamId?: string): boolean {
  if (actor.role === 'ADMIN') return true;
  if (actor.role === 'TEAM_LEADER') return !!actor.teamId && actor.teamId === teamId;
  return actor.datasetIds.includes(id) && (!teamId || actor.teamId === teamId);
}

export async function accessibleDatasets(actor: Actor) {
  const byId = await datasetTeams();
  return listDatasets().filter((dataset) => canRead(actor, dataset.id, byId.get(dataset.id)));
}

export async function authorizeDataset(actor: Actor, id?: string): Promise<DatasetConfig> {
  if (id !== undefined) {
    const dataset = findDataset(id);
    const grant = dataset && await (await grants()).findOne({ _id: id });
    if (dataset && canRead(actor, id, grant?.teamId)) return dataset;
    throw new RequestError(404, 'Dataset is unavailable to this account.');
  }
  const datasets = await accessibleDatasets(actor);
  const selected = datasets.find((dataset) => dataset.id === actor.activeDatasetId)
    ?? (actor.role === 'ADMIN' ? datasets.find((dataset) => dataset.id === getDataset().id) : undefined)
    ?? datasets[0];
  if (!selected) throw new RequestError(404, 'No dataset has been assigned to your account.');
  return selected;
}

export function withDatasetAccess<T>(actor: Actor, dataset: DatasetConfig, operation: () => T): T {
  return scope.run({ actor, dataset }, () => withDataset(dataset, operation));
}

export function withResourceAccess<T>(actor: Actor, dataset: DatasetConfig, verify: () => Promise<void>, operation: () => T): T {
  return scope.run({ actor, dataset, verify }, () => withDataset(dataset, operation));
}

/** The HTTP and stdio boundaries set scope after authorization. Trusted in-process tooling stays usable. */
export function matchesDatasetScope(dataset: DatasetConfig): boolean {
  const access = scope.getStore();
  return !access || access.dataset === dataset;
}

export async function assertDatasetAccess(dataset: DatasetConfig) {
  const access = scope.getStore();
  if (!access) return;
  if (access.dataset !== dataset) throw new RequestError(404, 'Dataset is unavailable to this account.');
  if (access.verify) return access.verify();
  const fresh = await getActor(access.actor._id);
  if (!fresh || fresh.credentialVersion !== access.actor.credentialVersion) throw new RequestError(401, 'Session is no longer valid.');
  const current = await authorizeDataset(fresh, dataset.id);
  if (current !== dataset) throw new RequestError(409, 'Dataset changed during this request. Try again.');
}
