const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const { zipSync, strToU8 } = require('fflate');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

process.env.DB_NAME = 'insightai_rbac_' + randomUUID().slice(0, 8);
process.env.OFFLINE_MODE = 'true';
process.env.LLM_PROVIDER = process.argv.includes('--live') ? 'ollama' : 'none';
process.env.RATE_LIMIT_PER_MIN = '0';
for (const key of ['ATLAS_MONGODB_URI', 'ATLAS_DB_NAME', 'ATLAS_DATASETS']) process.env[key] = '';
delete process.env.DATASET;

const { createApp } = require('../dist/app');
const { createAccount } = require('../dist/auth/accounts');
const { MongoService } = require('../dist/services/database/mongoService');

const labels = [['date', 'region', 'revenue'], ['2026-01-01', 'North', '100'], ['2026-02-01', 'South', '250']];
const xml = '<?xml version="1.0" encoding="UTF-8"?>';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';

function workbook() {
  const data = labels.map((row, i) => '<row r="' + (i + 1) + '">' + row.map((value, j) => {
    const id = String.fromCharCode(65 + j) + (i + 1);
    return i > 0 && j === 2 ? '<c r="' + id + '"><v>' + value + '</v></c>' :
      '<c r="' + id + '" t="inlineStr"><is><t>' + value + '</t></is></c>';
  }).join('') + '</row>').join('');
  return Buffer.from(zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="' + pkg + '"><Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + rel + '"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="' + pkg + '"><Relationship Id="rId1" Type="' + rel + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + spreadsheet + '"><sheetData>' + data + '</sheetData></worksheet>',
  }).map(([name, value]) => [name, strToU8(xml + value)])))).toString('base64');
}

async function run() {
  const database = await MongoService.getInstance().getNativeDb();
  const password = randomBytes(24).toString('base64url');
  const auth = { username: 'demo-admin', name: 'Demo Administrator', role: 'ADMIN', enabled: true, teamId: null, datasetIds: [] };
  const initial = await createAccount(auth, password, true);
  await assert.rejects(createAccount(auth, password, true), /already/);
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const account = (name, role, teamId = null) => ({ username: name, name, password, role, enabled: true, teamId, datasetIds: [] });

  async function request(method, route, expected, cookie, body) {
    const resp = await fetch(base + route, { method, headers: {
      ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = resp.status === 204 ? undefined : await resp.json();
    assert.equal(resp.status, expected, method + ' ' + route + ' ' + String(JSON.stringify(data)).slice(0, 800));
    return { data, response: resp };
  }
  async function login(username, role) {
    const { response, data } = await request('POST', '/auth/login', 200, undefined, { username, password, role });
    assert.equal(data.user.role, role);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    return cookie.split(';')[0];
  }

  try {
    await request('GET', '/datasets', 401);
    await request('POST', '/auth/login', 401, undefined, { username: initial.username, password: 'wrong-long-password' });
    const admin = await login(initial.username, 'ADMIN');
    await request('POST', '/datasets/samples', 200, admin, {});
    await request('PUT', '/admin/teams/sales-team', 204, admin, { name: 'Sales team' });
    await request('PUT', '/admin/teams/people-team', 204, admin, { name: 'People team' });
    await request('PUT', '/admin/datasets/sample_sales/team', 204, admin, { teamId: 'sales-team' });
    await request('PUT', '/admin/datasets/sample_hr/team', 204, admin, { teamId: 'people-team' });
    const leaderAccount = account('sales-leader', 'TEAM_LEADER', 'sales-team');
    const workerAccount = { ...account('sales-worker', 'WORKER', 'sales-team'), datasetIds: ['sample_sales', 'sample_hr'] };
    await request('POST', '/admin/users', 201, admin, leaderAccount);
    const { data: { user: workerUser } } = await request('POST', '/admin/users', 201, admin, workerAccount);

    const wrongRole = await request('POST', '/auth/login', 401, undefined, { username: workerAccount.username, password, role: 'ADMIN' });
    assert.equal(wrongRole.response.headers.get('set-cookie'), null);
    const leader = await login(leaderAccount.username, 'TEAM_LEADER');
    const worker = await login(workerAccount.username, 'WORKER');
    for (const cookie of [leader, worker]) {
      const { data } = await request('GET', '/datasets', 200, cookie);
      assert.deepEqual(data.datasets.map((dataset) => dataset.id), ['sample_sales']);
      await request('GET', '/datasets/sample_hr/preview', 404, cookie);
      await request('GET', '/analytics/schema?datasetId=sample_hr', 404, cookie);
      await request('GET', '/admin/users', 403, cookie);
      await request('GET', '/analytics/audit-logs', 403, cookie);
      await request('POST', '/analytics/query', 404, cookie, { datasetId: 'sample_hr', question: 'What is total payroll?' });
    }

    const files = [
      { path: 'North branch/sales.csv', content: Buffer.from(labels.map((row) => row.join(',')).join('\n')).toString('base64') },
      { path: 'North branch/data.json', content: Buffer.from(JSON.stringify([{ date: '2026-01-01', revenue: 80 }, { date: '2026-02-01', revenue: 120 }])).toString('base64') },
      { path: 'North branch/Workbook.xlsx', content: workbook() },
      { path: '../invalid.csv', content: 'dGVzdA==' },
      { path: 'unsupported.txt', content: 'dGVzdA==' },
    ];
    await request('POST', '/datasets/import', 403, worker, { files });
    const imported = (await request('POST', '/datasets/import', 201, leader, { files, teamId: 'people-team' })).data.files;
    assert.equal(imported.filter((item) => item.dataset).length, 3, JSON.stringify(imported));
    assert.deepEqual(imported.filter((item) => item.error).map((item) => item.path), ['../invalid.csv', 'unsupported.txt']);
    for (const { dataset } of imported.filter((item) => item.dataset)) {
      const result = await request('GET', '/datasets/' + dataset.id + '/preview', 200, leader);
      assert.equal(result.data.rows.length, 2);
      assert.ok(result.data.rows.every((row) => typeof row.revenue === 'number'));
      await request('GET', '/datasets/' + dataset.id + '/preview', 404, worker);
      await request('DELETE', '/datasets/' + dataset.id, 403, worker);
    }
    await request('DELETE', '/datasets/folders/' + imported[0].dataset.importFile.batchId + '?folder=North%20branch', 200, leader);
    await request('GET', '/datasets/' + imported[0].dataset.id + '/preview', 404, leader);
    console.log('PASS role permissions, team isolation, CSV/JSON/XLSX imports, folder grouping and deletion');

    const { data: { conversation } } = await request('POST', '/conversations', 201, worker, { datasetId: 'sample_sales', title: 'Revenue analysis' });
    await request('PATCH', '/conversations/' + conversation.id, 204, worker, { title: 'Sales history' });
    await request('GET', '/conversations/' + conversation.id, 404, leader);
    await request('DELETE', '/conversations/' + conversation.id, 404, admin);
    const runId = 'test-live-revenue';
    const stream = await fetch(base + '/analytics/runs/' + runId + '/stream?datasetId=sample_sales', { headers: { Cookie: worker } });
    assert.match(stream.headers.get('content-type'), /text\/event-stream/);
    const trace = stream.text();
    const answer = (await request('POST', '/analytics/query', 200, worker, {
      runId, conversationId: conversation.id, datasetId: 'sample_sales',
      question: 'What is the total revenue?', mode: process.argv.includes('--live') ? 'multi-agent' : 'optimized',
    })).data;
    assert.equal(answer.success, true, answer.error);
    assert.equal(answer.data.rows[0].revenue, 128115269);
    if (process.argv.includes('--live')) assert.equal(new Set(answer.trace.filter((s) => s.llm?.responses).map((s) => s.llm.model)).size, 3);
    assert.match(await trace, /event: run.completed/);
    await request('GET', '/analytics/runs/' + runId + '?datasetId=sample_sales', 404, leader);
    const loaded = (await request('GET', '/conversations/' + conversation.id, 200, worker)).data.conversation;
    assert.equal(loaded.title, 'Sales history');
    assert.equal(loaded.turns[0].response.data.rows[0].revenue, 128115269);
    await request('GET', '/conversations/dashboard', 200, worker);

    const mcp = new Client({ name: 'isolated-access-eval', version: '1.0.0' });
    const transport = new StdioClientTransport({ command: process.execPath, args: ['dist/mcp/stdioServer.js'],
      env: { ...process.env, MCP_USERNAME: workerAccount.username, MCP_PASSWORD: password }, stderr: 'pipe' });
    try {
      await mcp.connect(transport);
      const discover = await mcp.callTool({ name: 'list_datasets', arguments: {} });
      assert.deepEqual(JSON.parse(discover.content[0].text).map((dataset) => dataset.id), ['sample_sales']);
      const aggregate = await mcp.callTool({ name: 'execute_query', arguments: {
        datasetId: 'sample_sales', collection: 'sample_sales', pipeline: [{ $group: { _id: null, revenue: { $sum: '$revenue' } } }],
      } });
      assert.equal(JSON.parse(aggregate.content[0].text).rows[0].revenue, 128115269);
      const denied = await mcp.callTool({ name: 'get_schema', arguments: { datasetId: 'sample_hr' } });
      assert.equal(denied.isError, true);
      const rejected = await mcp.callTool({ name: 'execute_query', arguments: {
        datasetId: 'sample_sales', collection: 'sample_hr', pipeline: [{ $limit: 1 }],
      } });
      assert.equal(rejected.isError, true);
    } finally { await mcp.close(); }
    await request('PUT', '/admin/datasets/sample_sales/team', 204, admin, { teamId: 'people-team' });
    await request('GET', '/conversations/' + conversation.id, 404, worker);
    assert.equal((await request('GET', '/conversations/dashboard', 200, worker)).data.results.length, 0);
    await request('DELETE', '/conversations/' + conversation.id, 204, worker);
    for (const cookie of [worker, leader, admin]) {
      await request('POST', '/auth/logout', 204, cookie, {});
      await request('GET', '/auth/me', 401, cookie);
    }
    const renewedAdmin = await login(initial.username, 'ADMIN');
    const renewedWorker = await login(workerAccount.username, 'WORKER');
    await request('PATCH', '/admin/users/' + workerUser._id, 200, renewedAdmin, { enabled: false });
    await request('GET', '/auth/me', 401, renewedWorker);
    await request('POST', '/auth/login', 401, undefined, { username: workerAccount.username, password });
    console.log('PASS three-role login/logout, live SSE, persisted history, MCP isolation, revocation, and account disablement');
    console.log('Verified local Sales revenue: ' + answer.data.rows[0].revenue + ' (' + answer.metrics.totalDurationMs + ' ms, ' + answer.metrics.llmCalls + ' model calls)');
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    if (database.databaseName === process.env.DB_NAME && database.databaseName.startsWith('insightai_rbac_')) await database.dropDatabase();
    await mongoose.disconnect();
  }
}
run().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exitCode = 1; });
