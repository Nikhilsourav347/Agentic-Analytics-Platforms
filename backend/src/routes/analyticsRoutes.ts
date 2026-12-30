import { randomUUID } from 'node:crypto';
import { actorOf, asyncRoute, currentSession, requireAdmin } from '../auth/http.js';
import { RequestError, idSchema } from '../auth/accounts.js';
import { accessibleDatasets, assertDatasetAccess, authorizeDataset, withDatasetAccess } from '../auth/access.js';
import { ownedConversation, saveTurn } from './conversationRoutes.js';
import { Router, Request, Response } from 'express';
import { runAnalytics, sanitizeRunId } from '../core/runAnalytics.js';
import { defaultMCPClient, InProcessMCPClient } from '../core/context.js';
import { getConfig } from '../config/env.js';
import { buildBriefing } from '../services/analytics/briefing.js';
import { readEvalSummary } from '../services/evals/evalSummary.js';
import { runStore } from '../observability/runStore.js';
import { RunEvent } from '../observability/events.js';
import { AuditLogger } from '../security/auditLogger.js';
import { getRunSummary, listRunSummaries } from '../services/persistence/persistence.js';

export const analyticsRouter = Router();

const STREAM_MAX_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 15 * 1000;

analyticsRouter.post('/query', async (req: Request, res: Response) => {
  const { question, sessionId = 'demo-session' } = req.body ?? {};

  if (!question || typeof question !== 'string' || question.trim() === '' || question.length > 500) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_QUESTION: Provide a non-empty question of at most 500 characters.',
    });
  }

  try {
    // Optional edited re-run. Shape is checked here; the Query Guardian validates the content.
    const mode = req.body?.mode;
    if (mode !== undefined && mode !== 'optimized' && mode !== 'multi-agent') {
      return res.status(400).json({ success: false, error: 'INVALID_MODE: use optimized or multi-agent.' });
    }
    const pipeline = req.body?.pipeline;
    const intent = req.body?.intent;
    if (pipeline !== undefined && (!Array.isArray(pipeline) || pipeline.length === 0 || pipeline.length > 10 || !pipeline.every((s: unknown) => s && typeof s === 'object' && !Array.isArray(s)))) {
      return res.status(400).json({ success: false, error: 'INVALID_PIPELINE: "pipeline" must be an array of 1 to 10 stage objects.' });
    }
    if (intent !== undefined && (typeof intent !== 'object' || intent === null || Array.isArray(intent))) {
      return res.status(400).json({ success: false, error: 'INVALID_INTENT: "intent" must be an object.' });
    }
    const actor = actorOf(res);
    const conversation = req.body?.conversationId === undefined ? undefined : await ownedConversation(actor, req.body.conversationId);
    const requested = req.body?.datasetId === undefined ? undefined : idSchema.parse(req.body.datasetId);
    if (conversation && requested && conversation.datasetId !== requested) throw new RequestError(409, 'The conversation belongs to a different dataset.');
    const dataset = await authorizeDataset(actor, conversation?.datasetId ?? requested);
    const runId = sanitizeRunId(req.body?.runId) ?? randomUUID();
    const scopeId = `${actor._id}:${dataset.id}:${runId}`;
    if (!runStore.claim(scopeId)) throw new RequestError(409, 'That run ID is already in use.');
    const result = await withDatasetAccess(actor, dataset, async () => {
      const output = await runAnalytics({
        question: question.trim(),
        sessionId: `${actor._id}:${conversation?._id ?? (typeof sessionId === 'string' ? sessionId.slice(0, 64) : runId)}`,
        runId: scopeId,
        pipeline,
        mode,
        intent: pipeline ? intent : undefined,
      }, { dataset });
      if (!(await currentSession(req))) throw new RequestError(401, 'Session is no longer valid.');
      await assertDatasetAccess(dataset);
      return { ...output, runId };
    });

    if (conversation) await saveTurn(actor, conversation._id, {
      id: runId, question: question.trim(), at: Date.now(), status: result.success ? 'done' : 'error',
      edited: !!pipeline, error: result.error, response: result,
    });

    AuditLogger.log({
      requestId: result.runId,
      userId: actor._id,
      datasetId: dataset.id,
      timestamp: new Date().toISOString(),
      userQuestion: '',
      generatedPipeline: JSON.stringify(result.query?.pipeline.map((stage) => Object.keys(stage)[0]) ?? []),
      validationStatus: result.success ? 'PASS' : 'FAIL',
      rowsReturned: result.data?.rowCount ?? result.data?.rows?.length ?? 0,
      durationMs: result.metrics.totalDurationMs,
    });

    res.locals.runId = result.runId;
    return res.json(result);
  } catch (err: any) {
    if (err instanceof RequestError) return res.status(err.status).json({ success: false, error: err.message });
    if (err?.name === 'ZodError') return res.status(400).json({ success: false, error: 'Invalid dataset ID.' });
    console.error('Query request failed:', err?.name);
    return res.status(500).json({
      success: false,
      question,
      error: err.message || 'An error occurred while processing your business question.',
    });
  }
});

analyticsRouter.get('/schema', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const dataset = await authorizeDataset(actor, typeof req.query.datasetId === 'string' ? req.query.datasetId : undefined);
  res.json(await withDatasetAccess(actor, dataset, () => new InProcessMCPClient().getSchema()));
}));

/** Biggest movers between the last two months. Deterministic, cached with the query results. */
analyticsRouter.get('/briefing', async (_req: Request, res: Response) => {
  try {
    const actor = actorOf(res);
    const dataset = await authorizeDataset(actor);
    const briefing = await withDatasetAccess(actor, dataset, async () => {
      await assertDatasetAccess(dataset);
      return buildBriefing(defaultMCPClient(), dataset, getConfig());
    });
    if (!briefing) return res.status(404).json({ success: false, error: 'BRIEFING_UNAVAILABLE: need at least two months of data.' });
    return res.json({ success: true, briefing });
  } catch (err: any) {
    return res.status(err instanceof RequestError ? err.status : 500).json({ success: false, error: err?.message ?? 'BRIEFING_FAILED' });
  }
});

/** Latest eval results for the Accuracy page. */
analyticsRouter.get('/evals', async (_req: Request, res: Response) => {
  const summary = await readEvalSummary();
  if (!summary) return res.status(404).json({ success: false, error: 'NO_EVAL_RESULTS: run "npm run eval" in backend/ to create them.' });
  return res.json({ success: true, summary });
});

analyticsRouter.get('/audit-logs', requireAdmin, async (_req: Request, res: Response) => {
  return res.json({ success: true, logs: await AuditLogger.getLogs() });
});

/** Recent runs, newest first. Feeds a run history list in the UI. MongoDB when connected. */
analyticsRouter.get('/runs', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const allowed = new Set((await accessibleDatasets(actor)).map((dataset) => dataset.id));
  const prefix = `${actor._id}:`;
  const saved = (await listRunSummaries(80, prefix)) ?? runStore.list(80);
  const runs = saved.filter((run) => run.runId.startsWith(prefix) && allowed.has(run.runId.split(':')[1]))
    .slice(0, 20).map((run) => ({ ...run, runId: run.runId.split(':')[2], sessionId: undefined }));
  res.json({ success: true, runs });
}));

/**
 * Snapshot of one run: summary plus the latest state of each step. Step detail lives in memory
 * only, so a run from before a restart returns its stored summary with an empty step list.
 */
analyticsRouter.get('/runs/:runId', asyncRoute(async (req, res) => {
  const runId = sanitizeRunId(req.params.runId);
  const actor = actorOf(res);
  const dataset = await authorizeDataset(actor, typeof req.query.datasetId === 'string' ? req.query.datasetId : undefined);
  const key = `${actor._id}:${dataset.id}:${runId}`;
  const summary = runId ? runStore.getSummary(key) ?? (await getRunSummary(key)) : undefined;
  if (!runId || !summary) {
    return res.status(404).json({ success: false, error: 'RUN_NOT_FOUND' });
  }
  return res.json({ success: true, run: { ...summary, runId, sessionId: undefined }, steps: runStore.getSteps(key) });
}));

/**
 * Server-Sent Events stream of a run's trace events. Past events are replayed first, so a client
 * can connect before, during, or shortly after the run. The stream ends when the run finishes.
 */
analyticsRouter.get('/runs/:runId/stream', asyncRoute(async (req, res) => {
  const runId = sanitizeRunId(req.params.runId);
  if (!runId) {
    return res.status(400).json({ success: false, error: 'INVALID_RUN_ID' });
  }

  const actor = actorOf(res);
  const dataset = await authorizeDataset(actor, typeof req.query.datasetId === 'string' ? req.query.datasetId : undefined);
  const key = `${actor._id}:${dataset.id}:${runId}`;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');

  let closed = false;
  let unsubscribe: () => void = () => {};
  let heartbeat: NodeJS.Timeout | undefined;
  let deadline: NodeJS.Timeout | undefined;

  const close = () => {
    if (closed) return;
    closed = true;
    unsubscribe();
    if (heartbeat) clearInterval(heartbeat);
    if (deadline) clearTimeout(deadline);
    res.end();
  };

  let delivery = Promise.resolve();
  const send = (event: RunEvent) => { delivery = delivery.then(async () => {
    if (closed) return;
    if (!(await currentSession(req))) { close(); return; }
    await withDatasetAccess(actor, dataset, () => assertDatasetAccess(dataset));
    if (closed) return;
    event = { ...event, runId, run: event.run && { ...event.run, runId, sessionId: undefined } };
    res.write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    if (event.type === 'run.completed' || event.type === 'run.failed') {
      // Defer so a replayed terminal event does not end the response before subscribe() returns.
      setImmediate(close);
    }
  }).catch(close); };

  unsubscribe = runStore.subscribe(key, send);
  if (closed) unsubscribe();

  heartbeat = setInterval(() => !closed && res.write(': ping\n\n'), HEARTBEAT_MS);
  deadline = setTimeout(close, STREAM_MAX_MS);
  req.on('close', close);
  return undefined;
}));
