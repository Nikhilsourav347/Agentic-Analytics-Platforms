import type { MCPClient } from '../core/context.js';
import type { MCPExecuteQueryResponse, MCPGetSchemaResponse } from './schemas/mcpSchemas.js';

/**
 * Caches the schema and successful query results. The schema read samples 50 documents and two
 * date lookups per collection, and the sales data only changes when it is reseeded, so repeated
 * questions and every run's schema discovery can be served from memory.
 *
 * Only successful, non-empty responses are cached. Entries expire after `ttlMs`.
 */
export class CachingMCPClient implements MCPClient {
  private schema?: { value: MCPGetSchemaResponse; expires: number };
  private results = new Map<string, { value: MCPExecuteQueryResponse; expires: number }>();

  constructor(
    private readonly inner: MCPClient,
    private readonly ttlMs: number,
    private readonly maxEntries = 200
  ) {}

  public async getSchema(): Promise<MCPGetSchemaResponse> {
    const now = Date.now();
    if (this.ttlMs > 0 && this.schema && this.schema.expires > now) return { ...this.schema.value, cached: true };
    const value = await this.inner.getSchema();
    if (this.ttlMs > 0 && value.collections?.length) this.schema = { value, expires: now + this.ttlMs };
    return value;
  }

  public async executeQuery(collection: string, pipeline: any[]): Promise<MCPExecuteQueryResponse> {
    if (this.ttlMs <= 0) return this.inner.executeQuery(collection, pipeline);
    const key = `${collection}:${JSON.stringify(pipeline)}`;
    const now = Date.now();
    const hit = this.results.get(key);
    if (hit && hit.expires > now) {
      // Refresh recency so frequently asked questions stay cached.
      this.results.delete(key);
      this.results.set(key, hit);
      return { ...hit.value, cached: true };
    }
    const value = await this.inner.executeQuery(collection, pipeline);
    if (value.success && (value.rows?.length ?? value.data?.length ?? 0) > 0) {
      this.results.set(key, { value, expires: now + this.ttlMs });
      while (this.results.size > this.maxEntries) {
        const oldest = this.results.keys().next().value;
        if (oldest === undefined) break;
        this.results.delete(oldest);
      }
    }
    return value;
  }

  public clear(): void {
    this.schema = undefined;
    this.results.clear();
  }
}
