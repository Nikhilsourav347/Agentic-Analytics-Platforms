import React, { useState } from 'react';
import { Activity, ArrowRight, BarChart3, Database, Loader2, LockKeyhole, Moon, ShieldCheck, Sun } from 'lucide-react';
import { login, message, Role, User } from '../services/workspace';

const loginRoles: ReadonlyArray<{ value: Role; label: string }> = [
  { value: 'ADMIN', label: 'Admin' },
  { value: 'TEAM_LEADER', label: 'Team Leader' },
  { value: 'WORKER', label: 'Worker' },
];

export function LoginView({ onLogin, onTheme, dark }: { onLogin: (user: User) => void; onTheme: () => void; dark: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('ADMIN');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setWorking(true);
    setError('');
    try { onLogin(await login(username, password, role)); }
    catch (error) { setError(message(error)); }
    finally { setWorking(false); }
  }

  return <div className="min-h-screen bg-slate-50 text-slate-800 lg:grid lg:grid-cols-[1.15fr_1fr]">
    <section className="login-hero relative isolate overflow-hidden px-7 py-9 text-white lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:px-16 lg:py-14">
      <div className="analytics-hero-chart" aria-hidden="true" />
      <div className="flex items-center gap-3 text-lg font-semibold tracking-tight"><Activity className="size-7 text-cyan-200" /> InsightAI</div>
      <div className="my-10 max-w-lg animate-fade-in lg:my-20">
        <h1 className="max-w-md text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">Ask questions. See the evidence.</h1>
        <p className="mt-5 max-w-sm text-base leading-7 text-indigo-100">Explore your team's data with local AI and MongoDB-backed analytics.</p>
      </div>
      <ul className="hidden flex-wrap gap-4 text-xs text-indigo-100 sm:flex">
        <li className="inline-flex items-center gap-2"><Database size={15} /> Local data</li>
        <li className="inline-flex items-center gap-2"><ShieldCheck size={15} /> Team access</li>
        <li className="inline-flex items-center gap-2"><BarChart3 size={15} /> Verified results</li>
      </ul>
    </section>
    <main className="flex min-h-[50vh] items-center justify-center px-6 py-12 sm:px-12">
      <button type="button" onClick={onTheme} aria-label={dark ? 'Use light theme' : 'Use dark theme'} className="absolute right-5 top-5 z-10 grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-800">
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-3xl border border-slate-200 bg-white p-7 shadow-sm animate-fade-in sm:p-9">
        <div className="grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-600"><LockKeyhole size={21} /></div>
        <div><h2 className="text-2xl font-semibold tracking-tight">Sign in to InsightAI</h2></div>
        <fieldset disabled={working}>
          <legend className="mb-2 text-sm font-medium">Account type</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {loginRoles.map(({ value, label }) => (
              <label key={value} className="min-w-0 cursor-pointer">
                <input type="radio" name="role" value={value} checked={role === value}
                  onChange={() => { setRole(value); setPassword(''); setError(''); }} className="peer sr-only" />
                <span className="flex min-h-10 items-center justify-center rounded-lg px-1 py-1.5 text-center text-xs font-semibold text-slate-600 transition hover:bg-white peer-checked:bg-white peer-checked:text-blue-700 peer-checked:shadow-sm peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-500">
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium">Username<input autoComplete="username" required maxLength={40} value={username} onChange={(event) => setUsername(event.target.value)} className="workspace-input mt-2" /></label>
        <label className="block text-sm font-medium">Password<input type="password" autoComplete="current-password" required maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} className="workspace-input mt-2" /></label>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <button type="submit" disabled={working} className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {working ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />} Sign in
        </button>
      </form>
    </main>
  </div>;
}
