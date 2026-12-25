import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, XCircle, AlertTriangle } from 'lucide-react';
import { api } from '../services/api';

interface EvalCase {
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

interface EvalSummary {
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
  cases: EvalCase[];
}

const STATUS = {
  PASS: { icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" />, label: 'Pass', style: 'text-emerald-700' },
  XFAIL: { icon: <AlertTriangle className="h-4 w-4 text-amber-500" />, label: 'Known gap', style: 'text-amber-700' },
  FAIL: { icon: <XCircle className="h-4 w-4 text-rose-600" />, label: 'Fail', style: 'text-rose-700' },
};

/** Results of the automated eval suite: real questions checked against ground truth from MongoDB. */
export const AccuracyView: React.FC = () => {
  const [summary, setSummary] = useState<EvalSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get('/api/analytics/evals')
      .then((r) => setSummary(r.data.summary))
      .catch((err) => setError(err.response?.data?.error ?? err.message));
  }, []);

  if (error) {
    return (
      <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <h2 className="font-bold text-slate-800 mb-2">No eval results yet</h2>
        <p className="text-sm text-slate-600">
          The suite asks a set of real questions and checks every answer against figures computed directly from MongoDB. Run it with{' '}
          <code className="font-mono bg-slate-100 px-1 rounded">npm run eval</code> in <code className="font-mono bg-slate-100 px-1 rounded">backend/</code> and reload this page.
        </p>
        <p className="text-xs text-slate-400 mt-3">{error}</p>
      </div>
    );
  }
  if (!summary) return <div className="h-40 rounded-xl bg-slate-100 animate-pulse" />;

  const { totals, averages } = summary;
  const accuracy = totals.total ? Math.round((totals.pass / totals.total) * 100) : 0;
  const count = ({ passed, measured }: { passed: number; measured: number }) => measured ? `${passed}/${measured}` : '—';
  const tiles = [
    { label: 'Questions answered correctly', value: `${totals.pass}/${totals.total}`, detail: `${accuracy}% · ${totals.xfail} known gaps · ${totals.fail} failures` },
    { label: 'Query accuracy', value: count(summary.measurements.queryAccuracy), detail: 'Results checked against sample CSV totals' },
    { label: 'Numerical grounding', value: count(summary.measurements.grounding), detail: 'Evidence and displayed KPI checks' },
    { label: 'Strict model JSON', value: count(summary.measurements.json), detail: 'Valid JSON / recorded model replies' },
    { label: 'Model inference', value: summary.measurements.averageInferenceMs === undefined ? '—' : `${(summary.measurements.averageInferenceMs / 1000).toFixed(2)}s`, detail: 'Mean per recorded model call' },
    { label: 'Fallback cases', value: `${summary.measurements.fallbackCases}/${totals.total}`, detail: summary.mode ?? 'Recorded questions' },
    { label: 'Average answer time', value: `${(averages.durationMs / 1000).toFixed(1)}s`, detail: `${averages.llmCalls} model calls, ${Math.round(averages.tokens)} tokens per question` },
    { label: 'Last run', value: summary.at ? new Date(summary.at).toLocaleDateString() : '—', detail: `${summary.provider ?? '?'} · ${summary.model ?? 'no model'}` },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {tiles.map((t) => (
          <div key={t.label} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">{t.label}</p>
            <p className="text-2xl font-bold text-slate-800 mt-1">{t.value}</p>
            <p className="text-xs text-slate-500 mt-1">{t.detail}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500 flex items-center gap-1.5">
        <ShieldCheck className="h-4 w-4 text-sky-500" /> Checks use independently calculated values from the synthetic CSV source files.
      </p>
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 text-left">
            <tr>
              <th className="px-4 py-2.5">Result</th>
              <th className="px-4 py-2.5">Question</th>
              <th className="px-4 py-2.5 text-right">Time</th>
              <th className="px-4 py-2.5 text-right">Model calls</th>
              <th className="px-4 py-2.5">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {summary.cases.map((c) => (
              <tr key={c.id} className="align-top">
                <td className={`px-4 py-2.5 whitespace-nowrap font-medium ${STATUS[c.status].style}`}>
                  <span className="inline-flex items-center gap-1.5">{STATUS[c.status].icon} {STATUS[c.status].label}</span>
                </td>
                <td className="px-4 py-2.5 text-slate-700">{c.question}{c.dataset && <div className="text-xs capitalize text-slate-500">{c.dataset}</div>}</td>
                <td className="px-4 py-2.5 text-right text-slate-500 whitespace-nowrap">{(c.durationMs / 1000).toFixed(1)}s</td>
                <td className="px-4 py-2.5 text-right text-slate-500">{c.llmCalls}</td>
                <td className="px-4 py-2.5 text-xs text-slate-500">
                  {Array.from(new Set(c.errors)).map((error) => <div key={error}>{error}</div>)}
                  {c.failedChecks.map((f) => (
                    <div key={f.name}>
                      {f.name}
                      {f.detail ? ` (${f.detail})` : ''}
                      {f.known ? ` · ${f.known}` : ''}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
