import React, { useEffect, useState } from 'react';
import { Compass, Loader2, Play, Trash2 } from 'lucide-react';
import { loadHubs, type Hub } from '../services/hubs';
import { deleteResearchApi, getResearchList, planResearchApi, runResearchApi } from '../services/platform';
import { message } from '../services/workspace';

export const ResearchView: React.FC = () => {
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [webConfigured, setWebConfigured] = useState(false);
  const [objective, setObjective] = useState('');
  const [location, setLocation] = useState('');
  const [hubIds, setHubIds] = useState<string[]>([]);
  const [includeWeb, setIncludeWeb] = useState(false);
  const [plan, setPlan] = useState<any>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    const [h, r] = await Promise.all([loadHubs(), getResearchList()]);
    setHubs(h.hubs.filter((x) => !x.archived));
    setWebConfigured(!!r.webSearchConfigured);
    setRecords(r.records ?? []);
  };

  useEffect(() => { void refresh().catch((e) => setError(message(e))); }, []);

  const buildPlan = async () => {
    setBusy(true); setError('');
    try { setPlan(await planResearchApi({ objective, location: location || undefined, hubIds, includeWeb })); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const execute = async () => {
    setBusy(true); setError('');
    try {
      await runResearchApi({ objective, location: location || undefined, hubIds, includeWeb });
      setPlan(undefined);
      setObjective('');
      await refresh();
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <section className="workspace-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Compass size={19} className="text-blue-600" /> Insight Research</h2>
            <p className="text-xs text-slate-500">Internal evidence research across authorized Hubs with optional public web search. Never invents competitors or sources.</p>
          </div>
          <span className={`rounded-lg px-2.5 py-1 text-xs font-medium ${webConfigured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
            {webConfigured ? 'Web search configured' : 'Internal-only (web search unconfigured)'}
          </span>
        </div>
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <label className="block text-sm font-medium">Research objective
          <textarea rows={2} className="workspace-input mt-1" value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="Research competing companies near our business location and compare services and market positioning." />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Location (optional)<input className="workspace-input mt-1" value={location} onChange={(e) => setLocation(e.target.value)} /></label>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeWeb} onChange={(e) => setIncludeWeb(e.target.checked)} />
              Include public web search (requires provider keys & internet)
            </label>
          </div>
        </div>
        {hubs.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {hubs.map((h) => (
              <label key={h.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                <input type="checkbox" checked={hubIds.includes(h.id)} onChange={(e) => setHubIds((prev) => e.target.checked ? [...prev, h.id] : prev.filter((x) => x !== h.id))} />
                {h.name}
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || objective.trim().length < 5} onClick={() => void buildPlan()} className="workspace-button">
            {busy ? <Loader2 size={15} className="animate-spin" /> : null} Generate Research Plan
          </button>
          {plan && (
            <button type="button" disabled={busy} onClick={() => void execute()} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
              <Play size={15} /> Execute Plan
            </button>
          )}
        </div>
        {plan && (
          <ol className="list-decimal space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-4 pl-8 text-sm text-slate-700">
            {plan.plan.map((s: string, i: number) => <li key={i}>{s}</li>)}
          </ol>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">Saved Research ({records.length})</h3>
        {records.map((r) => (
          <article key={r.id} className="workspace-panel space-y-2 text-sm">
            <div className="flex items-start justify-between gap-2">
              <strong>{r.objective}</strong>
              <button type="button" aria-label="Delete research" onClick={() => void deleteResearchApi(r.id).then(refresh)} className="text-slate-400 hover:text-rose-600"><Trash2 size={15} /></button>
            </div>
            {r.limitations?.length ? <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{r.limitations.join(' ')}</p> : null}
            {r.internalFindings?.length ? (
              <ul className="space-y-1.5">
                {r.internalFindings.map((f: any, idx: number) => (
                  <li key={idx} className="rounded-lg bg-slate-50 p-2 text-xs">
                    <strong>{f.title}</strong> ({f.hub} · {f.location}): {f.excerpt.slice(0, 200)}
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-500">No internal excerpts matched.</p>}
          </article>
        ))}
      </section>
    </div>
  );
};
