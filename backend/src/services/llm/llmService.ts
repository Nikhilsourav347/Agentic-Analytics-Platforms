export class LLMService {
  private static instance: LLMService;
  private ollamaUrl: string;
  private modelName: string;

  private constructor() {
    this.ollamaUrl = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
    this.modelName = process.env.LLM_MODEL || 'qwen2.5:3b';
  }

  public static getInstance(): LLMService {
    if (!LLMService.instance) {
      LLMService.instance = new LLMService();
    }
    return LLMService.instance;
  }

  public getModelName(): string {
    return process.env.LLM_MODEL || this.modelName;
  }

  public getOllamaUrl(): string {
    return process.env.OLLAMA_URL || this.ollamaUrl;
  }

  public async testConnection(): Promise<{ connected: boolean; model: string; modelsAvailable: string[]; error?: string }> {
    try {
      const url = this.getOllamaUrl();
      const model = this.getModelName();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${url}/api/tags`, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        return { connected: false, model, modelsAvailable: [], error: `Ollama status: ${res.statusText}` };
      }

      const data = await res.json() as { models?: Array<{ name: string; model?: string }> };
      const available = (data.models || []).map(m => m.name || m.model || '');
      const isTargetLoaded = available.some(name => name.toLowerCase().includes(model.toLowerCase()));

      return {
        connected: isTargetLoaded,
        model,
        modelsAvailable: available,
        error: isTargetLoaded ? undefined : `Model ${model} not found in available models: ${available.join(', ')}`,
      };
    } catch (err: any) {
      return { connected: false, model: this.getModelName(), modelsAvailable: [], error: err.message };
    }
  }

  public async generate(systemPrompt: string, userPrompt: string): Promise<string> {
    const timeoutMs = process.env.LLM_TIMEOUT_MS ? parseInt(process.env.LLM_TIMEOUT_MS, 10) : 30000;
    const model = this.getModelName();
    const url = this.getOllamaUrl();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${url}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          system: systemPrompt,
          prompt: userPrompt,
          stream: false,
          options: {
            temperature: 0.1,
          },
        }),
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Ollama API error (${response.status} ${response.statusText}) for model ${model}`);
      }

      const data = await response.json();
      return data.response || '';
    } catch (err: any) {
      clearTimeout(timeoutId);
      throw err;
    }
  }

  public async generateStructured<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
    try {
      const rawOutput = await this.generate(systemPrompt, userPrompt);
      const cleaned = this.extractJsonString(rawOutput);
      return JSON.parse(cleaned) as T;
    } catch (err: any) {
      // If connection refused, offline, or timed out, fallback immediately without retrying
      if (
        err.name === 'AbortError' ||
        err.code === 'ECONNREFUSED' ||
        err.message?.includes('fetch failed') ||
        err.message?.includes('ECONNREFUSED')
      ) {
        return null;
      }
      // Retry once max with strict JSON prompt
      try {
        const strictPrompt = `${userPrompt}\n\nSTRICT REQUIREMENT: Respond strictly with a single valid JSON object. Do not include markdown code block formatting or notes.`;
        const rawOutput = await this.generate(systemPrompt, strictPrompt);
        const cleaned = this.extractJsonString(rawOutput);
        return JSON.parse(cleaned) as T;
      } catch (retryErr) {
        return null;
      }
    }
  }

  private extractJsonString(text: string): string {
    let cleaned = text.trim();
    if (cleaned.includes('```json')) {
      cleaned = cleaned.split('```json')[1].split('```')[0].trim();
    } else if (cleaned.includes('```')) {
      cleaned = cleaned.split('```')[1].split('```')[0].trim();
    }

    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }
    return cleaned;
  }
}
