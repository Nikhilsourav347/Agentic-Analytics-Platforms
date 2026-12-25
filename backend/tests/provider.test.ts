import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { OllamaProvider } from '../src/services/llm/ollamaProvider.js';

const config = loadConfig({}).llm;
const tags = Object.values(config.models).map(({ model }) => ({ name: model, size: 986000000, details: { format: 'gguf' } }));
const response = () => Response.json({ message: { content: '{"valid":true}' }, prompt_eval_count: 40, eval_count: 8 });
const messages = [{ role: 'user' as const, content: 'Test' }];

describe('OllamaProvider', () => {
  it('uses native structured chat and routes requests by role', async () => {
    const requests: any[] = [];
    const provider = new OllamaProvider(config, async (url, init) => {
      if (String(url).endsWith('/api/tags')) return Response.json({ models: tags });
      requests.push(JSON.parse(String(init?.body)));
      expect(init?.redirect).toBe('error');
      return response();
    });
    await provider.chat({ role: 'orchestrator', messages, json: true });
    await provider.chat({ role: 'query', messages, json: true });
    const reply = await provider.chat({ role: 'insights', messages, json: true });
    expect(requests.map((request) => request.model)).toEqual(tags.map((tag) => tag.name));
    expect(requests.map((request) => request.options.num_ctx)).toEqual([2048, 2048, 4096]);
    expect(requests.every((request) => request.format === 'json' && request.keep_alive === 0 && request.options.temperature === 0)).toBe(true);
    expect(reply.usage).toEqual({ promptTokens: 40, completionTokens: 8 });
  });

  it('refuses absent or remote models before sending the prompt', async () => {
    const provider = new OllamaProvider(config, async (url) => {
      expect(String(url)).toMatch(/\/api\/tags$/);
      return Response.json({ models: [{ ...tags[2], remote_model: 'remote' }] });
    });
    await expect(provider.chat({ role: 'insights', messages })).rejects.toMatchObject({ kind: 'missing_model' });
  });

  it('limits concurrent requests and unloads the app-retained model on a switch', async () => {
    const calls: string[] = [];
    const provider = new OllamaProvider({ ...config, keepAlive: '20s', maxQueue: 1 }, async (url, init) => {
      if (String(url).endsWith('/api/tags')) return Response.json({ models: tags });
      const body = JSON.parse(String(init?.body));
      calls.push(String(url).split('/').at(-1) + ':' + body.model);
      return response();
    });
    const first = provider.chat({ role: 'orchestrator', messages });
    const second = provider.chat({ role: 'query', messages });
    await expect(provider.chat({ role: 'insights', messages })).rejects.toMatchObject({ kind: 'rate_limit' });
    await Promise.all([first, second]);
    expect(calls).toEqual(['chat:' + tags[0].name, 'generate:' + tags[0].name, 'chat:' + tags[1].name]);
  });

  it('retries allocation failures on CPU using the same model', async () => {
    const attempts: any[] = [];
    const provider = new OllamaProvider(config, async (url, init) => {
      if (String(url).endsWith('/api/tags')) return Response.json({ models: tags });
      if (String(url).endsWith('/api/generate')) return Response.json({});
      attempts.push(JSON.parse(String(init?.body)));
      return attempts.length === 1 ? Response.json({ error: 'CUDA out of memory' }, { status: 500 }) : response();
    });
    const result = await provider.chat({ role: 'insights', messages });
    expect(result.retries).toBe(1);
    expect(attempts[1].model).toEqual(attempts[0].model);
    expect(attempts[1].options.num_gpu).toBe(0);
  });
});
