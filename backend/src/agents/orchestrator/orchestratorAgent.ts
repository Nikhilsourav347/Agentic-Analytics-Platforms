import { Agent, RunContext } from '../../core/context.js';
import { tryLLM } from '../../core/llmStep.js';
import { buildOrchestratorPrompt } from '../../prompts/orchestrator.prompt.js';
import { compactSchema } from '../../prompts/query-agent.prompt.js';
import { buildIntentSchema, Intent, QueryResultData } from '../../types/contracts.js';
import { RCAEvidenceService } from '../../services/analytics/rcaEvidenceService.js';
import { InsightAgent, InsightResult } from '../insight/insightAgent.js';
import { AnalyticsQueryAgent } from '../query/analyticsQueryAgent.js';
import { normalizeIntent } from '../../services/analytics/intentNormalizer.js';
import { classifyByRules } from '../../services/analytics/ruleClassifier.js';
import { aliasesOf, breakdownIntentFor, defaultMetric, dimensionFields, dimensionLabel, metricFields, metricInText, metricWord, RECORD_COUNT_METRIC, wordPattern } from '../../config/semantics.js';
import { classifyDatasetQuestion, questionScope } from '../../services/analytics/datasetQuestion.js';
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
      if (!intent) {
        const metrics = metricFields(ctx.dataset).slice(0, 5).map((field) => metricWord(ctx.dataset, field.name));
        const dimensions = dimensionFields(ctx.dataset);
        const named = questionScope(question, ctx.dataset).dimensions;
        const relatedFields = named.length ? dimensions.filter((field) => named.includes(field.name)) : dimensions;
        const related = relatedFields
          .slice(0, 4).map((field) => dimensionLabel(ctx.dataset, field.name));
        const category = named.length === 1 ? relatedFields[0] : undefined;
        const categories = category?.values?.slice(0, 5);
        const followUps = (named.length && metrics[0] ? named.map((dim) => `Show ${metrics[0]} by ${dimensionLabel(ctx.dataset, dim)}`) : ctx.dataset.sampleQuestions ?? []).slice(0, 3);
        root.detail({ outcome: 'no grounded interpretation', metrics, related });
        return {
          success: false,
          question,
          requiresClarification: true,
          error: `I couldn’t match this request to the data in ${ctx.dataset.title}. ` +
            (metrics.length ? `Available metrics include ${metrics.join(', ')}. ` : '') +
            (categories?.length ? `Known ${dimensionLabel(ctx.dataset, category?.name)} values include ${categories.join(', ')}.` :
              related.length ? `You can explore results by ${related.join(', ')}.` : ''),
          followUps,
        };
      }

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
        previousMetric: intent.aggregation === 'count' ? defaultMetric(ctx.dataset) : intent.metric,
        aggregation: intent.aggregation ?? null,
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
      const queryResult = await this.queryAgent.run({ question, intent, schema, pipeline: userPipeline }, ctx).catch((error: unknown) => {
        if (!(error instanceof Error) || !error.message.startsWith('ANALYSIS_UNVERIFIED:')) throw error;
        return null;
      });
      if (!queryResult) {
        await supplementalPromise;
        const measure = metricWord(ctx.dataset, intent.metric);
        const filters = Object.values(intent.filters).join(', ');
        return {
          success: false,
          question,
          intent,
          requiresClarification: true,
          error: 'I found relevant fields, but couldn’t verify a query for this calculation. Try a more specific breakdown or time range.',
          followUps: intent.metric === RECORD_COUNT_METRIC ? [] : [`Show total ${measure}${filters ? ` for ${filters}` : ''}`],
        };
      }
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

  private async classify(question: string, schema: any, ctx: RunContext): Promise<OrchestratorIntent | undefined> {
    const raw = await this.rawIntent(question, schema, ctx);
    if (!raw) return undefined;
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

  private rawIntent(question: string, schema: any, ctx: RunContext): Promise<OrchestratorIntent | undefined> {
    return ctx.tracer.step({ agent: this.name, action: 'Classify intent' }, async (step) => {
      const q = question.toLowerCase().trim();
      const session = ctx.sessions.getSession(ctx.sessionId);
      const scope = questionScope(question, ctx.dataset);
      if (scope.ambiguous || scope.unmatched) {
        step.setSource('engine');
        step.detail({ outcome: scope.ambiguous ? 'several category values in one field' : 'topic or filter is not in the selected dataset' });
        return undefined;
      }

      // Multi-turn follow-ups reuse what the session already knows.
      const followUp = this.followUpIntent(q, session, ctx);
      if (followUp && ctx.config.fastPath) {
        step.setSource('session');
        step.detail({ intent: followUp.intent, filters: followUp.filters });
        return followUp;
      }

      // Clear questions are classified by rules, saving a model call.
      const standard = classifyByRules(question, ctx.dataset);
      const grounded = classifyDatasetQuestion(question, ctx.dataset, scope);
      const ruled = standard ?? (grounded ? { intent: grounded, matched: ['dataset vocabulary'] } : undefined);
      if (grounded?.aggregation) {
        step.setSource('rules');
        step.detail({ aggregation: grounded.aggregation, filters: grounded.filters, dimensions: grounded.dimensions });
        return grounded;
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
        user: `User Question: ${JSON.stringify(question)}\nData: ${compactSchema(schema)}\nKnown matches: ${JSON.stringify(scope.filters)}\nSession Context: ${JSON.stringify(followUp ?? {})}`,
        schema: buildIntentSchema(ctx.dataset, true),
      });
      const expected = followUp ?? ruled?.intent;
      if (generated) {
        step.detail({ intent: generated.intent, metric: generated.metric, dimensions: generated.dimensions });
        const { intent, corrections } = normalizeIntent(generated, ctx.dataset);
        if (!expected) {
          const grounding = generated.grounding;
          const phrase = grounding?.phrase.trim().toLowerCase();
          const hasGrounding = !!grounding && !!phrase && phrase.length >= 3 && wordPattern(phrase).test(q) &&
            [intent.metric, ...intent.dimensions, ...Object.keys(scope.filters)].includes(grounding.field);
          const hasAnchor = metricInText(ctx.dataset, q) || scope.dimensions.length || Object.keys(scope.filters).length || hasGrounding;
          if (intent.intent === 'unanswerable' || intent.aggregation || !hasAnchor ||
            corrections.some((correction) => /not in the dataset|dropped|outside the known categories/.test(correction)) ||
            Object.entries(intent.filters).some(([key, value]) => scope.filters[key] !== value)) {
            step.detail({ outcome: 'model did not identify a supported reading scoped to the question' });
            return undefined;
          }
          return { ...intent, filters: scope.filters };
        }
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
      step.detail(expected ? { intent: expected.intent, metric: expected.metric, dimensions: expected.dimensions } : { outcome: 'no grounded interpretation' });
      return expected;
    });
  }

  private followUpIntent(
    q: string,
    session: ReturnType<RunContext['sessions']['getSession']>,
    ctx: RunContext
  ): OrchestratorIntent | null {
    if (!session?.previousIntent) return null;

    const refersToPrior = /\b(that|it|those|instead)\b/.test(q) ||
      /^(only|why\??$|compare (?:with|to)|break|show only|use )/.test(q);
    if (!refersToPrior) return null;

    let intent = session.previousIntent || 'sales_trend';
    let metric = session.previousMetric || defaultMetric(ctx.dataset);
    let dimensions = session.previousDimensions || ['month'];
    const filters = { ...(session.filters || {}) };
    let timeRange = session.timeRange || 'last_12_months';
    let requiresComparison = false;
    let requiresRCA = false;

    const requestedMetric = metricInText(ctx.dataset, q);
    metric = requestedMetric ?? metric;
    const datasetFields = ctx.dataset.collections[ctx.dataset.primaryCollection]?.fields ?? [];
    // Filters first, then look for dimension words in what is left, so "Break Product A down by
    // region" filters to Product A and groups by region instead of by product.
    let rest = q;
    for (const field of datasetFields) {
      for (const value of field.values ?? []) {
        if (wordPattern(value).test(q)) {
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

    const aggregation = !requestedMetric && !requiresComparison && !requiresRCA && (session.aggregation === 'count' || intent === 'kpi')
      ? session.aggregation : undefined;
    return { intent, metric, dimensions, filters, timeRange, requiresComparison, requiresRCA, ...(aggregation ? { aggregation } : {}) };
  }
}
