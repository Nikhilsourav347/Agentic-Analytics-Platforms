import { useEffect, useState } from 'react';
import { CalendarDays, Cloud, HardDrive, Mail, Plug } from 'lucide-react';
import { api } from '../services/api';
import { hubError, loadHubs, type Hub } from '../services/hubs';

const names = {
  gmail: { name: 'Gmail', hint: 'Label ID', icon: Mail },
  outlook: { name: 'Microsoft Outlook', hint: 'Mail folder ID', icon: Mail },
  'google-drive': { name: 'Google Drive', hint: 'Folder ID', icon: HardDrive },
  onedrive: { name: 'Microsoft OneDrive', hint: 'Folder item ID', icon: Cloud },
  'google-calendar': { name: 'Google Calendar', hint: 'Calendar ID', icon: CalendarDays },
};
type Provider = keyof typeof names;
interface State {
  offline: boolean;
  allowed: boolean;
  providers: { provider: Provider; configured: boolean; account?: { name: string; lastSync?: string; links: { hubId: string; resource: string }[] } }[];
}
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:border-blue-500 disabled:opacity-50';

export function ConnectedApps() {
  const [state, setState] = useState<State>();
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [busy, setBusy] = useState<Provider>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(() => new URLSearchParams(location.search).get('oauth') === 'connected' ? 'Account connected.' : '');
  const refresh = async () => {
    const [{ data }, catalog] = await Promise.all([api.get<State>('/api/integrations'), loadHubs()]);
    setState(data); setHubs(catalog.hubs.filter((hub) => hub.canManage && !hub.archived));
  };
  useEffect(() => {
    void refresh().catch((failure) => setError(hubError(failure)));
    if (new URLSearchParams(location.search).get('oauth') === 'failed') setError('Authorization failed. Check provider consent and configuration, then reconnect.');
    if (new URLSearchParams(location.search).has('oauth')) history.replaceState(null, '', location.pathname);
  }, []);
  async function run(provider: Provider, operation: () => Promise<void>) {
    setBusy(provider); setError(''); setNotice('');
    try { await operation(); } catch (failure) { setError(hubError(failure)); }
    finally { setBusy(undefined); }
  }
  const path = (provider: Provider) => '/api/integrations/' + provider;
  return <section className="mx-auto grid max-w-6xl gap-4">
    <header className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Plug size={20} /> Connected apps</h2>
      <p className="mt-2 text-sm text-slate-600">Synchronize read-only provider data into a private source visible only to your account.</p>
      {state?.offline && <p className="mt-2 text-sm font-medium">Offline mode · Previously synchronized sources are available.</p>}
      {state && !state.allowed && <p className="mt-2 text-sm">An administrator or authorized team leader can connect an account.</p>}
    </header>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {!state && !error && <p role="status">Loading provider status…</p>}
    <div className="grid gap-4 lg:grid-cols-2">{state?.providers.map(({ provider, configured, account }) => {
      const { name, hint, icon: Icon } = names[provider];
      const running = busy === provider;
      return <article key={provider} className="grid content-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3"><span className="rounded-xl bg-blue-50 p-2 text-blue-700"><Icon size={20} /></span>
          <div><h3 className="font-semibold">{name}</h3><p className="text-sm text-slate-500">{account ? account.name : configured ? 'Disconnected' : 'OAuth setup required'}</p></div></div>
        {account?.lastSync && <p className="text-sm text-slate-600">Last synced {new Date(account.lastSync).toLocaleString()} · Cached locally</p>}
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={!!busy || state.offline || !configured || !state.allowed} onClick={() => void run(provider, async () => {
            const { data } = await api.post<{ url: string }>(path(provider) + '/connect');
            window.location.assign(data.url);
          })}>{account ? 'Reconnect' : 'Connect account'}</button>
          {account && <button className={button} disabled={!!busy} onClick={() => {
            if (confirm('Disconnect ' + name + ' and remove synchronized Hub data?')) void run(provider, async () => {
              const { data } = await api.delete<{ revoked: boolean }>(path(provider));
              await refresh();
              setNotice(data.revoked ? 'Disconnected and provider access revoked.' : 'Disconnected and local data removed. Review connected app permissions in your provider account.');
            });
          }}>Disconnect</button>}
        </div>
        {account && state.allowed && <form className="grid gap-2 border-t border-slate-200 pt-3" onSubmit={(event) => {
          event.preventDefault();
          const body = Object.fromEntries(new FormData(event.currentTarget));
          void run(provider, async () => {
            const { data } = await api.post<{ records: number }>(path(provider) + '/sync', body);
            await refresh();
            setNotice('Synced ' + data.records + ' records from ' + name + '.');
          });
        }}>
          <label className="grid gap-1 text-sm">Private source destination<select name="hubId" required className="rounded-lg border border-slate-300 bg-white px-2 py-2">
            <option value="">Choose a Hub</option>{hubs.map((hub) => <option key={hub.id} value={hub.id}>{hub.name}</option>)}</select></label>
          <label className="grid gap-1 text-sm">{hint} (optional)<input name="resource" maxLength={240} className="rounded-lg border border-slate-300 bg-white px-2 py-2" /></label>
          <button className={button + ' justify-self-start'} disabled={!!busy || state.offline || !hubs.length}>{running ? 'Synchronizing…' : 'Sync now'}</button>
        </form>}
      </article>;
    })}</div>
  </section>;
}
