import React, { useEffect, useState } from 'react';
import { Bot, Cpu, RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getModelsStatus, testModelsApi } from '../services/platform';
import { message } from '../services/workspace';

const labels: Record<string, string> = {
  orchestrator: 'Orchestrator Agent',
  query: 'Query Agent',
  insights: 'Insights Agent',
};

export const ModelsView: React.FC = () => {
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('7d');
  const [data, setData] = useState<any>();
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async (r = range) => {
    setError('');
    try { setData(await getModelsStatus(r)); }
    catch (e) { setError(message(e)); }
  };

  useEffect(() => { void load(range); }, [range]);

  const test = async () => {
    setTesting(true); setNotice(''); setError('');
    try {
      const res = await testModelsApi();
      setNotice(res.reachable ? 'Ollama endpoint is reachable and verified.' : (res.error || 'Ollama is unreachable.'));
      await load(range);
    } catch (e) { setError(message(e)); }
    finally { setTesting(false); }
  };

  const usageByRole = new Map<string, any>((data?.usage?.roles ?? []).map((r: any) => [r.role, r]));
  const hw = data?.hardware;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <section className="workspace-panel flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Local AI Models & Telemetry</h2>
          <p className="text-xs text-slate-500">
            Endpoint: {data?.endpoint ?? '—'} · Status: <strong>{data?.reachable ? 'Connected' : 'Offline'}</strong> · {data?.offlineMode ? 'Offline mode' : 'Hybrid mode'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Usage time range" value={range} onChange={(e) => setRange(e.target.value as any)} className="workspace-input w-auto">
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
          {data?.canConfigure && (
            <button type="button" disabled={testing} onClick={() => void test()} className="workspace-button">
              <RefreshCw size={15} className={testing ? 'animate-spin' : ''} /> Test connection
            </button>
          )}
        </div>
      </section>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {/* Three Custom Models */}
      <div className="grid gap-4 md:grid-cols-3">
        {(data?.models ?? []).map((m: any) => {
          const stat = usageByRole.get(m.role);
          return (
            <article key={m.role} className="workspace-panel space-y-3">
              <div className="flex items-center justify-between">
                <Bot size={21} className="text-blue-600" />
                <span className={`rounded-lg px-2 py-0.5 text-xs font-medium ${m.available ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                  {m.available ? 'Installed' : 'Unavailable'}
                </span>
              </div>
              <div>
                <h3 className="font-semibold">{labels[m.role] ?? m.role}</h3>
                <p className="break-all font-mono text-xs text-slate-500">{m.model}</p>
              </div>
              <dl className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
                <dt className="text-slate-500">Size</dt><dd>{m.size ? `${(m.size / 1e6).toFixed(0)} MB ${m.quantization ?? ''}` : '—'}</dd>
                <dt className="text-slate-500">Context</dt><dd>{m.loadedContext ?? m.context} tok</dd>
                <dt className="text-slate-500">Invocations</dt><dd>{stat ? stat.invocations : 0}</dd>
                <dt className="text-slate-500">Success rate</dt><dd>{stat ? `${stat.successRate}%` : '—'}</dd>
                <dt className="text-slate-500">Avg latency</dt><dd>{stat ? `${stat.avgLatencyMs} ms` : '—'}</dd>
                <dt className="text-slate-500">Tokens (in/out)</dt><dd>{stat ? `${stat.promptTokens} / ${stat.completionTokens}` : '—'}</dd>
                <dt className="text-slate-500">Processor</dt><dd>{m.processor ?? 'Idle / unloaded'}</dd>
                <dt className="text-slate-500">Fallback rate</dt><dd>{stat ? `${stat.fallbackRate}%` : '—'}</dd>
              </dl>
            </article>
          );
        })}
      </div>

      {/* Hardware Metrics */}
      {hw && (
        <section className="workspace-panel grid gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-3">
            <Cpu size={20} className="text-blue-600" />
            <div><p className="text-xs text-slate-500">Host RAM</p><p className="font-semibold">{(hw.ramUsedMB / 1024).toFixed(1)} / {(hw.ramTotalMB / 1024).toFixed(1)} GB</p></div>
          </div>
          <div><p className="text-xs text-slate-500">CPU Threads</p><p className="font-semibold">{hw.cpuCount}</p></div>
          <div>
            <p className="text-xs text-slate-500">GPU / VRAM</p>
            <p className="font-semibold">{hw.gpu ? `${hw.gpu.name} (${hw.gpu.memoryUsedMB}/${hw.gpu.memoryTotalMB} MB · ${hw.gpu.utilizationPct}%)` : 'Not measurable'}</p>
          </div>
        </section>
      )}

      {/* Real Usage Chart */}
      <section className="workspace-panel">
        <h3 className="mb-3 font-semibold">Inference Activity ({range})</h3>
        {data?.usage?.series?.length ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.usage.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="bucket" fontSize={11} />
                <YAxis fontSize={11} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="orchestrator" name="Orchestrator" fill="#2563eb" stackId="a" />
                <Bar dataKey="query" name="Query" fill="#0891b2" stackId="a" />
                <Bar dataKey="insights" name="Insights" fill="#4f46e5" stackId="a" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="py-8 text-center text-sm text-slate-500">No recorded model invocations in this period yet. Real telemetry is recorded automatically during Ask Agent, Flows, and Schedules.</p>}
      </section>
    </div>
  );
};
