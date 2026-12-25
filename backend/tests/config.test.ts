import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';

describe('loadConfig', () => {
  it('defaults to the three local models with role-specific contexts', () => {
    const config = loadConfig({});
    expect(config.llm.provider).toBe('ollama');
    expect(config.offlineMode).toBe(true);
    expect(config.llm.enabled).toBe(true);
    expect(config.llm.models).toEqual({
      orchestrator: { model: 'insightai-orchestrator:1.5b', context: 2048 },
      query: { model: 'insightai-query:1.5b', context: 2048 },
      insights: { model: 'insightai-insights:1.5b', context: 4096 },
    });
  });

  it('supports explicit execution mode and keeps the legacy flag', () => {
    expect(loadConfig({ EXECUTION_MODE: 'multi-agent', FAST_PATH: 'true' }).fastPath).toBe(false);
    expect(loadConfig({ FAST_PATH: 'false' }).fastPath).toBe(false);
    expect(loadConfig({ LLM_PROVIDER: 'none' }).llm.enabled).toBe(false);
  });

  it('refuses remote inference and remote MongoDB in offline mode', () => {
    expect(() => loadConfig({ OLLAMA_BASE_URL: 'http://example.org:11434' })).toThrow(/OLLAMA_BASE_URL/);
    expect(() => loadConfig({ LLM_PROVIDER: 'groq' })).toThrow(/LLM_PROVIDER/);
    expect(() => loadConfig({ QUERY_MODEL: 'test:cloud' })).toThrow(/local Ollama/);
    expect(() => loadConfig({ MONGODB_URI: 'mongodb+srv://example.org/demo' })).toThrow(/MONGODB_URI/);
  });

  it('supports host Ollama and MongoDB in Docker', () => {
    const config = loadConfig({ OLLAMA_BASE_URL: 'http://host.docker.internal:11434', MONGODB_URI: 'mongodb://mongo:27017/demo' });
    expect(config.dbName).toBe('demo');
    expect(config.llm.baseUrl).toBe('http://host.docker.internal:11434');
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });
});
