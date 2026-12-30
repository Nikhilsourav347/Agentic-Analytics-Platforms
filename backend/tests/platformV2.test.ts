import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { canManageFlow, canReadFlow, InsightFlow } from '../src/services/flows/flowEngine.js';
import { computeNextRun, resolveRelativePeriod } from '../src/services/scheduler/scheduler.js';
import { renderReportCsv, renderReportMarkdown } from '../src/services/reports/reportService.js';
import { isWebSearchConfigured } from '../src/services/research/researchService.js';
import type { Actor } from '../src/auth/accounts.js';
import { testConfig } from './helpers/fakes.js';

let server: Server | undefined;
async function start() {
  const app = createApp(testConfig({}));
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server?.close(resolve));
  }
  server = undefined;
});

const actor = (role: Actor['role'], id: string, teamId: string | null = 'sales'): Actor => ({
  _id: id, role, teamId, credentialVersion: 0, username: id, name: id, enabled: true, datasetIds: [],
});

describe('InsightAI 2.0 platform authorization & hardening', () => {
  it('denies unauthenticated access to all new v2 routes', async () => {
    const base = await start();
    const routes = [
      '/api/profile',
      '/api/profile/notifications',
      '/api/team/overview',
      '/api/team/activity',
      '/api/flows',
      '/api/schedules',
      '/api/reports',
      '/api/reports/widgets',
      '/api/models/status',
      '/api/research',
    ];
    for (const route of routes) {
      const res = await fetch(base + route);
      expect(res.status, route).toBe(401);
    }
  });

  it('enforces owner and team boundaries on Flows', () => {
    const flow: InsightFlow = {
      _id: 'f1',
      ownerId: 'alice',
      teamId: 'sales',
      name: 'Monthly Sales',
      description: '',
      hubIds: [],
      parameters: [],
      steps: [{ id: 's1', title: 'KPIs', operation: 'aggregate_metric', prompt: 'Total revenue', metrics: ['revenue'], chartType: 'kpi' }],
      reportFormat: 'markdown',
      reportSections: [],
      sharedWithTeam: false,
      version: 1,
      versions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    expect(canReadFlow(actor('WORKER', 'alice', 'sales'), flow)).toBe(true);
    expect(canManageFlow(actor('WORKER', 'alice', 'sales'), flow)).toBe(true);
    expect(canReadFlow(actor('WORKER', 'bob', 'sales'), flow)).toBe(false);
    expect(canReadFlow(actor('ADMIN', 'admin', null), flow)).toBe(false);
    const shared = { ...flow, sharedWithTeam: true };
    expect(canReadFlow(actor('WORKER', 'bob', 'sales'), shared)).toBe(true);
    expect(canManageFlow(actor('WORKER', 'bob', 'sales'), shared)).toBe(false);
    expect(canReadFlow(actor('WORKER', 'charlie', 'finance'), shared)).toBe(false);
  });
});

describe('Scheduler relative periods and recurrence', () => {
  it('resolves relative periods accurately in a specific timezone', () => {
    const fixed = new Date('2026-12-30T10:00:00Z'); // Wednesday
    expect(resolveRelativePeriod('today', 'UTC', fixed).from).toBe('2026-12-30');
    expect(resolveRelativePeriod('yesterday', 'UTC', fixed).from).toBe('2026-12-29');
    expect(resolveRelativePeriod('previous_week', 'UTC', fixed)).toMatchObject({
      from: '2026-12-21',
      to: '2026-12-27',
    });
    expect(resolveRelativePeriod('previous_month', 'UTC', fixed)).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-30',
      label: '2026-11',
    });
    expect(resolveRelativePeriod('current_month', 'UTC', fixed)).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-30',
    });
    expect(resolveRelativePeriod('last_30_days', 'UTC', fixed)).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-30',
    });
  });

  it('computes next execution timestamps for weekly, daily, monthly, and respects endDate', () => {
    const after = new Date('2026-12-30T10:00:00Z');
    const daily = computeNextRun({
      recurrence: 'daily', timeOfDay: '09:00', timezone: 'UTC', startDate: '2026-12-30',
    }, after);
    expect(daily?.toISOString()).toBe('2026-12-31T09:00:00.000Z');

    const weekly = computeNextRun({
      recurrence: 'weekly', dayOfWeek: 1, timeOfDay: '09:00', timezone: 'UTC', startDate: '2026-12-30',
    }, after);
    expect(weekly?.toISOString()).toBe('2027-01-04T09:00:00.000Z');

    const monthly = computeNextRun({
      recurrence: 'monthly', dayOfMonth: 1, timeOfDay: '08:30', timezone: 'UTC', startDate: '2026-12-01',
    }, after);
    expect(monthly?.toISOString()).toBe('2027-01-01T08:30:00.000Z');

    const ended = computeNextRun({
      recurrence: 'daily', timeOfDay: '09:00', timezone: 'UTC', startDate: '2026-12-01', endDate: '2026-12-15',
    }, after);
    expect(ended).toBeNull();
  });
});

describe('Reports rendering & Research honesty', () => {
  it('renders Markdown and CSV reports cleanly', () => {
    const report = {
      _id: 'r1',
      ownerId: 'u1',
      teamId: null,
      sharedWithTeam: false,
      title: 'Weekly Performance',
      sourceType: 'schedule' as const,
      format: 'markdown' as const,
      periodLabel: '2026-12-21 to 2026-12-27',
      sections: [{
        title: 'Revenue KPIs',
        summary: 'Verified summary.',
        kpis: [{ label: 'Total Revenue', value: '$100,000' }],
        sources: ['Sales Hub'],
      }],
      createdAt: new Date('2026-12-28T09:00:00Z'),
    };
    const md = renderReportMarkdown(report);
    expect(md).toContain('# Weekly Performance');
    expect(md).toContain('| Total Revenue | $100,000 |');
    expect(md).toContain('Sales Hub');
    const csv = renderReportCsv(report);
    expect(csv).toContain('"Revenue KPIs","Total Revenue","$100,000"');
  });

  it('reports web search as unconfigured when keys are absent', () => {
    vi.stubEnv('INSIGHTAI_WEB_SEARCH_URL', '');
    vi.stubEnv('INSIGHTAI_WEB_SEARCH_KEY', '');
    expect(isWebSearchConfigured()).toBe(false);
  });
});
