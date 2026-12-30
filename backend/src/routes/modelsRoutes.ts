import { Router } from 'express';
import { z } from 'zod';
import { getConfig } from '../config/env.js';
import { actorOf, asyncRoute, requireAdmin } from '../auth/http.js';
import { getLLMService } from '../services/llm/llmService.js';
import { getModelUsageSummary, getSystemHardwareMetrics, TelemetryRange } from '../services/llm/telemetry.js';

export const modelsRouter = Router();

modelsRouter.get('/status', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const range = z.enum(['24h', '7d', '30d']).catch('7d').parse(req.query.range) as TelemetryRange;
  const [llm, usage, hardware] = await Promise.all([
    getLLMService().status(),
    getModelUsageSummary(range),
    getSystemHardwareMetrics(),
  ]);
  const config = getConfig();
  res.json({
    provider: llm.provider,
    reachable: llm.reachable,
    error: llm.error,
    endpoint: actor.role === 'ADMIN' ? config.llm.baseUrl : 'Local Ollama',
    offlineMode: config.offlineMode,
    models: (llm.models ?? []).map((m) => ({
      role: m.role,
      model: m.model,
      available: m.available,
      size: m.size,
      quantization: m.quantization,
      context: m.context,
      loadedContext: m.loadedContext,
      processor: m.processor,
      lastInferenceMs: m.lastInferenceMs,
      promptTokens: m.promptTokens,
      completionTokens: m.completionTokens,
      cpuFallback: m.cpuFallback,
    })),
    usage,
    hardware,
    canConfigure: actor.role === 'ADMIN',
  });
}));

modelsRouter.post('/test', requireAdmin, asyncRoute(async (_req, res) => {
  const status = await getLLMService().status();
  res.json({ reachable: status.reachable, error: status.error, models: status.models ?? [] });
}));
