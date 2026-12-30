import React, { useEffect, useState } from 'react';
import { KeyRound, Layers3, Save, Shield, Users } from 'lucide-react';
import { api } from '../services/api';
import { message, roleName, User } from '../services/workspace';

interface ProfileData {
  user: User & { email?: string; avatarUrl?: string; createdAt?: string; lastLoginAt?: string; preferences?: Record<string, unknown> };
  team: { _id: string; name: string } | null;
  hubs: { id: string; name: string; sourceCount: number }[];
}

export const ProfileView: React.FC<{ section: 'profile' | 'team' | 'security'; onUpdated: (user: User) => void; onPasswordChanged: () => void }> = ({
  section, onUpdated, onPasswordChanged,
}) => {
  const [data, setData] = useState<ProfileData>();
  const [teamMembers, setTeamMembers] = useState<{ _id: string; name: string; username: string; role: string }[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    void api.get<ProfileData>('/api/profile').then(({ data: d }) => {
      setData(d);
      setName(d.user.name);
      setEmail(d.user.email ?? '');
    }).catch((e) => setError(message(e)));
    if (section === 'team') {
      void api.get('/api/profile/team').then(({ data: d }) => setTeamMembers(d.members ?? [])).catch(() => undefined);
    }
  }, [section]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: res } = await api.patch('/api/profile', { name, email });
      onUpdated(res.user);
      setNotice('Profile saved.');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmPassword) { setError('New passwords do not match.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/api/profile/password', { currentPassword, newPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setNotice('Password updated. Please sign in again.');
      setTimeout(onPasswordChanged, 900);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  if (section === 'team') {
    return (
      <section className="mx-auto max-w-4xl space-y-5">
        <div className="workspace-panel">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Users size={19} className="text-blue-600" /> {data?.team?.name ?? 'No assigned team'}</h2>
          <p className="mt-1 text-sm text-slate-500">Active members in your assigned team.</p>
          {teamMembers.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No team members to display.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {teamMembers.map((m) => (
                <li key={m._id} className="flex items-center justify-between py-3 text-sm">
                  <div><strong className="block">{m.name}</strong><span className="text-xs text-slate-500">{m.username}</span></div>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{roleName[m.role as keyof typeof roleName] ?? m.role}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    );
  }

  if (section === 'security') {
    return (
      <section className="mx-auto max-w-xl space-y-5">
        <form onSubmit={changePassword} className="workspace-panel space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><KeyRound size={19} className="text-blue-600" /> Security and Password</h2>
          <p className="text-xs text-slate-500">Changing your password signs out all active sessions for your account.</p>
          {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
          <label className="block text-sm font-medium">Current password<input type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="workspace-input mt-1" /></label>
          <label className="block text-sm font-medium">New password (min 12 chars)<input type="password" required minLength={12} maxLength={256} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="workspace-input mt-1" /></label>
          <label className="block text-sm font-medium">Confirm new password<input type="password" required minLength={12} maxLength={256} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="workspace-input mt-1" /></label>
          <button disabled={busy} className="workspace-button"><Save size={16} /> Update password</button>
        </form>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <form onSubmit={saveProfile} className="workspace-panel space-y-4">
        <div className="flex items-center gap-4">
          <div className="grid size-14 place-items-center rounded-2xl bg-blue-600 text-xl font-semibold text-white">
            {(name || data?.user.username || '?').slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h2 className="text-xl font-semibold">{data?.user.name ?? 'Loading…'}</h2>
            <p className="text-xs text-slate-500">{data?.user.username} · {data ? roleName[data.user.role] : ''}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Display name<input className="workspace-input mt-1" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="text-sm font-medium">Email<input type="email" className="workspace-input mt-1" maxLength={120} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="optional@example.com" /></label>
        </div>
        <dl className="grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-xs text-slate-500">Role (read-only)</dt><dd className="flex items-center gap-1 font-medium"><Shield size={13} className="text-blue-600" /> {data ? roleName[data.user.role] : '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">Assigned team</dt><dd>{data?.team?.name ?? 'Organization / None'}</dd></div>
          <div><dt className="text-xs text-slate-500">Account created</dt><dd>{data?.user.createdAt ? new Date(data.user.createdAt).toLocaleDateString() : '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">Last login</dt><dd>{data?.user.lastLoginAt ? new Date(data.user.lastLoginAt).toLocaleString() : 'Current session'}</dd></div>
        </dl>
        <button disabled={busy} className="workspace-button"><Save size={16} /> Save profile</button>
      </form>
      <div className="workspace-panel">
        <h3 className="flex items-center gap-2 font-semibold"><Layers3 size={17} className="text-blue-600" /> Authorized Insight Hubs</h3>
        {data?.hubs.length ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {data.hubs.map((h) => (
              <li key={h.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <span className="font-medium">{h.name}</span>
                <span className="text-xs text-slate-500">{h.sourceCount} sources</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-slate-500">No Insight Hubs assigned yet.</p>}
      </div>
    </section>
  );
};
