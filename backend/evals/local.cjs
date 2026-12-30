const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const mongoose = require('mongoose');

const args = new Set(process.argv.slice(2));
process.env.LLM_CACHE_TTL_MS = '0';
process.env.RESULT_CACHE_TTL_MS = '0';
process.env.RATE_LIMIT_PER_MIN = '0';
process.env.OFFLINE_MODE = 'true';
for (const key of ['ATLAS_MONGODB_URI', 'ATLAS_DB_NAME', 'ATLAS_DATASETS']) process.env[key] = '';
process.env.DB_NAME = process.env.INSIGHTAI_BENCHMARK_DB || 'insightai_benchmark';
process.env.LLM_PROVIDER = args.has('--rules') ? 'none' : 'ollama';
delete process.env.DATASET;

const nativeFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Benchmark rejected a non-loopback HTTP request.');
  return nativeFetch(input, { ...options, redirect: 'error' });
};

const { createAccount } = require('../dist/auth/accounts');
const { createApp } = require('../dist/app');
const { getConfig } = require('../dist/config/env');
const { getLLMService } = require('../dist/services/llm/llmService');
const { MongoService } = require('../dist/services/database/mongoService');
const { buildOrchestratorPrompt } = require('../dist/prompts/orchestrator.prompt');
const { buildQueryAgentPrompt } = require('../dist/prompts/query-agent.prompt');
const { INSIGHT_AGENT_SYSTEM_PROMPT } = require('../dist/prompts/insight-agent.prompt');
const { salesDataset } = require('../dist/config/dataset');
const { buildIntentSchema, QueryPlanSchema, InsightSummarySchema } = require('../dist/types/contracts');
const { QueryGuardian } = require('../dist/security/queryGuardian');
const { loadSavedDatasets } = require('../dist/services/datasets/datasetService');

const workload = {
  sales: [
    ['What is the total revenue?', 'revenue', 'total'],
    ['Which region generated the highest revenue?', 'revenue', 'region', 'top'],
    ['Show monthly sales trends.', 'revenue', 'month'],
    ['Compare the previous two months.', 'revenue', 'month', 'last2'],
    ['Why did revenue decrease last month?', 'revenue', 'month', 'rca'],
    ["Forecast next month's revenue.", 'revenue', 'month', 'forecast'],
  ],
  hr: [
    ['What is the total payroll?', 'payroll', 'total'],
    ['Which department has the highest overtime?', 'overtimeHours', 'department', 'top'],
    ['Compare hires between periods.', 'hires', 'month', 'last2'],
    ['Show payroll by location.', 'payroll', 'location'],
  ],
  inventory: [
    ['Which warehouse received the most stock?', 'stockReceived', 'warehouse', 'top'],
    ['Show monthly damaged units.', 'damagedUnits', 'month'],
    ['Compare stock dispatched by product.', 'stockDispatched', 'product'],
  ],
  expenses: [
    ['Which department has the highest expenses?', 'amount', 'department', 'top'],
    ['Show monthly expense trends.', 'amount', 'month'],
    ['Compare expenses by category.', 'amount', 'expenseCategory'],
  ],
};

async function modelsOnly() {
  const service = getLLMService();
  const status = await service.status();
  assert.equal(status.models?.length, 3);
  assert.ok(status.models.every((model) => model.available), JSON.stringify(status.models));
  const samples = [
    { role: 'orchestrator', system: buildOrchestratorPrompt(salesDataset), schema: buildIntentSchema(salesDataset),
      user: 'User Question: "What is total revenue?"\nData: sales (date:date, region:string, revenue:number)\nSession Context: {}' },
    { role: 'query', system: buildQueryAgentPrompt(salesDataset), schema: QueryPlanSchema,
      user: 'Question: "What is total revenue across all time?"\nIntent: {"intent":"kpi","metric":"revenue","timeRange":"all_time"}\nSchema: sales (date:date, region:string, revenue:number)' },
    { role: 'insights', system: INSIGHT_AGENT_SYSTEM_PROMPT, schema: InsightSummarySchema,
      user: 'Question: "What was total revenue?"\nIntent: {"intent":"kpi","metric":"revenue"}\nPeriod: 2026-09\nVerified Evidence: [{"label":"Total Revenue (2026-09)","change":"Total","type":"FACT","value":"₹12,400"}]\nEngine Summary: "Total revenue was ₹12,400 in 2026-09."' },
  ];
  let failures = 0;
  for (const sample of samples) {
    const result = await service.createClient(undefined, 1).generateObject({ label: sample.role, ...sample });
    const valid = result.ok && (sample.role !== 'query' ||
      QueryGuardian.validate(result.data.collection ?? 'sales', result.data.pipeline).valid);
    console.log(JSON.stringify({ role: sample.role, valid, ...(result.ok ?
      { latencyMs: result.latencyMs, usage: result.usage, reply: result.data } : { error: result.error.message }) }));
    if (!valid) failures++;
  }
  assert.equal(failures, 0, 'Independent model contract failures');
}

const keyMonth = (row) => (row.date ?? row.month).slice(0, 7);
function sumBy(rows, metric, key) {
  const values = new Map();
  for (const row of rows) {
    const group = key(row);
    values.set(group, (values.get(group) ?? 0) + Number(row[metric]));
  }
  return [...values];
}
function expected(rows, metric, group, selection) {
  const key = group === 'month' ? keyMonth : group === 'total' ? () => null : (row) => row[group];
  const totals = sumBy(rows, metric, key);
  if (selection === 'top') return totals.sort((a, b) => b[1] - a[1]).slice(0, 1);
  if (['last2', 'rca'].includes(selection)) return totals.sort().slice(-2);
  return totals;
}

async function httpSuite() {
  const config = getConfig();
  const service = getLLMService();
  const llm = await service.status();
  if (config.llm.enabled) {
    assert.ok(llm.models?.every((model) => model.available), llm.error ?? 'One or more local tags are missing.');
  }
  await MongoService.getInstance().connect();
  await loadSavedDatasets();
  if (!config.dbName.startsWith('insightai_benchmark')) throw new Error('The benchmark requires a dedicated insightai_benchmark database.');
  const username = 'benchmark-' + stampId();
  const password = randomBytes(24).toString('base64url');
  const benchmarkUser = await createAccount({ username, name: 'Local benchmark', role: 'ADMIN', enabled: true, teamId: null, datasetIds: [] }, password);
  const server = createApp(config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const mode = args.has('--multi-agent') ? 'multi-agent' : 'optimized';
  const reports = [];
  function stampId() { return randomUUID().slice(0, 12); }
  let cookie;

  async function api(endpoint, body, method = body === undefined ? 'GET' : 'POST') {
    const res = await fetch(base + '/api' + endpoint, {
      method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: res.status === 204 ? undefined : await res.json(), cookie: res.headers.get('set-cookie') };
  }

  try {
    const signIn = await api('/auth/login', { username, password });
    assert.equal(signIn.status, 200);
    cookie = signIn.cookie.split(';')[0];
    const install = await api('/datasets/samples', {});
    assert.equal(install.status, 200, JSON.stringify(install.body));
    assert.equal(install.body.datasets.length, 4);
    const refill = await api('/datasets/samples', {});
    assert.deepEqual(refill.body.datasets.map((dataset) => dataset.rows), install.body.datasets.map((dataset) => dataset.rows));

    for (const [key, questions] of Object.entries(workload)) {
      const id = 'sample_' + key;
      const dataset = (await api('/datasets/' + id + '/activate', {})).body.dataset;
      assert.equal(dataset?.id, id);
      const file = key === 'hr' ? 'hr_monthly' : key;
      const csv = await fs.readFile(path.resolve(__dirname, '../../sample-datasets', file + '.csv'), 'utf8');
      const [header, ...records] = csv.trim().split(/\r?\n/).map((line) => line.split(','));
      const rows = records.map((columns) => Object.fromEntries(columns.map((value, index) => [header[index], value])));
      assert.equal(dataset.rows, rows.length);
      const preview = await api('/datasets/' + id + '/preview');
      assert.equal(preview.body.rows.length, 12);
      assert.ok(preview.body.fields.some((field) => field.type === 'date'));
      for (const [index, [question, metric, group, selection]] of questions.entries()) {
        if (args.has('--quick') && index > 0) continue;
        const runId = 'eval_' + randomUUID().slice(0, 8);
        const started = performance.now();
        const answer = (await api('/analytics/query', { question, sessionId: runId, runId, mode })).body;
        const durationMs = Math.round(performance.now() - started);
        const trace = answer.trace ?? [];
        const checks = [];
        function check(name, run) {
          try { run(); checks.push({ name, pass: true }); }
          catch (error) { checks.push({ name, pass: false, detail: String(error.message).slice(0, 340) }); }
        }

        const expectedRows = expected(rows, metric, group, selection);
        check('Query execution accuracy', () => {
          assert.equal(answer.success, true, answer.error);
          assert.equal(answer.intent.metric, metric, 'The analysis focused on the wrong metric.');
          const actual = answer.data.rows.filter((row) => typeof row[metric] === 'number').map((row) => [row._id ?? null, row[metric]]);
          assert.deepEqual(actual.sort(), expectedRows.sort());
        });
        check('Numerical grounding', () => {
          assert.ok(answer.insight?.kpis?.length, 'No KPI was returned.');
          const evidenceStep = trace.find((step) => step.action === 'Compute evidence');
          assert.deepEqual(answer.insight.kpis, evidenceStep?.details?.draftKpis);
          assert.ok([evidenceStep?.details?.draftSummary, ...(evidenceStep?.details?.verifiedAlternatives ?? [])].includes(answer.insight.summary), 'Summary is outside the verified choices.');
          if (['total', 'region', 'warehouse', 'department'].includes(group) && expectedRows.length === 1) {
            assert.equal(Number(answer.insight.kpis[0].value.replace(/[^0-9.-]/g, '')), expectedRows[0][1]);
          }
          if (selection === 'rca') {
            const values = expectedRows.map(([, value]) => value);
            const percent = ((values[1] / values[0] - 1) * 100).toFixed(1) + '%';
            assert.ok(answer.insight.summary.includes(percent), 'Missing independently computed period change.');
          }
          if (selection === 'forecast') {
            const y = expectedRows.sort().map(([, value]) => value);
            const n = y.length, sx = n * (n - 1) / 2, x2 = sx * (2 * n - 1) / 3;
            const sy = y.reduce((a, b) => a + b, 0);
            const xy = y.reduce((a, b, i) => a + b * i, 0);
            const slope = (n * xy - sx * sy) / (n * x2 - sx ** 2);
            assert.equal(answer.insight.forecast?.value, Math.max(0, Math.round((sy - slope * sx) / n + slope * n)));
            assert.ok(answer.data.rows.some((row) => typeof row.forecast === 'number'), 'Missing forecast chart point.');
          }
        });
        if (mode === 'multi-agent') check('All three local models returned a response', () => {
          const used = new Set(trace.filter((step) => step.llm?.responses > 0).map((step) => step.llm.model));
          assert.ok(llm.models.every((model) => used.has(model.model)), `Model responses: ${[...used].join(', ')}`);
        });

        const errors = trace.flatMap((step) => {
          const detail = step.details ?? {};
          return [detail.llmError?.kind, detail.rejectedLLMSummary, detail.rejectedIntent,
            step.source === 'fallback' ? step.action : undefined,
            step.agent === 'Query Guardian' && step.status === 'failed' ? 'Guardian rejection' : undefined].filter(Boolean);
        });
        const llmSteps = trace.flatMap((step) => step.llm ? [step.llm] : []);
        const sum = (key) => llmSteps.reduce((total, step) => total + (step[key] ?? 0), 0);
        const report = {
          id: key + '-' + (index + 1), question, dataset: key,
          status: checks.every((entry) => entry.pass) ? 'PASS' : 'FAIL', durationMs, checks, errors,
          llmCalls: answer.metrics?.llmCalls ?? 0, tokens: sum('promptTokens') + sum('completionTokens'),
          inferenceMs: sum('latencyMs'), jsonResponses: sum('responses'), validJson: sum('validJson'),
          guardianRejections: errors.filter((error) => error === 'Guardian rejection').length,
          fallbackSteps: answer.metrics?.fallbackSteps ?? 0,
          modelMeasurements: llmSteps.map(({ model, promptTokens, completionTokens, latencyMs }) => ({ model, promptTokens, completionTokens, latencyMs })),
        };
        reports.push(report);
        console.log(`${report.status} ${report.id} ${durationMs} ms ${checks.filter((entry) => !entry.pass).map((entry) => entry.detail).join(' | ')}`);
      }
    }

    const csv = 'date,department,amount\n2026-09-01,Ops,200\n2026-09-02,Ops,300\n';
    const upload = await api('/datasets/upload', { name: 'E2E ' + randomUUID().slice(0, 8), csv });
    assert.equal(upload.body.inserted, 2);
    assert.equal((await api('/datasets/' + upload.body.dataset.id + '/preview')).body.rows.length, 2);
    assert.equal((await api('/datasets/' + upload.body.dataset.id, undefined, 'DELETE')).status, 200);
    assert.equal((await api('/datasets/upload', { name: 'Invalid test', csv: 'region,revenue\nNorth,12\n' })).status, 400);

    const out = path.join(__dirname, 'results');
    await fs.mkdir(out, { recursive: true });
    const document = JSON.stringify({ at: new Date().toISOString(), mode, llm, reports }, null, 2);
    await fs.writeFile(path.join(out, `${config.llm.provider}-${mode}${args.has('--quick') ? '-quick' : ''}.json`), document);
    if (!args.has('--quick')) await fs.writeFile(path.join(out, 'latest.json'), document);
    const passed = reports.filter((report) => report.status === 'PASS').length;
    console.log(`${passed}/${reports.length} questions passed in ${mode} mode. Reports: backend/evals/results/`);
    process.exitCode = passed === reports.length ? 0 : 1;
  } finally {
    await api('/auth/logout', {}).catch(() => undefined);
    await (await MongoService.getInstance().getNativeDb()).collection('auth_users').deleteOne({ _id: benchmarkUser._id });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

(args.has('--models-only') ? modelsOnly() : httpSuite()).catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
