import { getDataset } from '../../src/config/dataset.js';
import { loadConfig } from '../../src/config/env.js';
import { MCPClient } from '../../src/core/context.js';
import { LLMService } from '../../src/services/llm/llmService.js';
import { ChatMessage, ChatRequest, ChatResponse, LLMProvider } from '../../src/services/llm/provider.js';

export type Responder = (messages: ChatMessage[], callIndex: number) => string | Error;

/** LLM provider that answers from a function, so tests control exactly what the "model" says. */
export class FakeProvider implements LLMProvider {
  public readonly name = 'fake';
  public readonly model = 'fake-model';
  public calls: ChatMessage[][] = [];

  constructor(private readonly responder: Responder) {}

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const index = this.calls.length;
    this.calls.push(request.messages);
    const out = this.responder(request.messages, index);
    if (out instanceof Error) throw out;
    return {
      content: out,
      usage: { promptTokens: 10, completionTokens: 5 },
      model: this.model,
      latencyMs: 3,
      retries: 0,
    };
  }

  async ping() {
    return { ok: true };
  }
}

export function testConfig(env: Record<string, string> = {}) {
  return loadConfig({ LLM_PROVIDER: 'none', ...env });
}

export function llmServiceWith(provider: LLMProvider | undefined, env: Record<string, string> = {}) {
  const config = loadConfig({
    LLM_PROVIDER: provider ? 'ollama' : 'none',
    LLM_CACHE_TTL_MS: '0',
    ...env,
  });
  return new LLMService(provider, config.llm);
}

export const SALES_ROWS_BY_MONTH = [
  { _id: '2026-07', revenue: 100000, unitsSold: 500 },
  { _id: '2026-08', revenue: 90000, unitsSold: 450 },
  { _id: '2026-09', revenue: 70000, unitsSold: 350 },
];

export class FakeMCP implements MCPClient {
  public executed: Array<{ collection: string; pipeline: any[] }> = [];

  constructor(private readonly rows: Record<string, any>[] = SALES_ROWS_BY_MONTH) {}

  async getSchema() {
    const dataset = getDataset();
    const collection = dataset.collections[dataset.primaryCollection];
    return {
      collections: [
        {
          name: dataset.primaryCollection,
          fields: collection.fields.map(({ name, type }) => ({ name, type })),
          dateRange: { field: collection.dateField ?? 'date', min: '2025-10-05T00:00:00.000Z', max: '2026-09-20T00:00:00.000Z' },
        },
      ],
    };
  }

  async executeQuery(collection: string, pipeline: any[]) {
    this.executed.push({ collection, pipeline });
    return {
      success: true,
      collection,
      rowCount: this.rows.length,
      columns: Object.keys(this.rows[0] ?? {}),
      rows: this.rows,
      data: this.rows,
      executionTimeMs: 4,
    };
  }
}
