export interface IntentPlan {
  intent: string;
  metric: string;
  dimensions: string[];
  filters: Record<string, any>;
  timeRange: string;
  requiresComparison: boolean;
  requiresRootCause: boolean;
  visualizationHint: string;
}

export interface AgentTraceStep {
  agentName: string;
  action: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  details?: any;
  durationMs: number;
}

export interface UnifiedDashboardResponse {
  success: boolean;
  question: string;
  intent: {
    type: string;
    metric: string;
    dimensions: string[];
    filters?: Record<string, any>;
    timeRange?: string;
  };
  mongoPipeline?: any[];
  data: {
    columns: string[];
    rows: Record<string, any>[];
  };
  visualization: {
    type: 'line' | 'bar' | 'pie' | 'kpi' | 'area' | 'table';
    title: string;
    xAxis: string;
    yAxis: string;
  };
  insight: {
    summary: string;
    evidence: Array<{
      label: string;
      change: string;
      type: 'FACT' | 'EVIDENCE' | 'POSSIBLE CONTRIBUTION';
      value?: any;
    }>;
    confidence: number;
  };
  execution: {
    agents: string[];
    durationMs: number;
    trace: AgentTraceStep[];
  };
  error?: string;
}
