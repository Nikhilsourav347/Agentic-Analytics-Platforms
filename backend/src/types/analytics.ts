import { TraceStep } from '../observability/events.js';
import { ChartType, EvidenceItem, QueryResultData } from './contracts.js';

export type { TraceStep } from '../observability/events.js';

/** One row of the execution timeline, in the shape the current frontend timeline reads. */
export interface ExecutionStepView {
  id: string;
  parentId?: string;
  name: string;
  action: string;
  status: TraceStep['status'];
  source?: TraceStep['source'];
  durationMs: number;
  tool?: string;
  details: string;
}

export interface RunMetrics {
  totalDurationMs: number;
  mcpCalls: number;
  mongoExecutionTimeMs: number;
  llmDurationMs: number;
  llmCalls: number;
  llmCachedCalls: number;
  promptTokens: number;
  completionTokens: number;
  llmProvider: string;
  llmModel?: string;
  llmEnabled: boolean;
  /** Steps that used the keyword/template fallback instead of the model. */
  fallbackSteps: number;
}

/** Response of POST /api/analytics/query. */
export interface AnalyticsApiResponse {
  success: boolean;
  runId: string;
  question: string;
  intent?: Record<string, unknown>;
  query?: { collection: string; pipeline: any[]; explanation: string; description: string[] };
  data?: QueryResultData;
  visualization?: { type: ChartType; title: string; xAxis: string; yAxis: string; format?: { prefix?: string; suffix?: string; locale: string; label: string } };
  insight?: {
    summary: string;
    evidence: EvidenceItem[];
    confidence: number;
    /** Headline numbers for the dashboard, computed from the result rows. */
    kpis: Array<{ label: string; value: string; change?: string; detail?: string }>;
    periodLabel?: string;
    forecast?: { month: string; value: number; low: number; high: number; basedOnMonths: number; method: string };
  };
  metrics: RunMetrics;
  execution: { durationMs: number; steps: ExecutionStepView[]; trace: TraceStep[] };
  trace: TraceStep[];
  followUps: string[];
  drillDown?: string;
  requiresClarification?: boolean;
  error?: string;
}
