import { api } from './api';

export interface HubSource {
  id: string;
  title: string;
  kind: 'dataset' | 'table' | 'document' | 'mongo' | 'connected';
  datasetId?: string;
  database?: string;
  provider?: string;
  checkedAt?: string;
  private: boolean;
  collections: { name: string; fields?: { name: string; type: string; role: string }[] }[];
}

export interface Hub {
  id: string;
  name: string;
  description: string;
  icon: 'briefcase' | 'chart' | 'folder';
  instructions: string;
  teamId: string | null;
  archived: boolean;
  updatedAt: string;
  canManage: boolean;
  members?: string[];
  sources: HubSource[];
  savedQuestions: string[];
}
export type ScopeMode = 'selected' | 'all' | 'automatic';
export interface HubCatalog { hubs: Hub[]; canCreate: boolean; teams: { _id: string; name: string }[] }
export interface Hit { sourceId: string; hubId: string; hub?: string; title: string; location: string; excerpt: string; link?: string }
export interface HubAnswer {
  id?: string;
  question: string;
  answer: string;
  durationMs: number;
  partial: boolean;
  hubs: { id: string; name: string }[];
  hits: Hit[];
  results: {
    citation: { hubId: string; hub: string; sourceId: string; title: string; location: string };
    success: boolean;
    error?: string;
    insight?: { summary?: string; kpis?: { label: string; value: string }[] };
    visualization?: {
      type: 'line' | 'bar' | 'pie' | 'kpi' | 'area' | 'table';
      title: string; xAxis: string; yAxis: string;
      format?: { prefix?: string; suffix?: string; locale: string; label: string };
    };
    rows?: Record<string, unknown>[];
    rowCount?: number;
    durationMs: number;
    execution?: { action: string; durationMs?: number; source?: string }[];
  }[];
}

export const loadHubs = () => api.get<HubCatalog>('/api/hubs').then(({ data }) => data);
export const hubPath = (id: string) => '/api/hubs/' + encodeURIComponent(id);
export interface SavedHubAnalysis { id: string; title: string; updatedAt: string; hubCount: number }
export const hubHistory = (hubId?: string) => api.get<{ analyses: SavedHubAnalysis[] }>('/api/hubs/history', { params: { hubId } }).then(({ data }) => data.analyses);
export const openHubAnalysis = (id: string) => api.get<HubAnswer>('/api/hubs/history/' + encodeURIComponent(id)).then(({ data }) => data);
export const askHubs = (question: string, mode: ScopeMode, hubIds: string[], sourceIds: string[]) =>
  api.post<HubAnswer>('/api/hubs/ask', { question, mode, hubIds, sourceIds }).then(({ data }) => data);

export function fileContent(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read ' + file.name));
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.readAsDataURL(file);
  });
}

export function hubError(error: unknown) {
  const detail = error as { response?: { data?: { error?: string } }; message?: string };
  return detail.response?.data?.error ?? detail.message ?? 'The request failed.';
}
