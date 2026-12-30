import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { message } from '../services/workspace';

export function AdminOperations() {
  const [form, setForm] = useState({ mode: 'optimized', timeoutMs: 45000, allowFallback: true });
  const [uri, setUri] = useState('mongodb://127.0.0.1:27017/insightai');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [audit, setAudit] = useState<{ events: any[]; queries: any[] }>();
  useEffect(() => {
    void api.get('/api/admin/settings').then(({ data }) => setForm(data.settings)).catch((err) => setError(message(err)));
  }, []);
  async function run(task: () => Promise<void>) {
    setBusy(true); setNotice(''); setError('');
    try { await task(); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <form className="workspace-panel grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
      e.preventDefault(); void run(async () => { await api.put('/api/admin/settings', form); setNotice('Model settings saved.'); });
    }}>
      <h2 className="text-lg font-semibold sm:col-span-2">Model settings</h2>
      <label className="text-sm">Default mode<select className="workspace-input mt-1" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
        <option value="optimized">Optimized</option><option value="multi-agent">Multi-agent</option></select></label>
      <label className="text-sm">Inference timeout (ms)<input required type="number" min={5000} max={180000}
        className="workspace-input mt-1" value={form.timeoutMs} onChange={(e) => setForm({ ...form, timeoutMs: Number(e.target.value) })} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.allowFallback} onChange={(e) => setForm({ ...form, allowFallback: e.target.checked })} /> Enable deterministic fallback</label>
      <button disabled={busy} className="workspace-button justify-center">Save settings</button>
    </form>
    <form className="workspace-panel space-y-3" onSubmit={(e) => {
      e.preventDefault(); void run(async () => { await api.post('/api/admin/database/probe', { uri }); setNotice('MongoDB connection test passed.'); });
    }}>
      <h2 className="text-lg font-semibold">MongoDB connection tests</h2>
      <p className="text-sm text-slate-500">Test a local endpoint or the Atlas data source configured in the backend environment.</p>
      <label className="block text-sm">Local MongoDB URI<input autoComplete="off" className="workspace-input mt-1" value={uri} onChange={(e) => setUri(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className="workspace-button">Test local connection</button>
        <button type="button" disabled={busy} className="workspace-button" onClick={() => void run(async () => {
          const { data } = await api.get('/api/admin/database/atlas');
          const dbText = data.database || 'Atlas';
          const skipped = data.skipped ? ` (${data.skipped} skipped without numeric metrics)` : '';
          setNotice(
            data.mode === 'auto'
              ? `Atlas connected${data.host ? ` (${data.host})` : ''}. Auto-discovered ${data.collections} dataset(s) from ${dbText}${skipped}.`
              : `Atlas connected to ${dbText}${data.host ? ` (${data.host})` : ''}. Verified read access to ${data.collections} configured collection(s).`
          );
        })}>Test Atlas connection</button>
      </div>
    </form>
    <section className="workspace-panel">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Audit logs</h2>
        <button disabled={busy} className="workspace-button" onClick={() => run(async () => setAudit((await api.get('/api/admin/audit')).data))}>Load audit logs</button></div>
      {audit && <div className="mt-3 max-h-80 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th scope="col">Event</th><th scope="col">Subject</th><th scope="col">Time</th></tr></thead>
        <tbody>{[...audit.events.map((event) => [event.action, event.subject, event.at]), ...audit.queries.map((query) =>
          [`Query ${query.validationStatus}`, query.userQuestion, query.timestamp])].map(([action, subject, at], index) => <tr key={index} className="border-t border-slate-200">
          <td className="py-2 pr-2">{action}</td><td className="py-2 pr-2">{subject}</td><td className="whitespace-nowrap py-2">{new Date(at).toLocaleString()}</td>
        </tr>)}</tbody></table></div>}
    </section>
  </div>;
}
