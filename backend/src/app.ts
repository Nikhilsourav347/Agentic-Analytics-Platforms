import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import './config/registry.js';
import { AppConfig, getConfig } from './config/env.js';
import { getDataset, listDatasets } from './config/dataset.js';
import { analyticsRouter } from './routes/analyticsRoutes.js';
import { datasetRouter } from './routes/datasetRoutes.js';
import { z } from 'zod';
import { RequestError } from './auth/accounts.js';
import { actorOf, authRouter, requireSession, requireAdmin } from './auth/http.js';
import { conversationRouter } from './routes/conversationRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';
import { hubRouter } from './routes/hubRoutes.js';
import { integrationCallbackRouter, integrationRouter } from './routes/integrationRoutes.js';
import { profileRouter } from './routes/profileRoutes.js';
import { teamRouter } from './routes/teamRoutes.js';
import { flowRouter } from './routes/flowRoutes.js';
import { scheduleRouter } from './routes/scheduleRoutes.js';
import { reportRouter } from './routes/reportRoutes.js';
import { modelsRouter } from './routes/modelsRoutes.js';
import { researchRouter } from './routes/researchRoutes.js';
import { auditHub, hubDb } from './services/hubs/hubStore.js';
import { getLLMService } from './services/llm/llmService.js';

/** Builds the Express app without listening, so tests can start it on any port. */
export function createApp(config: AppConfig = getConfig()) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(req.hostname) ||
        (origin && !config.corsOrigins.includes(origin))) {
      return res.status(403).json({ success: false, error: 'LOCAL_REQUEST_REQUIRED' });
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    const callback = req.method === 'GET' && /^\/api\/integrations\/[a-z-]+\/callback$/.test(req.path);
    if (req.get('Sec-Fetch-Site') === 'cross-site' && !callback) return res.status(403).json({ error: 'LOCAL_REQUEST_REQUIRED' });
    next();
  });

  // Browsers from other origins get no CORS headers. Non-browser clients (curl, evals) have no Origin.
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || config.corsOrigins.includes(origin)),
    })
  );
  // CSV uploads parse their own larger body; everything else keeps the small JSON limit.
  const json = express.json({ limit: config.jsonBodyLimit });
  app.use((req, res, next) => (['/api/datasets/upload', '/api/datasets/import'].includes(req.path) ||
    /^\/api\/hubs\/[a-f0-9-]{36}\/files\/?$/i.test(req.path) ? next() : json(req, res, next)));

  // One log line per request. Never logs bodies, so questions and keys stay out of logs.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    res.on('finish', () => {
      const run = res.locals.runId ? ` run=${res.locals.runId}` : '';
      console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms${run}`);
    });
    next();
  });

  app.use('/api/auth', authRouter);
  app.use('/api/integrations', integrationCallbackRouter);
  app.use('/api', requireSession);
  app.use('/api/profile', profileRouter);
  app.use('/api/team', teamRouter);
  app.use('/api/flows', flowRouter);
  app.use('/api/schedules', scheduleRouter);
  app.use('/api/reports', reportRouter);
  app.use('/api/models', modelsRouter);
  app.use('/api/research', researchRouter);
  app.use('/api/hubs', hubRouter);
  app.use('/api/integrations', integrationRouter);
  app.use('/api/conversations', conversationRouter);
  app.get('/api/admin/hub-audit', requireAdmin, async (_req, res, next) => {
    try {
      const records = await (await hubDb()).collection('insight_hub_audit').find({}, { projection: { _id: 0 } })
        .sort({ at: -1 }).limit(100).toArray();
      res.json({ records });
    } catch (error) { next(error); }
  });
  app.use('/api/admin', requireAdmin, adminRouter);

  if (config.rateLimitPerMin > 0) {
    app.use(
      '/api/analytics/query',
      rateLimit({
        windowMs: 60_000,
        limit: config.rateLimitPerMin,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (_req, res) =>
          res.status(429).json({
            success: false,
            error: `RATE_LIMITED: more than ${config.rateLimitPerMin} questions per minute. Wait a moment and try again.`,
          }),
      })
    );
  }

  app.use(
    '/api/datasets/upload',
    rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: true, legacyHeaders: false, handler: (_req, res) => res.status(429).json({ success: false, error: 'RATE_LIMITED: at most 5 uploads per minute.' }) })
  );
  app.use('/api/datasets', datasetRouter);
  app.use('/api/analytics', analyticsRouter);

  app.get('/api/local-status', async (_req, res) => {
    const llm = await getLLMService().status();
    res.json({
      offlineMode: config.offlineMode, reachable: llm.reachable,
      models: (llm.models ?? []).map(({ role, model, available, lastInferenceMs }) => ({ role, model, available, lastInferenceMs })),
    });
  });

  app.get('/api/health', requireAdmin, async (_req, res) => {
    const llm = await getLLMService().status();
    res.json({
      status: 'healthy',
      system: 'Agentic Analytics Platform Backend',
      dataset: actorOf(res).activeDatasetId ?? getDataset().id,
      mcp: 'Active',
      database:
        mongoose.connection.readyState === 1
          ? `MongoDB (${mongoose.connection.host}/${mongoose.connection.name})`
          : 'MongoDB (Disconnected)',
      atlas: config.atlas
        ? {
            configured: true,
            mode: config.atlas.datasets ? 'allowlist' : 'auto',
            host: config.atlas.host,
            dbName: config.atlas.dbName ?? 'Auto-discover',
            collections: listDatasets().filter((d) => d.source === 'atlas').length,
          }
        : { configured: false },
      llmProvider: llm.provider,
      llmModel: llm.model,
      localModels: llm.models ?? [],
      offlineMode: config.offlineMode,
      analyticsOperational: mongoose.connection.readyState === 1 &&
        (config.allowFallback || llm.models?.length === 3 && llm.models.every((model) => model.available)),
      executionMode: config.fastPath ? 'optimized' : 'multi-agent',
      fastPath: config.fastPath,
      llmStatus: llm.enabled && llm.reachable ? 'Connected' : 'Offline',
      llmDetails: llm,
      allowFallback: config.allowFallback,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ success: false, error: 'NOT_FOUND' });
  });

  // Error handler: malformed JSON, oversized bodies and anything unexpected return JSON, not HTML.
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof RequestError) {
      const actor = res.locals.actor;
      if (actor && [403, 404].includes(err.status) && /^\/api\/(?:hubs|integrations|admin)(?:\/|\?|$)/.test(req.originalUrl)) {
        const hub = /^\/api\/hubs\/([a-f0-9-]{36})(?:\/|\?|$)/i.exec(req.originalUrl)?.[1] ?? '-';
        void auditHub(actor, hub, 'access.denied');
      }
      return res.status(err.status).json({ success: false, error: err.message });
    }
    if (err instanceof z.ZodError) return res.status(400).json({ success: false, error: err.issues.map((issue) => issue.message).join(' ') });
    if (/^CSV_|^DATASET_NAME_TAKEN:/.test(err?.message ?? '')) return res.status(400).json({ success: false, error: err.message });
    if (err?.message?.startsWith('MONGODB_UNAVAILABLE:') || err?.message?.startsWith('ATLAS_UNAVAILABLE:')) {
      return res.status(503).json({ success: false, error: err.message });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: 'PAYLOAD_TOO_LARGE' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: 'INVALID_JSON' });
    }
    console.error('Unhandled API error:', err?.name ?? 'Error');
    return res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
  });

  return app;
}
