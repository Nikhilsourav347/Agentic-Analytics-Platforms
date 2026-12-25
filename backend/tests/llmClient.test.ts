import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { extractJson } from '../src/services/llm/llmService.js';
import { LLMError } from '../src/services/llm/provider.js';
import { FakeProvider, llmServiceWith } from './helpers/fakes.js';

const schema = z.object({ n: z.number(), label: z.string().default('x') });
const opts = { label: 't', system: 'sys', user: 'usr', schema };

describe('LLMClient.generateObject', () => {
  it('returns validated data and applies schema defaults', async () => {
    const provider = new FakeProvider(() => '{"n": 3}');
    const client = llmServiceWith(provider).createClient();
    const res = await client.generateObject(opts);

    expect(res).toMatchObject({ ok: true, data: { n: 3, label: 'x' }, attempts: 1 });
  });

  it('tolerates markdown fences around JSON', async () => {
    const provider = new FakeProvider(() => 'Sure!\n```json\n{"n": 1}\n```');
    const res = await llmServiceWith(provider).createClient().generateObject(opts);
    expect(res.ok).toBe(true);
  });

  it('retries once with the validation error when the first reply is invalid', async () => {
    const provider = new FakeProvider((_m, i) => (i === 0 ? '{"n": "not a number"}' : '{"n": 5}'));
    const res = await llmServiceWith(provider).createClient().generateObject(opts);

    expect(res).toMatchObject({ ok: true, data: { n: 5 }, attempts: 2 });
    const retryPrompt = provider.calls[1].at(-1)!.content;
    expect(retryPrompt).toMatch(/rejected/);
  });

  it('fails with a validation error when the retry is also invalid', async () => {
    const provider = new FakeProvider(() => '{"n": "bad"}');
    const res = await llmServiceWith(provider).createClient().generateObject(opts);

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe('validation');
  });

  it('enforces the per-request call budget', async () => {
    const provider = new FakeProvider(() => '{"n": 1}');
    const client = llmServiceWith(provider).createClient(undefined, 1);
    await client.generateObject({ ...opts, user: 'a' });
    const second = await client.generateObject({ ...opts, user: 'b' });

    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.kind).toBe('budget');
    expect(provider.calls).toHaveLength(1);
  });

  it('serves repeated prompts from the cache without calling the provider', async () => {
    const provider = new FakeProvider(() => '{"n": 1}');
    const service = llmServiceWith(provider, { LLM_CACHE_TTL_MS: '60000' });
    await service.createClient().generateObject(opts);
    const second = await service.createClient().generateObject(opts);

    expect(second).toMatchObject({ ok: true, cached: true });
    expect(provider.calls).toHaveLength(1);
  });

  it('returns a typed error instead of throwing when the provider fails', async () => {
    const provider = new FakeProvider(() => new LLMError('rate_limit', 'slow down', 429));
    const res = await llmServiceWith(provider).createClient().generateObject(opts);

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe('rate_limit');
  });

  it('reports "disabled" when no provider is configured', async () => {
    const res = await llmServiceWith(undefined).createClient().generateObject(opts);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe('disabled');
  });
});

describe('extractJson', () => {
  it('keeps the outermost object', () => {
    expect(extractJson('text {"a": {"b": 1}} more')).toBe('{"a": {"b": 1}}');
  });
});
