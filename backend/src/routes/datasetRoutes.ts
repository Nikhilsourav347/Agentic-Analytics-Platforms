import express, { Router } from 'express';
import { randomUUID } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { Actor, idSchema, RequestError, revokeDatasetAssignments, selectDataset } from '../auth/accounts.js';
import { accessibleDatasets, authorizeDataset, datasetTeams, hasTeam, setDatasetTeam } from '../auth/access.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import { findDataset } from '../config/dataset.js';
import { CSV_LIMITS } from '../services/datasets/csvDataset.js';
import { MAX_BATCH_BYTES, parseImport, safePath } from '../services/datasets/importFile.js';
import {
  deleteUploadedDataset, importDataset, loadSampleDatasets, previewDataset, summarize, updateDatasets, uploadCsvDataset,
} from '../services/datasets/datasetService.js';

export const datasetRouter = Router();

async function canManage(actor: Actor, id?: string) {
  if (actor.role === 'WORKER' || (actor.role === 'TEAM_LEADER' && !actor.teamId)) throw new RequestError(403, 'Dataset management access is required.');
  if (id) await authorizeDataset(actor, id);
}

async function summaries(actor: Actor) {
  const selected = await authorizeDataset(actor).catch((err) => {
    if (err instanceof RequestError && err.status === 404) return undefined;
    throw err;
  });
  const teams = await datasetTeams();
  return Promise.all((await accessibleDatasets(actor)).map(async (dataset) => ({
    ...await summarize(dataset), active: selected?.id === dataset.id, teamId: teams.get(dataset.id) ?? null,
  })));
}

datasetRouter.get('/', asyncRoute(async (_req, res) => res.json({ success: true, datasets: await summaries(actorOf(res)) })));
datasetRouter.get('/active', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const active = (await summaries(actor)).find((dataset) => dataset.active);
  res.json({ success: true, dataset: active ?? null });
}));
datasetRouter.post('/:id/activate', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const dataset = await authorizeDataset(actor, idSchema.parse(req.params.id));
  await selectDataset(actor, dataset.id);
  res.json({ success: true, dataset: { ...await summarize(dataset), active: true } });
}));
datasetRouter.get('/:id/preview', asyncRoute(async (req, res) => {
  const dataset = await authorizeDataset(actorOf(res), idSchema.parse(req.params.id));
  res.json({ success: true, ...await previewDataset(dataset.id) });
}));

// Keep the original CSV upload endpoint for local API clients.
datasetRouter.post('/upload', express.json({ limit: CSV_LIMITS.maxBytes * 2 }), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  await canManage(actor);
  const { name, csv, currencySymbol } = z.object({ name: z.string().trim().min(1).max(60), csv: z.string().min(1),
    currencySymbol: z.string().max(3).optional() }).parse(req.body);
  const result = await updateDatasets(() => uploadCsvDataset(name, csv, { currencySymbol }, async (id, existing) => {
    if (existing) await canManage(actor, id);
    else if (actor.teamId && actor.role === 'TEAM_LEADER') await setDatasetTeam(id, actor.teamId);
  }));
  await selectDataset(actor, result.dataset.id);
  res.json({ success: true, dataset: { ...await summarize(result.dataset), active: true }, columns: result.columns, inserted: result.inserted, skippedRows: result.skippedRows });
}));

datasetRouter.post('/import', rateLimit({ windowMs: 60_000, limit: 18, standardHeaders: true, legacyHeaders: false }),
);

// Authorize before parsing the larger request body.
datasetRouter.post('/import', (req, res, next) => {
  canManage(actorOf(res)).then(() => next(), next);
}, express.json({ limit: Math.ceil(MAX_BATCH_BYTES / 3) * 4 + 32_768 }), asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const input = z.object({
    files: z.array(z.object({ path: z.string().min(1).max(260), content: z.string().min(1) })).min(1).max(20),
    teamId: idSchema.nullable().optional(),
  }).parse(req.body);
  if (input.files.reduce((bytes, file) => bytes + file.content.length, 0) > Math.ceil(MAX_BATCH_BYTES / 3) * 4) {
    throw new RequestError(400, 'An import batch can contain up to 25 MB.');
  }
  const teamId = actor.role === 'TEAM_LEADER' ? actor.teamId : input.teamId ?? null;
  if (teamId && !await hasTeam(teamId)) throw new RequestError(400, 'Choose an existing team.');
  const batchId = randomUUID();
  const files = [];
  const paths = new Set<string>();
  for (const file of input.files) {
    try {
      if (paths.has(file.path.toLowerCase())) throw new RequestError(400, 'A path appears more than once in this batch.');
      paths.add(file.path.toLowerCase());
      const parsed = await parseImport(file);
      const dataset = await updateDatasets(() => importDataset(parsed.built, { path: parsed.path, batchId, format: parsed.suffix },
        (id) => setDatasetTeam(id, teamId)));
      files.push({ path: parsed.path, dataset: await summarize(dataset), skippedRows: parsed.built.skippedRows });
    } catch (err) { files.push({ path: file.path, error: err instanceof RequestError ? err.message : 'Could not import this file.' }); }
  }
  res.status(files.some((file) => file.dataset) ? 201 : 400).json({ files });
}));

datasetRouter.post('/samples', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  if (actor.role !== 'ADMIN') throw new RequestError(403, 'Administrator access is required to load shared samples.');
  const samples = await updateDatasets(loadSampleDatasets);
  res.json({ success: true, datasets: await Promise.all(samples.map(summarize)) });
}));

datasetRouter.delete('/folders/:batchId', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  await canManage(actor);
  const batchId = idSchema.parse(req.params.batchId);
  const folder = safePath(z.string().parse(req.query.folder));
  if (folder.includes('/')) throw new RequestError(400, 'Choose a top-level imported folder.');
  const candidates = (await accessibleDatasets(actor)).filter((dataset) =>
    dataset.importFile?.batchId === batchId && dataset.importFile.path.startsWith(folder + '/'));
  if (!candidates.length) throw new RequestError(404, 'Folder was not found.');
  const deleted = await updateDatasets(async () => {
    const ids: string[] = [];
    for (const dataset of candidates) {
      await canManage(actor, dataset.id);
      if (await deleteUploadedDataset(dataset.id)) { await revokeDatasetAssignments(dataset.id); await setDatasetTeam(dataset.id, null); ids.push(dataset.id); }
    }
    return ids;
  });
  res.json({ success: true, deleted });
}));

datasetRouter.delete('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const id = idSchema.parse(req.params.id);
  await updateDatasets(async () => {
    await canManage(actor, id);
    if (!findDataset(id) || !await deleteUploadedDataset(id)) throw new RequestError(404, 'Only imported datasets can be deleted.');
    await revokeDatasetAssignments(id);
    await setDatasetTeam(id, null);
  });
  res.json({ success: true });
}));
