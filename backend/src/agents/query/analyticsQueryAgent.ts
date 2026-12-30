import { checkResultShape } from '../../services/analytics/resultShape.js';
import { Agent, RunContext } from '../../core/context.js';
import { tryLLM } from '../../core/llmStep.js';
import { buildQueryAgentPrompt, compactSchema, intentGuidance, QUERY_AGENT_REPAIR_PROMPT } from '../../prompts/query-agent.prompt.js';
import { formatTimeContext, timeContextFromSchema } from '../../services/query/timeContext.js';
import { QueryGuardian, QueryValidationResult } from '../../security/queryGuardian.js';
import { QueryPlanSchema, QueryResultData } from '../../types/contracts.js';
import { buildTemplatePlan, TemplatePlan } from '../../services/query/queryTemplates.js';

export interface AnalyticsQueryAgentInput {
  question: string;
  intent?: any;
  schema?: any;
  /** User-edited pipeline. Used as-is: validated and executed, never rewritten by the model. */
  pipeline?: Record<string, any>[];
}

export interface AnalyticsQueryAgentResponse {
  success: boolean;
  collection: string;
  pipeline: any[];
  explanation: string;
  data?: QueryResultData;
  error?: string;
  violations?: string[];
  repaired?: boolean;
}

interface Plan {
  collection: string;
  pipeline: any[];
  explanation: string;
}

export class AnalyticsQueryAgent implements Agent<AnalyticsQueryAgentInput, AnalyticsQueryAgentResponse> {
  public readonly name = 'Analytics Query Agent';

  public async run(input: AnalyticsQueryAgentInput, ctx: RunContext): Promise<AnalyticsQueryAgentResponse> {
    const { question } = input;
    const intent = input.intent ?? {};
    const schema = input.schema ?? (await ctx.mcp.getSchema());
    let repaired = false;

    // Exact date ranges for "last month", "last 3 months", etc., so the model never computes dates.
    const collection = ctx.dataset.primaryCollection;
    const dateField = ctx.dataset.collections[collection]?.dateField;
    const time = timeContextFromSchema(schema, collection, ctx.config.timeAnchor);
    const timeRules = dateField
      ? formatTimeContext(time, dateField)
      : 'TIME RULES: This dataset has no date field. Do not filter or group by date.';
    const template = buildTemplatePlan(intent, question, ctx.dataset, time);
    const systemPrompt = buildQueryAgentPrompt(ctx.dataset, timeRules);
    const guidance = intentGuidance(ctx.dataset, intent?.intent);

    // 1. Generate a pipeline (LLM, with deterministic fallback)
    const userPipeline = input.pipeline;
    let plan = await ctx.tracer.step({ agent: this.name, action: 'Generate aggregation pipeline' }, async (step) => {
      if (userPipeline) {
        step.setSource('user');
        step.detail({ method: 'edited by user', stages: userPipeline.map((s) => Object.keys(s)[0]) });
        return { collection, pipeline: userPipeline, explanation: 'Pipeline edited by the user.' };
      }
      // Standard intents get a pipeline built from the intent: no model call, no repair round trips.
      if ((ctx.config.fastPath || intent.aggregation) && template?.supported) {
        step.setSource('template');
        step.detail({ method: 'template', stages: template.pipeline.map((s) => Object.keys(s)[0]), explanation: template.explanation });
        return { collection: template.collection, pipeline: template.pipeline, explanation: template.explanation };
      }
      if (template && !template.supported) step.detail({ templateSkipped: template.reason });
      const userPrompt = `Question: "${question}"\nIntent: ${JSON.stringify(intent)}${guidance}\nSchema: ${compactSchema(schema)}`;
      const generated = await tryLLM(ctx, step, {
        label: 'query-plan',
        role: 'query',
        system: systemPrompt,
        user: userPrompt,
        schema: QueryPlanSchema,
        cacheable: false, // only known to be good after the guardian and the database accept it
      });
      const result = generated
        ? this.toPlan(ctx, generated, `Generated pipeline for: "${question}"`)
        : this.fallbackPlan(step, '', template);
      step.detail({ stages: result.pipeline.map((s) => Object.keys(s)[0]), explanation: result.explanation });
      return result;
    });

    // 2. Validate with the Query Guardian
    const filters = userPipeline ? {} : intent.filters ?? {};
    let validation = await this.guard(ctx, plan, filters);

    if (!validation.valid && userPipeline) {
      return {
        success: false,
        collection: plan.collection,
        pipeline: plan.pipeline,
        explanation: 'The edited pipeline was rejected by the Query Guardian.',
        error: `SECURITY_REJECTION: ${validation.violations.join(' | ')}`,
        violations: validation.violations,
      };
    }
    // 3. One repair attempt if the guardian rejects the pipeline
    if (!validation.valid) {
      repaired = true;
      plan = await this.repair(ctx, question, schema, plan, validation.violations.join(' | '), systemPrompt, guidance, template);
      validation = await this.guard(ctx, plan, filters);
      if (!validation.valid) {
        return {
          success: false,
          collection: plan.collection,
          pipeline: plan.pipeline,
          explanation: 'Query Guardian validation failed after repair attempt.',
          error: `SECURITY_REJECTION: ${validation.violations.join(' | ')}`,
          violations: validation.violations,
          repaired,
        };
      }
    }

    // 4. Execute through the MCP boundary
    let safePipeline = validation.sanitizedPipeline || plan.pipeline;
    let response = await ctx.mcp.executeQuery(plan.collection, safePipeline);

    if (!response.success && userPipeline) {
      return { success: false, collection: plan.collection, pipeline: safePipeline, explanation: 'The edited pipeline failed to run.', error: response.error || 'MCP_EXECUTION_FAILED' };
    }
    // 5. One repair attempt if execution fails
    if (!response.success && !repaired && !/^MONGODB_UNAVAILABLE|^RESULT_LIMIT/.test(response.error ?? '')) {
      repaired = true;
      const retryPlan = await this.repair(ctx, question, schema, { ...plan, pipeline: safePipeline }, response.error || 'Execution error', systemPrompt, guidance, template);
      const retryValidation = await this.guard(ctx, retryPlan, filters);
      if (retryValidation.valid) {
        plan = retryPlan;
        safePipeline = retryValidation.sanitizedPipeline || retryPlan.pipeline;
        response = await ctx.mcp.executeQuery(plan.collection, safePipeline);
      }
      if (!response.success) {
        return {
          success: false,
          collection: plan.collection,
          pipeline: safePipeline,
          explanation: 'MCP query execution failed after repair attempt.',
          error: response.error || 'MCP_EXECUTION_FAILED',
          repaired,
        };
      }
    }

    if (!response.success) return { ...plan, success: false, error: response.error ?? 'MCP_EXECUTION_FAILED', repaired };
    let rows = response.rows || response.data || [];

    // 6. The result must answer the question that was classified. One repair if the shape is wrong;
    //    if the repair is no better, keep the original (valid, executed) result.
    const shapeProblem = await ctx.tracer.step({ agent: this.name, action: 'Check result shape' }, async (step) => {
      step.setSource('engine');
      const problem = checkResultShape(intent, rows, question);
      step.detail({ rows: rows.length, problem: problem ?? 'none' });
      return problem;
    });
    const usedTemplate = template?.supported && JSON.stringify(plan.pipeline) === JSON.stringify(template.pipeline);
    if (shapeProblem && !repaired && !userPipeline && !usedTemplate) {
      repaired = true;
      const retryPlan = await this.repair(ctx, question, schema, { ...plan, pipeline: safePipeline }, `Wrong result shape: ${shapeProblem}`, systemPrompt, guidance, template);
      const retryValidation = await this.guard(ctx, retryPlan, filters);
      if (retryValidation.valid) {
        const retryPipeline = retryValidation.sanitizedPipeline || retryPlan.pipeline;
        const retry = await ctx.mcp.executeQuery(retryPlan.collection, retryPipeline);
        const retryRows = retry.rows || retry.data || [];
        if (retry.success && retryRows.length > 0 && !checkResultShape(intent, retryRows, question)) {
          plan = retryPlan;
          safePipeline = retryPipeline;
          response = retry;
          rows = retryRows;
        }
      }
    }
    // For supported questions, verify a model query against the independently built template.
    // Both plans go through MCP and the guardian; equivalence includes every returned value.
    if (!userPipeline && template?.supported && JSON.stringify(safePipeline) !== JSON.stringify(template.pipeline)) {
      const reference = await ctx.tracer.step({ agent: this.name, action: 'Verify query results' }, async (step) => {
        step.setSource('engine');
        const expected = await ctx.mcp.executeQuery(template.collection, template.pipeline);
        if (!expected.success) {
          step.fail(expected.error ?? 'Could not verify the answer.');
          return null;
        }
        const verified = expected.rows ?? expected.data ?? [];
        const matches = rows.length === verified.length && rows.every((row, i) => {
          const expectedRow = verified[i];
          return JSON.stringify(row._id) === JSON.stringify(expectedRow._id) && Object.keys(row).every((key) =>
            JSON.stringify(row[key]) === JSON.stringify(expectedRow[key])
          ) && (!intent.metric || typeof row[intent.metric] === 'number');
        });
        step.detail({ verified: matches, rows: verified.length });
        if (matches) return null;
        if (!ctx.config.allowFallback) throw new Error('QUERY_MISMATCH: The model query disagreed with verified database results.');
        step.setSource('fallback');
        return expected;
      });
      if (reference) {
        plan = template;
        safePipeline = template.pipeline;
        response = reference;
        rows = reference.rows ?? reference.data ?? [];
      }
    }
    const columns = response.columns || (rows.length > 0 ? Object.keys(rows[0]) : []);
    return {
      success: true,
      collection: plan.collection,
      pipeline: safePipeline,
      explanation: plan.explanation,
      data: {
        columns,
        rows,
        rowCount: response.rowCount ?? rows.length,
        executionTimeMs: response.executionTimeMs ?? 0,
      },
      repaired,
    };
  }

  private toPlan(ctx: RunContext, generated: { collection?: string; pipeline: any[]; explanation: string }, defaultExplanation: string): Plan {
    return {
      collection: generated.collection || ctx.dataset.primaryCollection,
      pipeline: generated.pipeline,
      explanation: generated.explanation || defaultExplanation,
    };
  }

  /**
   * Use the intent template only if it can express the question. Avoid retrying a failed plan.
   */
  private fallbackPlan(
    step: { setSource: (s: 'fallback') => void },
    prefix: string,
    template?: TemplatePlan,
    failed?: Plan
  ): Plan {
    step.setSource('fallback');
    if (template?.supported && JSON.stringify(template.pipeline) !== JSON.stringify(failed?.pipeline)) {
      return { collection: template.collection, pipeline: template.pipeline, explanation: `${prefix}${template.explanation}` };
    }
    throw new Error('ANALYSIS_UNVERIFIED: A query for this question could not be verified.');
  }

  private guard(ctx: RunContext, plan: Plan, filters: Record<string, unknown>): Promise<QueryValidationResult> {
    return ctx.tracer.step({ agent: 'Query Guardian', action: 'Validate pipeline is read-only' }, async (step) => {
      step.setSource('tool');
      const validation = QueryGuardian.validate(plan.collection, plan.pipeline);
      if (validation.valid) {
        const sourceMatches = [];
        for (const stage of validation.sanitizedPipeline ?? plan.pipeline) {
          if (!stage.$match) break;
          sourceMatches.push(stage.$match);
        }
        for (const [field, value] of Object.entries(filters)) {
          if (sourceMatches.some((match) => match[field] === value || match[field]?.$eq === value)) continue;
          if (validation.valid) step.detail({ requiredFilters: filters });
          validation.valid = false;
          validation.violations.push(`Apply ${field} = ${JSON.stringify(value)} in a leading $match stage.`);
        }
      }
      step.detail({ valid: validation.valid, risk: validation.risk, violations: validation.violations });
      if (!validation.valid) step.fail(validation.violations.join(' | '));
      return validation;
    });
  }

  private repair(ctx: RunContext, question: string, schema: any, failed: Plan, reason: string, systemPrompt: string, guidance: string, template?: TemplatePlan): Promise<Plan> {
    return ctx.tracer.step({ agent: this.name, action: 'Repair pipeline' }, async (step) => {
      step.detail({ reason });
      const generated = await tryLLM(
        ctx,
        step,
        {
          label: 'query-repair',
          role: 'query',
          system: systemPrompt,
          user: QUERY_AGENT_REPAIR_PROMPT(ctx.dataset, question, schema, failed.pipeline, reason, guidance),
          schema: QueryPlanSchema,
          cacheable: false,
        },
        'repaired'
      );
      if (generated) return this.toPlan(ctx, generated, 'Repaired pipeline after error');
      return this.fallbackPlan(step, 'Repaired via fallback: ', template, failed);
    });
  }
}
