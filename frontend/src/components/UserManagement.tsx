import React, { useEffect, useState } from 'react';
import { Plus, Save, Users } from 'lucide-react';
import { api, DatasetSummary, fetchDatasets } from '../services/api';
import { message, Role, roleName, Team, User } from '../services/workspace';

const blank = { username: '', name: '', role: 'WORKER' as Role, teamId: '', datasetIds: [] as string[], enabled: true, password: '' };

export function UserManagement() {
  const [users, setUsers] = useState<User[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [id, setId] = useState<string>();
  const [form, setForm] = useState(blank);
  const [newTeam, setNewTeam] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const [accounts, data] = await Promise.all([api.get('/api/admin/users'), fetchDatasets()]);
    setUsers(accounts.data.users); setTeams(accounts.data.teams); setDatasets(data);
  }
  useEffect(() => { void refresh().catch((err) => setError(message(err))); }, []);
  function reset() { setId(undefined); setForm(blank); }
  function edit(user: User) {
    setId(user._id);
    setForm({ username: user.username, name: user.name, role: user.role, teamId: user.teamId ?? '',
      datasetIds: user.datasetIds, enabled: user.enabled, password: '' });
  }
  async function action(change: () => Promise<unknown>, complete: string) {
    setBusy(true); setError(''); setNotice('');
    try { await change(); await refresh(); setNotice(complete); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  const update = <K extends keyof typeof blank>(key: K, value: (typeof blank)[K]) => setForm((current) => ({ ...current, [key]: value }));

  return <div className="mx-auto max-w-6xl space-y-5">
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
      <section className="workspace-panel overflow-hidden">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Users size={19} className="text-blue-600" /> Local accounts</h2>
          <button onClick={reset} className="workspace-button"><Plus size={16} /> New user</button>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr>{['Name', 'Role', 'Team', 'Status', 'Actions'].map((column) => <th scope="col" key={column} className="px-3 py-2">{column}</th>)}</tr></thead>
          <tbody>{users.map((user) => <tr key={user._id} className="border-t border-slate-200">
            <td className="px-3 py-3"><strong className="block">{user.name}</strong><span className="text-xs text-slate-500">{user.username}</span></td>
            <td className="whitespace-nowrap px-3 py-3">{roleName[user.role]}</td>
            <td className="px-3 py-3">{teams.find((team) => team._id === user.teamId)?.name ?? '—'}</td>
            <td className="px-3 py-3"><span className={user.enabled ? 'text-emerald-700' : 'text-slate-500'}>{user.enabled ? 'Enabled' : 'Disabled'}</span></td>
            <td className="px-3 py-3"><button type="button" className="text-blue-600 hover:underline" onClick={() => edit(user)} aria-label={`Edit ${user.name}`}>Edit</button></td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <form className="workspace-panel space-y-4" onSubmit={(event) => {
        event.preventDefault();
        const input = { ...form, teamId: form.teamId || null, password: form.password || undefined };
        void action(async () => {
          if (id) await api.patch('/api/admin/users/' + id, input);
          else await api.post('/api/admin/users', input);
          setForm((previous) => ({ ...previous, password: '' }));
        }, id ? 'Account updated.' : 'User created.');
      }}>
        <h2 className="text-lg font-semibold">{id ? 'Edit account' : 'Create user'}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Display name<input className="workspace-input mt-1" required maxLength={80} value={form.name} onChange={(e) => update('name', e.target.value)} /></label>
          <label className="text-sm font-medium">Username<input className="workspace-input mt-1" required minLength={3} maxLength={40} value={form.username} onChange={(e) => update('username', e.target.value)} /></label>
          <label className="text-sm font-medium">Role<select disabled={id === 'first-admin'} className="workspace-input mt-1" value={form.role}
            onChange={(e) => update('role', e.target.value as Role)}>{Object.entries(roleName).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-sm font-medium">Team<select className="workspace-input mt-1" value={form.teamId} onChange={(e) => update('teamId', e.target.value)}>
            <option value="">No team</option>{teams.map((team) => <option key={team._id} value={team._id}>{team.name}</option>)}</select></label>
        </div>
        <label className="block text-sm font-medium">{id ? 'New password (optional)' : 'Initial password'}<input className="workspace-input mt-1"
          type="password" autoComplete="new-password" required={!id} minLength={12} maxLength={256} value={form.password} onChange={(e) => update('password', e.target.value)} /></label>
        {form.role === 'WORKER' && <fieldset>
          <legend className="mb-2 text-sm font-medium">Assigned datasets</legend>
          <div className="max-h-40 space-y-1 overflow-auto">
            {datasets.filter((dataset) => !dataset.teamId || dataset.teamId === form.teamId).map((dataset) => <label key={dataset.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.datasetIds.includes(dataset.id)} onChange={(e) => update('datasetIds', e.target.checked ?
                [...form.datasetIds, dataset.id] : form.datasetIds.filter((item) => item !== dataset.id))} /> {dataset.title}
            </label>)}
          </div>
        </fieldset>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={id === 'first-admin'} checked={form.enabled} onChange={(e) => update('enabled', e.target.checked)} /> Account enabled</label>
        <button disabled={busy} className="workspace-button"><Save size={16} /> {id ? 'Save changes' : 'Create account'}</button>
      </form>
    </div>
    <section className="workspace-panel space-y-4">
      <h2 className="text-lg font-semibold">Teams and dataset assignments</h2>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        const slug = newTeam.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        if (!slug) { setError('Team names need a letter or number.'); return; }
        void action(async () => { await api.put('/api/admin/teams/' + slug, { name: newTeam }); setNewTeam(''); }, 'Team saved.');
      }}>
        <label className="text-sm font-medium">Team name<input className="workspace-input mt-1" maxLength={46} required value={newTeam} onChange={(e) => setNewTeam(e.target.value)} /></label>
        <button className="workspace-button" disabled={busy}><Plus size={16} /> Save team</button>
      </form>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{datasets.map((dataset) => <label key={dataset.id} className="text-sm font-medium">
        {dataset.title}
        <select aria-label={`Team for ${dataset.title}`} className="workspace-input mt-1" value={dataset.teamId ?? ''} disabled={busy}
          onChange={(e) => { const teamId = e.target.value || null; void action(() => api.put('/api/admin/datasets/' + dataset.id + '/team', { teamId }), 'Dataset assignment updated.'); }}>
          <option value="">No team</option>{teams.map((team) => <option key={team._id} value={team._id}>{team.name}</option>)}
        </select>
      </label>)}</div>
    </section>
  </div>;
}
