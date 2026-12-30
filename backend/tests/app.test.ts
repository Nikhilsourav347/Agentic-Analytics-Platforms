import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { testConfig } from './helpers/fakes.js';

let server: Server | undefined;
async function start(env: Record<string, string> = {}) {
  const app = createApp(testConfig(env));
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}
afterEach(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server?.close(resolve));
  }
  server = undefined;
});
const post = (base: string, route: string, body: string) => fetch(base + route, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body,
});

describe('API hardening', () => {
  it('denies unauthenticated analytics, previews, live traces, history and admin routes', async () => {
    const base = await start();
    const paths = ['/api/analytics/schema', '/api/datasets/sales/preview',
      '/api/analytics/runs/run_test_0001/stream', '/api/conversations', '/api/admin/users', '/api/health'];
    for (const route of paths) expect((await fetch(base + route)).status, route).toBe(401);
    expect((await post(base, '/api/analytics/query', '{"question":"Test"}')).status).toBe(401);
    expect((await post(base, '/api/datasets/import', '{"files":[]}')).status).toBe(401);
  });

  it('returns JSON errors for malformed and oversized bodies', async () => {
    const base = await start({ JSON_BODY_LIMIT: '1kb' });
    const bad = await post(base, '/api/auth/login', '{not json');
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe('INVALID_JSON');
    const big = await post(base, '/api/auth/login', JSON.stringify({ password: 'x'.repeat(5000) }));
    expect(big.status).toBe(413);
    expect((await big.json()).error).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed login payloads with 400 and rate limits repeated attempts', async () => {
    const base = await start();
    expect((await post(base, '/api/auth/login', '{}')).status).toBe(400);
    expect((await post(base, '/api/auth/login', JSON.stringify({ username: 'admin', password: 'x', role: 'SUPERADMIN' }))).status).toBe(400);
    for (let i = 0; i < 18; i++) expect((await post(base, '/api/auth/login', '{}')).status).toBe(400);
    expect((await post(base, '/api/auth/login', '{}')).status).toBe(429);
  });

  it('only sends CORS headers to allowed origins', async () => {
    const base = await start({ CORS_ORIGINS: 'http://app.example' });
    const allowed = await fetch(base + '/api/auth/me', { headers: { Origin: 'http://app.example' } });
    const blocked = await fetch(base + '/api/auth/me', { headers: { Origin: 'http://evil.example' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://app.example');
    expect(blocked.headers.get('access-control-allow-origin')).toBeNull();
    expect(blocked.status).toBe(403);
  });

  it('blocks a cross-site browser request even without an Origin header', async () => {
    const base = await start();
    expect((await fetch(base + '/api/auth/me', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
  });
});
