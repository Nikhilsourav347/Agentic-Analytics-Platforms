import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Summary of the latest eval run (written by `npm run eval` to evals/results/latest.json) for the
 * Accuracy page. The file is produced locally and is not committed or shipped in the Docker image.
 */

export interface EvalCaseSummary {
  id: string;
  question: string;
  dataset?: string;
  errors: string[];
  status: 'PASS' | 'FAIL' | 'XFAIL';
  durationMs: number;
  llmCalls: number;
  tokens: number;
  guardianRejections: number;
  failedChecks: Array<{ name: string; detail?: string; known?: string }>;
}

export interface EvalSummary {
  at: string;
  provider?: string;
  model?: string;
  totals: { pass: number; xfail: number; fail: number; total: number };
  averages: { durationMs: number; llmCalls: number; tokens: number };
  mode?: string;
  measurements: {
    queryAccuracy: { passed: number; measured: number };
    grounding: { passed: number; measured: number };
    json: { passed: number; measured: number };
    fallbackCases: number;
    averageInferenceMs?: number;
  };
  cases: EvalCaseSummary[];
}

export const EVAL_RESULTS_PATH = path.resolve(process.cwd(), 'evals/results/latest.json');

export async function readEvalSummary(file = EVAL_RESULTS_PATH): Promise<EvalSummary | undefined> {
  let raw: any;
  try {
    raw = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
  const reports: any[] = Array.isArray(raw?.reports) ? raw.reports : [];
  const count = (s: string) => reports.filter((r) => r.status === s).length;
  const avg = (key: string) =>
    reports.length ? Math.round((reports.reduce((a, r) => a + Number(r[key] ?? 0), 0) / reports.length) * 10) / 10 : 0;
  const tally = (name: string) => {
    const checks = reports.flatMap((report) => report.checks ?? []).filter((check) => check.name === name);
    return { passed: checks.filter((check) => check.pass).length, measured: checks.length };
  };
  const sum = (key: string) => reports.reduce((total, report) => total + Number(report[key] ?? 0), 0);
  return {
    at: String(raw.at ?? ''),
    provider: raw.llm?.provider,
    model: raw.llm?.model,
    totals: { pass: count('PASS'), xfail: count('XFAIL'), fail: count('FAIL'), total: reports.length },
    averages: { durationMs: avg('durationMs'), llmCalls: avg('llmCalls'), tokens: avg('tokens') },
    mode: raw.mode,
    measurements: {
      queryAccuracy: tally('Query execution accuracy'),
      grounding: tally('Numerical grounding'),
      json: { passed: sum('validJson'), measured: sum('jsonResponses') },
      fallbackCases: reports.filter((r) => r.fallbackSteps > 0).length,
      averageInferenceMs: sum('llmCalls') && reports.some((r) => r.inferenceMs !== undefined)
        ? Math.round(sum('inferenceMs') / sum('llmCalls')) : undefined,
    },
    cases: reports.map((r) => ({
      id: r.id,
      question: r.question,
      dataset: r.dataset,
      errors: r.errors ?? r.llmErrors ?? [],
      status: r.status,
      durationMs: r.durationMs,
      llmCalls: r.llmCalls,
      tokens: r.tokens,
      guardianRejections: r.guardianRejections ?? 0,
      failedChecks: (r.checks ?? []).filter((c: any) => !c.pass).map((c: any) => ({ name: c.name, detail: c.detail, known: c.known })),
    })),
  };
}
