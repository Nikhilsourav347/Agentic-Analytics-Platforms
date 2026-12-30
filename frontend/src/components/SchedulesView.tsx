import React, { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Info, Loader2, Pause, Play, Sparkles, Trash2 } from 'lucide-react';
import {
  createScheduleApi, deleteScheduleApi, getFlows, getScheduleRuns, getSchedules,
  parseSchedule, pauseScheduleApi, previewFlowApi, resumeScheduleApi, runScheduleNowApi,
  saveFlow, type FlowDraft, type FlowRun, type InsightFlow, type ScheduleItem, type ScheduleRun,
} from '../services/platform';
import { message } from '../services/workspace';

export const SchedulesView: React.FC<{ initialFlowId?: string }> = ({ initialFlowId }) => {
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [flows, setFlows] = useState<InsightFlow[]>([]);
  const [runs, setRuns] = useState<ScheduleRun[]>([]);
  const [note, setNote] = useState('');
  const [prompt, setPrompt] = useState('');
  const [step, setStep] = useState<'prompt' | 'review' | 'confirm'>('prompt');
  const [draft, setDraft] = useState<FlowDraft>();
  const [previewRun, setPreviewRun] = useState<FlowRun>();
  const [schedConfig, setSchedConfig] = useState({
    name: '', flowId: initialFlowId ?? '', recurrence: 'weekly', dayOfWeek: 1, dayOfMonth: 1,
    intervalDays: 7, timeOfDay: '09:00', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    startDate: new Date().toISOString().slice(0, 10), endDate: '',
    relativePeriod: 'previous_week', missedRunPolicy: 'run_once_on_restart',
    notifyOnComplete: true, notifyOnFailure: true, sharedWithTeam: false,
  });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = async () => {
    const [s, f, r] = await Promise.all([getSchedules(), getFlows(), getScheduleRuns()]);
    setSchedules(s.schedules);
    setNote(s.note);
    setFlows(f);
    setRuns(r);
  };

  useEffect(() => { void refresh().catch((e) => setError(message(e))); }, []);
  useEffect(() => {
    if (initialFlowId) {
      setSchedConfig((c) => ({ ...c, flowId: initialFlowId }));
      setStep('confirm');
    }
  }, [initialFlowId]);

  const askAgent = async () => {
    if (!prompt.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const parsed = await parseSchedule(prompt);
      setDraft(parsed.flowDraft);
      setSchedConfig((c) => ({ ...c, ...parsed.suggestedSchedule }));
      setStep('review');
      setNotice('Flow draft and schedule parsed. Review, edit, or test-run before saving.');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const testDraft = async () => {
    if (!draft) return;
    setBusy(true); setError(''); setPreviewRun(undefined);
    try { setPreviewRun(await previewFlowApi(draft, {})); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const saveDraftAndProceed = async () => {
    if (!draft) return;
    setBusy(true); setError('');
    try {
      const saved = await saveFlow(draft);
      setSchedConfig((c) => ({ ...c, flowId: saved.id, name: c.name || saved.name }));
      await refresh();
      setStep('confirm');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const activateSchedule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!confirmed) { setError('Confirm the schedule summary before activating.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await createScheduleApi({
        ...schedConfig,
        endDate: schedConfig.endDate || undefined,
        confirmed: true,
      });
      await refresh();
      setConfirmed(false);
      setPrompt('');
      setDraft(undefined);
      setPreviewRun(undefined);
      setStep('prompt');
      setNotice('Schedule activated. Generated reports will automatically appear on your Home page.');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const runNow = async (id: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const exec = await runScheduleNowApi(id);
      await refresh();
      setNotice(`Run completed (${exec.status}) for ${exec.periodLabel}.`);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {note && (
        <p className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">
          <Info size={15} className="mt-0.5 shrink-0" /> {note}
        </p>
      )}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {/* Ask Schedule Agent Wizard */}
      <section className="workspace-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles size={19} className="text-blue-600" /> Ask Schedule Agent</h2>
          <div className="flex gap-2 text-xs">
            <button type="button" onClick={() => setStep('prompt')} className={step === 'prompt' ? 'font-semibold text-blue-700 underline' : 'text-slate-500'}>1. Describe</button>
            <button type="button" disabled={!draft} onClick={() => setStep('review')} className={step === 'review' ? 'font-semibold text-blue-700 underline' : 'text-slate-500'}>2. Review Flow</button>
            <button type="button" onClick={() => setStep('confirm')} className={step === 'confirm' ? 'font-semibold text-blue-700 underline' : 'text-slate-500'}>3. Configure & Confirm</button>
          </div>
        </div>

        {step === 'prompt' && (
          <div className="space-y-3">
            <textarea
              rows={3}
              className="workspace-input resize-y"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Every Monday at 9 AM, analyze last week's sales and profit, identify underperforming products, compare with the previous week and give recommendations."
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !prompt.trim()} onClick={() => void askAgent()} className="workspace-button">
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Generate Flow & Schedule Draft
              </button>
              <button type="button" onClick={() => setStep('confirm')} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium hover:border-blue-400">
                Use existing saved Flow
              </button>
            </div>
          </div>
        )}

        {step === 'review' && draft && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Flow name<input className="workspace-input mt-1" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
              <label className="text-sm font-medium">Report format
                <select className="workspace-input mt-1" value={draft.reportFormat} onChange={(e) => setDraft({ ...draft, reportFormat: e.target.value as any })}>
                  <option value="markdown">Markdown</option><option value="csv">CSV</option><option value="json">JSON</option>
                </select>
              </label>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Drafted Steps ({draft.steps.length})</p>
              {draft.steps.map((s, idx) => (
                <div key={s.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                  <strong>{idx + 1}. {s.title}</strong> <span className="text-xs text-slate-500">({s.operation})</span>
                  <input className="workspace-input mt-1" value={s.prompt} onChange={(e) => setDraft({ ...draft, steps: draft.steps.map((x) => x.id === s.id ? { ...x, prompt: e.target.value } : x) })} />
                </div>
              ))}
            </div>
            {previewRun && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <strong>Preview completed ({previewRun.status}):</strong>
                <ul className="mt-1 list-disc pl-4">{previewRun.stepResults.map((r) => <li key={r.stepId}>{r.title}: {r.summary}</li>)}</ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void testDraft()} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium hover:border-blue-400">
                {busy ? <Loader2 size={14} className="inline animate-spin" /> : null} Preview / Test Flow
              </button>
              <button type="button" disabled={busy} onClick={() => void saveDraftAndProceed()} className="workspace-button">
                Approve & Save Flow → Schedule
              </button>
            </div>
          </div>
        )}

        {step === 'confirm' && (
          <form onSubmit={activateSchedule} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm font-medium">Schedule name<input className="workspace-input mt-1" required value={schedConfig.name} onChange={(e) => setSchedConfig({ ...schedConfig, name: e.target.value })} /></label>
              <label className="text-sm font-medium">Saved Flow
                <select className="workspace-input mt-1" required value={schedConfig.flowId} onChange={(e) => setSchedConfig({ ...schedConfig, flowId: e.target.value })}>
                  <option value="">Select a Flow</option>
                  {flows.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium">Recurrence
                <select className="workspace-input mt-1" value={schedConfig.recurrence} onChange={(e) => setSchedConfig({ ...schedConfig, recurrence: e.target.value })}>
                  <option value="once">One-time</option><option value="daily">Daily</option>
                  <option value="weekly">Weekly</option><option value="monthly">Monthly</option>
                  <option value="custom">Custom interval (days)</option>
                </select>
              </label>
              <label className="text-sm font-medium">Time (HH:mm)<input type="time" className="workspace-input mt-1" required value={schedConfig.timeOfDay} onChange={(e) => setSchedConfig({ ...schedConfig, timeOfDay: e.target.value })} /></label>
              <label className="text-sm font-medium">Time zone<input className="workspace-input mt-1" required value={schedConfig.timezone} onChange={(e) => setSchedConfig({ ...schedConfig, timezone: e.target.value })} /></label>
              <label className="text-sm font-medium">Relative period
                <select className="workspace-input mt-1" value={schedConfig.relativePeriod} onChange={(e) => setSchedConfig({ ...schedConfig, relativePeriod: e.target.value })}>
                  <option value="today">Today</option><option value="yesterday">Yesterday</option>
                  <option value="previous_week">Previous week</option><option value="previous_month">Previous month</option>
                  <option value="current_month">Current month</option><option value="last_30_days">Last 30 days</option>
                </select>
              </label>
              <label className="text-sm font-medium">Start date<input type="date" className="workspace-input mt-1" required value={schedConfig.startDate} onChange={(e) => setSchedConfig({ ...schedConfig, startDate: e.target.value })} /></label>
              <label className="text-sm font-medium">End date (optional)<input type="date" className="workspace-input mt-1" value={schedConfig.endDate} onChange={(e) => setSchedConfig({ ...schedConfig, endDate: e.target.value })} /></label>
              <label className="text-sm font-medium">Missed-run recovery
                <select className="workspace-input mt-1" value={schedConfig.missedRunPolicy} onChange={(e) => setSchedConfig({ ...schedConfig, missedRunPolicy: e.target.value })}>
                  <option value="run_once_on_restart">Run once on restart</option><option value="skip">Skip missed runs</option>
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>I confirm this schedule will execute <strong>{schedConfig.recurrence}</strong> at <strong>{schedConfig.timeOfDay} ({schedConfig.timezone})</strong> using my account permissions for <strong>{schedConfig.relativePeriod.replace(/_/g, ' ')}</strong>.</span>
            </label>
            <button type="submit" disabled={busy || !confirmed} className="workspace-button">
              <CheckCircle2 size={16} /> Activate Schedule
            </button>
          </form>
        )}
      </section>

      {/* Active & Paused Schedules */}
      <section className="workspace-panel space-y-3">
        <h3 className="flex items-center gap-2 text-base font-semibold"><CalendarClock size={18} className="text-blue-600" /> Configured Schedules ({schedules.length})</h3>
        {schedules.length === 0 ? <p className="text-sm text-slate-500">No schedules configured yet.</p> : (
          <div className="divide-y divide-slate-100">
            {schedules.map((s) => (
              <article key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <strong className="block truncate">{s.name}</strong>
                  <p className="text-xs text-slate-500">
                    {s.recurrence} at {s.timeOfDay} ({s.timezone}) · {s.relativePeriod.replace(/_/g, ' ')} · Status: <strong>{s.status}</strong>
                    {s.nextRunAt ? ` · Next: ${new Date(s.nextRunAt).toLocaleString()}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => void runNow(s.id)} className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"><Play size={13} /> Run Now</button>
                  {s.canManage && s.status === 'active' && <button type="button" onClick={() => void pauseScheduleApi(s.id).then(refresh)} className="rounded-lg bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200" aria-label={`Pause ${s.name}`}><Pause size={14} /></button>}
                  {s.canManage && s.status === 'paused' && <button type="button" onClick={() => void resumeScheduleApi(s.id).then(refresh)} className="rounded-lg bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100" aria-label={`Resume ${s.name}`}><Play size={14} /></button>}
                  {s.canManage && <button type="button" onClick={() => void deleteScheduleApi(s.id).then(refresh)} className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600" aria-label={`Delete ${s.name}`}><Trash2 size={14} /></button>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Execution History */}
      {runs.length > 0 && (
        <section className="workspace-panel space-y-2">
          <h3 className="text-sm font-semibold">Execution History</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500"><tr><th className="px-2 py-2">Schedule</th><th className="px-2 py-2">Period</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Started</th><th className="px-2 py-2">Duration</th></tr></thead>
              <tbody>{runs.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-2 py-2 font-medium">{r.scheduleName}</td>
                  <td className="px-2 py-2">{r.periodLabel}</td>
                  <td className="px-2 py-2">{r.status}</td>
                  <td className="px-2 py-2">{new Date(r.startedAt).toLocaleString()}</td>
                  <td className="px-2 py-2">{r.durationMs} ms</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
