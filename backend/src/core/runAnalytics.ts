import { ExecutionMode } from '../config/env.js';
import { withDataset } from '../config/dataset.js';
import { OrchestratorAgent, OrchestratorOutput } from '../agents/orchestrator/orchestratorAgent.js';
import { TraceStep } from '../observability/events.js';
import { AnalyticsApiResponse, ExecutionStepView, RunMetrics } from '../types/analytics.js';
import { createRunContext, RunContext, RunDependencies } from './context.js';
import { saveRunSummary } from '../services/persistence/persistence.js';
import { describePipeline } from '../services/query/describePipeline.js';

const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** Accept a client-supplied run id (so the UI can subscribe before the request finishes), else undefined. */
export function sanitizeRunId(value: unknown): string | undefined {
  return typeof value === 'string' && RUN_ID_PATTERN.test(value) ? value : undefined;
}

function describeDetails(details: Record<string, unknown> | undefined, error?: string): string {
  if (error) return error;
  if (!details) return '';
  return Object.entries(details)
    .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
    .join(' | ');
}

export function toExecutionSteps(steps: TraceStep[]): ExecutionStepView[] {
  return steps.map((s) => ({
    id: s.id,
    parentId: s.parentId,
    name: s.agent,
    action: s.action,
    status: s.status,
    source: s.source,
    durationMs: s.durationMs,
    tool: s.tool,
    details: describeDetails(s.details, s.error),
  }));
}

export function computeMetrics(steps: TraceStep[], totalDurationMs: number, ctx: RunContext): RunMetrics {
  const sum = (pick: (s: TraceStep) => number) => steps.reduce((acc, s) => acc + pick(s), 0);
  return {
    totalDurationMs,
    mcpCalls: steps.filter((s) => s.tool).length,
    mongoExecutionTimeMs: sum((s) => Number(s.details?.mongoExecutionTimeMs ?? 0)),
    llmDurationMs: sum((s) => s.llm?.latencyMs ?? 0),
    llmCalls: sum((s) => s.llm?.calls ?? 0) - sum((s) => s.llm?.cachedCalls ?? 0),
    llmCachedCalls: sum((s) => s.llm?.cachedCalls ?? 0),
    promptTokens: sum((s) => s.llm?.promptTokens ?? 0),
    completionTokens: sum((s) => s.llm?.completionTokens ?? 0),
    llmProvider: ctx.config.llm.provider,
    llmModel: steps.filter((step) => step.llm?.calls).map((step) => step.llm?.model).filter(Boolean).at(-1),
    llmEnabled: ctx.llm.enabled,
    fallbackSteps: steps.filter((s) => s.source === 'fallback').length,
  };
}

/** Run one question through the orchestrator and package the result with its real trace. */
export async function runAnalytics(
  params: {
    question: string;
    sessionId: string;
    runId?: string;
    mode?: ExecutionMode;
    /** User-edited pipeline to run instead of a generated one (still validated by the guardian). */
    pipeline?: Record<string, any>[];
    /** Intent of the answer being edited, so evidence and charts keep their meaning. */
    intent?: Record<string, any>;
  },
  deps: RunDependencies = {}
): Promise<AnalyticsApiResponse> {
  const ctx = createRunContext(params, deps);
  if (params.mode) ctx.config = { ...ctx.config, fastPath: params.mode === 'optimized' };
  const startedAt = Date.now();
  // Restore conversation context saved before a restart, so follow-ups still resolve.
  await ctx.sessions.hydrate(ctx.sessionId);
  let output: OrchestratorOutput;
  let runError: string | undefined;

  try {
    output = await withDataset(ctx.dataset, () =>
      new OrchestratorAgent().run({ question: params.question, pipeline: params.pipeline, intent: params.intent }, ctx)
    );
    if (!output.success && !output.requiresClarification) runError = output.error;
  } catch (err: any) {
    runError = `ORCHESTRATOR_EXECUTION_ERROR: ${err?.message ?? err}`;
    output = { success: false, question: params.question, error: runError };
  }

  ctx.tracer.finish(runError);

  const trace = ctx.tracer.getSteps();
  const totalDurationMs = Date.now() - startedAt;
  const metrics = computeMetrics(trace, totalDurationMs, ctx);
  void saveRunSummary({
    ...ctx.tracer.getSummary(),
    intent: (output.intent as { intent?: string } | undefined)?.intent,
    success: output.success,
    metrics: { ...metrics },
  });
  return {
    success: output.success,
    runId: ctx.runId,
    question: params.question,
    intent: output.intent as Record<string, unknown> | undefined,
    query: output.query ? { ...output.query, description: describePipeline(output.query.pipeline) } : undefined,
    data: output.data,
    visualization: output.visualization,
    insight: output.insight,
    metrics,
    execution: { durationMs: totalDurationMs, steps: toExecutionSteps(trace), trace },
    trace,
    followUps: output.followUps ?? [],
    drillDown: output.drillDown,
    requiresClarification: output.requiresClarification,
    error: output.error,
  };
}
