import axios from 'axios';

export type ExecutionMode = 'optimized' | 'multi-agent';

export interface QueryRequest {
  question: string;
  sessionId?: string;
  runId?: string;
}

/** Empty by default: requests go to the same origin and the Vite dev server proxies /api to the backend. */
export const API_BASE_URL = '';

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

function errorMessage(error: any, fallback: string): string {
  if (error.response?.data?.error) return error.response.data.error;
  if (error.response?.status === 429) return 'Too many questions in a minute. Wait a moment and try again.';
  return error.message || fallback;
}

export interface EditedRun {
  pipeline: Record<string, unknown>[];
  intent?: Record<string, unknown>;
}

export const executeAnalyticsQuery = async (
  question: string,
  sessionId: string = 'demo-session',
  runId?: string,
  edited?: EditedRun,
  mode?: ExecutionMode,
  datasetId?: string
) => {
  try {
    const response = await api.post('/api/analytics/query', { question, conversationId: sessionId, runId, mode, datasetId, ...(edited ?? {}) });
    return response.data;
  } catch (error: any) {
    throw new Error(errorMessage(error, 'Network error connecting to the analytics backend.'));
  }
};

export interface BackendHealth {
  status: string;
  dataset?: string;
  database?: string;
  atlas?: { configured: boolean; mode?: 'allowlist' | 'auto'; host?: string; dbName?: string; collections?: number };
  llmProvider?: string;
  llmModel?: string;
  llmStatus?: 'Connected' | 'Offline';
  llmDetails?: { enabled: boolean; reachable: boolean; error?: string };
  allowFallback?: boolean;
  offlineMode?: boolean;
  analyticsOperational?: boolean;
  executionMode?: ExecutionMode;
  localModels?: Array<{
    role: string;
    model: string;
    available: boolean;
    context: number;
    size?: number;
    quantization?: string;
    processor?: string;
    loadedContext?: number;
    lastInferenceMs?: number;
    promptTokens?: number;
    completionTokens?: number;
    cpuFallback?: boolean;
  }>;
}

export const fetchHealth = async (): Promise<BackendHealth> => {
  const response = await api.get('/api/health', { timeout: 8000 });
  return response.data;
};

export const fetchMCPSchema = async () => {
  try {
    const response = await api.get('/api/analytics/schema');
    return response.data;
  } catch (error: any) {
    throw new Error('Failed to fetch MCP schema');
  }
};

export const fetchAuditLogs = async () => {
  try {
    const response = await api.get('/api/analytics/audit-logs');
    return response.data;
  } catch (error: any) {
    throw new Error('Failed to fetch audit logs');
  }
};

export interface BriefingCard {
  kind: 'overall' | 'decline' | 'gain';
  title: string;
  detail: string;
  change: string;
  question: string;
}

export interface Briefing {
  period: { previous: string; current: string };
  metric: string;
  cards: BriefingCard[];
}

/** Biggest movers between the last two months, computed by the backend without a model call. */
export const fetchBriefing = async (): Promise<Briefing> => {
  try {
    const response = await api.get('/api/analytics/briefing', { timeout: 15000 });
    return response.data.briefing;
  } catch (error: any) {
    throw new Error(errorMessage(error, 'Could not load the briefing.'));
  }
};

export interface DatasetSummary {
  id: string;
  title: string;
  description: string;
  source: 'builtin' | 'upload' | 'sample' | 'atlas';
  active: boolean;
  rows?: number;
  metrics: string[];
  dimensions: string[];
  sampleQuestions: string[];
  teamId?: string | null;
  importFile?: { path: string; batchId: string; format: string };
}

export interface InferredColumn {
  header: string;
  field: string;
  role: 'date' | 'metric' | 'dimension' | 'ignored';
  reason: string;
}

export const fetchDatasets = async (): Promise<DatasetSummary[]> => (await api.get('/api/datasets')).data.datasets;

export const fetchActiveDataset = async (): Promise<DatasetSummary | null> => (await api.get('/api/datasets/active', { timeout: 8000 })).data.dataset;

export const activateDataset = async (id: string): Promise<DatasetSummary> => {
  try {
    return (await api.post(`/api/datasets/${encodeURIComponent(id)}/activate`)).data.dataset;
  } catch (error: any) {
    throw new Error(errorMessage(error, 'Could not switch dataset.'));
  }
};

export const uploadDataset = async (
  name: string,
  csv: string,
  currencySymbol: string
): Promise<{ dataset: DatasetSummary; columns: InferredColumn[]; inserted: number; skippedRows: number }> => {
  try {
    return (await api.post('/api/datasets/upload', { name, csv, currencySymbol }, { timeout: 60000 })).data;
  } catch (error: any) {
    throw new Error(errorMessage(error, 'Upload failed.'));
  }
};

export interface DatasetPreview {
  fields: Array<{ name: string; label?: string; type: string; role: string }>;
  rows: Record<string, unknown>[];
}

export async function fetchDatasetPreview(id: string): Promise<DatasetPreview> {
  try {
    return (await api.get(`/api/datasets/${encodeURIComponent(id)}/preview`)).data;
  } catch (error) {
    throw new Error(errorMessage(error, 'Could not preview dataset.'));
  }
}

export async function loadSamples(): Promise<DatasetSummary[]> {
  try {
    return (await api.post('/api/datasets/samples')).data.datasets;
  } catch (error) {
    throw new Error(errorMessage(error, 'Could not load the sample datasets.'));
  }
}

export const deleteDataset = async (id: string): Promise<void> => {
  try {
    await api.delete(`/api/datasets/${encodeURIComponent(id)}`);
  } catch (error: any) {
    throw new Error(errorMessage(error, 'Could not delete the dataset.'));
  }
};
