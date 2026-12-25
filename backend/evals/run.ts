import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { runAnalytics } from '../src/core/runAnalytics.js';
import { getConfig } from '../src/config/env.js';
import { getLLMService } from '../src/services/llm/llmService.js';
import { cases } from './cases.js';
import { CheckResult } from './checks.js';
import { computeSalesTruth } from './truth.js';

/**
 * Usage: npx tsx evals/run.ts [--case=<id>] [--delay-ms=<n>]
 * Uses the same .env as the server. Set LLM_PROVIDER=none to measure the keyword-fallback baseline.
 */
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  })
);
const onlyCase = args.case;
const delayMs = Number(args['delay-ms'] ?? 0);
const stamp = Date.now();

interface CaseReport {
  id: string;
  question: string;
  status: 'PASS' | 'FAIL' | 'XFAIL';
  durationMs: number;
  runId: string;
  llmCalls: number;
  tokens: number;
  fallbackSteps: number;
  guardianRejections: number;
  repairs: number;
  /** Kinds of LLM errors seen in the trace, e.g. rate_limit. */
  llmErrors: string[];
  checks: CheckResult[];
}

const ICON = { PASS: '✅', FAIL: '❌', XFAIL: '🟡' } as const;

async function main() {
  // Evals must measure the model, not cached answers. Pass --cache to keep the cache on.
  if (!args.cache) process.env.LLM_CACHE_TTL_MS = '0';
  const config = getConfig();
  const llm = await getLLMService().status();
  console.log(`\nEval run | provider=${llm.provider} model=${llm.model ?? '-'} enabled=${llm.enabled} reachable=${llm.reachable} allowFallback=${config.allowFallback}`);
  if (llm.error) console.log(`LLM note: ${llm.error}`);

  const truth = await computeSalesTruth();
  console.log(`Ground truth ${truth.prevMonth} -> ${truth.currMonth}: overall ${truth.overallChangePct.toFixed(1)}%, worst region ${truth.worstRegion.name} ${truth.worstRegion.changePct.toFixed(1)}%, worst product ${truth.worstProduct.name} ${truth.worstProduct.changePct.toFixed(1)}%\n`);

  const reports: CaseReport[] = [];
  for (const c of cases.filter((x) => !onlyCase || x.id === onlyCase)) {
    const res = await runAnalytics({
      question: c.question,
      sessionId: `eval-${stamp}-${c.session ?? c.id}`,
    });
    const results = c.checks(truth).map((check) => check(res));
    const hardFailures = results.filter((r) => !r.pass && !r.known);
    const status: CaseReport['status'] = hardFailures.length > 0 ? 'FAIL' : results.some((r) => !r.pass) ? 'XFAIL' : 'PASS';

    reports.push({
      id: c.id,
      question: c.question,
      status,
      durationMs: res.metrics.totalDurationMs,
      runId: res.runId,
      llmCalls: res.metrics.llmCalls,
      tokens: res.metrics.promptTokens + res.metrics.completionTokens,
      fallbackSteps: res.metrics.fallbackSteps,
      guardianRejections: res.trace.filter((s) => s.agent === 'Query Guardian' && s.status === 'failed').length,
      repairs: res.trace.filter((s) => s.action === 'Repair pipeline').length,
      llmErrors: res.trace.map((s) => (s.details?.llmError as any)?.kind).filter(Boolean),
      checks: results,
    });

    const last = reports[reports.length - 1];
    console.log(`${ICON[status]} ${c.id.padEnd(24)} ${String(last.durationMs).padStart(6)}ms  llm=${last.llmCalls} tok=${last.tokens} fallback=${last.fallbackSteps} guardianRej=${last.guardianRejections} repairs=${last.repairs}${last.llmErrors.length ? ` llmErrors=${last.llmErrors.join(',')}` : ''}`);
    for (const r of results.filter((x) => !x.pass)) {
      console.log(`     ${r.known ? '🟡 known' : '✗'} ${r.name}${r.detail ? ` (${r.detail})` : ''}${r.known ? `\n       ↳ ${r.known}` : ''}`);
    }
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  }

  const rateLimited = reports.filter((r) => r.llmErrors.includes('rate_limit')).length;
  if (rateLimited) console.log(`\n⚠ ${rateLimited} case(s) hit the provider rate limit, so their results measure the fallback, not the model. Re-run with a larger --delay-ms.`);
  const count = (s: CaseReport['status']) => reports.filter((r) => r.status === s).length;
  const avg = (pick: (r: CaseReport) => number) => (reports.reduce((a, r) => a + pick(r), 0) / Math.max(1, reports.length)).toFixed(1);
  console.log(`\nAverages per question: ${avg((r) => r.durationMs)}ms | model calls ${avg((r) => r.llmCalls)} | tokens ${avg((r) => r.tokens)} | guardian rejections ${avg((r) => r.guardianRejections)} | repairs ${avg((r) => r.repairs)}`);
  console.log(`\nPASS ${count('PASS')} | XFAIL ${count('XFAIL')} | FAIL ${count('FAIL')} | total ${reports.length}`);

  const outDir = path.resolve(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  const report = { at: new Date().toISOString(), llm: { provider: llm.provider, model: llm.model, enabled: llm.enabled }, truth, reports };
  fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(report, null, 2));
  console.log(`Report: evals/results/latest.json`);

  await mongoose.disconnect();
  process.exitCode = count('FAIL') > 0 ? 1 : 0;
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
