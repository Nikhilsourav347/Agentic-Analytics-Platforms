import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const boolish = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
const localOllama = new Set(['localhost', '127.0.0.1', '[::1]', 'host.docker.internal']);
const localMongo = new Set(['localhost', '127.0.0.1', '[::1]', 'mongo']);

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  BIND_HOST: z.enum(['127.0.0.1', '::1', '0.0.0.0']).default('127.0.0.1'),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/insightai'),
  DB_NAME: z.string().optional(),
  DATASET: z.string().default('sales'),
  TIME_ANCHOR: z.enum(['latest-data', 'wall-clock']).default('latest-data'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(0).default(20),
  JSON_BODY_LIMIT: z.string().default('100kb'),
  OFFLINE_MODE: boolish.default('true'),
  LLM_PROVIDER: z.enum(['ollama', 'none']).default('ollama'),
  OLLAMA_BASE_URL: z.string().url().default('http://127.0.0.1:11434'),
  ORCHESTRATOR_MODEL: z.string().default('insightai-orchestrator:1.5b'),
  QUERY_MODEL: z.string().default('insightai-query:1.5b'),
  INSIGHTS_MODEL: z.string().default('insightai-insights:1.5b'),
  ORCHESTRATOR_CONTEXT: z.coerce.number().int().min(1024).max(8192).default(2048),
  QUERY_CONTEXT: z.coerce.number().int().min(1024).max(8192).default(2048),
  INSIGHTS_CONTEXT: z.coerce.number().int().min(1024).max(8192).default(4096),
  OLLAMA_KEEP_ALIVE: z.string().regex(/^(0|[1-9]\d{0,2}[sm])$/).default('0'),
  OLLAMA_MAX_QUEUE: z.coerce.number().int().min(0).max(20).default(3),
  OLLAMA_CPU_FALLBACK: boolish.default('true'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().max(180000).default(45000),
  LLM_MAX_CALLS_PER_REQUEST: z.coerce.number().int().min(1).default(6),
  LLM_CACHE_TTL_MS: z.coerce.number().int().min(0).default(300000),
  EXECUTION_MODE: z.enum(['optimized', 'multi-agent']).optional(),
  FAST_PATH: boolish.default('true'),
  ALLOW_FALLBACK: boolish.default('true'),
  RESULT_CACHE_TTL_MS: z.coerce.number().int().min(0).default(300000),
});

export type LLMRole = 'orchestrator' | 'query' | 'insights';
export type ExecutionMode = 'optimized' | 'multi-agent';
export type LLMProviderName = 'ollama' | 'none';

export interface LLMConfig {
  provider: LLMProviderName;
  enabled: boolean;
  disabledReason?: string;
  baseUrl: string;
  model: string;
  models: Record<LLMRole, { model: string; context: number }>;
  keepAlive: string;
  maxQueue: number;
  cpuFallback: boolean;
  timeoutMs: number;
  maxCallsPerRequest: number;
  cacheTtlMs: number;
}

export interface AppConfig {
  port: number;
  bindHost: string;
  mongoUri: string;
  dbName: string;
  dataset: string;
  timeAnchor: 'latest-data' | 'wall-clock';
  corsOrigins: string[];
  rateLimitPerMin: number;
  jsonBodyLimit: string;
  allowFallback: boolean;
  fastPath: boolean;
  offlineMode: boolean;
  resultCacheTtlMs: number;
  llm: LLMConfig;
}

export function loadConfig(source: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(Object.fromEntries(
    Object.entries(source).filter(([, value]) => value?.trim()).map(([key, value]) => [key, value!.trim()])
  ));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;
  const ollama = new URL(env.OLLAMA_BASE_URL);
  if (!localOllama.has(ollama.hostname) || ollama.protocol !== 'http:' || ollama.username || ollama.password ||
      ollama.pathname !== '/' || ollama.search || ollama.hash) {
    throw new Error('OLLAMA_BASE_URL must be the root HTTP URL of a loopback Ollama service or the Docker host.');
  }
  let mongo: URL | undefined;
  try { mongo = new URL(env.MONGODB_URI); } catch { /* MongoDB also supports multi-host URIs. */ }
  if (env.OFFLINE_MODE && (!mongo || mongo.protocol !== 'mongodb:' || !localMongo.has(mongo.hostname) ||
      [...mongo.searchParams.keys()].some((key) => /^(proxy|srv)/i.test(key)))) {
    throw new Error('MONGODB_URI must address a single local MongoDB host in offline mode.');
  }
  const models = {
    orchestrator: { model: env.ORCHESTRATOR_MODEL, context: env.ORCHESTRATOR_CONTEXT },
    query: { model: env.QUERY_MODEL, context: env.QUERY_CONTEXT },
    insights: { model: env.INSIGHTS_MODEL, context: env.INSIGHTS_CONTEXT },
  };
  if (Object.values(models).some(({ model }) => !/^[\w.-]+(?::[\w.-]+)?$/.test(model) || /(?:^|[-:])cloud(?:$|[-:])/i.test(model))) {
    throw new Error('Agent model names must be local Ollama tags.');
  }
  return {
    port: env.PORT,
    bindHost: env.BIND_HOST,
    mongoUri: env.MONGODB_URI,
    dbName: env.DB_NAME ?? (mongo?.pathname.slice(1) || 'insightai'),
    dataset: env.DATASET,
    timeAnchor: env.TIME_ANCHOR,
    corsOrigins: env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    rateLimitPerMin: env.RATE_LIMIT_PER_MIN,
    jsonBodyLimit: env.JSON_BODY_LIMIT,
    allowFallback: env.ALLOW_FALLBACK,
    fastPath: env.EXECUTION_MODE ? env.EXECUTION_MODE === 'optimized' : env.FAST_PATH,
    offlineMode: env.OFFLINE_MODE,
    resultCacheTtlMs: env.RESULT_CACHE_TTL_MS,
    llm: {
      provider: env.LLM_PROVIDER,
      enabled: env.LLM_PROVIDER === 'ollama',
      disabledReason: env.LLM_PROVIDER === 'none' ? 'Local inference is disabled (LLM_PROVIDER=none).' : undefined,
      baseUrl: ollama.origin,
      model: models.orchestrator.model,
      models,
      keepAlive: env.OLLAMA_KEEP_ALIVE,
      maxQueue: env.OLLAMA_MAX_QUEUE,
      cpuFallback: env.OLLAMA_CPU_FALLBACK,
      timeoutMs: env.LLM_TIMEOUT_MS,
      maxCallsPerRequest: env.LLM_MAX_CALLS_PER_REQUEST,
      cacheTtlMs: env.LLM_CACHE_TTL_MS,
    },
  };
}

let cached: AppConfig | undefined;
export function getConfig(): AppConfig {
  return cached ??= loadConfig();
}

export function resetConfig(): void {
  cached = undefined;
}
