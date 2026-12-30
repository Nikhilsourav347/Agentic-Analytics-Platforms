import mongoose, { Schema } from 'mongoose';
import type { RunSummary } from '../../observability/events.js';
import type { AuditRecord } from '../../security/auditLogger.js';
import type { SessionState } from '../session/sessionManager.js';

/**
 * MongoDB persistence for sessions, audit records and run summaries, so they survive restarts.
 *
 * Every function is a no-op (or returns undefined) while MongoDB is disconnected. Callers keep their
 * in-memory copies, so the app and the test suite work without a database. Live trace events are
 * not persisted; they stay in the in-memory run store.
 */

const DAY_S = 24 * 60 * 60;
const SESSION_TTL_S = 7 * DAY_S;
const RECORD_TTL_S = 30 * DAY_S;

const SessionSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true },
    previousIntent: String,
    previousMetric: String,
    aggregation: String,
    previousDimensions: [String],
    filters: Schema.Types.Mixed,
    timeRange: String,
    lastUpdated: Number,
    updatedAt: { type: Date, default: Date.now, expires: SESSION_TTL_S },
  },
  { versionKey: false, minimize: false }
);

const AuditSchema = new Schema(
  {
    requestId: { type: String, required: true, index: true },
    timestamp: String,
    userId: String,
    datasetId: String,
    userQuestion: String,
    generatedPipeline: String,
    validationStatus: String,
    rowsReturned: Number,
    durationMs: Number,
    createdAt: { type: Date, default: Date.now, expires: RECORD_TTL_S },
  },
  { versionKey: false }
);

const RunSummarySchema = new Schema(
  {
    runId: { type: String, required: true, unique: true },
    sessionId: String,
    question: String,
    status: String,
    startedAt: { type: Number, index: true },
    endedAt: Number,
    durationMs: Number,
    error: String,
    intent: String,
    success: Boolean,
    metrics: Schema.Types.Mixed,
    createdAt: { type: Date, default: Date.now, expires: RECORD_TTL_S },
  },
  { versionKey: false }
);

const SessionModel = mongoose.models.AgentSession ?? mongoose.model('AgentSession', SessionSchema, 'agent_sessions');
const AuditModel = mongoose.models.AuditRecord ?? mongoose.model('AuditRecord', AuditSchema, 'audit_records');
const RunSummaryModel = mongoose.models.RunSummary ?? mongoose.model('RunSummary', RunSummarySchema, 'run_summaries');

export interface PersistedRunSummary extends RunSummary {
  intent?: string;
  success?: boolean;
  metrics?: Record<string, unknown>;
}

const OMIT = { _id: 0, createdAt: 0, updatedAt: 0 } as const;

/** Mongoose buffers commands while disconnected, which would hang requests. Check first. */
export function isPersistenceReady(): boolean {
  return mongoose.connection.readyState === 1;
}

/** Persistence must never break a request. Failures are logged and swallowed. */
async function safely<T>(label: string, op: () => Promise<T>): Promise<T | undefined> {
  if (!isPersistenceReady()) return undefined;
  try {
    return await op();
  } catch (err: any) {
    console.warn(`⚠ Persistence (${label}) failed: ${err?.message ?? err}`);
    return undefined;
  }
}

export function saveSession(state: SessionState): Promise<unknown> {
  return safely('save session', () =>
    SessionModel.updateOne(
      { sessionId: state.sessionId },
      { $set: { ...state, updatedAt: new Date() } },
      { upsert: true }
    ).exec()
  );
}

export async function loadSession(sessionId: string): Promise<SessionState | undefined> {
  const doc = await safely('load session', () => SessionModel.findOne({ sessionId }, OMIT).lean().exec());
  return (doc as SessionState | null) ?? undefined;
}

export function saveAuditRecord(record: AuditRecord): Promise<unknown> {
  return safely('save audit record', () => AuditModel.create(record));
}

export async function listAuditRecords(limit = 100): Promise<AuditRecord[] | undefined> {
  const docs = await safely('list audit records', () =>
    AuditModel.find({}, OMIT).sort({ createdAt: -1 }).limit(limit).lean().exec()
  );
  return docs as AuditRecord[] | undefined;
}

export function saveRunSummary(summary: PersistedRunSummary): Promise<unknown> {
  return safely('save run summary', () =>
    RunSummaryModel.updateOne({ runId: summary.runId }, { $set: summary }, { upsert: true }).exec()
  );
}

export async function listRunSummaries(limit = 20, prefix?: string): Promise<PersistedRunSummary[] | undefined> {
  const docs = await safely('list run summaries', () =>
    RunSummaryModel.find(prefix ? { runId: { $gte: prefix, $lt: prefix + '\uffff' } } : {}, OMIT).sort({ startedAt: -1 }).limit(limit).lean().exec()
  );
  return docs as PersistedRunSummary[] | undefined;
}

export async function getRunSummary(runId: string): Promise<PersistedRunSummary | undefined> {
  const doc = await safely('get run summary', () => RunSummaryModel.findOne({ runId }, OMIT).lean().exec());
  return (doc as PersistedRunSummary | null) ?? undefined;
}
