import { Router } from 'express';
import { z } from 'zod';
import { RequestError } from '../auth/accounts.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import {
  createFlow, deleteFlow, draftFlowFromPrompt, duplicateFlow, executeFlowDefinition,
  flowInputSchema, listFlowRuns, listFlows, requireFlow, updateFlow,
} from '../services/flows/flowEngine.js';

export const flowRouter = Router();
const uuid = (v: string) => z.string().uuid().parse(v);

flowRouter.get('/', asyncRoute(async (_req, res) => {
  res.json({ flows: await listFlows(actorOf(res)) });
}));

flowRouter.post('/draft', asyncRoute(async (req, res) => {
  const { prompt, hubIds } = z.object({
    prompt: z.string().trim().min(5).max(800),
    hubIds: z.array(z.string().uuid()).max(12).optional(),
  }).parse(req.body);
  const draft = await draftFlowFromPrompt(actorOf(res), prompt, hubIds);
  res.json({ draft, source: 'deterministic-parser' });
}));

flowRouter.post('/', asyncRoute(async (req, res) => {
  const input = flowInputSchema.parse(req.body);
  res.status(201).json({ flow: await createFlow(actorOf(res), input) });
}));

flowRouter.get('/runs', asyncRoute(async (req, res) => {
  const flowId = typeof req.query.flowId === 'string' && req.query.flowId ? uuid(req.query.flowId) : undefined;
  res.json({ runs: await listFlowRuns(actorOf(res), flowId) });
}));

flowRouter.get('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const flow = await requireFlow(actor, uuid(req.params.id));
  res.json({ flow: { ...flow, id: flow._id, canManage: flow.ownerId === actor._id || (actor.role === 'ADMIN' && flow.sharedWithTeam) } });
}));

flowRouter.put('/:id', asyncRoute(async (req, res) => {
  const input = flowInputSchema.parse(req.body);
  res.json({ flow: await updateFlow(actorOf(res), uuid(req.params.id), input) });
}));

flowRouter.post('/:id/duplicate', asyncRoute(async (req, res) => {
  res.status(201).json({ flow: await duplicateFlow(actorOf(res), uuid(req.params.id)) });
}));

flowRouter.delete('/:id', asyncRoute(async (req, res) => {
  await deleteFlow(actorOf(res), uuid(req.params.id));
  res.status(204).end();
}));

flowRouter.post('/preview', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const { draft, params } = z.object({
    draft: flowInputSchema,
    params: z.record(z.string().max(120)).default({}),
  }).parse(req.body);
  const run = await executeFlowDefinition(
    actor,
    { id: 'preview', name: draft.name, hubIds: draft.hubIds, steps: draft.steps, reportFormat: draft.reportFormat },
    params,
    'preview'
  );
  res.json({ run });
}));

flowRouter.post('/:id/run', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const flow = await requireFlow(actor, uuid(req.params.id));
  const { params } = z.object({ params: z.record(z.string().max(120)).default({}) }).parse(req.body ?? {});
  for (const p of flow.parameters) {
    if (p.required && !params[p.key] && !p.defaultValue) {
      throw new RequestError(400, `Parameter "${p.label}" is required.`);
    }
  }
  const merged = Object.fromEntries([
    ...flow.parameters.filter((p) => p.defaultValue).map((p) => [p.key, p.defaultValue!]),
    ...Object.entries(params),
  ]);
  const run = await executeFlowDefinition(
    actor,
    { id: flow._id, name: flow.name, hubIds: flow.hubIds, steps: flow.steps, reportFormat: flow.reportFormat, teamId: flow.teamId, sharedWithTeam: flow.sharedWithTeam },
    merged,
    'manual'
  );
  res.json({ run });
}));
