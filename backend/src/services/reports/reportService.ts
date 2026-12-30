import { randomUUID } from 'node:crypto';
import { MongoService } from '../database/mongoService.js';

export interface ReportSection {
  title: string;
  summary: string;
  kpis?: Array<{ label: string; value: string }>;
  rows?: Record<string, unknown>[];
  sources?: string[];
  error?: string;
}

export interface InsightReport {
  _id: string;
  ownerId: string;
  teamId: string | null;
  sharedWithTeam: boolean;
  title: string;
  sourceType: 'flow' | 'schedule' | 'ask' | 'research';
  sourceId?: string;
  format: 'markdown' | 'json' | 'csv';
  params?: Record<string, string>;
  periodLabel?: string;
  sections: ReportSection[];
  createdAt: Date;
}

export interface PinnedWidget {
  _id: string;
  ownerId: string;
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
  createdAt: Date;
}

const reportsCol = async () => (await MongoService.getInstance().getNativeDb()).collection<InsightReport>('insight_reports');
const widgetsCol = async () => (await MongoService.getInstance().getNativeDb()).collection<PinnedWidget>('dashboard_widgets');

export async function saveReport(input: Omit<InsightReport, '_id' | 'createdAt'>): Promise<InsightReport> {
  const report: InsightReport = { ...input, _id: randomUUID(), createdAt: new Date() };
  await (await reportsCol()).insertOne(report);
  return report;
}

export async function listReports(userId: string, teamId: string | null, limit = 30) {
  const scope = teamId
    ? { $or: [{ ownerId: userId }, { sharedWithTeam: true, teamId }] }
    : { ownerId: userId };
  const items = await (await reportsCol()).find(scope).sort({ createdAt: -1 }).limit(limit).toArray();
  return items.map(({ _id: id, ownerId, teamId: t, sharedWithTeam, title, sourceType, sourceId, format, periodLabel, sections, createdAt }) => ({
    id, ownerId, teamId: t, sharedWithTeam, title, sourceType, sourceId, format, periodLabel,
    sectionCount: sections.length, createdAt, canDelete: ownerId === userId,
  }));
}

export async function getReport(userId: string, teamId: string | null, id: string): Promise<InsightReport | null> {
  const scope = teamId
    ? { _id: id, $or: [{ ownerId: userId }, { sharedWithTeam: true, teamId }] }
    : { _id: id, ownerId: userId };
  return (await reportsCol()).findOne(scope);
}

export async function deleteReport(userId: string, id: string): Promise<boolean> {
  const res = await (await reportsCol()).deleteOne({ _id: id, ownerId: userId });
  return res.deletedCount > 0;
}

export function renderReportMarkdown(report: InsightReport): string {
  const lines: string[] = [
    `# ${report.title}`,
    '',
    `Generated: ${report.createdAt.toISOString()}`,
    ...(report.periodLabel ? [`Period: ${report.periodLabel}`] : []),
    '',
  ];
  for (const section of report.sections) {
    lines.push(`## ${section.title}`, '');
    lines.push(section.summary || 'No data returned.');
    if (section.sources?.length) lines.push('', `*Sources: ${section.sources.join(', ')}*`);
    if (section.kpis?.length) {
      lines.push('', '| Metric | Value |', '| --- | --- |');
      for (const kpi of section.kpis) lines.push(`| ${kpi.label} | ${kpi.value} |`);
    }
    if (section.rows?.length) {
      const cols = [...new Set(section.rows.slice(0, 10).flatMap(Object.keys))].slice(0, 12);
      lines.push('', `| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`);
      for (const row of section.rows.slice(0, 25)) {
        lines.push(`| ${cols.map((c) => String(row[c] ?? '')).join(' | ')} |`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function renderReportCsv(report: InsightReport): string {
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines: string[] = ['section,key,value'];
  for (const section of report.sections) {
    if (section.kpis?.length) {
      for (const kpi of section.kpis) lines.push([section.title, kpi.label, kpi.value].map(escape).join(','));
    } else if (section.rows?.length) {
      for (const row of section.rows.slice(0, 50)) {
        lines.push([section.title, 'row', JSON.stringify(row)].map(escape).join(','));
      }
    } else {
      lines.push([section.title, 'summary', section.summary].map(escape).join(','));
    }
  }
  return lines.join('\n');
}

export async function listPinnedWidgets(ownerId: string) {
  const rows = await (await widgetsCol()).find({ ownerId }).sort({ createdAt: -1 }).limit(24).toArray();
  return rows.map(({ _id: id, ...rest }) => ({ id, ...rest }));
}

export async function createPinnedWidget(ownerId: string, widget: Omit<PinnedWidget, '_id' | 'ownerId' | 'createdAt'>) {
  const entry: PinnedWidget = { ...widget, _id: randomUUID(), ownerId, createdAt: new Date() };
  await (await widgetsCol()).insertOne(entry);
  const { _id: id, ...rest } = entry;
  return { id, ...rest };
}

export async function deletePinnedWidget(ownerId: string, id: string) {
  const res = await (await widgetsCol()).deleteOne({ _id: id, ownerId });
  return res.deletedCount > 0;
}
