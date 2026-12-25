import { Agent, RunContext } from '../../core/context.js';
import { tryLLM } from '../../core/llmStep.js';
import { buildOrchestratorPrompt } from '../../prompts/orchestrator.prompt.js';
import { compactSchema } from '../../prompts/query-agent.prompt.js';
import { buildIntentSchema, Intent, QueryResultData } from '../../types/contracts.js';
import { FallbackHandler } from '../../utils/fallbackHandler.js';
import { RCAEvidenceService } from '../../services/analytics/rcaEvidenceService.js';
import { InsightAgent, InsightResult } from '../insight/insightAgent.js';
import { AnalyticsQueryAgent } from '../query/analyticsQueryAgent.js';
import { normalizeIntent } from '../../services/analytics/intentNormalizer.js';
import { classifyByRules } from '../../services/analytics/ruleClassifier.js';
import { aliasesOf, breakdownIntentFor, defaultMetric, dimensionsInText, metricInText, wordPattern } from '../../config/semantics.js';
import { drillDownTemplate, suggestFollowUps } from '../../services/analytics/followUps.js';
import { describePeriod, timeContextFromSchema } from '../../services/query/timeContext.js';

export type OrchestratorIntent = Intent;

export interface OrchestratorInput {
  question: string;
  /** User-edited pipeline: skips query generation; the guardian still validates it. */
  pipeline?: Record<string, any>[];
  /** Intent to reuse with an edited pipeline instead of classifying the question again. */
  intent?: Record<string, any>;
}

export interface OrchestratorOutput {
  success: boolean;
  question: string;
  intent?: OrchestratorIntent;
  schema?: any;
  query?: {
    collection: string;
    pipeline: any[];
    explanation: string;
  };
  data?: QueryResultData;
  insight?: InsightResult['insight'];
  visualization?: InsightResult['visualization'];
  /** Next questions that explore this answer; each can be answered without a model call. */
  followUps?: string[];
  /** For breakdown charts: question asked when a bar is clicked, with "{value}" as the bar label. */
  drillDown?: string;
  error?: string;
  requiresClarification?: boolean;
}

export class OrchestratorAgent implements Agent<OrchestratorInput, OrchestratorOutput> {
  public readonly name = 'Orchestrator Agent';

  private readonly queryAgent = new AnalyticsQueryAgent();
  private readonly insightAgent = new InsightAgent();

  public async run({ question, pipeline: userPipeline, intent: givenIntent }: OrchestratorInput, ctx: RunContext): Promise<OrchestratorOutput> {
    return ctx.tracer.step({ agent: this.name, action: 'Process question' }, async (root) => {
      root.setSource('engine');
      const q = question.toLowerCase().trim();

      // Ambiguity check: do not guess when the question names nothing to analyze.
      if (q === 'analyze' || q === 'what about that?' || q === 'show') {
        root.detail({ outcome: 'clarification requested' });
        return {
          success: false,
          question,
          error: 'AMBIGUOUS_QUERY: Could you please specify which metric (e.g., revenue, units sold) or dimension (e.g., region, product) you would like to analyze?',
          requiresClarification: true,
        };
      }

      // 1. Discover the schema through the MCP boundary.
      const schema = await ctx.mcp.getSchema();
      if (!schema.collections?.some((collection) => collection.name === ctx.dataset.primaryCollection)) {
        const error = 'EMPTY_DATASET: Load a sample dataset or upload a CSV in Data, then select it.';
        root.fail(error);
        return { success: false, question, error };
      }

      // 2. Classify the question (an edited re-run keeps the intent of the answer it came from)
      const intent = givenIntent?.intent
        ? await ctx.tracer.step({ agent: this.name, action: 'Validate intent' }, async (step) => {
            step.setSource('user');
            const { intent: normalized, corrections } = normalizeIntent(givenIntent as OrchestratorIntent, ctx.dataset);
            step.detail({ intent: normalized.intent, reusedFromEdit: true, corrections: corrections.length ? corrections : 'none' });
            return normalized;
          })
        : await this.classify(question, schema, ctx);

      const plan = await ctx.tracer.step({ agent: this.name, action: 'Build execution plan' }, async (step) => {
        step.setSource('engine');
        const requiresRCAEvidence = intent.requiresRCA || intent.intent === 'root_cause_analysis';
        const value = {
          primaryQuery: true,
          supplementalRCAQuery: requiresRCAEvidence,
          reason: requiresRCAEvidence
            ? 'RCA needs monthly totals for the chart plus dimensional rows for verified contributors.'
            : 'One analytics query is sufficient for this intent.',
        };
        step.detail(value);
        return value;
      });

      ctx.sessions.updateSession(ctx.sessionId, {
        previousIntent: intent.intent,
        previousMetric: intent.metric,
        previousDimensions: intent.dimensions,
        filters: intent.filters,
        timeRange: intent.timeRange,
      });

      // 3. The RCA breakdown query depends only on the intent, so it starts now and runs alongside
      //    the query agent instead of after it.
      const supplementalPromise = plan.supplementalRCAQuery && !userPipeline
        ? ctx.tracer
            .step({ agent: this.name, action: 'Collect RCA evidence' }, async (step) => {
              step.setSource('engine');
              const result = await RCAEvidenceService.collect(intent, schema, ctx);
              step.detail({ rows: result?.rows.length ?? 0, source: result ? 'supplemental query (parallel)' : 'primary query fallback' });
              return result;
            })
            .catch(() => null)
        : Promise.resolve(null);

      // 4. Query agent: pipeline generation, guardian validation, MCP execution
      const queryResult = await this.queryAgent.run({ question, intent, schema, pipeline: userPipeline }, ctx);
      if (!queryResult.success || !queryResult.data) {
        await supplementalPromise;
        root.fail(`QUERY_AGENT_ERROR: ${queryResult.error}`);
        return {
          success: false,
          question,
          intent,
          schema,
          query: {
            collection: queryResult.collection,
            pipeline: queryResult.pipeline,
            explanation: queryResult.explanation,
          },
          error: `QUERY_AGENT_ERROR: ${queryResult.error}`,
        };
      }

      // 5. For RCA, evidence uses the granular rows; the chart keeps the primary data.
      let evidenceData = queryResult.data;
      const supplemental = await supplementalPromise;
      if (supplemental?.rows.length) evidenceData = supplemental;

      // 6. Insight + visualization. Evidence may use supplemental rows; the chart still uses primary data.
      const time = timeContextFromSchema(schema, ctx.dataset.primaryCollection, ctx.config.timeAnchor);
      const insightResult = await this.insightAgent.run(
        {
          question,
          intent,
          pipeline: queryResult.pipeline,
          data: evidenceData,
          chartData: queryResult.data,
          periodLabel: describePeriod(intent.timeRange, time),
        },
        ctx
      );

      root.detail({ intent: intent.intent, rows: queryResult.data.rows.length, chart: insightResult.visualization.type });
      return {
        success: true,
        question,
        intent,
        schema,
        query: {
          collection: queryResult.collection,
          pipeline: queryResult.pipeline,
          explanation: queryResult.explanation,
        },
        data: insightResult.chartRows
          ? { ...queryResult.data, rows: insightResult.chartRows, columns: [...new Set([...queryResult.data.columns, 'forecast'])] }
          : queryResult.data,
        insight: insightResult.insight,
        visualization: insightResult.visualization,
        followUps: suggestFollowUps(intent, queryResult.data.rows, insightResult.insight.evidence),
        drillDown: drillDownTemplate(intent),
      };
    });
  }

  private async classify(question: string, schema: any, ctx: RunContext): Promise<OrchestratorIntent> {
    const raw = await this.rawIntent(question, schema, ctx);
    return ctx.tracer.step({ agent: this.name, action: 'Validate intent' }, async (step) => {
      step.setSource('engine');
      const { intent, corrections } = normalizeIntent(raw, ctx.dataset);
      step.detail({
        intent: intent.intent,
        metric: intent.metric,
        dimensions: intent.dimensions,
        timeRange: intent.timeRange,
        filters: intent.filters,
        corrections: corrections.length ? corrections : 'none',
      });
      return intent;
    });
  }

  private rawIntent(question: string, schema: any, ctx: RunContext): Promise<OrchestratorIntent> {
    return ctx.tracer.step({ agent: this.name, action: 'Classify intent' }, async (step) => {
      const q = question.toLowerCase().trim();
      const session = ctx.sessions.getSession(ctx.sessionId);

      // Multi-turn follow-ups reuse what the session already knows.
      const followUp = this.followUpIntent(q, session, ctx);
      if (followUp && ctx.config.fastPath) {
        step.setSource('session');
        step.detail({ intent: followUp.intent, filters: followUp.filters });
        return followUp;
      }

      // Clear questions are classified by rules, saving a model call.
      const ruled = classifyByRules(question, ctx.dataset);
      if (!followUp && !ruled && !metricInText(ctx.dataset, q) && !dimensionsInText(ctx.dataset, q).length) {
        throw new Error('UNSUPPORTED_QUESTION: Ask about a metric or grouping in the active dataset.');
      }
      if (ruled && ctx.config.fastPath) {
        step.setSource('rules');
        step.detail({ intent: ruled.intent.intent, metric: ruled.intent.metric, dimensions: ruled.intent.dimensions, matched: ruled.matched });
        return ruled.intent;
      }

      const generated = await tryLLM(ctx, step, {
        label: 'intent',
        role: 'orchestrator',
        system: buildOrchestratorPrompt(ctx.dataset),
        user: `User Question: "${question}"\nData: ${compactSchema(schema)}\nSession Context: ${JSON.stringify(session ? { previousIntent: session.previousIntent, previousMetric: session.previousMetric, previousDimensions: session.previousDimensions, filters: session.filters, timeRange: session.timeRange } : {})}`,
        schema: buildIntentSchema(ctx.dataset),
      });
      if (generated) {
        step.detail({ intent: generated.intent, metric: generated.metric, dimensions: generated.dimensions });
        const expected = followUp ?? ruled?.intent;
        if (!expected) return generated;
        const { intent } = normalizeIntent(generated, ctx.dataset);
        const keys = Object.keys(expected.filters);
        const matches = intent.intent === expected.intent && intent.metric === expected.metric &&
          intent.timeRange === expected.timeRange && keys.length === Object.keys(intent.filters).length &&
          keys.every((key) => expected.filters[key] === intent.filters[key]);
        if (matches) return expected;
        step.detail({ rejectedIntent: 'Model intent disagreed with the supported reading of the question.' });
        step.setSource('fallback');
        return expected;
      }

      step.setSource('fallback');
      const intent = followUp ?? ruled?.intent ?? this.keywordIntent(question, q);
      step.detail({ intent: intent.intent, metric: intent.metric, dimensions: intent.dimensions });
      return intent;
    });
  }

  private followUpIntent(
    q: string,
    session: ReturnType<RunContext['sessions']['getSession']>,
    ctx: RunContext
  ): OrchestratorIntent | null {
    if (!session) return null;

    const refersToPrior = /\b(that|this|it|those|these|now|instead)\b/.test(q) ||
      /^(only|why\??$|compare (?:with|to)|break|show only|use )/.test(q);
    if (!refersToPrior) return null;

    let intent = session.previousIntent || 'sales_trend';
    let metric = session.previousMetric || defaultMetric(ctx.dataset);
    let dimensions = session.previousDimensions || ['month'];
    const filters = { ...(session.filters || {}) };
    let timeRange = session.timeRange || 'last_12_months';
    let requiresComparison = false;
    let requiresRCA = false;

    metric = metricInText(ctx.dataset, q) ?? metric;
    const datasetFields = ctx.dataset.collections[ctx.dataset.primaryCollection]?.fields ?? [];
    // Filters first, then look for dimension words in what is left, so "Break Product A down by
    // region" filters to Product A and groups by region instead of by product.
    let rest = q;
    for (const field of datasetFields) {
      for (const value of field.values ?? []) {
        if (q.includes(value.toLowerCase())) {
          filters[field.name] = value;
          rest = rest.split(value.toLowerCase()).join(' ');
        }
      }
    }
    for (const field of datasetFields) {
      if (field.role === 'dimension' && aliasesOf(field).some((alias) => wordPattern(alias).test(rest))) {
        dimensions = [field.name];
        intent = breakdownIntentFor(ctx.dataset, field.name) || intent;
      }
    }

    if (/\bwhy\b|root cause|explain (that|this|it)/.test(q)) {
      intent = 'root_cause_analysis';
      dimensions = ['month'];
      timeRange = 'last_2_months';
      requiresRCA = true;
    } else if (/compare|versus|\bvs\b/.test(q)) {
      intent = 'comparison';
      timeRange = 'last_2_months';
      requiresComparison = true;
    }

    if (/last month/.test(q) && !requiresComparison && !requiresRCA) timeRange = 'last_month';
    const topIntent = breakdownIntentFor(ctx.dataset, dimensions[0]);
    if (/\btop\b/.test(q) && topIntent) intent = topIntent;

    return { intent, metric, dimensions, filters, timeRange, requiresComparison, requiresRCA };
  }

  private keywordIntent(question: string, q: string): OrchestratorIntent {
    const fallback = FallbackHandler.getFallbackPlan(question);
    let mapped = fallback.intent === 'root_cause_analysis' ? 'root_cause_analysis' : 'sales_trend';
    if (fallback.intent !== 'root_cause_analysis') {
      if (q.includes('region')) mapped = 'regional_analysis';
      else if (q.includes('product') || q.includes('top 5')) mapped = 'top_products';
      else if (q.includes('category')) mapped = 'category_analysis';
      else if (q.includes('compare') || q.includes('month')) mapped = 'comparison';
    }
    return {
      intent: mapped,
      metric: fallback.metric || 'revenue', // normalizeIntent maps this onto the active dataset
      dimensions: fallback.dimensions || ['month'],
      filters: fallback.filters || {},
      timeRange: fallback.timeRange || 'last_12_months',
      requiresComparison: q.includes('compare'),
      requiresRCA: mapped === 'root_cause_analysis' || q.includes('why') || q.includes('decline') || q.includes('decrease'),
    };
  }
}
