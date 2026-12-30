import React, { useEffect, useState } from 'react';
import { CalendarClock, Copy, GitBranch, Loader2, Play, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { loadHubs, type Hub } from '../services/hubs';
import {
  deleteFlowApi, draftFlow, duplicateFlowApi, getFlowRuns, getFlows, runFlowApi,
  saveFlow, updateFlowApi, type FlowDraft, type FlowRun, type FlowStep, type InsightFlow,
} from '../services/platform';
import { message } from '../services/workspace';

const blankDraft = (): FlowDraft => ({
  name: '',
  description: '',
  hubIds: [],
  parameters: [],
  steps: [{ id: crypto.randomUUID(), title: 'Primary metric summary', operation: 'aggregate_metric', prompt: 'Show total revenue.', metrics: ['revenue'], chartType: 'bar' }],
  reportFormat: 'markdown',
  reportSections: ['Executive KPIs'],
  sharedWithTeam: false,
});

export const FlowsView: React.FC<{ onScheduleFlow?: (flowId: string) => void; initialPrompt?: string }> = ({ onScheduleFlow, initialPrompt }) => {
  const [flows, setFlows] = useState<InsightFlow[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [runs, setRuns] = useState<FlowRun[]>([]);
  const [editingId, setEditingId] = useState<string>();
  const [draft, setDraft] = useState<FlowDraft>(blankDraft);
  const [nlPrompt, setNlPrompt] = useState(initialPrompt ?? '');
  const [runParams, setRunParams] = useState<Record<string, string>>({});
  const [selectedRunFlow, setSelectedRunFlow] = useState<InsightFlow>();
  const [lastRun, setLastRun] = useState<FlowRun>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = async () => {
    const [f, h, r] = await Promise.all([getFlows(), loadHubs(), getFlowRuns()]);
    setFlows(f);
    setHubs(h.hubs.filter((x) => !x.archived));
    setRuns(r);
  };

  useEffect(() => { void refresh().catch((e) => setError(message(e))); }, []);

  const generateDraft = async () => {
    if (!nlPrompt.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { draft: generated } = await draftFlow(nlPrompt);
      setEditingId(undefined);
      setDraft(generated);
      setNotice('Flow draft generated. Review and customize steps below before saving.');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const persistFlow = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (editingId) await updateFlowApi(editingId, draft);
      else await saveFlow(draft);
      await refresh();
      setNotice(editingId ? 'Flow updated (new version saved).' : 'Flow saved.');
      setEditingId(undefined);
      setDraft(blankDraft());
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const execute = async (flow: InsightFlow) => {
    setBusy(true); setError(''); setNotice(''); setLastRun(undefined);
    try {
      const run = await runFlowApi(flow.id, runParams);
      setLastRun(run);
      await refresh();
      setNotice(run.reportId ? 'Flow completed. Report saved and added to Home.' : `Flow finished with status: ${run.status}.`);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const addStep = () => setDraft((d) => ({
    ...d,
    steps: [...d.steps, { id: crypto.randomUUID(), title: 'New step', operation: 'breakdown', prompt: 'Show summary by category.', metrics: [], chartType: 'bar' }],
  }));

  const updateStep = (id: string, patch: Partial<FlowStep>) =>
    setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));

  const addParam = () => setDraft((d) => ({
    ...d,
    parameters: [...d.parameters, { key: `param_${d.parameters.length + 1}`, label: 'Month', type: 'month', required: false, defaultValue: '' }],
  }));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {/* NL Generator */}
      <section className="workspace-panel space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles size={19} className="text-blue-600" /> Generate Flow from Natural Language</h2>
        <p className="text-xs text-slate-500">Describe a repeatable report. InsightAI builds a validated declarative Flow draft using allowlisted operations (no generated code).</p>
        <div className="flex flex-wrap gap-2">
          <input
            className="workspace-input min-w-[260px] flex-1"
            value={nlPrompt}
            onChange={(e) => setNlPrompt(e.target.value)}
            placeholder="Create a monthly business performance report containing revenue, profit, regional sales, best products and recommendations."
          />
          <button type="button" disabled={busy || !nlPrompt.trim()} onClick={() => void generateDraft()} className="workspace-button">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Draft Flow
          </button>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* Flow Builder */}
        <form onSubmit={persistFlow} className="workspace-panel space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold"><GitBranch size={17} className="text-blue-600" /> {editingId ? 'Edit Flow' : 'Create Flow'}</h3>
            <button type="button" onClick={() => { setEditingId(undefined); setDraft(blankDraft()); }} className="text-xs text-blue-600 hover:underline">Reset</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">Flow name<input className="workspace-input mt-1" required maxLength={100} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label className="text-sm font-medium">Report format
              <select className="workspace-input mt-1" value={draft.reportFormat} onChange={(e) => setDraft({ ...draft, reportFormat: e.target.value as FlowDraft['reportFormat'] })}>
                <option value="markdown">Markdown</option><option value="csv">CSV</option><option value="json">JSON</option>
              </select>
            </label>
          </div>
          <label className="block text-sm font-medium">Description<input className="workspace-input mt-1" maxLength={500} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>

          <fieldset>
            <legend className="mb-1 text-sm font-medium">Authorized Hubs</legend>
            <div className="flex flex-wrap gap-2">
              {hubs.map((h) => (
                <label key={h.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                  <input type="checkbox" checked={draft.hubIds.includes(h.id)}
                    onChange={(e) => setDraft((d) => ({ ...d, hubIds: e.target.checked ? [...d.hubIds, h.id] : d.hubIds.filter((x) => x !== h.id) }))} />
                  {h.name}
                </label>
              ))}
            </div>
          </fieldset>

          {/* Parameters */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Input Parameters</span>
              <button type="button" onClick={addParam} className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"><Plus size={13} /> Add parameter</button>
            </div>
            {draft.parameters.map((p, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_auto_auto] gap-2">
                <input className="workspace-input" value={p.label} placeholder="Label" onChange={(e) => setDraft((d) => ({ ...d, parameters: d.parameters.map((x, i) => i === idx ? { ...x, label: e.target.value } : x) }))} />
                <select className="workspace-input" value={p.type} onChange={(e) => setDraft((d) => ({ ...d, parameters: d.parameters.map((x, i) => i === idx ? { ...x, type: e.target.value as any } : x) }))}>
                  <option value="month">Month</option><option value="year">Year</option><option value="date_range">Date range</option>
                  <option value="region">Region</option><option value="product">Product</option><option value="department">Department</option>
                  <option value="text">Text</option><option value="number">Number</option>
                </select>
                <input className="workspace-input w-24" value={p.defaultValue ?? ''} placeholder="Default" onChange={(e) => setDraft((d) => ({ ...d, parameters: d.parameters.map((x, i) => i === idx ? { ...x, defaultValue: e.target.value } : x) }))} />
                <button type="button" onClick={() => setDraft((d) => ({ ...d, parameters: d.parameters.filter((_, i) => i !== idx) }))} className="text-slate-400 hover:text-rose-600"><Trash2 size={15} /></button>
              </div>
            ))}
          </div>

          {/* Steps */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Ordered Analytical Steps</span>
              <button type="button" onClick={addStep} className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"><Plus size={13} /> Add step</button>
            </div>
            {draft.steps.map((step, idx) => (
              <div key={step.id} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="grid items-center gap-2 sm:grid-cols-[auto_1fr_170px_auto]">
                  <span className="text-xs font-semibold text-slate-500">{idx + 1}.</span>
                  <input className="workspace-input min-w-0" value={step.title} onChange={(e) => updateStep(step.id, { title: e.target.value })} placeholder="Step title" />
                  <select className="workspace-input" value={step.operation} onChange={(e) => updateStep(step.id, { operation: e.target.value as FlowStep['operation'] })}>
                    <option value="aggregate_metric">Aggregate KPI</option>
                    <option value="breakdown">Breakdown</option>
                    <option value="compare_previous">Compare Previous</option>
                    <option value="underperforming">Underperforming</option>
                    <option value="search_knowledge">Search Docs</option>
                    <option value="summary_section">Summary</option>
                  </select>
                  {draft.steps.length > 1 ? <button type="button" onClick={() => setDraft((d) => ({ ...d, steps: d.steps.filter((s) => s.id !== step.id) }))} className="text-slate-400 hover:text-rose-600"><Trash2 size={15} /></button> : <span />}
                </div>
                <input className="workspace-input" value={step.prompt} onChange={(e) => updateStep(step.id, { prompt: e.target.value })} placeholder="Question executed for this step (supports {{month}}, {{region}})" />
              </div>
            ))}
          </div>

          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.sharedWithTeam} onChange={(e) => setDraft({ ...draft, sharedWithTeam: e.target.checked })} /> Share Flow with my team</label>
          <button disabled={busy} className="workspace-button"><Save size={16} /> {editingId ? 'Save new version' : 'Save Flow'}</button>
        </form>

        {/* Saved Flows & Runner */}
        <div className="space-y-4">
          <section className="workspace-panel space-y-3">
            <h3 className="text-base font-semibold">Saved Flows ({flows.length})</h3>
            {flows.length === 0 ? <p className="text-sm text-slate-500">No saved Flows yet.</p> : (
              <div className="space-y-2.5">
                {flows.map((f) => (
                  <article key={f.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="block">{f.name}</strong>
                        <span className="text-xs text-slate-500">v{f.version} · {f.steps.length} step{f.steps.length === 1 ? '' : 's'}{f.sharedWithTeam ? ' · Shared' : ''}</span>
                      </div>
                      <div className="flex gap-1.5">
                        <button type="button" aria-label={`Run ${f.name}`} onClick={() => { setSelectedRunFlow(f); setRunParams(Object.fromEntries(f.parameters.map((p) => [p.key, p.defaultValue ?? '']))); }} className="rounded-lg bg-blue-50 p-1.5 text-blue-700 hover:bg-blue-100"><Play size={14} /></button>
                        {onScheduleFlow && <button type="button" aria-label={`Schedule ${f.name}`} onClick={() => onScheduleFlow(f.id)} className="rounded-lg bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200"><CalendarClock size={14} /></button>}
                        <button type="button" aria-label={`Duplicate ${f.name}`} onClick={() => void duplicateFlowApi(f.id).then(refresh)} className="rounded-lg bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200"><Copy size={14} /></button>
                        {f.canManage && <button type="button" aria-label={`Edit ${f.name}`} onClick={() => { setEditingId(f.id); setDraft({ name: f.name, description: f.description, hubIds: f.hubIds, parameters: f.parameters, steps: f.steps, reportFormat: f.reportFormat, reportSections: f.reportSections, sharedWithTeam: f.sharedWithTeam }); }} className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-medium hover:bg-slate-200">Edit</button>}
                        {f.canManage && <button type="button" aria-label={`Delete ${f.name}`} onClick={() => void deleteFlowApi(f.id).then(refresh)} className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600"><Trash2 size={14} /></button>}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {selectedRunFlow && (
            <section className="workspace-panel space-y-3 border-blue-200">
              <h4 className="font-semibold">Run: {selectedRunFlow.name}</h4>
              {selectedRunFlow.parameters.map((p) => (
                <label key={p.key} className="block text-sm font-medium">{p.label}{p.required ? ' *' : ''}
                  <input className="workspace-input mt-1" required={p.required} value={runParams[p.key] ?? ''} onChange={(e) => setRunParams({ ...runParams, [p.key]: e.target.value })} />
                </label>
              ))}
              <button type="button" disabled={busy} onClick={() => void execute(selectedRunFlow)} className="workspace-button">
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Execute Flow
              </button>
            </section>
          )}

          {lastRun && (
            <section className="workspace-panel space-y-2">
              <h4 className="font-semibold">Execution result ({lastRun.status})</h4>
              {lastRun.stepResults.map((s) => (
                <div key={s.stepId} className="rounded-lg bg-slate-50 p-3 text-sm">
                  <strong>{s.title}</strong>
                  <p className="mt-1 text-slate-600">{s.summary}</p>
                </div>
              ))}
            </section>
          )}

          {runs.length > 0 && (
            <section className="workspace-panel space-y-2">
              <h4 className="text-sm font-semibold">Recent Flow Runs</h4>
              <ul className="divide-y divide-slate-100 text-xs">
                {runs.slice(0, 6).map((r) => (
                  <li key={r.id ?? r._id} className="flex items-center justify-between py-2">
                    <span className="font-medium">{r.flowName}</span>
                    <span className="text-slate-500">{r.status} · {new Date(r.startedAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
