const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const mongoose = require('mongoose');

process.env.DB_NAME = 'insightai_v2_eval_' + randomUUID().slice(0, 8);
process.env.OFFLINE_MODE = 'true';
process.env.LLM_PROVIDER = 'none';
process.env.RATE_LIMIT_PER_MIN = '0';
for (const key of ['ATLAS_MONGODB_URI', 'ATLAS_DB_NAME', 'ATLAS_DATASETS']) process.env[key] = '';
delete process.env.DATASET;

const { createApp } = require('../dist/app');
const { createAccount } = require('../dist/auth/accounts');
const { MongoService } = require('../dist/services/database/mongoService');

async function run() {
  const db = await MongoService.getInstance().getNativeDb();
  const pw = randomBytes(20).toString('base64url');
  await createAccount({ username: 'v2-admin', name: 'V2 Admin', role: 'ADMIN', enabled: true, teamId: null, datasetIds: [] }, pw, true);

  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function req(method, path, expected, cookie, body) {
    const res = await fetch(base + path, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = text; }
    assert.equal(res.status, expected, `${method} ${path}: expected ${expected}, got ${res.status} (${text.slice(0, 400)})`);
    return { res, data };
  }

  async function login(username, role) {
    const { res, data } = await req('POST', '/auth/login', 200, undefined, { username, password: pw, role });
    assert.equal(data.user.role, role);
    return res.headers.get('set-cookie').split(';')[0];
  }

  try {
    // 1. Hierarchical RBAC & Team Leader boundaries
    const admin = await login('v2-admin', 'ADMIN');
    await req('POST', '/datasets/samples', 200, admin, {});
    await req('PUT', '/admin/teams/sales', 204, admin, { name: 'Sales' });
    await req('PUT', '/admin/teams/finance', 204, admin, { name: 'Finance' });
    await req('PUT', '/admin/datasets/sample_sales/team', 204, admin, { teamId: 'sales' });
    await req('PUT', '/admin/datasets/sample_expenses/team', 204, admin, { teamId: 'finance' });

    await req('POST', '/admin/users', 201, admin, { username: 'sales-lead', name: 'Sales Lead', role: 'TEAM_LEADER', teamId: 'sales', password: pw, datasetIds: [] });
    await req('POST', '/admin/users', 201, admin, { username: 'sales-w-admin', name: 'Admin Worker', role: 'WORKER', teamId: 'sales', password: pw, datasetIds: ['sample_sales'] });
    const leader = await login('sales-lead', 'TEAM_LEADER');

    // Team Leader creates Worker in own team
    const { data: { user: createdWorker } } = await req('POST', '/team/workers', 201, leader, {
      username: 'sales-w-lead', name: 'Lead Worker', password: pw, datasetIds: ['sample_sales'],
    });
    assert.equal(createdWorker.role, 'WORKER');
    assert.equal(createdWorker.teamId, 'sales');

    // Team Leader CANNOT create Admin/Team Leader or touch another team/dataset
    await req('POST', '/team/workers', 403, leader, { username: 'bad-admin', name: 'Bad', role: 'ADMIN', password: pw });
    await req('POST', '/team/workers', 403, leader, { username: 'bad-lead', name: 'Bad', role: 'TEAM_LEADER', password: pw });
    await req('POST', '/team/workers', 403, leader, { username: 'bad-team', name: 'Bad', teamId: 'finance', password: pw });
    await req('POST', '/team/workers', 403, leader, { username: 'bad-ds', name: 'Bad', datasetIds: ['sample_expenses'], password: pw });
    await req('GET', '/admin/users', 403, leader);

    const worker = await login('sales-w-lead', 'WORKER');
    await req('GET', '/team/overview', 403, worker);
    await req('GET', '/admin/users', 403, worker);
    await req('PATCH', '/profile', 400, worker, { role: 'ADMIN' });
    console.log('PASS TEST F: hierarchical RBAC, Team Leader scoping, Worker isolation');

    // 2. Insight Hubs + Multi-Hub Query
    const { data: salesHub } = await req('POST', '/hubs', 201, leader, { name: 'Sales Hub', description: 'Sales analytics', icon: 'chart' });
    await req('POST', `/hubs/${salesHub.id}/datasets`, 201, leader, { datasetId: 'sample_sales' });
    await req('PUT', `/hubs/${salesHub.id}/members`, 200, leader, { memberIds: [createdWorker._id] });

    const { data: finHub } = await req('POST', '/hubs', 201, admin, { name: 'Finance Hub', description: 'Expense analytics', icon: 'briefcase', teamId: 'finance' });
    await req('POST', `/hubs/${finHub.id}/datasets`, 201, admin, { datasetId: 'sample_expenses' });

    // Worker CANNOT query unauthorized Finance Hub
    await req('POST', '/hubs/ask', 404, worker, { question: 'Total expenses?', mode: 'selected', hubIds: [finHub.id], sourceIds: [] });

    // Worker queries authorized Sales Hub
    const { data: askRes } = await req('POST', '/hubs/ask', 200, worker, { question: 'What is total revenue?', mode: 'selected', hubIds: [salesHub.id], sourceIds: [] });
    assert.equal(askRes.results[0].success, true);
    assert.equal(askRes.results[0].rows[0].revenue, 128115269);
    console.log('PASS TEST A/B: Hub scoping & verified dataset analytics');

    // 3. Insight Flows (NL draft, save, execute, report auto-creation)
    const { data: { draft } } = await req('POST', '/flows/draft', 200, worker, {
      prompt: 'Create a monthly business performance report containing revenue, regional sales, and recommendations.',
      hubIds: [salesHub.id],
    });
    assert.ok(draft.steps.length >= 2);
    assert.ok(draft.parameters.some((p) => p.type === 'month'));
    const { data: { flow } } = await req('POST', '/flows', 201, worker, draft);
    // Unrelated user (admin on another private flow) cannot read private flow
    await req('GET', `/flows/${flow.id}`, 404, leader);
    const { data: { run: flowRun } } = await req('POST', `/flows/${flow.id}/run`, 200, worker, { params: { month: '1', year: '2026' } });
    assert.ok(flowRun.reportId, 'Flow run must generate a report');
    const mdRes = await fetch(`${base}/reports/${flowRun.reportId}/download?format=markdown`, { headers: { Cookie: worker } });
    assert.equal(mdRes.status, 200);
    assert.match(await mdRes.text(), /Sales Hub|Executive KPIs|revenue/i);
    console.log('PASS TEST D: Flows draft, save, private ownership, execution & report export');

    // 4. Personalized Scheduling (Ask Schedule Agent, confirmation required, Run Now, notification, Home report)
    const { data: parsed } = await req('POST', '/schedules/parse', 200, worker, {
      prompt: 'Every Monday at 9 AM analyze last week revenue and give recommendations.',
      hubIds: [salesHub.id],
    });
    assert.equal(parsed.suggestedSchedule.recurrence, 'weekly');
    assert.equal(parsed.suggestedSchedule.timeOfDay, '09:00');
    assert.equal(parsed.suggestedSchedule.relativePeriod, 'previous_week');

    // Must require explicit confirmation
    await req('POST', '/schedules', 400, worker, { ...parsed.suggestedSchedule, flowId: flow.id, confirmed: false });
    const { data: { schedule } } = await req('POST', '/schedules', 201, worker, { ...parsed.suggestedSchedule, flowId: flow.id, confirmed: true });
    assert.equal(schedule.status, 'active');
    assert.ok(schedule.nextRunAt);

    const { data: { execution } } = await req('POST', `/schedules/${schedule.id}/run`, 200, worker, {});
    assert.equal(execution.status === 'completed' || execution.status === 'partial', true, execution.error);
    assert.ok(execution.reportId);

    await req('POST', `/schedules/${schedule.id}/pause`, 200, worker, {});
    await req('POST', `/schedules/${schedule.id}/resume`, 200, worker, {});

    const { data: notifData } = await req('GET', '/profile/notifications', 200, worker);
    assert.ok(notifData.notifications.length >= 1, 'Expected schedule report notification');
    const { data: repList } = await req('GET', '/reports', 200, worker);
    assert.ok(repList.reports.some((r) => r.id === execution.reportId));
    console.log('PASS TEST E: Ask Schedule Agent, confirmation gate, Run Now, notifications & Home reports');

    // 5. Pinned widgets, Models telemetry & Research honesty
    const { data: { widget } } = await req('POST', '/reports/widgets', 201, worker, { title: 'Total Revenue', kind: 'kpi', kpis: [{ label: 'Revenue', value: '128,115,269' }] });
    await req('DELETE', `/reports/widgets/${widget.id}`, 204, worker);

    const { data: models } = await req('GET', '/models/status?range=7d', 200, worker);
    assert.ok(models.hardware.ramTotalMB > 0);
    assert.equal(models.canConfigure, false);
    await req('POST', '/models/test', 403, worker, {});

    const { data: { record: research } } = await req('POST', '/research/run', 201, worker, {
      objective: 'Compare competing local analytics offerings', includeWeb: true, hubIds: [salesHub.id],
    });
    assert.equal(research.webSearchUsed, false);
    assert.ok(research.limitations.length >= 1);
    console.log('PASS TEST H/I: Models status, hardware telemetry, pinned widgets & honest Research');
    console.log('ALL V2 LIVE INTEGRATION CHECKS PASSED');
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    if (db.databaseName === process.env.DB_NAME && db.databaseName.startsWith('insightai_v2_eval_')) await db.dropDatabase();
    await mongoose.disconnect();
  }
}

run().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exitCode = 1; });
