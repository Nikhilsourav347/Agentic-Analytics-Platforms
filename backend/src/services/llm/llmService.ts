import { createHash } from 'node:crypto';
import { z } from 'zod';
import { getConfig, LLMConfig, LLMRole } from '../../config/env.js';
import { Tracer } from '../../observability/tracer.js';
import {
  ChatMessage,
  LLMError,
  LLMProvider,
  TokenUsage,
} from './provider.js';
import { LocalModelStatus, OllamaProvider } from './ollamaProvider.js';

export interface GenerateObjectOptions<T> {
  /** Short name for logs and traces, e.g. "intent-classification". */
  label: string;
  system: string;
  user: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  /**
   * Cache the raw reply for identical prompts (default true). Turn off when the reply is only
   * known to be good after a later check, for example a query that must still pass the guardian.
   */
  cacheable?: boolean;
  role?: LLMRole;
  format?: Record<string, unknown>;
}

export type LLMResult<T> =
  | {
      ok: true;
      data: T;
      cached: boolean;
      usage: TokenUsage;
      latencyMs: number;
      /** Model calls spent on this result (2 when a correction retry was needed). */
      attempts: number;
    }
  | { ok: false; error: LLMError };

export function buildProvider(config: LLMConfig, fetchImpl?: typeof fetch): LLMProvider | undefined {
  return config.enabled ? new OllamaProvider(config, fetchImpl) : undefined;
}

interface CacheEntry {
  content: string;
  expires: number;
}

/**
 * Process-wide LLM access: owns the provider and the response cache.
 * Each request gets its own LLMClient (call budget + tracing) via createClient().
 */
export class LLMService {
  private cache = new Map<string, CacheEntry>();
  private static readonly MAX_CACHE_ENTRIES = 200;

  constructor(
    public readonly provider: LLMProvider | undefined,
    public readonly config: LLMConfig
  ) {}

  public get enabled(): boolean {
    return !!this.provider;
  }

  public get providerName(): string {
    return this.config.provider;
  }

  public get modelName(): string | undefined {
    return this.provider?.model ?? this.config.model;
  }

  public createClient(tracer?: Tracer, maxCalls = this.config.maxCallsPerRequest): LLMClient {
    return new LLMClient(this, tracer, maxCalls);
  }

  public async status(): Promise<{
    provider: string;
    model?: string;
    enabled: boolean;
    reachable: boolean;
    error?: string;
    models?: LocalModelStatus[];
  }> {
    if (!this.provider) {
      return {
        provider: this.config.provider,
        model: this.config.model,
        enabled: false,
        reachable: false,
        error: this.config.disabledReason,
      };
    }
    if (this.provider instanceof OllamaProvider) {
      return { provider: 'ollama', enabled: true, ...await this.provider.status() };
    }
    const ping = await this.provider.ping();
    return {
      provider: this.config.provider,
      model: this.provider.model,
      enabled: true,
      reachable: ping.ok,
      error: ping.error,
    };
  }

  public cacheKey(messages: ChatMessage[], modelOverride?: string): string {
    const model = modelOverride ?? this.provider?.model ?? '';
    return createHash('sha256').update(`${this.config.provider}|${model}|${JSON.stringify(messages)}`).digest('hex');
  }

  public cacheGet(key: string): string | undefined {
    if (this.config.cacheTtlMs <= 0) return undefined;
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (entry.expires < Date.now()) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.content;
  }

  public cacheSet(key: string, content: string): void {
    if (this.config.cacheTtlMs <= 0) return;
    this.cache.set(key, { content, expires: Date.now() + this.config.cacheTtlMs });
    if (this.cache.size > LLMService.MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
  }

  public clearCache(): void {
    this.cache.clear();
  }
}

/** Per-request handle: enforces the call budget and reports usage to the tracer. */
export class LLMClient {
  private callsMade = 0;

  constructor(
    private readonly service: LLMService,
    private readonly tracer: Tracer | undefined,
    private readonly maxCalls: number
  ) {}

  public get enabled(): boolean {
    return this.service.enabled;
  }

  public get calls(): number {
    return this.callsMade;
  }

  public get provider(): string {
    return this.service.providerName;
  }

  public get model(): string | undefined {
    return this.service.modelName;
  }

  /**
   * Ask the model for a JSON object that satisfies `schema`.
   * Never throws: failures come back as { ok: false, error } so the caller decides what to do
   * (repair, fallback, or fail the request).
   */
  public async generateObject<T>(opts: GenerateObjectOptions<T>): Promise<LLMResult<T>> {
    const provider = this.service.provider;
    if (!provider) {
      return {
        ok: false,
        error: new LLMError('disabled', this.service.config.disabledReason ?? 'LLM is disabled'),
      };
    }

    const messages: ChatMessage[] = [
      { role: 'system', content: opts.system },
      { role: 'user', content: opts.user },
    ];

    const cacheable = opts.cacheable ?? true;
    const role = opts.role ?? 'orchestrator';
    const model = this.service.config.models[role].model;
    const first = await this.call(provider, messages, { useCache: cacheable, model, role, format: opts.format });
    if (!first.ok) return first;
    let totalUsage = first.usage;
    let latencyMs = first.latencyMs;

    const parsed = this.parse(first.content, opts.schema);
    if (!first.cached) this.tracer?.recordLLMValidation(first.content, parsed.ok);
    if (parsed.ok) {
      if (cacheable) this.service.cacheSet(this.service.cacheKey(messages, model), first.content);
      return { ok: true, data: parsed.data, cached: first.cached, usage: totalUsage, latencyMs, attempts: 1 };
    }

    // One corrective retry that shows the model its own invalid output and the exact problem.
    const retryMessages: ChatMessage[] = [
      ...messages,
      { role: 'assistant', content: first.content.slice(0, 360) },
      {
        role: 'user',
        content: `Your previous reply was rejected: ${parsed.error.message}\nReply again with a single valid JSON object only, no markdown or commentary.`,
      },
    ];
    const second = await this.call(provider, retryMessages, { useCache: false, model, role, format: opts.format });
    if (!second.ok) return { ok: false, error: parsed.error };
    totalUsage = {
      promptTokens: totalUsage.promptTokens + second.usage.promptTokens,
      completionTokens: totalUsage.completionTokens + second.usage.completionTokens,
    };
    latencyMs += second.latencyMs;

    const reparsed = this.parse(second.content, opts.schema);
    this.tracer?.recordLLMValidation(second.content, reparsed.ok);
    if (!reparsed.ok) return reparsed;
    // Cache under the original prompt so an identical question skips both calls next time.
    if (cacheable) this.service.cacheSet(this.service.cacheKey(messages, model), second.content);
    return { ok: true, data: reparsed.data, cached: false, usage: totalUsage, latencyMs, attempts: 2 };
  }

  private async call(
    provider: LLMProvider,
    messages: ChatMessage[],
    opts: { useCache?: boolean; model?: string; role?: LLMRole; format?: Record<string, unknown> } = {}
  ): Promise<
    | { ok: true; content: string; usage: TokenUsage; latencyMs: number; cached: boolean }
    | { ok: false; error: LLMError }
  > {
    const useCache = opts.useCache ?? true;
    const key = this.service.cacheKey(messages, opts.model);

    if (useCache) {
      const hit = this.service.cacheGet(key);
      if (hit !== undefined) {
        this.tracer?.recordLLM({
          cached: true,
          promptTokens: 0,
          completionTokens: 0,
          latencyMs: 0,
          provider: this.provider,
          model: opts.model ?? provider.model,
        });
        return { ok: true, content: hit, usage: { promptTokens: 0, completionTokens: 0 }, latencyMs: 0, cached: true };
      }
    }

    if (this.callsMade >= this.maxCalls) {
      return {
        ok: false,
        error: new LLMError('budget', `LLM call budget of ${this.maxCalls} per request is used up`),
      };
    }
    this.callsMade++;

    try {
      const response = await provider.chat({ messages, json: true, role: opts.role, format: opts.format, temperature: 0 });
      this.tracer?.recordLLM({
        cached: false,
        promptTokens: response.usage.promptTokens,
        completionTokens: response.usage.completionTokens,
        latencyMs: response.latencyMs,
        provider: this.provider,
        model: response.model,
      });
      return {
        ok: true,
        content: response.content,
        usage: response.usage,
        latencyMs: response.latencyMs,
        cached: false,
      };
    } catch (err: any) {
      const error = err instanceof LLMError ? err : new LLMError('network', err?.message ?? String(err));
      return { ok: false, error };
    }
  }

  private parse<T>(content: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): { ok: true; data: T } | { ok: false; error: LLMError } {
    let json: unknown;
    try {
      json = JSON.parse(extractJson(content));
    } catch (err: any) {
      return { ok: false, error: new LLMError('parse', `Reply was not valid JSON (${err.message})`) };
    }
    const result = schema.safeParse(json);
    if (!result.success) {
      const issues = result.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ');
      return { ok: false, error: new LLMError('validation', `Reply did not match the expected shape: ${issues}`) };
    }
    return { ok: true, data: result.data };
  }
}

/** Strip markdown fences and surrounding prose, keeping the outermost JSON object. */
export function extractJson(text: string): string {
  let cleaned = text.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) cleaned = fenced[1].trim();
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first !== -1 && last > first) cleaned = cleaned.slice(first, last + 1);
  return cleaned;
}

let instance: LLMService | undefined;

export function getLLMService(): LLMService {
  if (!instance) {
    const config = getConfig().llm;
    instance = new LLMService(buildProvider(config), config);
  }
  return instance;
}

/** For tests: replace or clear the shared service. */
export function setLLMService(service: LLMService | undefined): void {
  instance = service;
}
