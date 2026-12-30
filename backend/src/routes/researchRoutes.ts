import { Router } from 'express';
import { z } from 'zod';
import { actorOf, asyncRoute } from '../auth/http.js';
import {
  deleteResearch, generateResearchPlan, isWebSearchConfigured,
  listResearch, researchPlanSchema, runResearch,
} from '../services/research/researchService.js';

export const researchRouter = Router();

researchRouter.get('/', asyncRoute(async (_req, res) => {
  res.json({
    webSearchConfigured: isWebSearchConfigured(),
    records: await listResearch(actorOf(res)),
  });
}));

researchRouter.post('/plan', asyncRoute(async (req, res) => {
  const input = researchPlanSchema.parse(req.body);
  res.json({ plan: await generateResearchPlan(actorOf(res), input) });
}));

researchRouter.post('/run', asyncRoute(async (req, res) => {
  const input = researchPlanSchema.parse(req.body);
  const record = await runResearch(actorOf(res), input);
  res.status(201).json({ record: { id: record._id, ...record } });
}));

researchRouter.delete('/:id', asyncRoute(async (req, res) => {
  await deleteResearch(actorOf(res), z.string().uuid().parse(req.params.id));
  res.status(204).end();
}));
