import React, { useEffect, useState } from 'react';
import { Plus, Shield, Users } from 'lucide-react';
import { api } from '../services/api';
import { message, Role, roleName, User } from '../services/workspace';
import { UserManagement } from './UserManagement';

export const AdminView: React.FC<{ role: Role }> = ({ role }) => {
  if (role === 'ADMIN') return <UserManagement />;
  return <TeamLeaderPanel />;
};

const TeamLeaderPanel: React.FC = () => {
  const [members, setMembers] = useState<User[]>([]);
  const [datasets, setDatasets] = useState<{ id: string; title: string }[]>([]);
  const [activity, setActivity] = useState<{ userId: string; action: string; at: string }[]>([]);
  const [form, setForm] = useState({ name: '', username: '', email: '', password: '', datasetIds: [] as string[] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = async () => {
    const [ov, act] = await Promise.all([api.get('/api/team/overview'), api.get('/api/team/activity')]);
    setMembers(ov.data.members ?? []);
    setDatasets(ov.data.datasets ?? []);
    setActivity(act.data.events ?? []);
  };

  useEffect(() => { void refresh().catch((e) => setError(message(e))); }, []);

  const createWorker = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/api/team/workers', { ...form, email: form.email || undefined });
      setForm({ name: '', username: '', email: '', password: '', datasetIds: [] });
      await refresh();
      setNotice('Worker account created in your team.');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  const toggleEnabled = async (worker: User) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/api/team/workers/${worker._id}`, { enabled: !worker.enabled });
      await refresh();
      setNotice(`Account ${worker.enabled ? 'disabled' : 'enabled'}.`);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">
        <Shield size={14} className="mr-1 inline" /> Team Leader scope: you can create and manage Worker accounts only within your assigned team. Role changes and global settings require an Administrator.
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="workspace-panel space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Users size={19} className="text-blue-600" /> Team Members</h2>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Action</th></tr></thead>
            <tbody>{members.map((m) => (
              <tr key={m._id} className="border-t border-slate-100">
                <td className="px-3 py-2"><strong className="block">{m.name}</strong><span className="text-xs text-slate-500">{m.username}</span></td>
                <td className="px-3 py-2">{roleName[m.role]}</td>
                <td className="px-3 py-2">{m.enabled ? 'Enabled' : 'Disabled'}</td>
                <td className="px-3 py-2">{m.role === 'WORKER' ? <button type="button" disabled={busy} onClick={() => void toggleEnabled(m)} className="text-xs text-blue-600 hover:underline">{m.enabled ? 'Disable' : 'Enable'}</button> : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>

        <form onSubmit={createWorker} className="workspace-panel space-y-3">
          <h3 className="flex items-center gap-2 text-base font-semibold"><Plus size={17} /> Add Worker to Your Team</h3>
          <label className="block text-sm font-medium">Display name<input className="workspace-input mt-1" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="block text-sm font-medium">Username<input className="workspace-input mt-1" required minLength={3} maxLength={40} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
          <label className="block text-sm font-medium">Email (optional)<input type="email" className="workspace-input mt-1" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label className="block text-sm font-medium">Initial password (min 12 chars)<input type="password" className="workspace-input mt-1" required minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
          {datasets.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Team datasets</legend>
              <div className="space-y-1">{datasets.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.datasetIds.includes(d.id)} onChange={(e) => setForm({ ...form, datasetIds: e.target.checked ? [...form.datasetIds, d.id] : form.datasetIds.filter((x) => x !== d.id) })} />
                  {d.title}
                </label>
              ))}</div>
            </fieldset>
          )}
          <button disabled={busy} className="workspace-button">Create Worker</button>
        </form>
      </div>

      {activity.length > 0 && (
        <section className="workspace-panel space-y-2">
          <h3 className="text-sm font-semibold">Recent Team Activity</h3>
          <ul className="divide-y divide-slate-100 text-xs">
            {activity.slice(0, 15).map((e, i) => (
              <li key={i} className="flex justify-between py-1.5"><span>{e.action}</span><span className="text-slate-400">{new Date(e.at).toLocaleString()}</span></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
