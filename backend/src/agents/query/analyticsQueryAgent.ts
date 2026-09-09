import { MCPServer } from '../../mcp/server/mcpServer.js';
import { QueryGuardian } from '../../security/queryGuardian.js';
import { LLMService } from '../../services/llm/llmService.js';
import { QUERY_AGENT_SYSTEM_PROMPT, QUERY_AGENT_REPAIR_PROMPT } from '../../prompts/query-agent.prompt.js';
import { FallbackHandler } from '../../utils/fallbackHandler.js';

export interface AnalyticsQueryAgentInput {
  question: string;
  intent?: any;
  schema?: any;
}

export interface AnalyticsQueryAgentResponse {
  success: boolean;
  collection: string;
  pipeline: any[];
  explanation: string;
  data?: {
    columns: string[];
    rows: Record<string, any>[];
    rowCount?: number;
    executionTimeMs?: number;
  };
  error?: string;
  violations?: string[];
  repaired?: boolean;
}

export class AnalyticsQueryAgent {
  public static async execute(input: AnalyticsQueryAgentInput): Promise<AnalyticsQueryAgentResponse> {
    const question = input.question;
    const intent = input.intent || {};

    // 1. Fetch schema if not supplied
    let schema = input.schema;
    if (!schema) {
      try {
        const mcpServer = MCPServer.getInstance();
        schema = await mcpServer.callTool('get_schema');
      } catch (err) {
        schema = { collections: [{ name: 'sales', fields: ['date', 'region', 'product', 'category', 'revenue', 'unitsSold', 'customerSegment'] }] };
      }
    }

    let collection = 'sales';
    let pipeline: any[] = [];
    let explanation = '';
    let isRepaired = false;

    // 2. Initial Generation via LLM with Fallback
    try {
      const userPrompt = `Question: "${question}"\nIntent: ${JSON.stringify(intent)}\nSchema: ${JSON.stringify(schema)}`;
      const llmResult = await LLMService.getInstance().generateStructured<{ collection?: string; pipeline?: any[]; explanation?: string }>(
        QUERY_AGENT_SYSTEM_PROMPT,
        userPrompt
      );

      if (llmResult && Array.isArray(llmResult.pipeline) && llmResult.pipeline.length > 0) {
        collection = llmResult.collection || 'sales';
        pipeline = llmResult.pipeline;
        explanation = llmResult.explanation || `Generated pipeline for: "${question}"`;
      }
    } catch (err) {
      // Fallback generator
      const fallback = FallbackHandler.getFallbackPlan(question);
      pipeline = fallback.pipeline;
      explanation = fallback.explanation;
    }

    if (!pipeline || pipeline.length === 0) {
      const fallback = FallbackHandler.getFallbackPlan(question);
      pipeline = fallback.pipeline;
      explanation = fallback.explanation;
    }

    // 3. Step 1: Query Guardian Validation
    let validation = QueryGuardian.validate(collection, pipeline);

    // 4. ONE Repair Attempt if Query Guardian Validation Fails
    if (!validation.valid) {
      console.warn(`⚠️ [AnalyticsQueryAgent] Query Guardian validation failed: ${validation.violations.join(' | ')}. Executing 1-time Repair...`);
      isRepaired = true;

      try {
        const repairPromptStr = QUERY_AGENT_REPAIR_PROMPT(question, schema, pipeline, validation.violations.join(' | '));
        const repairedLlm = await LLMService.getInstance().generateStructured<{ collection?: string; pipeline?: any[]; explanation?: string }>(
          QUERY_AGENT_SYSTEM_PROMPT,
          repairPromptStr
        );

        if (repairedLlm && Array.isArray(repairedLlm.pipeline) && repairedLlm.pipeline.length > 0) {
          pipeline = repairedLlm.pipeline;
          explanation = repairedLlm.explanation || `Repaired pipeline for: "${question}"`;
        } else {
          // Use deterministic fallback repair
          const fallback = FallbackHandler.getFallbackPlan(question);
          pipeline = fallback.pipeline;
          explanation = `Repaired via fallback: ${fallback.explanation}`;
        }
      } catch (err) {
        const fallback = FallbackHandler.getFallbackPlan(question);
        pipeline = fallback.pipeline;
        explanation = `Repaired via fallback: ${fallback.explanation}`;
      }

      // Re-validate after repair
      validation = QueryGuardian.validate(collection, pipeline);
      if (!validation.valid) {
        return {
          success: false,
          collection,
          pipeline,
          explanation: 'Query Guardian validation failed after repair attempt.',
          error: `SECURITY_REJECTION: ${validation.violations.join(' | ')}`,
          violations: validation.violations,
          repaired: isRepaired,
        };
      }
    }

    const safePipeline = validation.sanitizedPipeline || pipeline;

    // 5. Step 2: Execute Query via MCP
    const mcpServer = MCPServer.getInstance();
    let mcpResponse = await mcpServer.callTool('execute_query', {
      collection,
      pipeline: safePipeline,
    });

    // 6. ONE Repair Attempt if MCP Execution Fails
    if (!mcpResponse.success) {
      console.warn(`⚠️ [AnalyticsQueryAgent] MCP Execution failed: ${mcpResponse.error}. Executing 1-time Repair...`);
      isRepaired = true;

      try {
        const repairPromptStr = QUERY_AGENT_REPAIR_PROMPT(question, schema, safePipeline, mcpResponse.error || 'Execution Error');
        const repairedLlm = await LLMService.getInstance().generateStructured<{ collection?: string; pipeline?: any[]; explanation?: string }>(
          QUERY_AGENT_SYSTEM_PROMPT,
          repairPromptStr
        );

        if (repairedLlm && Array.isArray(repairedLlm.pipeline) && repairedLlm.pipeline.length > 0) {
          const repairedVal = QueryGuardian.validate(collection, repairedLlm.pipeline);
          if (repairedVal.valid) {
            pipeline = repairedVal.sanitizedPipeline || repairedLlm.pipeline;
            explanation = repairedLlm.explanation || `Repaired pipeline after execution error`;
            mcpResponse = await mcpServer.callTool('execute_query', { collection, pipeline });
          }
        }
      } catch (err) {
        // Fallback execution
        const fallback = FallbackHandler.getFallbackPlan(question);
        const fallbackVal = QueryGuardian.validate(collection, fallback.pipeline);
        if (fallbackVal.valid) {
          pipeline = fallbackVal.sanitizedPipeline || fallback.pipeline;
          explanation = `Repaired via fallback: ${fallback.explanation}`;
          mcpResponse = await mcpServer.callTool('execute_query', { collection, pipeline });
        }
      }

      if (!mcpResponse.success) {
        return {
          success: false,
          collection,
          pipeline,
          explanation: 'MCP Query execution failed after repair attempt.',
          error: mcpResponse.error || 'MCP_EXECUTION_FAILED',
          repaired: isRepaired,
        };
      }
    }

    // 7. Return Structured Successful Result
    const rows = mcpResponse.rows || mcpResponse.data || [];
    const columns = mcpResponse.columns || (rows.length > 0 ? Object.keys(rows[0]) : []);

    return {
      success: true,
      collection,
      pipeline: safePipeline,
      explanation,
      data: {
        columns,
        rows,
        rowCount: mcpResponse.rowCount ?? rows.length,
        executionTimeMs: mcpResponse.executionTimeMs ?? 0,
      },
      repaired: isRepaired,
    };
  }
}
