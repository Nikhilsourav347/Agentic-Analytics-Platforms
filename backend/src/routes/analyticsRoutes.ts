import { Router, Request, Response } from 'express';
import { OrchestratorAgent } from '../agents/orchestrator/orchestratorAgent.js';
import { MCPServer } from '../mcp/server/mcpServer.js';
import { AuditLogger } from '../security/auditLogger.js';

export const analyticsRouter = Router();

analyticsRouter.post('/query', async (req: Request, res: Response) => {
  const requestId = `REQ-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const { question, sessionId = 'demo-session' } = req.body;

  if (!question || typeof question !== 'string' || question.trim() === '') {
    return res.status(400).json({
      success: false,
      error: 'INVALID_QUESTION: A non-empty "question" string parameter is required.',
    });
  }

  try {
    const orchestratorResult = await OrchestratorAgent.process(question.trim(), sessionId);

    if (!orchestratorResult.success) {
      AuditLogger.log({
        requestId,
        timestamp: new Date().toISOString(),
        userQuestion: question,
        generatedPipeline: JSON.stringify(orchestratorResult.query?.pipeline || []),
        validationStatus: 'FAIL',
        rowsReturned: 0,
        durationMs: orchestratorResult.metrics?.totalDurationMs || 0,
      });

      return res.status(200).json({
        success: false,
        question,
        error: orchestratorResult.error,
        trace: orchestratorResult.trace,
      });
    }

    AuditLogger.log({
      requestId,
      timestamp: new Date().toISOString(),
      userQuestion: question,
      generatedPipeline: JSON.stringify(orchestratorResult.query?.pipeline || []),
      validationStatus: 'PASS',
      rowsReturned: orchestratorResult.data?.rowCount || orchestratorResult.data?.rows?.length || 0,
      durationMs: orchestratorResult.metrics?.totalDurationMs || 0,
    });

    return res.json({
      success: true,
      question,
      intent: orchestratorResult.intent,
      query: orchestratorResult.query,
      data: orchestratorResult.data,
      visualization: orchestratorResult.visualization,
      insight: orchestratorResult.insight,
      metrics: orchestratorResult.metrics,
      execution: orchestratorResult.execution,
      trace: orchestratorResult.trace,
    });
  } catch (err: any) {
    console.error(`❌ Request ${requestId} failed:`, err);

    return res.status(500).json({
      success: false,
      question,
      error: err.message || 'An error occurred while processing your business question.',
    });
  }
});

analyticsRouter.get('/schema', async (_req: Request, res: Response) => {
  try {
    const mcpServer = MCPServer.getInstance();
    const schema = await mcpServer.callTool('get_schema');
    return res.json(schema);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

analyticsRouter.get('/audit-logs', (_req: Request, res: Response) => {
  return res.json({ success: true, logs: AuditLogger.getLogs() });
});
