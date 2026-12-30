const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { mkdir } = require('node:fs/promises');
const express = require('express');
const mongoose = require('mongoose');

const port = Number(process.env.INSIGHTAI_TEST_MONGO_PORT || 27190);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535 || port === 27017) throw new Error('Use a dedicated fixture MongoDB listener.');
const serve = process.argv.includes('--serve');
const capture = process.argv.includes('--capture');
const uiPort = Number(process.env.INSIGHTAI_TEST_UI_PORT || 5193);
const base = 'http://127.0.0.1:' + uiPort;
const fixture = randomUUID().slice(0, 12);
process.env.DB_NAME = 'insightai_v2_test_' + fixture;
const sourceDbName = 'insightai_v2_source_' + fixture;
process.env.MONGODB_URI = 'mongodb://127.0.0.1:' + port + '/' + process.env.DB_NAME;
process.env.CORS_ORIGINS = base;
process.env.OFFLINE_MODE = 'true';
process.env.LLM_PROVIDER = 'none';
process.env.INSIGHTAI_SECRET_KEY = randomBytes(32).toString('hex');
process.env.HUB_MONGO_ENDPOINTS = '127.0.0.1:' + port;
delete process.env.ATLAS_MONGODB_URI;
delete process.env.ATLAS_DB_NAME;
delete process.env.ATLAS_DATASETS;

const { createApp } = require('../dist/app');
const { createAccount } = require('../dist/auth/accounts');
const { saveTeam } = require('../dist/auth/access');
const { MongoService } = require('../dist/services/database/mongoService');
const { storeDocument } = require('../dist/services/hubs/knowledge');
const { hubs } = require('../dist/services/hubs/hubStore');
const password = process.env.INSIGHTAI_TEST_PASSWORD || randomBytes(24).toString('base64url');
const tables = [
  { name: 'Sales', key: 'revenue', amounts: [120, 180, 225], category: 'Region', groups: ['North', 'West', 'North'], notes: 'Renewal revenue increased in the North region.' },
  { name: 'Finance', key: 'expense', amounts: [34, 46, 55], category: 'CostCenter', groups: ['Operations', 'Sales', 'Operations'], notes: 'Finance reviewed operating expense and invoice controls.' },
  { name: 'People', key: 'overtime', amounts: [4, 8, 6], category: 'Department', groups: ['Sales', 'Operations', 'Sales'], notes: 'Overtime rose during the inventory count.' },
  { name: 'Operations', key: 'shipments', amounts: [20, 28, 36], category: 'Warehouse', groups: ['East', 'West', 'East'], notes: 'A regional customer complaint cited a delayed shipment.' },
];

async function main() {
  const mongo = await MongoService.getInstance().getNativeDb();
  const sourceDb = mongoose.connection.getClient().db(sourceDbName);
  let server;
  try {
    await saveTeam('sales-team', 'Commercial');
    await saveTeam('ops-team', 'Operations');
    const account = (username, role, teamId) => ({ username, role, teamId, name: username, enabled: true, datasetIds: [] });
    const adminActor = await createAccount(account('demo-admin', 'ADMIN', null), password, true);
    const leadActor = await createAccount(account('demo-leader', 'TEAM_LEADER', 'sales-team'), password);
    const workerActor = await createAccount(account('demo-worker', 'WORKER', 'sales-team'), password);
    await createAccount(account('demo-outsider', 'TEAM_LEADER', 'ops-team'), password);
    const app = createApp();
    if (serve || capture) app.use(express.static(resolve(__dirname, '../../frontend/dist')));
    server = app.listen(uiPort, '127.0.0.1');
    await new Promise((done, fail) => server.once('listening', done).once('error', fail));

    async function call(method, path, status, cookie, body) {
      const headers = { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
      const response = await fetch(base + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      assert.equal(response.status, status, method + ' ' + path + ': ' + text.slice(0, 350));
      return { data: text ? JSON.parse(text) : undefined, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }

    const login = async (username) => (await call('POST', '/auth/login', 200, undefined, { username, password })).cookie;
    const [admin, leader, worker, outsider] = await Promise.all(['demo-admin', 'demo-leader', 'demo-worker', 'demo-outsider'].map(login));
    const uploaded = [];
    for (const fixtureTable of tables) {
      const owner = ['Sales', 'Finance'].includes(fixtureTable.name) ? leader : admin;
      const { data: hub } = await call('POST', '/hubs', 201, owner, {
        name: fixtureTable.name, description: fixtureTable.notes, icon: 'chart', ...(owner === admin ? { teamId: 'ops-team' } : {}),
      });
      const file = (path, content) => ({ path, content: Buffer.from(content).toString('base64') });
      const csv = ['Date,' + fixtureTable.category + ',' + fixtureTable.key,
        ...fixtureTable.amounts.map((value, index) => '2025-01-0' + (index + 1) + ',' + fixtureTable.groups[index] + ',' + value)].join('\n');
      const { data: structured } = await call('POST', '/hubs/' + hub.id + '/files', 201, owner, file('reports/' + fixtureTable.name + '.csv', csv));
      const { data: complete } = await call('POST', '/hubs/' + hub.id + '/files', 201, owner, file('notes/' + fixtureTable.name + '.txt', fixtureTable.notes));
      uploaded.push({ ...complete, expected: fixtureTable.amounts.reduce((sum, value) => sum + value, 0), key: fixtureTable.key, table: structured.sources[0].id });
    }
    const [sales, finance, , ops] = uploaded;
    await call('PUT', '/hubs/' + sales.id + '/members', 200, leader, { memberIds: [workerActor._id] });
    await call('PUT', '/hubs/' + finance.id + '/members', 200, leader, { memberIds: [workerActor._id] });
    await call('GET', '/admin/users', 403, worker);
    await call('POST', '/hubs', 403, worker, { name: 'Personal workspace' });
    await call('GET', '/hubs/' + sales.id, 404, outsider);
    await call('GET', '/hubs/' + ops.id, 404, worker);
    await call('POST', '/hubs/ask', 404, worker, { question: 'Revenue?', mode: 'selected', hubIds: [sales.id], sourceIds: [ops.table] });
    const privateSource = { id: randomUUID(), title: 'Private Gmail fixture', kind: 'connected', ownerId: leadActor._id };
    await storeDocument(sales.id, privateSource.id, 'Only the owner can find the purpleground private email fixture.');
    await (await hubs()).updateOne({ _id: sales.id }, { $push: { sources: privateSource }, $inc: { revision: 1 } });
    for (const session of [admin, worker]) {
      const { data } = await call('GET', '/hubs/' + sales.id + '/search?q=purpleground', 200, session);
      assert.deepEqual(data.hits, []);
      await call('GET', '/hubs/' + sales.id + '/sources/' + privateSource.id + '/preview', 404, session);
    }
    assert.equal((await call('GET', '/hubs/' + sales.id + '/search?q=purpleground', 200, leader)).data.hits[0].title, privateSource.title);
    const data = (await call('POST', '/hubs/ask', 200, worker, {
      mode: 'selected', hubIds: [sales.id, finance.id], question: 'Compare total revenue and total expense.',
    })).data;
    assert.deepEqual(data.results.map((result) => result.citation.hub).sort(), ['Finance', 'Sales']);
    for (const result of data.results) {
      assert.equal(result.success, true, JSON.stringify(result));
      const expected = uploaded.find((hub) => hub.name === result.citation.hub).expected;
      assert(result.rows.some((row) => Object.values(row).includes(expected)), JSON.stringify({ expected, result }));
    }
    const history = (await call('GET', '/hubs/history', 200, worker)).data.analyses;
    assert.equal(history[0].id, data.id);
    await call('GET', '/hubs/history/' + data.id, 404, admin);
    await call('GET', '/hubs/history/' + data.id, 200, worker);
    await call('PUT', '/hubs/' + sales.id + '/members', 200, leader, { memberIds: [] });
    await call('GET', '/hubs/' + sales.id + '/search?q=revenue', 404, worker);
    await call('GET', '/hubs/history/' + data.id, 404, worker);
    await call('PUT', '/hubs/' + sales.id + '/members', 200, leader, { memberIds: [workerActor._id] });

    await sourceDb.collection('regional_sales').insertMany([{ region: 'North', revenue: 21 }, { region: 'West', revenue: 34 }]);
    const sourceUser = 'reader_' + fixture;
    await sourceDb.command({ createUser: sourceUser, pwd: password, roles: ['read'] });
    const uri = 'mongodb://' + sourceUser + ':' + encodeURIComponent(password) + '@127.0.0.1:' + port + '/' + sourceDbName;
    const connection = { title: 'Fixture MongoDB', uri, database: sourceDbName };
    const verified = (await call('POST', '/hubs/' + finance.id + '/mongo/test', 200, leader, connection)).data;
    assert(verified.collections.includes('regional_sales'));
    const link = (await call('POST', '/hubs/' + finance.id + '/mongo', 201, leader, {
      ...connection, collections: ['regional_sales'],
    })).data;
    const linked = link.sources.find((source) => source.kind === 'mongo');
    assert(linked);
    assert(!JSON.stringify(link).includes(password));
    assert(!JSON.stringify(link).includes('mongodb://'));
    const preview = (await call('GET', '/hubs/' + finance.id + '/sources/' + linked.id + '/preview', 200, worker)).data;
    assert.equal(preview.success, true, JSON.stringify(preview));
    assert.equal(preview.rows.reduce((sum, item) => sum + item.revenue, 0), 55);
    await call('POST', '/hubs/' + finance.id + '/mongo/' + linked.id + '/refresh', 200, leader, {});
    await call('POST', '/hubs/' + finance.id + '/mongo/test', 400, leader, { ...connection, uri: uri.replace(':' + port, ':' + (port + 1)) });
    assert(adminActor._id);
    console.log('PASS · Four Hub fixtures, folder paths, local retrieval, private-source isolation, cross-Hub totals, membership revocation, and read-only MongoDB preview and refresh.');
    if (capture) await captureScreens();
    if (serve) {
      if (!process.env.INSIGHTAI_TEST_PASSWORD) throw new Error('Set INSIGHTAI_TEST_PASSWORD to sign in to the fixture UI.');
      console.log('Synthetic UI ready at ' + base + ' using demo-admin, demo-leader or demo-worker.');
      await new Promise((done) => { process.once('SIGTERM', done); process.once('SIGINT', done); });
    }
  } finally {
    if (server) await new Promise((done) => server.close(done));
    await sourceDb.dropDatabase().catch(() => undefined);
    await mongo.dropDatabase();
    await mongoose.disconnect();
  }
}

async function captureScreens() {
  if (!process.env.INSIGHTAI_TEST_PLAYWRIGHT || !process.env.INSIGHTAI_TEST_CHROME) {
    throw new Error('Set INSIGHTAI_TEST_PLAYWRIGHT and INSIGHTAI_TEST_CHROME to capture browser fixtures.');
  }
  const { chromium } = require(process.env.INSIGHTAI_TEST_PLAYWRIGHT);
  const browser = await chromium.launch({ executablePath: process.env.INSIGHTAI_TEST_CHROME, headless: true });
  const images = resolve(__dirname, '../../docs/screenshots');
  await mkdir(images, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto(base);
    await page.getByRole('radio', { name: 'Admin', exact: true }).check();
    await page.getByLabel('Username').fill('demo-admin');
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { name: 'Your intelligence workspace' }).waitFor();
    await page.getByRole('button', { name: 'Insight Hubs', exact: true }).click();
    await page.getByRole('button', { name: /Finance.*3 sources/ }).waitFor();
    await page.screenshot({ path: resolve(images, 'v2-insight-hubs.png'), animations: 'disabled' });
    await page.getByRole('button', { name: /Finance.*3 sources/ }).click();
    await page.getByRole('button', { name: 'Sources', exact: true }).click();
    await page.getByRole('heading', { name: 'Fixture MongoDB' }).waitFor();
    await page.screenshot({ path: resolve(images, 'v2-hub-sources.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Ask this Hub' }).click();
    await page.getByRole('heading', { name: 'Ask across Hubs' }).waitFor();
    await page.getByRole('checkbox', { name: 'Sales', exact: true }).check();
    await page.getByLabel('Question', { exact: true }).fill('Compare total revenue and total expense.');
    await page.getByRole('button', { name: 'Ask Agent', exact: true }).last().click();
    await page.getByText('525', { exact: true }).first().waitFor();
    await page.screenshot({ path: resolve(images, 'v2-multi-hub.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile Ask layout must fit the viewport.');
    await page.screenshot({ path: resolve(images, 'v2-mobile-ask.png'), animations: 'disabled' });
    console.log('PASS · Chromium login, Hub browsing, scoped Ask, and 390px viewport fit. Saved four screenshots.');
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
