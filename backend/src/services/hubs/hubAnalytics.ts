import { randomUUID } from 'node:crypto';
import { Actor, RequestError } from '../../auth/accounts.js';
import { authorizeDataset, withDatasetAccess, withResourceAccess } from '../../auth/access.js';
import { DatasetConfig } from '../../config/dataset.js';
import { aliasesOf, metricFields } from '../../config/semantics.js';
import { InProcessMCPClient } from '../../core/context.js';
import { runAnalytics } from '../../core/runAnalytics.js';
import { MongoService } from '../database/mongoService.js';
import { openSecret, withMongoSource } from './connections.js';
import { canReadSource, confirmHub, Hub, HubSource, listHubs, requireHub } from './hubStore.js';
import { KnowledgeHit, terms } from './knowledge.js';
import { saveHubAnalysis } from './hubHistory.js';
import { retrieveHubEvidence } from '../../mcp/tools/hubKnowledgeTools.js';
import { evidenceSummary, fuseEvidence } from './dataFusion.js';

interface ScopedSource { hub: Hub; source: HubSource; config?: DatasetConfig }
export interface HubScope { mode: 'selected' | 'all' | 'automatic'; hubIds: string[]; sourceIds: string[] }

export async function authorizedSources(actor: Actor, hub: Hub): Promise<ScopedSource[]> {
  const entries: ScopedSource[] = [];
  for (const source of hub.sources.filter((entry) => canReadSource(actor, entry))) {
    if (source.kind === 'dataset') {
      try { entries.push({ hub, source, config: await authorizeDataset(actor, source.datasetId) }); } catch (error) {
        if (!(error instanceof RequestError) || error.status !== 404) throw error;
      }
    } else if (source.kind === 'mongo') {
      for (const config of source.configs ?? []) entries.push({ hub, source, config });
    } else entries.push({ hub, source, config: source.config });
  }
  return entries;
}

const words = (value: string) => new Set(terms(value));
export function planSources(question: string, sources: ScopedSource[], automatic: boolean) {
  const tokens = words(question);
  const scored = sources.map((entry) => {
    const fields = entry.config?.collections[entry.config.primaryCollection]?.fields ?? [];
    const labels = [
      entry.hub.name, entry.hub.description, entry.source.title, entry.config?.title ?? '',
      ...fields.flatMap((field) => [field.name, field.label ?? '', ...(field.aliases ?? [])]),
    ];
    return { entry, score: [...words(labels.join(' '))].filter((token) => tokens.has(token)).length };
  }).sort((a, b) => b.score - a.score);
  return scored.filter(({ entry, score }) => !entry.config || !automatic || score > 0).map(({ entry }) => entry);
}

export function sourceQuestion(question: string, dataset: DatasetConfig) {
  const comparison = /^compare\s+total\s+([\p{L}\p{N}_ -]+?)\s+(?:with|and|versus|vs\.?)\s+(?:total\s+)?([\p{L}\p{N}_ -]+?)\s*[?.]?$/iu.exec(question);
  if (!comparison) return question;
  const phrases = comparison.slice(1).map((value) => value.trim().toLowerCase());
  const supported = metricFields(dataset).filter((field) => aliasesOf(field).some((alias) =>
    phrases.includes(alias.toLowerCase()) || phrases.includes(alias.toLowerCase() + 's')));
  return supported.length === 1 ? 'What is total ' + (supported[0].label ?? supported[0].name) + '?' : question;
}

export async function withHubDataset<T>(actor: Actor, entry: ScopedSource, operation: () => Promise<T>) {
  const { config, hub, source } = entry;
  if (!config) throw new RequestError(404, 'Dataset is unavailable.');
  const authorize = async () => {
    await confirmHub(actor, hub);
    if (source.datasetId && await authorizeDataset(actor, source.datasetId) !== config) {
      throw new RequestError(409, 'Dataset changed during analysis.');
    }
  };
  await authorize();
  if (source.kind === 'dataset') return withDatasetAccess(actor, config, operation);
  const run = () => withResourceAccess(actor, config, authorize, operation);
  if (source.kind === 'mongo') {
    if (!source.secret || !source.database) throw new RequestError(503, 'MongoDB connection needs configuration.');
    const uri = openSecret(source.secret, `${hub._id}:${source.id}`);
    return withMongoSource(uri, source.database, (db) => MongoService.getInstance().withScopedDb(config, db, run));
  }
  return run();
}

export async function runHubAnalysis(actor: Actor, question: string, scope: HubScope, stillSignedIn: () => Promise<boolean>): Promise<HubAnalysis> {
  const started = Date.now();
  const selected = scope.mode === 'selected'
    ? await Promise.all([...new Set(scope.hubIds)].map((id) => requireHub(actor, id)))
    : await listHubs(actor, true);
  if (!selected.length) throw new RequestError(400, 'Select at least one available Hub.');
  if (selected.some((hub) => hub.archived)) throw new RequestError(404, 'Archived Hubs cannot be queried.');
  const catalog = (await Promise.all(selected.map((hub) => authorizedSources(actor, hub)))).flat();
  const filter = new Set(scope.sourceIds);
  if ([...filter].some((id) => !catalog.some(({ source }) => source.id === id))) throw new RequestError(404, 'A selected source is unavailable.');
  const candidates = planSources(question, catalog.filter(({ source }) => !filter.size || filter.has(source.id)), scope.mode === 'automatic' && !filter.size);
  const structured = candidates.filter(({ config }) => config);
  const documentScopes = selected.flatMap((hub) => {
    const sources = candidates.filter((entry) => entry.hub === hub && !entry.config).map(({ source }) => source);
    return sources.length ? [{ hub, sources }] : [];
  });
  const slices = [];
  for (let start = 0; start < Math.min(documentScopes.length, 12); start += 3) {
    const batch = documentScopes.slice(start, Math.min(start + 3, 12));
    slices.push(...await Promise.all(batch.map(({ hub, sources }) =>
      retrieveHubEvidence(actor, hub, question, new Set(sources.map(({ id }) => id))))));
  }
  const hits = fuseEvidence(slices.flat());
  const result = [];
  const processed = new Set<string>();
  for (const entry of structured.slice(0, 4)) {
    if (!await stillSignedIn()) throw new RequestError(401, 'Session is no longer valid.');
    const { hub, source, config } = entry;
    const citation = {
      hubId: hub._id, hub: hub.name, sourceId: source.id, title: config!.title,
      location: source.kind === 'table' ? source.title : config!.primaryCollection,
    };
    const identity = source.datasetId ?? `${source.id}:${config!.primaryCollection}`;
    if (processed.has(identity)) continue;
    processed.add(identity);
    const before = Date.now();
    const task = sourceQuestion(question, config!);
    try {
      const outcome = await withHubDataset(actor, entry, () => runAnalytics({
        question: task, sessionId: `hub:${actor._id}:${hub._id}:${randomUUID()}`,
      }, { dataset: config, mcp: new InProcessMCPClient() }));
      result.push({
        citation, task, durationMs: Date.now() - before, success: outcome.success,
        insight: outcome.insight, visualization: outcome.visualization, error: outcome.error,
        rows: outcome.data?.rows?.slice(0, 50), rowCount: outcome.data?.rowCount,
        execution: outcome.execution.steps,
      });
    } catch (error) {
      if (error instanceof RequestError && [401, 404, 409].includes(error.status)) throw error;
      result.push({ citation, task, success: false, durationMs: Date.now() - before, error: 'The source could not be queried.' });
    }
  }
  if (!await stillSignedIn()) throw new RequestError(401, 'Session is no longer valid.');
  for (const entry of candidates) {
    await confirmHub(actor, entry.hub);
    if (entry.source.datasetId && await authorizeDataset(actor, entry.source.datasetId) !== entry.config) {
      throw new RequestError(409, 'A selected dataset changed during analysis.');
    }
  }
  const successful = result.filter((item) => item.success).length;
  const partial = structured.length > 4 || documentScopes.length > 12 || successful < result.length ||
    scope.mode === 'automatic' && structured.length < catalog.filter(({ config }) => config).length;
  const answer = {
    question, mode: scope.mode, durationMs: Date.now() - started, partial,
    hubs: selected.map(({ _id, name }) => ({ id: _id, name })),
    results: result, hits: hits.map((hit) => ({ ...hit, hub: selected.find((hub) => hub._id === hit.hubId)!.name })),
    answer: evidenceSummary(result, hits.length),
  };
  const usedHubs = selected.filter((hub) => candidates.some((entry) => entry.hub === hub));
  const id = await saveHubAnalysis(actor, answer, usedHubs, candidates.flatMap(({ source }) => source.datasetId ? [source.datasetId] : []));
  if (!await stillSignedIn()) throw new RequestError(401, 'Session is no longer valid.');
  for (const hub of usedHubs) await confirmHub(actor, hub);
  return { ...answer, id };
}

export interface HubAnalysis {
  id?: string;
  question: string;
  mode: HubScope['mode'];
  durationMs: number;
  partial: boolean;
  hubs: { id: string; name: string }[];
  results: {
    citation: { hubId: string; hub: string; sourceId: string; title: string; location: string };
    task: string;
    durationMs: number;
    success: boolean;
    insight?: Awaited<ReturnType<typeof runAnalytics>>['insight'];
    visualization?: Awaited<ReturnType<typeof runAnalytics>>['visualization'];
    error?: string;
    rows?: NonNullable<Awaited<ReturnType<typeof runAnalytics>>['data']>['rows'];
    rowCount?: number;
    execution?: Awaited<ReturnType<typeof runAnalytics>>['execution']['steps'];
  }[];
  hits: (KnowledgeHit & { hub: string })[];
  answer: string;
}
