import React from 'react';
import { Bot, Database, RefreshCw } from 'lucide-react';
import { AdminOperations } from './AdminOperations';
import { useHealth } from '../hooks/useHealth';

const names: Record<string, string> = { orchestrator: 'Orchestrator', query: 'Query agent', insights: 'Insights agent' };

export const SettingsView: React.FC = () => {
  const { health, error, loading, refresh } = useHealth();
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm text-slate-500"><Database size={16} /> {health?.offlineMode === false ? 'Analytics services' : 'Offline analytics'}</p>
            <h2 className="mt-2 text-2xl font-semibold">{loading && !health ? 'Checking services…' :
              health?.analyticsOperational ? 'Operational' : health ? 'Services need attention' : 'Backend unavailable'}</h2>
          </div>
          <button onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:border-blue-400">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-sm md:grid-cols-5">
          <div><dt className="text-slate-500">Database</dt><dd className="break-words">{health?.database ?? 'Unknown'}</dd></div>
          <div><dt className="text-slate-500">Atlas</dt><dd className="break-words" title={health?.atlas?.host}>{health?.atlas?.configured ? `${health.atlas.dbName} (${health.atlas.collections}${health.atlas.mode === 'auto' ? ', auto' : ''})` : health ? 'Not configured' : 'Unknown'}</dd></div>
          <div><dt className="text-slate-500">Ollama</dt><dd>{health?.llmStatus ?? 'Unknown'}</dd></div>
          <div><dt className="text-slate-500">Default mode</dt><dd>{health?.executionMode === 'multi-agent' ? 'Multi-agent' : health ? 'Optimized' : 'Unknown'}</dd></div>
          <div><dt className="text-slate-500">Deterministic fallback</dt><dd>{health ? health.allowFallback ? 'Enabled' : 'Disabled' : 'Unknown'}</dd></div>
        </dl>
        {(error || health?.llmDetails?.error) && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{error || health?.llmDetails?.error}</p>}
      </section>
      {health?.localModels?.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {health.localModels.map((model) => (
          <section key={model.role} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <Bot size={20} className="text-blue-600" />
              <span className={model.available ? 'text-xs font-medium text-emerald-700' : 'text-xs font-medium text-amber-700'}>
                {model.available ? 'Installed' : health.llmDetails?.reachable ? 'Missing' : 'Unavailable'}
              </span>
            </div>
            <h3 className="mt-4 font-semibold">{names[model.role] ?? model.role}</h3>
            <p className="mt-1 break-all font-mono text-xs text-slate-500">{model.model}</p>
            <dl className="mt-4 grid grid-cols-2 gap-x-2 gap-y-3 border-t border-slate-200 pt-4 text-xs">
              <dt className="text-slate-500">Model size</dt><dd>{model.size ? `${(model.size / 1e6).toFixed(0)} MB ${model.quantization ?? ''}` : '—'}</dd>
              <dt className="text-slate-500">Context</dt><dd>{model.loadedContext ?? model.context} tokens</dd>
              <dt className="text-slate-500">Last inference</dt><dd>{model.lastInferenceMs === undefined ? '—' : `${(model.lastInferenceMs / 1000).toFixed(2)} s`}</dd>
              <dt className="text-slate-500">Prompt / output</dt><dd>{model.promptTokens === undefined ? '—' : `${model.promptTokens} / ${model.completionTokens} tokens`}</dd>
              <dt className="text-slate-500">Processor</dt><dd>{model.processor ?? (model.cpuFallback ? 'Last run used CPU fallback' : 'No loaded model reading')}</dd>
            </dl>
          </section>
        ))}
      </div> : null}
      <AdminOperations />
    </div>
  );
};
