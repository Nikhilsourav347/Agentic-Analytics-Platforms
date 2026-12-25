import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  getRunSummary,
  isPersistenceReady,
  listAuditRecords,
  listRunSummaries,
  loadSession,
  saveAuditRecord,
  saveRunSummary,
  saveSession,
} from '../src/services/persistence/persistence.js';
import { SessionManager } from '../src/services/session/sessionManager.js';

// Uses a throwaway database on local MongoDB. Skipped when MongoDB is not reachable (e.g. CI).
const URI = process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017';
const DB = `agentverse_test_${process.pid}`;

let available = false;
beforeAll(async () => {
  try {
    await mongoose.connect(URI, { dbName: DB, serverSelectionTimeoutMS: 1500 });
    available = true;
  } catch {
    available = false;
  }
});

afterAll(async () => {
  if (available) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

describe('persistence', () => {
  it('is a no-op while disconnected', async () => {
    if (available) return; // covered implicitly by the rest of the suite, which never connects
    expect(isPersistenceReady()).toBe(false);
    expect(await loadSession('x')).toBeUndefined();
    expect(await listRunSummaries()).toBeUndefined();
  });

  it('round-trips sessions, audit records and run summaries', async (ctx) => {
    if (!available) return ctx.skip();

    await saveSession({ sessionId: 's1', previousIntent: 'top_products', previousMetric: 'unitsSold', previousDimensions: ['product'], filters: {}, timeRange: 'last_month', lastUpdated: 1 });
    expect(await loadSession('s1')).toMatchObject({ sessionId: 's1', previousMetric: 'unitsSold', previousDimensions: ['product'] });

    await saveAuditRecord({ requestId: 'run_a', timestamp: 't', userQuestion: 'q', generatedPipeline: '[]', validationStatus: 'PASS', rowsReturned: 1, durationMs: 5 });
    expect((await listAuditRecords())?.[0]).toMatchObject({ requestId: 'run_a', validationStatus: 'PASS' });

    await saveRunSummary({ runId: 'run_old', status: 'completed', startedAt: 1, success: true });
    await saveRunSummary({ runId: 'run_new', status: 'failed', startedAt: 2, success: false, error: 'boom' });
    await saveRunSummary({ runId: 'run_new', status: 'failed', startedAt: 2, success: false, error: 'boom' }); // upsert, no duplicate
    expect((await listRunSummaries())?.map((r) => r.runId)).toEqual(['run_new', 'run_old']);
    expect(await getRunSummary('run_new')).toMatchObject({ status: 'failed', error: 'boom' });
  });

  it('restores a session into memory after a restart', async (ctx) => {
    if (!available) return ctx.skip();
    await saveSession({ sessionId: 'restart-1', previousIntent: 'regional_analysis', filters: {}, lastUpdated: 1 });

    const sessions = SessionManager.getInstance();
    expect(sessions.getSession('restart-1')).toBeUndefined(); // simulates a fresh process
    await sessions.hydrate('restart-1');
    expect(sessions.getSession('restart-1')).toMatchObject({ previousIntent: 'regional_analysis' });
  });
});
