import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import './config/registry.js';
import { AppConfig, getConfig } from './config/env.js';
import { getDataset } from './config/dataset.js';
import { analyticsRouter } from './routes/analyticsRoutes.js';
import { datasetRouter } from './routes/datasetRoutes.js';
import { z } from 'zod';
import { RequestError } from './auth/accounts.js';
import { actorOf, authRouter, requireSession, requireAdmin } from './auth/http.js';
import { conversationRouter } from './routes/conversationRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';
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
    if (req.get('Sec-Fetch-Site') === 'cross-site') return res.status(403).json({ error: 'LOCAL_REQUEST_REQUIRED' });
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
  app.use((req, res, next) => (['/api/datasets/upload', '/api/datasets/import'].includes(req.path) ? next() : json(req, res, next)));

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
  app.use('/api', requireSession);
  app.use('/api/conversations', conversationRouter);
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
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof RequestError) return res.status(err.status).json({ success: false, error: err.message });
    if (err instanceof z.ZodError) return res.status(400).json({ success: false, error: err.issues.map((issue) => issue.message).join(' ') });
    if (/^CSV_|^DATASET_NAME_TAKEN:/.test(err?.message ?? '')) return res.status(400).json({ success: false, error: err.message });
    if (err?.message?.startsWith('MONGODB_UNAVAILABLE:')) return res.status(503).json({ success: false, error: err.message });
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: 'PAYLOAD_TOO_LARGE' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: 'INVALID_JSON' });
    }
    console.error('Unhandled error:', err?.message ?? err);
    return res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
  });

  return app;
}
