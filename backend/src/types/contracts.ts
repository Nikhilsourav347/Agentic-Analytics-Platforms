import { z } from 'zod';
import { DatasetConfig } from '../config/dataset.js';

/**
 * Shared data contracts. Zod schemas validate what the LLM returns; the inferred types are used
 * by every agent, so there is one definition of "intent", "query plan" and "insight".
 */

export function buildIntentSchema(dataset: DatasetConfig, allowUnanswerable = false) {
  const ids = dataset.intents.map((i) => i.id);
  if (allowUnanswerable) ids.push('unanswerable');
  return z.object({
    intent: z.string().refine((v) => ids.includes(v), {
      message: `intent must be one of: ${ids.join(', ')}`,
    }),
    metric: z.string().default('revenue'),
    dimensions: z.array(z.string()).default([]),
    filters: z.record(z.any()).default({}),
    aggregation: z.enum(['count', 'average']).optional(),
    grounding: z.object({ phrase: z.string(), field: z.string() }).optional(),
    timeRange: z.string().default('last_12_months'),
    requiresComparison: z.boolean().default(false),
    requiresRCA: z.boolean().default(false),
  });
}

export type Intent = z.infer<ReturnType<typeof buildIntentSchema>>;

export const QueryPlanSchema = z.object({
  collection: z.string().optional(),
  pipeline: z.array(z.record(z.any())).min(1, 'pipeline must contain at least one stage'),
  explanation: z.string().default(''),
});

export type QueryPlan = z.infer<typeof QueryPlanSchema>;

export const InsightSummarySchema = z.object({
  insight: z.object({ summary: z.string().min(1) }).passthrough(),
});

export type InsightSummary = z.infer<typeof InsightSummarySchema>;

export type ChartType = 'line' | 'bar' | 'pie' | 'kpi' | 'table';

export interface EvidenceItem {
  label: string;
  change: string;
  type: 'FACT' | 'EVIDENCE' | 'POSSIBLE CONTRIBUTION';
  value?: unknown;
}

export interface QueryResultData {
  columns: string[];
  rows: Record<string, any>[];
  rowCount?: number;
  executionTimeMs?: number;
}
