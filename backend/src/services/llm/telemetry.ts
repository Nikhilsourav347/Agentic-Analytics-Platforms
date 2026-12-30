import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { MongoService } from '../database/mongoService.js';
import type { LLMRole } from '../../config/env.js';

const execFileAsync = promisify(execFile);

export interface TelemetryEntry {
  role: LLMRole;
  model: string;
  success: boolean;
  fallback: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  cpuFallback?: boolean;
  at: Date;
}

const col = async () => (await MongoService.getInstance().getNativeDb()).collection<TelemetryEntry>('model_telemetry');
let indexed: Promise<unknown> | undefined;

function ensureIndexes() {
  indexed ??= col().then((c) => c.createIndex({ at: -1 })).catch((err) => { indexed = undefined; throw err; });
  return indexed;
}

/** Records anonymized model usage metadata without storing any user prompt or private content. */
export async function recordModelTelemetry(entry: Omit<TelemetryEntry, 'at'>): Promise<void> {
  try {
    await ensureIndexes();
    await (await col()).insertOne({
      role: entry.role,
      model: entry.model,
      success: !!entry.success,
      fallback: !!entry.fallback,
      latencyMs: Math.max(0, Math.round(entry.latencyMs)),
      promptTokens: Math.max(0, Math.round(entry.promptTokens || 0)),
      completionTokens: Math.max(0, Math.round(entry.completionTokens || 0)),
      ...(entry.cpuFallback !== undefined ? { cpuFallback: entry.cpuFallback } : {}),
      at: new Date(),
    });
  } catch {
    // Telemetry failures must never break analytical requests.
  }
}

export type TelemetryRange = '24h' | '7d' | '30d';

export async function getModelUsageSummary(range: TelemetryRange = '7d') {
  const hours = range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 30;
  const since = new Date(Date.now() - hours * 3600_000);
  const c = await col();
  const bucketFormat = range === '24h' ? '%Y-%m-%d %H:00' : '%Y-%m-%d';

  const [byRole, series] = await Promise.all([
    c.aggregate([
      { $match: { at: { $gte: since } } },
      {
        $group: {
          _id: { role: '$role', model: '$model' },
          invocations: { $sum: 1 },
          successes: { $sum: { $cond: ['$success', 1, 0] } },
          failures: { $sum: { $cond: ['$success', 0, 1] } },
          fallbacks: { $sum: { $cond: ['$fallback', 1, 0] } },
          promptTokens: { $sum: '$promptTokens' },
          completionTokens: { $sum: '$completionTokens' },
          avgLatencyMs: { $avg: '$latencyMs' },
          maxLatencyMs: { $max: '$latencyMs' },
          lastAt: { $max: '$at' },
        },
      },
    ]).toArray(),
    c.aggregate([
      { $match: { at: { $gte: since } } },
      {
        $group: {
          _id: { bucket: { $dateToString: { format: bucketFormat, date: '$at' } }, role: '$role' },
          count: { $sum: 1 },
          avgLatencyMs: { $avg: '$latencyMs' },
          tokens: { $sum: { $add: ['$promptTokens', '$completionTokens'] } },
        },
      },
      { $sort: { '_id.bucket': 1 } },
    ]).toArray(),
  ]);

  const bucketMap = new Map<string, { bucket: string; orchestrator: number; query: number; insights: number; total: number; tokens: number }>();
  for (const row of series) {
    const bucket = String(row._id.bucket);
    const current = bucketMap.get(bucket) ?? { bucket, orchestrator: 0, query: 0, insights: 0, total: 0, tokens: 0 };
    const role = row._id.role as LLMRole;
    if (role in current) current[role] += Number(row.count);
    current.total += Number(row.count);
    current.tokens += Number(row.tokens);
    bucketMap.set(bucket, current);
  }

  return {
    range,
    since,
    roles: byRole.map((item) => ({
      role: item._id.role as LLMRole,
      model: String(item._id.model),
      invocations: Number(item.invocations),
      successRate: item.invocations ? Math.round((item.successes / item.invocations) * 1000) / 10 : 0,
      failureRate: item.invocations ? Math.round((item.failures / item.invocations) * 1000) / 10 : 0,
      fallbackRate: item.invocations ? Math.round((item.fallbacks / item.invocations) * 1000) / 10 : 0,
      promptTokens: Number(item.promptTokens),
      completionTokens: Number(item.completionTokens),
      avgLatencyMs: Math.round(Number(item.avgLatencyMs || 0)),
      maxLatencyMs: Math.round(Number(item.maxLatencyMs || 0)),
      lastAt: item.lastAt,
    })),
    series: [...bucketMap.values()],
  };
}

export interface HardwareMetrics {
  ramTotalMB: number;
  ramUsedMB: number;
  ramFreeMB: number;
  cpuCount: number;
  gpu?: { name: string; memoryTotalMB: number; memoryUsedMB: number; utilizationPct: number };
}

export async function getSystemHardwareMetrics(): Promise<HardwareMetrics> {
  const total = os.totalmem();
  const free = os.freemem();
  const metrics: HardwareMetrics = {
    ramTotalMB: Math.round(total / (1024 * 1024)),
    ramUsedMB: Math.round((total - free) / (1024 * 1024)),
    ramFreeMB: Math.round(free / (1024 * 1024)),
    cpuCount: os.cpus().length,
  };
  try {
    const { stdout } = await execFileAsync('nvidia-smi', [
      '--query-gpu=name,memory.total,memory.used,utilization.gpu',
      '--format=csv,noheader,nounits',
    ], { timeout: 2500 });
    const line = stdout.trim().split(/\r?\n/)[0];
    if (line) {
      const [name, memTotal, memUsed, util] = line.split(',').map((s) => s.trim());
      const t = Number(memTotal);
      const u = Number(memUsed);
      const p = Number(util);
      if (name && Number.isFinite(t) && t > 0) {
        metrics.gpu = { name, memoryTotalMB: t, memoryUsedMB: Number.isFinite(u) ? u : 0, utilizationPct: Number.isFinite(p) ? p : 0 };
      }
    }
  } catch {
    // GPU metrics are omitted when nvidia-smi is unavailable.
  }
  return metrics;
}
