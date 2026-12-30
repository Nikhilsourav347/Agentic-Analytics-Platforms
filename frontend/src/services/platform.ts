import { api } from './api';

export interface NotificationItem {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error' | 'schedule' | 'report' | 'connection' | 'security';
  title: string;
  body: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export interface UserPreferences {
  theme?: 'light' | 'dark' | 'system';
  currency?: string;
  locale?: string;
  timezone?: string;
  notificationsEnabled?: boolean;
  emailAlerts?: boolean;
}

export interface FlowParam {
  key: string;
  label: string;
  type: 'month' | 'year' | 'date_range' | 'region' | 'product' | 'department' | 'text' | 'number';
  required: boolean;
  defaultValue?: string;
}

export interface FlowStep {
  id: string;
  title: string;
  operation: 'aggregate_metric' | 'breakdown' | 'compare_previous' | 'underperforming' | 'search_knowledge' | 'summary_section';
  prompt: string;
  metrics: string[];
  chartType: 'none' | 'kpi' | 'bar' | 'line' | 'pie' | 'table';
}

export interface FlowDraft {
  name: string;
  description: string;
  hubIds: string[];
  parameters: FlowParam[];
  steps: FlowStep[];
  reportFormat: 'markdown' | 'json' | 'csv';
  reportSections: string[];
  sharedWithTeam: boolean;
}

export interface InsightFlow extends FlowDraft {
  id: string;
  ownerId: string;
  teamId: string | null;
  canManage: boolean;
  version: number;
  versions: { version: number; savedAt: string; name: string }[];
  createdAt: string;
  updatedAt: string;
  lastRunAt?: string;
}

export interface FlowRun {
  id?: string;
  _id?: string;
  flowId: string;
  flowName: string;
  status: 'running' | 'completed' | 'partial' | 'failed';
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  reportId?: string;
  error?: string;
  stepResults: Array<{
    stepId: string;
    title: string;
    operation: string;
    success: boolean;
    summary: string;
    kpis?: Array<{ label: string; value: string }>;
    rows?: Record<string, unknown>[];
    hubs?: string[];
    error?: string;
    durationMs: number;
  }>;
}

export interface ScheduleItem {
  id: string;
  name: string;
  flowId: string;
  canManage: boolean;
  recurrence: 'once' | 'daily' | 'weekly' | 'monthly' | 'custom';
  dayOfWeek?: number;
  dayOfMonth?: number;
  intervalDays?: number;
  timeOfDay: string;
  timezone: string;
  startDate: string;
  endDate?: string;
  relativePeriod: 'today' | 'yesterday' | 'previous_week' | 'previous_month' | 'current_month' | 'last_30_days' | 'custom';
  missedRunPolicy: 'skip' | 'run_once_on_restart';
  notifyOnComplete: boolean;
  notifyOnFailure: boolean;
  sharedWithTeam: boolean;
  status: 'active' | 'paused' | 'completed';
  nextRunAt: string | null;
  lastRunAt?: string;
  lastStatus?: 'completed' | 'partial' | 'failed';
  consecutiveFailures: number;
}

export interface ScheduleRun {
  id: string;
  scheduleId: string;
  scheduleName: string;
  periodLabel: string;
  status: 'completed' | 'partial' | 'failed';
  attempts: number;
  reportId?: string;
  error?: string;
  startedAt: string;
  durationMs: number;
}

export interface ReportSummary {
  id: string;
  title: string;
  sourceType: 'flow' | 'schedule' | 'ask' | 'research';
  format: 'markdown' | 'json' | 'csv';
  periodLabel?: string;
  sectionCount: number;
  createdAt: string;
  canDelete: boolean;
  sharedWithTeam: boolean;
}

export interface ReportDetail extends ReportSummary {
  sections: Array<{
    title: string;
    summary: string;
    kpis?: Array<{ label: string; value: string }>;
    rows?: Record<string, unknown>[];
    sources?: string[];
    error?: string;
  }>;
}

export interface PinnedWidget {
  id: string;
  title: string;
  kind: 'kpi' | 'chart' | 'answer';
  summary?: string;
  datasetTitle?: string;
  kpis?: Array<{ label: string; value: string }>;
  visualization?: {
    type: 'line' | 'bar' | 'pie' | 'kpi' | 'area' | 'table';
    title: string; xAxis: string; yAxis: string;
    format?: { prefix?: string; suffix?: string; locale: string; label: string };
  };
  rows?: Record<string, unknown>[];
  createdAt: string;
}

export const getNotifications = () =>
  api.get<{ unread: number; notifications: NotificationItem[] }>('/api/profile/notifications').then((r) => r.data);
export const markNotificationRead = (id: string) => api.post(`/api/profile/notifications/${id}/read`);
export const markAllRead = () => api.post('/api/profile/notifications/read-all');
export const removeNotification = (id: string) => api.delete(`/api/profile/notifications/${id}`);

export const getFlows = () => api.get<{ flows: InsightFlow[] }>('/api/flows').then((r) => r.data.flows);
export const draftFlow = (prompt: string, hubIds?: string[]) =>
  api.post<{ draft: FlowDraft; source: string }>('/api/flows/draft', { prompt, hubIds }).then((r) => r.data);
export const saveFlow = (draft: FlowDraft) => api.post<{ flow: InsightFlow }>('/api/flows', draft).then((r) => r.data.flow);
export const updateFlowApi = (id: string, draft: FlowDraft) => api.put<{ flow: InsightFlow }>(`/api/flows/${id}`, draft).then((r) => r.data.flow);
export const duplicateFlowApi = (id: string) => api.post<{ flow: InsightFlow }>(`/api/flows/${id}/duplicate`).then((r) => r.data.flow);
export const deleteFlowApi = (id: string) => api.delete(`/api/flows/${id}`);
export const previewFlowApi = (draft: FlowDraft, params: Record<string, string>) =>
  api.post<{ run: FlowRun }>('/api/flows/preview', { draft, params }).then((r) => r.data.run);
export const runFlowApi = (id: string, params: Record<string, string>) =>
  api.post<{ run: FlowRun }>(`/api/flows/${id}/run`, { params }).then((r) => r.data.run);
export const getFlowRuns = (flowId?: string) =>
  api.get<{ runs: FlowRun[] }>('/api/flows/runs', { params: { flowId } }).then((r) => r.data.runs);

export const getSchedules = () =>
  api.get<{ schedules: ScheduleItem[]; note: string }>('/api/schedules').then((r) => r.data);
export const parseSchedule = (prompt: string, hubIds?: string[]) =>
  api.post<{ source: string; suggestedSchedule: any; flowDraft: FlowDraft }>('/api/schedules/parse', { prompt, hubIds }).then((r) => r.data);
export const createScheduleApi = (input: Record<string, unknown>) =>
  api.post<{ schedule: ScheduleItem }>('/api/schedules', input).then((r) => r.data.schedule);
export const pauseScheduleApi = (id: string) => api.post(`/api/schedules/${id}/pause`);
export const resumeScheduleApi = (id: string) => api.post(`/api/schedules/${id}/resume`);
export const runScheduleNowApi = (id: string) => api.post<{ execution: ScheduleRun }>(`/api/schedules/${id}/run`).then((r) => r.data.execution);
export const deleteScheduleApi = (id: string) => api.delete(`/api/schedules/${id}`);
export const getScheduleRuns = (scheduleId?: string) =>
  api.get<{ runs: ScheduleRun[] }>('/api/schedules/runs', { params: { scheduleId } }).then((r) => r.data.runs);

export const getReports = () => api.get<{ reports: ReportSummary[] }>('/api/reports').then((r) => r.data.reports);
export const getReportDetail = (id: string) => api.get<{ report: ReportDetail }>(`/api/reports/${id}`).then((r) => r.data.report);
export const deleteReportApi = (id: string) => api.delete(`/api/reports/${id}`);
export const saveReportApi = (input: Record<string, unknown>) => api.post('/api/reports', input).then((r) => r.data.report);
export const getWidgets = () => api.get<{ widgets: PinnedWidget[] }>('/api/reports/widgets').then((r) => r.data.widgets);
export const pinWidgetApi = (input: Omit<PinnedWidget, 'id' | 'createdAt'>) =>
  api.post<{ widget: PinnedWidget }>('/api/reports/widgets', input).then((r) => r.data.widget);
export const unpinWidgetApi = (id: string) => api.delete(`/api/reports/widgets/${id}`);

export const getModelsStatus = (range: '24h' | '7d' | '30d' = '7d') =>
  api.get('/api/models/status', { params: { range } }).then((r) => r.data);
export const testModelsApi = () => api.post('/api/models/test').then((r) => r.data);

export const getResearchList = () => api.get('/api/research').then((r) => r.data);
export const planResearchApi = (input: Record<string, unknown>) => api.post('/api/research/plan', input).then((r) => r.data.plan);
export const runResearchApi = (input: Record<string, unknown>) => api.post('/api/research/run', input).then((r) => r.data.record);
export const deleteResearchApi = (id: string) => api.delete(`/api/research/${id}`);
