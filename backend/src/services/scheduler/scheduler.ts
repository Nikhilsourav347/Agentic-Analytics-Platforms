import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Actor, getActor, RequestError } from '../../auth/accounts.js';
import { MongoService } from '../database/mongoService.js';
import { createNotification } from '../notifications/notificationService.js';
import { draftFlowFromPrompt, executeFlowDefinition, requireFlow } from '../flows/flowEngine.js';

export const recurrenceTypeSchema = z.enum(['once', 'daily', 'weekly', 'monthly', 'custom']);
export const relativePeriodSchema = z.enum([
  'today',
  'yesterday',
  'previous_week',
  'previous_month',
  'current_month',
  'last_30_days',
  'custom',
]);
export const missedRunPolicySchema = z.enum(['skip', 'run_once_on_restart']);

export const scheduleInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  flowId: z.string().uuid(),
  recurrence: recurrenceTypeSchema,
  /** 0 = Sunday .. 6 = Saturday (for weekly) */
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  /** 1..28 (for monthly) */
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  /** Interval in days (for custom) */
  intervalDays: z.number().int().min(1).max(365).optional(),
  /** HH:mm 24-hour format */
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('09:00'),
  timezone: z.string().trim().min(1).max(64).default('UTC').refine((tz) => {
    try { Intl.DateTimeFormat(undefined, { timeZone: tz }); return true; } catch { return false; }
  }, 'Use a valid IANA time zone.'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  relativePeriod: relativePeriodSchema.default('previous_week'),
  customRange: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional(),
  missedRunPolicy: missedRunPolicySchema.default('skip'),
  notifyOnComplete: z.boolean().default(true),
  notifyOnFailure: z.boolean().default(true),
  sharedWithTeam: z.boolean().default(false),
  confirmed: z.boolean().default(false),
});

export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

export interface InsightSchedule extends Omit<ScheduleInput, 'confirmed'> {
  _id: string;
  ownerId: string;
  teamId: string | null;
  status: 'active' | 'paused' | 'completed';
  nextRunAt: Date | null;
  lastRunAt?: Date;
  lastStatus?: 'completed' | 'partial' | 'failed';
  lockedUntil?: Date | null;
  consecutiveFailures: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ScheduleExecution {
  _id: string;
  scheduleId: string;
  scheduleName: string;
  ownerId: string;
  flowId: string;
  runId: string;
  idempotencyKey: string;
  periodLabel: string;
  status: 'completed' | 'partial' | 'failed';
  attempts: number;
  reportId?: string;
  error?: string;
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
}

const schedulesCol = async () => (await MongoService.getInstance().getNativeDb()).collection<InsightSchedule>('insight_schedules');
const executionsCol = async () => (await MongoService.getInstance().getNativeDb()).collection<ScheduleExecution>('insight_schedule_runs');

/** Formats a UTC instant as YYYY-MM-DD in the given IANA timezone. */
function localDateParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  });
  const map = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(map.weekday);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    dow: dow < 0 ? 0 : dow,
    iso: `${map.year}-${map.month}-${map.day}`,
  };
}

/** Resolves relative date periods at execution time in the schedule's timezone. */
export function resolveRelativePeriod(
  period: z.infer<typeof relativePeriodSchema>,
  timeZone: string,
  now = new Date(),
  custom?: { from: string; to: string }
): { from: string; to: string; label: string } {
  const today = localDateParts(now, timeZone);
  const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const base = utc(today.year, today.month, today.day);

  switch (period) {
    case 'today':
      return { from: today.iso, to: today.iso, label: `Today (${today.iso})` };
    case 'yesterday': {
      const y = new Date(base.getTime() - 86_400_000);
      return { from: fmt(y), to: fmt(y), label: `Yesterday (${fmt(y)})` };
    }
    case 'previous_week': {
      const offsetToMonday = (today.dow + 6) % 7;
      const thisMonday = new Date(base.getTime() - offsetToMonday * 86_400_000);
      const prevMonday = new Date(thisMonday.getTime() - 7 * 86_400_000);
      const prevSunday = new Date(thisMonday.getTime() - 86_400_000);
      return { from: fmt(prevMonday), to: fmt(prevSunday), label: `Previous week (${fmt(prevMonday)} to ${fmt(prevSunday)})` };
    }
    case 'previous_month': {
      const first = new Date(Date.UTC(today.year, today.month - 2, 1));
      const last = new Date(Date.UTC(today.year, today.month - 1, 0));
      return { from: fmt(first), to: fmt(last), label: `${first.toISOString().slice(0, 7)}` };
    }
    case 'current_month': {
      const first = new Date(Date.UTC(today.year, today.month - 1, 1));
      return { from: fmt(first), to: today.iso, label: `${fmt(first).slice(0, 7)} MTD` };
    }
    case 'last_30_days': {
      const start = new Date(base.getTime() - 29 * 86_400_000);
      return { from: fmt(start), to: today.iso, label: `Last 30 days (${fmt(start)} to ${today.iso})` };
    }
    case 'custom': {
      const from = custom?.from ?? today.iso;
      const to = custom?.to ?? today.iso;
      return { from, to, label: `${from} to ${to}` };
    }
  }
}

/** Computes the next execution Date strictly after `after` (or at/after `startDate`). */
export function computeNextRun(schedule: Pick<InsightSchedule, 'recurrence' | 'dayOfWeek' | 'dayOfMonth' | 'intervalDays' | 'timeOfDay' | 'timezone' | 'startDate' | 'endDate'>, after = new Date()): Date | null {
  const [targetH, targetM] = schedule.timeOfDay.split(':').map(Number);
  const startUtc = new Date(`${schedule.startDate}T00:00:00Z`);
  let probe = new Date(Math.max(after.getTime(), startUtc.getTime()) + 60_000);
  // Step forward in 1-minute increments up to 400 days? Faster: align to candidate day!
  for (let dayOffset = 0; dayOffset <= 370; dayOffset++) {
    const candidateDay = new Date(probe.getTime() + dayOffset * 86_400_000);
    const parts = localDateParts(candidateDay, schedule.timezone);
    if (parts.iso < schedule.startDate) continue;
    if (schedule.endDate && parts.iso > schedule.endDate) return null;

    let matchesDay = false;
    if (schedule.recurrence === 'once') matchesDay = parts.iso === schedule.startDate || dayOffset === 0;
    else if (schedule.recurrence === 'daily') matchesDay = true;
    else if (schedule.recurrence === 'weekly') matchesDay = parts.dow === (schedule.dayOfWeek ?? 1);
    else if (schedule.recurrence === 'monthly') matchesDay = parts.day === (schedule.dayOfMonth ?? 1);
    else if (schedule.recurrence === 'custom') {
      const interval = Math.max(1, schedule.intervalDays ?? 7);
      const diffDays = Math.round((Date.parse(`${parts.iso}T00:00:00Z`) - Date.parse(`${schedule.startDate}T00:00:00Z`)) / 86_400_000);
      matchesDay = diffDays >= 0 && diffDays % interval === 0;
    }
    if (!matchesDay) continue;

    // Binary/iterative offset correction to match targetH:targetM in schedule.timezone
    const approx = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, targetH, targetM, 0));
    const check1 = localDateParts(approx, schedule.timezone);
    const deltaMin = (targetH - check1.hour) * 60 + (targetM - check1.minute);
    const exact = new Date(approx.getTime() + deltaMin * 60_000);
    if (exact.getTime() > after.getTime()) return exact;
  }
  return null;
}

/** Deterministic Ask Schedule Agent parser producing recurrence + Flow draft. */
export async function parseScheduleRequest(actor: Actor, promptText: string, requestedHubIds?: string[]) {
  const lower = promptText.toLowerCase();
  const timeMatch = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(promptText) ?? /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(promptText);
  let hour = 9;
  let minute = 0;
  if (timeMatch) {
    hour = Number(timeMatch[1]);
    minute = Number(timeMatch[2] ?? 0);
    const mer = timeMatch[3]?.toLowerCase();
    if (mer === 'pm' && hour < 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
  }
  const timeOfDay = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  let recurrence: z.infer<typeof recurrenceTypeSchema> = 'weekly';
  let dayOfWeek: number | undefined = 1;
  let dayOfMonth: number | undefined;
  if (/\bevery\s+day|daily\b/i.test(lower)) { recurrence = 'daily'; dayOfWeek = undefined; }
  else if (/\bmonthly|every\s+month|first\s+of\b/i.test(lower)) { recurrence = 'monthly'; dayOfWeek = undefined; dayOfMonth = 1; }
  else if (/\bonce|one-time|one time\b/i.test(lower)) { recurrence = 'once'; dayOfWeek = undefined; }
  else {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const found = days.findIndex((d) => lower.includes(d));
    if (found >= 0) { recurrence = 'weekly'; dayOfWeek = found; }
  }

  let relativePeriod: z.infer<typeof relativePeriodSchema> = 'previous_week';
  if (/last\s+month|previous\s+month|monthly/i.test(lower)) relativePeriod = 'previous_month';
  else if (/yesterday/i.test(lower)) relativePeriod = 'yesterday';
  else if (/today/i.test(lower)) relativePeriod = 'today';
  else if (/current\s+month|month[\s-]to[\s-]date|mtd/i.test(lower)) relativePeriod = 'current_month';
  else if (/last\s+30\s+days|past\s+30\s+days/i.test(lower)) relativePeriod = 'last_30_days';

  const flowDraft = await draftFlowFromPrompt(actor, promptText, requestedHubIds);
  const startDate = new Date().toISOString().slice(0, 10);

  return {
    source: 'deterministic-parser',
    suggestedSchedule: {
      name: flowDraft.name,
      recurrence,
      dayOfWeek,
      dayOfMonth,
      timeOfDay,
      timezone: actor.preferences?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
      startDate,
      relativePeriod,
      missedRunPolicy: 'run_once_on_restart' as const,
      notifyOnComplete: true,
      notifyOnFailure: true,
      sharedWithTeam: false,
    },
    flowDraft,
  };
}

export function scheduleView(s: InsightSchedule, actor: Actor) {
  return {
    id: s._id,
    name: s.name,
    flowId: s.flowId,
    ownerId: s.ownerId,
    teamId: s.teamId,
    canManage: s.ownerId === actor._id,
    recurrence: s.recurrence,
    dayOfWeek: s.dayOfWeek,
    dayOfMonth: s.dayOfMonth,
    intervalDays: s.intervalDays,
    timeOfDay: s.timeOfDay,
    timezone: s.timezone,
    startDate: s.startDate,
    endDate: s.endDate,
    relativePeriod: s.relativePeriod,
    customRange: s.customRange,
    missedRunPolicy: s.missedRunPolicy,
    notifyOnComplete: s.notifyOnComplete,
    notifyOnFailure: s.notifyOnFailure,
    sharedWithTeam: s.sharedWithTeam,
    status: s.status,
    nextRunAt: s.nextRunAt,
    lastRunAt: s.lastRunAt,
    lastStatus: s.lastStatus,
    consecutiveFailures: s.consecutiveFailures,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export async function listSchedules(actor: Actor) {
  const scope = actor.teamId
    ? { $or: [{ ownerId: actor._id }, { sharedWithTeam: true, teamId: actor.teamId }] }
    : { ownerId: actor._id };
  const rows = await (await schedulesCol()).find(scope).sort({ nextRunAt: 1, updatedAt: -1 }).limit(100).toArray();
  return rows.map((s) => scheduleView(s, actor));
}

export async function createSchedule(actor: Actor, input: ScheduleInput) {
  if (!input.confirmed) throw new RequestError(400, 'Please confirm the schedule summary before activating it.');
  await requireFlow(actor, input.flowId);
  const now = new Date();
  const { confirmed: _c, ...rest } = input;
  const nextRunAt = computeNextRun(rest, now);
  const entry: InsightSchedule = {
    _id: randomUUID(),
    ownerId: actor._id,
    teamId: actor.teamId,
    ...rest,
    status: nextRunAt ? 'active' : 'completed',
    nextRunAt,
    lockedUntil: null,
    consecutiveFailures: 0,
    createdAt: now,
    updatedAt: now,
  };
  await (await schedulesCol()).insertOne(entry);
  return scheduleView(entry, actor);
}

export async function updateScheduleStatus(actor: Actor, id: string, status: 'active' | 'paused') {
  const col = await schedulesCol();
  const existing = await col.findOne({ _id: id, ownerId: actor._id });
  if (!existing) throw new RequestError(404, 'Schedule was not found.');
  const nextRunAt = status === 'active' ? computeNextRun(existing, new Date()) : existing.nextRunAt;
  const updated = await col.findOneAndUpdate(
    { _id: id, ownerId: actor._id },
    { $set: { status, nextRunAt, updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new RequestError(404, 'Schedule was not found.');
  return scheduleView(updated, actor);
}

export async function deleteSchedule(actor: Actor, id: string) {
  const res = await (await schedulesCol()).deleteOne({ _id: id, ownerId: actor._id });
  if (!res.deletedCount) throw new RequestError(404, 'Schedule was not found.');
}

export async function listScheduleRuns(actor: Actor, scheduleId?: string) {
  const query = scheduleId ? { scheduleId, ownerId: actor._id } : { ownerId: actor._id };
  const rows = await (await executionsCol()).find(query).sort({ startedAt: -1 }).limit(60).toArray();
  return rows.map(({ _id: id, ...rest }) => ({ id, ...rest }));
}

export async function executeScheduleNow(schedule: InsightSchedule, manual = false): Promise<ScheduleExecution> {
  const col = await schedulesCol();
  const execCol = await executionsCol();
  const now = new Date();
  const idempotencyKey = manual
    ? `${schedule._id}:manual:${randomUUID()}`
    : `${schedule._id}:${schedule.nextRunAt?.toISOString() ?? now.toISOString().slice(0, 16)}`;

  // Duplicate-run prevention for automated ticks.
  if (!manual && await execCol.findOne({ idempotencyKey })) {
    throw new RequestError(409, 'This scheduled occurrence has already been executed.');
  }

  // Acquire short lease lock.
  const locked = await col.findOneAndUpdate(
    { _id: schedule._id, $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] },
    { $set: { lockedUntil: new Date(now.getTime() + 5 * 60_000) } },
    { returnDocument: 'after' }
  );
  if (!locked) throw new RequestError(409, 'Schedule is currently running.');

  const period = resolveRelativePeriod(schedule.relativePeriod, schedule.timezone, now, schedule.customRange);
  let status: 'completed' | 'partial' | 'failed' = 'failed';
  let runId: string = randomUUID();
  let reportId: string | undefined;
  let errorMsg: string | undefined;
  let attempts = 0;
  const maxAttempts = 2;

  try {
    // Revalidate OWNER permissions right before execution (never escalate to admin!).
    const owner = await getActor(schedule.ownerId);
    if (!owner || !owner.enabled) throw new Error('Schedule owner account is disabled or missing.');
    const flow = await requireFlow(owner, schedule.flowId);

    while (attempts < maxAttempts) {
      attempts++;
      try {
        const result = await executeFlowDefinition(
          owner,
          { id: flow._id, name: flow.name, hubIds: flow.hubIds, steps: flow.steps, reportFormat: flow.reportFormat, teamId: flow.teamId, sharedWithTeam: schedule.sharedWithTeam || flow.sharedWithTeam },
          { period: period.label, date_from: period.from, date_to: period.to },
          'schedule',
          owner._id,
          period.label
        );
        runId = result._id;
        reportId = result.reportId;
        status = result.status === 'completed' ? 'completed' : result.status === 'partial' ? 'partial' : 'failed';
        if (result.error) errorMsg = result.error;
        if (status !== 'failed') break;
      } catch (err) {
        errorMsg = (err as Error).message;
        if (err instanceof RequestError && [401, 403, 404].includes(err.status)) break;
      }
    }
  } catch (err) {
    errorMsg = (err as Error).message;
  }

  const finishedAt = new Date();
  const execution: ScheduleExecution = {
    _id: randomUUID(),
    scheduleId: schedule._id,
    scheduleName: schedule.name,
    ownerId: schedule.ownerId,
    flowId: schedule.flowId,
    runId,
    idempotencyKey,
    periodLabel: period.label,
    status,
    attempts,
    ...(reportId ? { reportId } : {}),
    ...(errorMsg ? { error: errorMsg } : {}),
    startedAt: now,
    finishedAt,
    durationMs: finishedAt.getTime() - now.getTime(),
  };
  await execCol.insertOne(execution);

  const nextRunAt = manual
    ? schedule.nextRunAt
    : (schedule.recurrence === 'once' ? null : computeNextRun(schedule, finishedAt));

  await col.updateOne(
    { _id: schedule._id },
    {
      $set: {
        lockedUntil: null,
        lastRunAt: finishedAt,
        lastStatus: status,
        nextRunAt,
        status: !manual && schedule.recurrence === 'once' ? 'completed' : schedule.status,
        consecutiveFailures: status === 'failed' ? schedule.consecutiveFailures + 1 : 0,
        updatedAt: finishedAt,
      },
    }
  );

  if (status === 'failed' && schedule.notifyOnFailure) {
    await createNotification(schedule.ownerId, 'error', `Schedule failed: ${schedule.name}`, errorMsg ?? 'Execution failed.', 'Schedules').catch(() => undefined);
  } else if (status !== 'failed' && schedule.notifyOnComplete) {
    await createNotification(schedule.ownerId, 'report', `Report ready: ${schedule.name}`, `Generated for ${period.label}.`, 'Home').catch(() => undefined);
  }
  return execution;
}

let timer: NodeJS.Timeout | undefined;
let ticking = false;

export async function runSchedulerTick(now = new Date()) {
  if (ticking) return;
  ticking = true;
  try {
    const col = await schedulesCol();
    const due = await col.find({
      status: 'active',
      nextRunAt: { $lte: now },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
    }).limit(10).toArray();

    for (const schedule of due) {
      const overdueMs = schedule.nextRunAt ? now.getTime() - schedule.nextRunAt.getTime() : 0;
      // Missed-run recovery policy: skip stale runs older than 10 minutes unless configured to run once on restart.
      if (overdueMs > 10 * 60_000 && schedule.missedRunPolicy === 'skip') {
        const nextRunAt = schedule.recurrence === 'once' ? null : computeNextRun(schedule, now);
        await col.updateOne({ _id: schedule._id }, { $set: { nextRunAt, status: nextRunAt ? 'active' : 'completed', updatedAt: now } });
        await createNotification(schedule.ownerId, 'schedule', `Missed run skipped: ${schedule.name}`, 'The local host was offline during the scheduled window.', 'Schedules').catch(() => undefined);
        continue;
      }
      await executeScheduleNow(schedule, false).catch(() => undefined);
    }
  } catch {
    // MongoDB may be temporarily reconnecting.
  } finally {
    ticking = false;
  }
}

export function startSchedulerDaemon() {
  if (timer) return;
  // Run missed-run check shortly after startup, then poll every 30s.
  setTimeout(() => { void runSchedulerTick(); }, 5000).unref();
  timer = setInterval(() => { void runSchedulerTick(); }, 30_000);
  timer.unref();
}

export function stopSchedulerDaemon() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
