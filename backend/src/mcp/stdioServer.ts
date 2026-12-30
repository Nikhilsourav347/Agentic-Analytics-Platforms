// stdout is reserved for the MCP protocol.
console.log = (...args: unknown[]) => console.error(...args);
console.info = console.log;

import '../config/registry.js';
import mongoose from 'mongoose';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { Actor, checkCredentials, getActor, idSchema, RequestError } from '../auth/accounts.js';
import { accessibleDatasets, authorizeDataset, assertDatasetAccess, withDatasetAccess } from '../auth/access.js';
import { getDataset } from '../config/dataset.js';
import { runAnalytics } from '../core/runAnalytics.js';
import { loadSavedDatasets, summarize } from '../services/datasets/datasetService.js';
import { describePipeline } from '../services/query/describePipeline.js';
import { MCPMongoTools } from './tools/mongoTools.js';
import { MongoService } from '../services/database/mongoService.js';

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] });
const failure = (message: string) => ({ ...text(message), isError: true });
const datasetId = idSchema.optional();

export function createMcpServer(login: Actor): McpServer {
  const server = new McpServer({ name: 'insightai-analytics', version: '1.0.0' });
  const handle = <T extends { datasetId?: string }>(fn: (input: T, actor: Actor) => Promise<unknown>, select = true) => async (input: T) => {
    try {
      const actor = await getActor(login._id);
      if (!actor || actor.credentialVersion !== login.credentialVersion) throw new RequestError(401, 'MCP account is disabled or its password changed.');
      if (!select) return text(await fn(input, actor));
      const dataset = await authorizeDataset(actor, input.datasetId);
      return await withDatasetAccess(actor, dataset, async () => {
        const result = await fn(input, actor);
        await assertDatasetAccess(dataset);
        return text(result);
      });
    } catch (err) { return failure(err instanceof RequestError ? err.message : 'The requested MCP operation could not be completed.'); }
  };
  const annotations = { readOnlyHint: true };

  server.registerTool('list_datasets', {
    title: 'List available datasets', description: 'List datasets accessible to this MCP account.', inputSchema: {}, annotations,
  }, handle(async (_input, actor) => Promise.all((await accessibleDatasets(actor)).map(summarize)), false));

  server.registerTool('get_schema', {
    title: 'Get dataset schema', description: 'Discover fields and date range for an authorized dataset.', inputSchema: { datasetId }, annotations,
  }, handle(async () => {
    const dataset = getDataset();
    return { dataset: { id: dataset.id, title: dataset.title }, ...await MCPMongoTools.getSchema() };
  }));

  server.registerTool('execute_query', {
    title: 'Execute read-only aggregation', description: 'Run a Guardian-validated pipeline on an authorized dataset.',
    inputSchema: { datasetId, collection: z.string(), pipeline: z.array(z.record(z.any())).min(1).max(10) }, annotations,
  }, handle(async ({ collection, pipeline }: { datasetId?: string; collection: string; pipeline: any[] }) => {
    const result = await MCPMongoTools.executeQuery(collection, pipeline);
    if (!result.success) throw new RequestError(400, result.error ?? 'Query failed.');
    const rows = result.rows ?? [];
    return { steps: describePipeline(pipeline), rowCount: rows.length, rows: rows.slice(0, 200), truncated: rows.length > 200, executionTimeMs: result.executionTimeMs };
  }));

  server.registerTool('ask_question', {
    title: 'Ask an analytics question', description: 'Ask about an authorized dataset, with optional follow-up context.',
    inputSchema: { datasetId, question: z.string().min(3).max(500), sessionId: z.string().max(64).optional() }, annotations,
  }, handle(async ({ question, sessionId }: { datasetId?: string; question: string; sessionId?: string }, actor) => {
    const answer = await runAnalytics({ question, sessionId: `mcp:${actor._id}:${sessionId ?? Date.now()}` });
    if (!answer.success) throw new RequestError(400, answer.error ?? 'Question could not be answered.');
    return { ...answer.insight, rows: answer.data?.rows.slice(0, 200), followUps: answer.followUps, modelCalls: answer.metrics.llmCalls };
  }));
  return server;
}

async function main() {
  const actor = await checkCredentials(process.env.MCP_USERNAME ?? '', process.env.MCP_PASSWORD ?? '');
  delete process.env.MCP_PASSWORD;
  if (!actor) throw new Error('Set MCP_USERNAME and MCP_PASSWORD for an enabled local InsightAI account.');
  await loadSavedDatasets();
  const server = createMcpServer(actor);
  await server.connect(new StdioServerTransport());
  const shutdown = async () => {
    await server.close().catch(() => undefined);
    await MongoService.getInstance().closeAtlas().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
  };
  process.stdin.on('close', shutdown);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (require.main === module) void main().catch(async (err) => {
  console.error(err.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
