import { Router } from 'express';
import { z } from 'zod';
import { RequestError } from '../auth/accounts.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import {
  createPinnedWidget, deletePinnedWidget, deleteReport, getReport,
  listPinnedWidgets, listReports, renderReportCsv, renderReportMarkdown, saveReport,
} from '../services/reports/reportService.js';

export const reportRouter = Router();
const uuid = (v: string) => z.string().uuid().parse(v);

reportRouter.get('/', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  res.json({ reports: await listReports(actor._id, actor.teamId) });
}));

reportRouter.post('/', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const input = z.object({
    title: z.string().trim().min(1).max(120),
    sourceType: z.enum(['flow', 'schedule', 'ask', 'research']).default('ask'),
    sourceId: z.string().max(100).optional(),
    format: z.enum(['markdown', 'json', 'csv']).default('markdown'),
    sharedWithTeam: z.boolean().default(false),
    sections: z.array(z.object({
      title: z.string().max(120),
      summary: z.string().max(4000),
      kpis: z.array(z.object({ label: z.string().max(80), value: z.string().max(80) })).max(20).optional(),
      rows: z.array(z.record(z.unknown())).max(50).optional(),
      sources: z.array(z.string().max(120)).max(20).optional(),
    })).min(1).max(20),
  }).parse(req.body);
  const saved = await saveReport({ ...input, ownerId: actor._id, teamId: actor.teamId });
  res.status(201).json({ report: { id: saved._id, ...saved } });
}));

reportRouter.get('/widgets', asyncRoute(async (_req, res) => {
  res.json({ widgets: await listPinnedWidgets(actorOf(res)._id) });
}));

reportRouter.post('/widgets', asyncRoute(async (req, res) => {
  const input = z.object({
    title: z.string().trim().min(1).max(120),
    kind: z.enum(['kpi', 'chart', 'answer']),
    summary: z.string().max(2000).optional(),
    datasetTitle: z.string().max(120).optional(),
    kpis: z.array(z.object({ label: z.string().max(80), value: z.string().max(80) })).max(12).optional(),
    visualization: z.object({
      type: z.enum(['line', 'bar', 'pie', 'kpi', 'area', 'table']),
      title: z.string().max(120),
      xAxis: z.string().max(80),
      yAxis: z.string().max(80),
      format: z.object({
        prefix: z.string().max(10).optional(),
        suffix: z.string().max(10).optional(),
        locale: z.string().max(20),
        label: z.string().max(60),
      }).optional(),
    }).optional(),
    rows: z.array(z.record(z.unknown())).max(50).optional(),
  }).parse(req.body);
  res.status(201).json({ widget: await createPinnedWidget(actorOf(res)._id, input) });
}));

reportRouter.delete('/widgets/:id', asyncRoute(async (req, res) => {
  if (!await deletePinnedWidget(actorOf(res)._id, uuid(req.params.id))) {
    throw new RequestError(404, 'Pinned widget was not found.');
  }
  res.status(204).end();
}));

reportRouter.get('/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const report = await getReport(actor._id, actor.teamId, uuid(req.params.id));
  if (!report) throw new RequestError(404, 'Report was not found.');
  res.json({ report: { id: report._id, ...report } });
}));

reportRouter.get('/:id/download', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const report = await getReport(actor._id, actor.teamId, uuid(req.params.id));
  if (!report) throw new RequestError(404, 'Report was not found.');
  const format = z.enum(['markdown', 'json', 'csv']).catch(report.format).parse(req.query.format);
  const safeName = report.title.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'insightai-report';
  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.json"`);
    return res.send(JSON.stringify(report, null, 2));
  }
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
    return res.send(renderReportCsv(report));
  }
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.md"`);
  return res.send(renderReportMarkdown(report));
}));

reportRouter.delete('/:id', asyncRoute(async (req, res) => {
  if (!await deleteReport(actorOf(res)._id, uuid(req.params.id))) {
    throw new RequestError(404, 'Report was not found.');
  }
  res.status(204).end();
}));
