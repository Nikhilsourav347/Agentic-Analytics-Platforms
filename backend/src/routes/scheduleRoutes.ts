import { Router } from 'express';
import { z } from 'zod';
import { RequestError } from '../auth/accounts.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import { MongoService } from '../services/database/mongoService.js';
import {
  createSchedule, deleteSchedule, executeScheduleNow, InsightSchedule,
  listScheduleRuns, listSchedules, parseScheduleRequest, scheduleInputSchema, updateScheduleStatus,
} from '../services/scheduler/scheduler.js';

export const scheduleRouter = Router();
const uuid = (v: string) => z.string().uuid().parse(v);

scheduleRouter.get('/', asyncRoute(async (_req, res) => {
  res.json({
    schedules: await listSchedules(actorOf(res)),
    note: 'Scheduled jobs run locally while the InsightAI backend host is powered on. Configure missed-run policy for restart recovery.',
  });
}));

scheduleRouter.post('/parse', asyncRoute(async (req, res) => {
  const { prompt, hubIds } = z.object({
    prompt: z.string().trim().min(5).max(800),
    hubIds: z.array(z.string().uuid()).max(12).optional(),
  }).parse(req.body);
  res.json(await parseScheduleRequest(actorOf(res), prompt, hubIds));
}));

scheduleRouter.post('/', asyncRoute(async (req, res) => {
  const input = scheduleInputSchema.parse(req.body);
  res.status(201).json({ schedule: await createSchedule(actorOf(res), input) });
}));

scheduleRouter.get('/runs', asyncRoute(async (req, res) => {
  const scheduleId = typeof req.query.scheduleId === 'string' && req.query.scheduleId ? uuid(req.query.scheduleId) : undefined;
  res.json({ runs: await listScheduleRuns(actorOf(res), scheduleId) });
}));

scheduleRouter.post('/:id/pause', asyncRoute(async (req, res) => {
  res.json({ schedule: await updateScheduleStatus(actorOf(res), uuid(req.params.id), 'paused') });
}));

scheduleRouter.post('/:id/resume', asyncRoute(async (req, res) => {
  res.json({ schedule: await updateScheduleStatus(actorOf(res), uuid(req.params.id), 'active') });
}));

scheduleRouter.post('/:id/run', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const id = uuid(req.params.id);
  const db = await MongoService.getInstance().getNativeDb();
  const schedule = await db.collection<InsightSchedule>('insight_schedules').findOne({ _id: id, ownerId: actor._id });
  if (!schedule) throw new RequestError(404, 'Schedule was not found.');
  const execution = await executeScheduleNow(schedule, true);
  res.json({ execution });
}));

scheduleRouter.delete('/:id', asyncRoute(async (req, res) => {
  await deleteSchedule(actorOf(res), uuid(req.params.id));
  res.status(204).end();
}));
