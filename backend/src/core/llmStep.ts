import { assertDatasetAccess } from '../auth/access.js';
import { StepHandle } from '../observability/tracer.js';
import { GenerateObjectOptions } from '../services/llm/llmService.js';
import { RunContext } from './context.js';

/**
 * Run an LLM call inside a trace step.
 * - On success: marks the step source "llm" and returns the validated object.
 * - On failure: records the error on the step and returns null so the caller can fall back,
 *   unless ALLOW_FALLBACK=false, in which case the request fails visibly.
 */
export async function tryLLM<T>(
  ctx: RunContext,
  step: StepHandle,
  opts: GenerateObjectOptions<T>,
  successSource: 'llm' | 'repaired' = 'llm'
): Promise<T | null> {
  await assertDatasetAccess(ctx.dataset);
  const result = await ctx.llm.generateObject(opts);
  if (result.ok) {
    step.setSource(result.cached ? 'cache' : successSource);
    step.detail({ llmCalls: result.attempts, cached: result.cached });
    return result.data;
  }

  step.detail({ llmError: { kind: result.error.kind, message: result.error.message } });
  if (!ctx.config.allowFallback) {
    throw new Error(`LLM_FAILED (${opts.label}): ${result.error.message}`);
  }
  return null;
}
