import { LLMService } from '../../services/llm/llmService.js';
import { EvidenceEngine, EvidenceItem } from '../../services/analytics/evidenceEngine.js';
import { INSIGHT_AGENT_SYSTEM_PROMPT } from '../../prompts/insight-agent.prompt.js';
import { AgentTraceStep } from '../../types/analytics.js';

export interface InsightResult {
  visualization: {
    type: 'line' | 'bar' | 'pie' | 'kpi' | 'table';
    title: string;
    xAxis: string;
    yAxis: string;
  };
  insight: {
    summary: string;
    evidence: EvidenceItem[];
    confidence: number;
  };
}

export class InsightAgent {
  public static async analyze(
    question: string,
    intent: any,
    pipeline: any[],
    data: { columns: string[]; rows: Record<string, any>[] },
    trace: AgentTraceStep[] = []
  ): Promise<InsightResult> {
    const startTime = Date.now();
    const rows = data?.rows || [];
    const columns = data?.columns || (rows.length > 0 ? Object.keys(rows[0]) : []);

    // 1. Anti-Hallucination Guard: Check empty data
    if (rows.length === 0) {
      return {
        visualization: {
          type: 'table',
          title: 'No Data Available',
          xAxis: 'N/A',
          yAxis: 'N/A',
        },
        insight: {
          summary: 'Insufficient evidence.',
          evidence: [],
          confidence: 0.0,
        },
      };
    }

    // 2. Evidence Calculation via EvidenceEngine
    const { summary: calcSummary, evidence: calcEvidence, confidence } = EvidenceEngine.analyzeQueryResult(rows, intent, question);

    // 3. Visualization Selection Rules
    const q = question.toLowerCase();
    const intentName = intent?.intent || '';
    let vizType: 'line' | 'bar' | 'pie' | 'kpi' | 'table' = 'bar';

    if (intentName === 'sales_trend' || q.includes('monthly') || q.includes('trend') || q.includes('12 months')) {
      vizType = 'line';
    } else if (rows.length === 1) {
      vizType = 'kpi';
    } else if (intentName === 'top_products' || intentName === 'regional_analysis' || intentName === 'category_analysis' || q.includes('region') || q.includes('top 5') || q.includes('category')) {
      vizType = 'bar';
    } else if (q.includes('distribution') || q.includes('pie')) {
      vizType = 'pie';
    } else if (columns.length > 4) {
      vizType = 'table';
    }

    const xAxis = columns[0] || '_id';
    const yAxis = columns.find((c) => c === 'revenue' || c === 'unitsSold') || columns[1] || 'revenue';

    let title = 'Sales Analytics Result';
    if (q.includes('monthly')) title = 'Monthly Revenue Trend';
    else if (q.includes('region')) title = 'Sales Distribution by Region';
    else if (q.includes('top 5') || q.includes('product')) title = 'Top Product Rankings';
    else if (q.includes('category')) title = 'Sales by Category';
    else if (q.includes('why') || q.includes('decrease') || q.includes('decline')) title = 'Root Cause & Decline Analysis';

    // 4. LLM Synthesis with Non-Causal & Anti-Hallucination Fallback
    let finalSummary = calcSummary;
    try {
      const userPrompt = `Question: "${question}"\nIntent: ${JSON.stringify(intent)}\nData Rows (first 10): ${JSON.stringify(rows.slice(0, 10))}\nEngine Summary: "${calcSummary}"`;
      const llmResult = await LLMService.getInstance().generateStructured<{ insight?: { summary?: string } }>(
        INSIGHT_AGENT_SYSTEM_PROMPT,
        userPrompt
      );

      if (llmResult && llmResult.insight && llmResult.insight.summary) {
        const llmSum = llmResult.insight.summary;
        // Verify non-causal language if RCA query
        if ((q.includes('why') || q.includes('decrease')) && (!llmSum.includes('possible contributing factor') && !llmSum.includes('largest observed decline') && !llmSum.includes('evidence suggests'))) {
          finalSummary = calcSummary;
        } else {
          finalSummary = llmSum;
        }
      }
    } catch (err) {
      finalSummary = calcSummary;
    }

    trace.push({
      agentName: 'Insight + Visualization Agent',
      action: 'Evidence Synthesis & Chart Selection',
      status: 'completed',
      details: { visualizationType: vizType, evidenceCount: calcEvidence.length },
      durationMs: Date.now() - startTime,
    });

    return {
      visualization: {
        type: vizType,
        title,
        xAxis,
        yAxis,
      },
      insight: {
        summary: finalSummary,
        evidence: calcEvidence,
        confidence,
      },
    };
  }
}
