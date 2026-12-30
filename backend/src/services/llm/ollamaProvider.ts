import { LLMConfig, LLMRole } from '../../config/env.js';
import { ChatRequest, ChatResponse, LLMError, LLMProvider } from './provider.js';
import { recordModelTelemetry } from './telemetry.js';

type ModelTag = { name?: string; model?: string; size?: number; size_vram?: number; context_length?: number;
  remote_model?: string; remote_host?: string; details?: { format?: string; quantization_level?: string } };
export interface LocalModelStatus {
  role: LLMRole;
  model: string;
  available: boolean;
  context: number;
  size?: number;
  quantization?: string;
  processor?: 'CPU' | 'GPU' | 'CPU/GPU';
  loadedContext?: number;
  lastInferenceMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  cpuFallback?: boolean;
}

export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';
  readonly model: string;
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;
  private retainedModel?: string;
  private timings = new Map<LLMRole, Pick<LocalModelStatus, 'lastInferenceMs' | 'promptTokens' | 'completionTokens' | 'cpuFallback'>>();
  private inventory?: { expires: number; loading: Promise<ModelTag[]> };

  constructor(private readonly config: LLMConfig, private readonly fetchImpl: typeof fetch = fetch) {
    this.model = config.models.orchestrator.model;
  }

  async ping() {
    const { reachable, error } = await this.status();
    return { ok: reachable, error };
  }

  async status(): Promise<{ reachable: boolean; error?: string; models: LocalModelStatus[] }> {
    let tags: ModelTag[] = [];
    let running: ModelTag[] = [];
    let error: string | undefined;
    try {
      [tags, running] = await Promise.all([
        this.tags(),
        this.request<{ models: ModelTag[] }>('/api/ps', 2000).then((r) => r.models).catch(() => []),
      ]);
    } catch (err) {
      error = (err as Error).message;
    }
    const models = (Object.keys(this.config.models) as LLMRole[]).map((role) => {
      const { model, context } = this.config.models[role];
      const tag = this.localTag(tags, model);
      const loaded = running.find((m) => (m.name ?? m.model) === model);
      let processor: LocalModelStatus['processor'];
      if (loaded?.size && typeof loaded.size_vram === 'number') {
        processor = loaded.size_vram === 0 ? 'CPU' : loaded.size_vram >= loaded.size ? 'GPU' : 'CPU/GPU';
      }
      return {
        role, model, context, available: !!tag, size: tag?.size, quantization: tag?.details?.quantization_level,
        processor, loadedContext: loaded?.context_length, ...this.timings.get(role),
      };
    });
    return { reachable: !error, error, models };
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    if (this.pending >= this.config.maxQueue + 1) {
      throw new LLMError('rate_limit', 'The local inference queue is full. Try again after the current analysis.');
    }
    this.pending++;
    const deadline = Date.now() + this.config.timeoutMs;
    const job = this.tail.then(() => this.infer(request, deadline));
    this.tail = job.then(() => undefined, () => undefined);
    try {
      return await job;
    } finally {
      this.pending--;
    }
  }

  private async infer(request: ChatRequest, deadline: number): Promise<ChatResponse> {
    const role = request.role ?? 'orchestrator';
    const { model, context } = this.config.models[role];
    const remaining = () => {
      const ms = deadline - Date.now();
      if (ms <= 0) throw new LLMError('timeout', 'Local inference exceeded its time limit, including time spent waiting in the queue.');
      return ms;
    };
    remaining();
    if (!this.localTag(await this.tags(), model)) {
      throw new LLMError('missing_model', `Local GGUF model "${model}" is unavailable. Check ollama list and the configured tag.`);
    }
    if (this.retainedModel && this.retainedModel !== model) {
      await this.request('/api/generate', Math.min(remaining(), 5000), { model: this.retainedModel, stream: false, keep_alive: 0 });
      this.retainedModel = undefined;
    }

    const maxTokens = role === 'query' ? 512 : 320;
    const started = performance.now();
    const send = (cpu: boolean) => this.request<{
      message?: { content?: string }; prompt_eval_count?: number; eval_count?: number;
      done_reason?: string; total_duration?: number;
    }>('/api/chat', remaining(), {
      model,
      messages: request.messages,
      stream: false,
      ...(request.json ? { format: request.format ?? 'json' } : {}),
      keep_alive: cpu || this.config.keepAlive === '0' ? 0 : this.config.keepAlive,
      options: { temperature: request.temperature ?? 0, num_ctx: context, num_predict: maxTokens, ...(cpu ? { num_gpu: 0 } : {}) },
    });

    let cpuFallback = false;
    if (this.config.keepAlive !== '0') this.retainedModel = model;
    const reply = await send(false).catch(async (error: unknown) => {
      if (!(error instanceof LLMError) || error.kind !== 'out_of_memory' || !this.config.cpuFallback) throw error;
      await this.request('/api/generate', Math.min(remaining(), 5000), { model, stream: false, keep_alive: 0 }).catch(() => undefined);
      this.retainedModel = undefined;
      cpuFallback = true;
      return send(true);
    });
    const usage = { promptTokens: reply.prompt_eval_count ?? 0, completionTokens: reply.eval_count ?? 0 };
    const latencyMs = Math.round(performance.now() - started);
    this.timings.set(role, {
      lastInferenceMs: typeof reply.total_duration === 'number' ? Math.round(reply.total_duration / 1e6) : latencyMs,
      ...usage, cpuFallback,
    });
    if (reply.done_reason === 'length' || usage.promptTokens + usage.completionTokens >= context) {
      void recordModelTelemetry({ role, model, success: false, fallback: false, latencyMs, ...usage, cpuFallback });
      throw new LLMError('context', `The ${role} reply reached its context or output limit. Shorten the question or increase the agent context.`);
    }
    if (typeof reply.message?.content !== 'string') {
      void recordModelTelemetry({ role, model, success: false, fallback: false, latencyMs, ...usage, cpuFallback });
      throw new LLMError('parse', 'Ollama returned no message content.');
    }
    void recordModelTelemetry({ role, model, success: true, fallback: false, latencyMs, ...usage, cpuFallback });
    return { content: reply.message.content, usage, model, latencyMs, retries: cpuFallback ? 1 : 0 };
  }

  private localTag(tags: ModelTag[], name: string) {
    return tags.find((m) => (m.name ?? m.model) === name && m.details?.format === 'gguf' &&
      typeof m.size === 'number' && m.size > 0 && !m.remote_host && !m.remote_model);
  }

  private tags(): Promise<ModelTag[]> {
    if (this.inventory && this.inventory.expires > Date.now()) return this.inventory.loading;
    const loading = this.request<{ models: ModelTag[] }>('/api/tags', 2500).then((reply) => {
      if (!Array.isArray(reply.models)) throw new LLMError('parse', 'Ollama returned an invalid model inventory.');
      return reply.models;
    }).catch((err) => {
      if (this.inventory?.loading === loading) this.inventory = undefined;
      throw err;
    });
    this.inventory = { expires: Date.now() + 5000, loading };
    return loading;
  }

  private async request<T>(path: string, timeout: number, body?: object): Promise<T> {
    const signal = AbortSignal.timeout(timeout);
    try {
      const response = await this.fetchImpl(this.config.baseUrl + path, {
        signal, redirect: 'error',
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = String(data?.error ?? '').slice(0, 250);
        if (response.status === 404) throw new LLMError('missing_model', 'Ollama could not find the local model. Check ollama list.', 404);
        if (/out of memory|requires more system memory|unable to allocate|failed to allocate/i.test(detail)) {
          throw new LLMError('out_of_memory', 'Ollama could not allocate model memory. Free GPU/RAM or reduce the context size.', response.status);
        }
        throw new LLMError('http', `Ollama returned HTTP ${response.status}. ${detail}`, response.status);
      }
      return data as T;
    } catch (err) {
      if (signal.aborted) throw new LLMError('timeout', 'Ollama timed out. Check its status or increase LLM_TIMEOUT_MS.');
      if (err instanceof LLMError) throw err;
      throw new LLMError('network', 'Cannot reach local Ollama. Start Ollama and check OLLAMA_BASE_URL.');
    }
  }
}
