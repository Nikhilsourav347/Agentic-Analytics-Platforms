import { AppConfig, getConfig } from '../config/env.js';
import { DatasetConfig, getDataset, onDatasetChange } from '../config/dataset.js';
import { MCPServer } from '../mcp/server/mcpServer.js';
import { CachingMCPClient } from '../mcp/cachingClient.js';
import { MCPExecuteQueryResponse, MCPGetSchemaResponse } from '../mcp/schemas/mcpSchemas.js';
import { assertDatasetAccess } from '../auth/access.js';
import { newRunId, Tracer } from '../observability/tracer.js';
import { getLLMService, LLMClient, LLMService } from '../services/llm/llmService.js';
import { SessionManager } from '../services/session/sessionManager.js';

/** The data boundary the agents use. Swap the implementation to move to a real MCP transport. */
export interface MCPClient {
  getSchema(): Promise<MCPGetSchemaResponse>;
  executeQuery(collection: string, pipeline: any[]): Promise<MCPExecuteQueryResponse>;
}

/** Calls the tool registry inside this process. */
export class InProcessMCPClient implements MCPClient {
  public getSchema(): Promise<MCPGetSchemaResponse> {
    return MCPServer.getInstance().callTool('get_schema');
  }

  public executeQuery(collection: string, pipeline: any[]): Promise<MCPExecuteQueryResponse> {
    return MCPServer.getInstance().callTool('execute_query', { collection, pipeline });
  }
}

let sharedClients = new WeakMap<DatasetConfig, { client: CachingMCPClient; ttlMs: number }>();

// Cached schema and rows belong to one dataset; drop them when the active dataset changes.
onDatasetChange(() => { sharedClients = new WeakMap(); });

/** The process-wide data client: in-process MCP tools behind the schema/result cache. */
export function defaultMCPClient(config: AppConfig = getConfig(), dataset = getDataset()): CachingMCPClient {
  let shared = sharedClients.get(dataset);
  if (!shared || shared.ttlMs !== config.resultCacheTtlMs) {
    shared = { client: new CachingMCPClient(new InProcessMCPClient(), config.resultCacheTtlMs), ttlMs: config.resultCacheTtlMs };
    sharedClients.set(dataset, shared);
  }
  return shared.client;
}

/** Wraps any MCPClient so every tool call shows up as a measured trace step. */
export class TracedMCPClient implements MCPClient {
  constructor(
    private readonly inner: MCPClient,
    private readonly tracer: Tracer
  ) {}

  public getSchema(): Promise<MCPGetSchemaResponse> {
    return this.tracer.step({ agent: 'MCP Server', action: 'Discover schema', tool: 'get_schema' }, async (step) => {
      step.setSource('tool');
      await assertDatasetAccess(getDataset());
      const schema = await this.inner.getSchema();
      if (schema.cached) step.setSource('cache');
      step.detail({ collections: schema.collections?.map((c) => c.name) ?? [], cached: !!schema.cached });
      return schema;
    });
  }

  public executeQuery(collection: string, pipeline: any[]): Promise<MCPExecuteQueryResponse> {
    return this.tracer.step(
      { agent: 'MCP Server', action: 'Execute aggregation', tool: 'execute_query' },
      async (step) => {
        step.setSource('tool');
        await assertDatasetAccess(getDataset());
        const response = await this.inner.executeQuery(collection, pipeline);
        if (response.cached) step.setSource('cache');
        step.detail({
          collection,
          stages: pipeline.map((s) => Object.keys(s)[0]),
          rowCount: response.rowCount ?? response.rows?.length ?? 0,
          // A cache hit did not touch MongoDB.
          mongoExecutionTimeMs: response.cached ? 0 : response.executionTimeMs ?? 0,
          cached: !!response.cached,
        });
        if (!response.success) step.fail(response.error ?? 'MCP execution failed');
        return response;
      }
    );
  }
}

export interface RunContext {
  runId: string;
  sessionId: string;
  question: string;
  tracer: Tracer;
  llm: LLMClient;
  mcp: MCPClient;
  dataset: DatasetConfig;
  config: AppConfig;
  sessions: SessionManager;
}

/** Every agent implements this. Agents get everything they need through the context. */
export interface Agent<I, O> {
  readonly name: string;
  run(input: I, ctx: RunContext): Promise<O>;
}

export interface RunDependencies {
  mcp?: MCPClient;
  llm?: LLMService;
  dataset?: DatasetConfig;
  config?: AppConfig;
  sessions?: SessionManager;
}

export function createRunContext(
  params: { question: string; sessionId: string; runId?: string },
  deps: RunDependencies = {}
): RunContext {
  const runId = params.runId ?? newRunId();
  const tracer = new Tracer(runId, { question: params.question, sessionId: params.sessionId });
  const llmService = deps.llm ?? getLLMService();
  const config = deps.config ?? getConfig();
  const dataset = deps.dataset ?? getDataset();
  return {
    runId,
    sessionId: `${dataset.id}:${params.sessionId}`,
    question: params.question,
    tracer,
    llm: llmService.createClient(tracer),
    mcp: new TracedMCPClient(deps.mcp ?? defaultMCPClient(config, dataset), tracer),
    dataset,
    config,
    sessions: deps.sessions ?? SessionManager.getInstance(),
  };
}
