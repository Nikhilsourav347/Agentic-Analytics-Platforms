import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, BarChart3, Database, FolderOpen, Layers3, Loader2, Plus, Search, UploadCloud } from 'lucide-react';
import { api, fetchDatasets } from '../services/api';
import { fileContent, hubError, hubHistory, hubPath, loadHubs, openHubAnalysis, type Hit, type Hub, type HubAnswer, type HubCatalog, type SavedHubAnalysis } from '../services/hubs';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:border-blue-400 disabled:opacity-50';
const icons = { briefcase: BriefcaseBusiness, chart: BarChart3, folder: FolderOpen };

function Field({ name, children }: { name: string; children: ReactNode }) {
  return <label className="grid gap-1 text-sm font-medium">{name}{children}</label>;
}

export function HubExcerpts({ hits }: { hits: Hit[] }) {
  return <div className="grid gap-3">{hits.map((hit, index) => <article key={hit.sourceId + hit.location + index} className={card}>
    <h3 className="break-all font-semibold">{hit.title}</h3>
    <p className="text-xs text-slate-500">{[hit.hub, hit.location].filter(Boolean).join(' · ')}</p>
    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{hit.excerpt}</p>
    {hit.link && <a className="mt-2 inline-block text-sm text-blue-700 underline" href={hit.link} target="_blank" rel="noreferrer">Open source</a>}
  </article>)}</div>;
}

export function InsightHubs({ openAsk, initialId, home = false, openHubs }: {
  initialId?: string; openAsk: (id: string, question?: string) => void; home?: boolean; openHubs?: (id?: string) => void;
}) {
  const [catalog, setCatalog] = useState<HubCatalog>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(initialId);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chat, setChat] = useState<{ id: string; title: string }[]>([]);
  const [local, setLocal] = useState<{ offlineMode: boolean; reachable: boolean; models: { model: string; available: boolean }[] }>();
  const refresh = () => loadHubs().then(setCatalog).catch((failure) => setError(hubError(failure)));
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (home) {
      void api.get('/api/conversations').then(({ data }) => setChat(Array.isArray(data.conversations) ? data.conversations.slice(0, 5) : [])).catch(() => undefined);
      void api.get('/api/local-status').then(({ data }) => setLocal(data)).catch(() => undefined);
    }
  }, [home]);
  const hub = catalog?.hubs.find((entry) => entry.id === selected);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post<Hub>('/api/hubs', { ...input, teamId: input.teamId || undefined });
      await refresh();
      setSelected(data.id);
      setCreating(false);
    } catch (failure) { setError(hubError(failure)); }
    finally { setBusy(false); }
  }

  if (hub && !home) return <HubDetail key={hub.id} hub={hub} back={() => { setSelected(undefined); void refresh(); }}
    openAsk={openAsk} update={(next) => setCatalog((current) => current && ({
      ...current, hubs: current.hubs.map((entry) => entry.id === next.id ? next : entry),
    }))} />;

  const displayed = catalog?.hubs.filter((entry) =>
    (!home || !entry.archived) && [entry.name, entry.description].some((value) => value.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="mx-auto grid max-w-7xl gap-5">
    <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#101833] via-[#172855] to-[#23448b] p-7 text-white sm:p-10">
      <div className="mb-5 flex items-center gap-2 text-sm font-medium text-blue-200"><Layers3 size={18} /> InsightAI</div>
      <h2 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">{home ? 'Your intelligence workspace' : 'Insight Hubs'}</h2>
      <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100">{home ? 'Open a Hub to explore your team’s data, documents and sources.' : 'Organize datasets, database connections and knowledge around a team or a project.'}</p>
      {catalog?.canCreate && <button className="mt-5 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#182954]" onClick={() => home ? openHubs?.() : setCreating((value) => !value)}><Plus size={17} />{home ? 'Manage Hubs' : 'Create Hub'}</button>}
    </div>
    {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">{error}</p>}
    {creating && <form onSubmit={create} className={card + ' grid gap-3 sm:grid-cols-2'}>
      <Field name="Hub name"><input name="name" className={field} required maxLength={80} /></Field>
      <Field name="Icon"><select name="icon" className={field}><option value="briefcase">Briefcase</option><option value="chart">Chart</option><option value="folder">Folder</option></select></Field>
      <Field name="Description"><input name="description" className={field} maxLength={400} /></Field>
      {catalog?.teams.length ? <Field name="Team"><select name="teamId" className={field}><option value="">Organization</option>{catalog.teams.map((team) => <option key={team._id} value={team._id}>{team.name}</option>)}</select></Field> : null}
      <Field name="Instructions"><textarea name="instructions" className={field} maxLength={1000} /></Field>
      <div className="flex items-end gap-2"><button className={primary} disabled={busy}>Create Hub</button><button type="button" className={secondary} onClick={() => setCreating(false)}>Cancel</button></div>
    </form>}
    <label className="flex max-w-md items-center gap-2 text-slate-500"><Search size={18} /><input aria-label="Search Hubs" placeholder="Search Hubs" className={field} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    {!displayed ? <div aria-label="Loading Hubs" role="status" className="grid gap-4 sm:grid-cols-3">{[1, 2, 3].map((number) => <div key={number} className="h-36 rounded-2xl bg-slate-200 motion-safe:animate-pulse" />)}</div> :
      displayed.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{displayed.map((entry) => {
        const Icon = icons[entry.icon];
        return <button key={entry.id} className={card + ' text-left transition hover:border-blue-500'} onClick={() => home ? openHubs?.(entry.id) : setSelected(entry.id)}>
          <div className="flex items-center justify-between"><span className="rounded-xl bg-blue-50 p-2 text-blue-700"><Icon size={21} /></span><ArrowUpRight size={16} className="text-slate-500" /></div>
          <h3 className="mt-3 text-lg font-semibold">{entry.name}</h3>
          <p className="mt-1 break-words text-sm text-slate-600">{entry.description}</p>
          <p className="mt-4 text-xs text-slate-500">{entry.archived ? 'Archived · ' : ''}{entry.sources.length} {entry.sources.length === 1 ? 'source' : 'sources'}</p>
        </button>;
      })}</div> : <p className={card + ' text-sm text-slate-600'}>{search ? 'No Hubs match your search.' : 'No Hubs are available to this account.'}</p>}
    {home && <section className={card}><h3 className="font-semibold">Recent conversations</h3>{chat.length ? <ul className="mt-2 grid gap-2 text-sm">{chat.map((item) => <li key={item.id}>{item.title}</li>)}</ul> : <p className="mt-2 text-sm text-slate-500">Your recent dataset conversations will appear here.</p>}</section>}
    {home && local && <section className={card}><h3 className="font-semibold">Local AI</h3><p className="mt-2 text-sm">{local.reachable ? 'Ollama reachable' : 'Ollama unavailable'} · {local.offlineMode ? 'Offline mode' : 'Provider sync enabled'}</p>
      <ul className="mt-2 grid gap-1 text-sm text-slate-600">{local.models.map((model) => <li key={model.model}>{model.model} · {model.available ? 'Installed' : 'Unavailable'}</li>)}</ul>
    </section>}
  </section>;
}

function HubDetail({ hub, back, openAsk, update }: {
  hub: Hub; back: () => void; openAsk: (id: string, question?: string) => void; update: (hub: Hub) => void;
}) {
  const [tab, setTab] = useState('Overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [database, setDatabase] = useState({ title: '', uri: '', database: '' });
  const [tree, setTree] = useState<{ name: string; collections: { name: string }[] }[]>([]);
  const [listDenied, setListDenied] = useState(false);
  const [expandedDb, setExpandedDb] = useState<string>('');
  const [available, setAvailable] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [datasetOptions, setDatasetOptions] = useState<{ id: string; title: string }[]>([]);
  const [hits, setHits] = useState<Hit[]>();
  const [preview, setPreview] = useState<{ id: string; data: unknown }>();
  const [fileSearch, setFileSearch] = useState('');
  const [analyses, setAnalyses] = useState<SavedHubAnalysis[]>([]);
  const [savedAnalysis, setSavedAnalysis] = useState<HubAnswer>();
  const folder = useRef<HTMLInputElement>(null);
  const path = hubPath(hub.id);
  const writable = hub.canManage && !hub.archived;
  useEffect(() => { folder.current?.setAttribute('webkitdirectory', ''); }, [tab]);
  useEffect(() => {
    if (tab === 'Sources' && writable) void fetchDatasets().then(setDatasetOptions).catch((failure) => setError(hubError(failure)));
  }, [tab, writable]);
  useEffect(() => {
    if (tab === 'Conversations' || tab === 'Dashboard') void hubHistory(hub.id).then(setAnalyses).catch((failure) => setError(hubError(failure)));
  }, [tab, hub.id]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await operation(); } catch (failure) { setError(hubError(failure)); }
    finally { setBusy(false); }
  }
  async function send(method: 'post' | 'put' | 'patch' | 'delete', endpoint: string, data?: object) {
    const response = await api<Hub>({ method, url: path + endpoint, data });
    update(response.data);
  }
  function submit(operation: (data: FormData) => Promise<void>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void run(() => operation(data));
    };
  }
  function upload(files: FileList | File[]) {
    const items = Array.from(files);
    if (!writable || busy || !items.length) return;
    void run(async () => {
      if (items.length > 20 || items.some((file) => !file.size || file.size > 5 * 1024 ** 2) ||
        items.reduce((bytes, file) => bytes + file.size, 0) > 25 * 1024 ** 2) throw new Error('Choose up to 20 files, 5 MB each and 25 MB total.');
      const failures: string[] = [];
      for (const [index, file] of items.entries()) {
        setNotice('Importing ' + (index + 1) + ' of ' + items.length + ' · ' + file.name);
        try { await send('post', '/files', { path: file.webkitRelativePath || file.name, content: await fileContent(file) }); }
        catch (failure) { failures.push(file.name + ' · ' + hubError(failure)); }
      }
      setNotice((items.length - failures.length) + ' files imported.');
      if (failures.length) setError(failures.join('\n'));
    });
  }
  const files = hub.sources.filter((source) => ['document', 'table'].includes(source.kind) && source.title.toLowerCase().includes(fileSearch.toLowerCase()));
  const sources = tab === 'Files' ? files : hub.sources.filter((source) => !['document', 'table'].includes(source.kind));
  return <section className="mx-auto grid max-w-7xl gap-5">
    <button className={secondary + ' justify-self-start'} onClick={back}><ArrowLeft size={16} /> All Hubs</button>
    <header className={card + ' flex flex-wrap items-start justify-between gap-4'}>
      <div><h2 className="text-3xl font-semibold tracking-tight">{hub.name}</h2><p className="mt-2 text-sm text-slate-600">{hub.description}</p>{hub.archived && <p className="mt-2 text-sm font-semibold">Archived</p>}</div>
      {!hub.archived && <button className={primary} onClick={() => openAsk(hub.id)}>Ask this Hub <ArrowUpRight size={16} /></button>}
    </header>
    <nav aria-label="Hub sections" className="flex flex-wrap gap-2">{['Overview', 'Sources', 'Files', 'Conversations', 'Dashboard', ...(hub.canManage ? ['Members', 'Settings'] : [])].map((name) =>
      <button key={name} aria-current={tab === name ? 'page' : undefined} className={tab === name ? primary : secondary}
        onClick={() => { setTab(name); setPreview(undefined); setSavedAnalysis(undefined); setError(''); }}>{name}</button>)}</nav>
    {error && <p role="alert" className="whitespace-pre-line rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {(busy || notice) && <div role="status" className="flex items-center gap-2 text-sm text-slate-600">{busy && <Loader2 size={16} className="motion-safe:animate-spin" />}{notice || 'Working…'}</div>}
    {tab === 'Overview' && <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}><h3 className="font-semibold">Knowledge search</h3>
      <form className="mt-3 flex gap-2" onSubmit={submit(async (data) => {
        setHits((await api.get<{ hits: Hit[] }>(path + '/search', { params: { q: data.get('q') } })).data.hits);
      })}><input aria-label="Search documents" name="q" required maxLength={500} className={field} placeholder="Search documents" /><button className={secondary} disabled={busy || hub.archived}>Search</button></form>
      {hits?.length ? <div className="mt-3"><HubExcerpts hits={hits} /></div> : hits && <p className="mt-3 text-sm">No matching excerpts.</p>}</section>
      <section className={card}><h3 className="font-semibold">Saved questions</h3>
      {hub.savedQuestions.map((text) => <button key={text} onClick={() => openAsk(hub.id, text)} disabled={hub.archived} className="mt-2 block text-left text-sm text-blue-700 underline">{text}</button>)}
      {writable && <form className="mt-3 grid gap-2" onSubmit={submit((data) => send('put', '/questions', { questions: String(data.get('questions')).split('\n').map((item) => item.trim()).filter(Boolean) }))}>
        <Field name="One question per line"><textarea className={field} name="questions" defaultValue={hub.savedQuestions.join('\n')} /></Field><button className={secondary + ' justify-self-start'} disabled={busy}>Save questions</button>
      </form>}</section>
    </div>}
    {tab === 'Sources' && writable && <div className="grid gap-4 lg:grid-cols-2">
      <form className={card + ' grid content-start gap-3'} onSubmit={submit((data) => send('post', '/datasets', { datasetId: data.get('datasetId') }))}>
        <h3 className="font-semibold">Link an existing dataset</h3>
        <Field name="Dataset"><select className={field} name="datasetId" required><option value="">Choose dataset</option>{datasetOptions.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select></Field>
        <button disabled={busy} className={secondary + ' justify-self-start'}>Link dataset</button>
      </form>
      <form className={card + ' grid gap-3'} onSubmit={submit(async () => {
        if (!available.length) {
          const { data } = await api.post<{ databases: { name: string; collections: { name: string }[] }[]; listDenied: boolean; suggestedDatabase?: string }>(
            path + '/mongo/discover',
            { uri: database.uri, database: database.database || undefined }
          );
          setTree(data.databases);
          setListDenied(data.listDenied);
          if (data.databases.length) {
            const first = data.databases[0];
            setExpandedDb(first.name);
            setDatabase((current) => ({ ...current, database: first.name }));
            setAvailable(first.collections.map((c) => c.name));
            setNotice(`Connected. Discovered ${data.databases.length} database(s). Select a database folder and collections to link.`);
          } else if (data.listDenied) {
            setNotice('Connected, but this account cannot list all databases. Enter the database name below and click Connect again.');
          } else {
            setNotice('Connected. No eligible databases or collections were found.');
          }
        } else {
          await send('post', '/mongo', { ...database, collections: chosen });
          setDatabase({ title: '', uri: '', database: '' }); setTree([]); setListDenied(false); setExpandedDb(''); setAvailable([]); setChosen([]);
          setNotice('Read-only MongoDB connection encrypted and linked.');
        }
      })}>
        <h3 className="flex items-center gap-2 font-semibold"><Database size={17} /> Connect MongoDB</h3>
        <p className="text-sm text-slate-600">Paste a single <code>mongodb://</code> or <code>mongodb+srv://</code> read-only connection URI. Credentials are encrypted and never shown after saving.</p>
        <Field name="Connection name"><input required className={field} autoComplete="off" value={database.title} placeholder="e.g. Sales Production" onChange={(event) => setDatabase((current) => ({ ...current, title: event.target.value }))} /></Field>
        <Field name="MongoDB connection URL"><input required className={field} type="password" autoComplete="off" value={database.uri} placeholder="mongodb://user:pass@host:27017/db or mongodb+srv://..." onChange={(event) => {
          setDatabase((current) => ({ ...current, uri: event.target.value })); setTree([]); setListDenied(false); setAvailable([]); setChosen([]);
        }} /></Field>
        {listDenied && (
          <Field name="Database name (fallback)"><input className={field} autoComplete="off" value={database.database} placeholder="Enter authorized database name" onChange={(event) => {
            setDatabase((current) => ({ ...current, database: event.target.value })); setAvailable([]); setChosen([]);
          }} /></Field>
        )}
        {!!tree.length && (
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-600">Discovered Databases & Collections</p>
            {tree.map((dbNode) => (
              <div key={dbNode.name} className="rounded-lg bg-white p-2 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setExpandedDb(expandedDb === dbNode.name ? '' : dbNode.name);
                    setDatabase((current) => ({ ...current, database: dbNode.name }));
                    setAvailable(dbNode.collections.map((c) => c.name));
                    setChosen([]);
                  }}
                  className="flex w-full items-center gap-2 text-left font-medium"
                >
                  <FolderOpen size={15} className="text-blue-600" />
                  <span>{dbNode.name}</span>
                  <span className="ml-auto text-xs text-slate-500">{dbNode.collections.length} collection(s)</span>
                </button>
                {expandedDb === dbNode.name && (
                  <div className="mt-2 grid gap-1 pl-6">
                    {dbNode.collections.map((c) => (
                      <label key={c.name} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={chosen.includes(c.name)}
                          disabled={chosen.length === 8 && !chosen.includes(c.name)}
                          onChange={(event) => setChosen((items) => event.target.checked ? [...items, c.name] : items.filter((item) => item !== c.name))}
                        />
                        {c.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <button disabled={busy || (!!available.length && !chosen.length)} className={secondary + ' justify-self-start'}>{available.length ? 'Save selected sources' : 'Connect & Discover'}</button>
      </form>
    </div>}
    {tab === 'Files' && <section className={card}>
      <input aria-label="Filter files" className={field + ' max-w-md'} placeholder="Filter files and folders" value={fileSearch} onChange={(event) => setFileSearch(event.target.value)} />
      {writable && <div className="mt-4 grid justify-items-center gap-3 rounded-xl border-2 border-dashed border-blue-200 p-5" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); upload(event.dataTransfer.files); }}>
        <UploadCloud size={24} className="text-blue-700" /><p className="text-center text-sm text-slate-600">Drop files here or choose CSV, XLSX, JSON, PDF, DOCX or TXT files.</p>
        <div className="flex flex-wrap gap-2">
          <label className={secondary + ' relative cursor-pointer focus-within:ring-2 focus-within:ring-blue-500'}>Add Files<input className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="Add files" type="file" multiple disabled={busy} accept=".csv,.xlsx,.json,.pdf,.docx,.txt" onChange={(event) => { if (event.target.files) upload(event.target.files); event.target.value = ''; }} /></label>
          <label className={secondary + ' relative cursor-pointer focus-within:ring-2 focus-within:ring-blue-500'}>Add Folder<input ref={folder} className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="Add folder" type="file" multiple disabled={busy} onChange={(event) => { if (event.target.files) upload(event.target.files); event.target.value = ''; }} /></label>
        </div>
      </div>}
    </section>}
    {['Sources', 'Files'].includes(tab) && <section className="grid gap-3">{sources.length ? sources.map((source) => <article key={source.id} className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="break-all font-semibold">{source.title}</h3><p className="text-sm text-slate-500">{source.kind === 'mongo' ? 'MongoDB · ' + source.database : source.kind}{source.checkedAt ? ' · Checked ' + new Date(source.checkedAt).toLocaleString() : ''}</p></div>
        <div className="flex flex-wrap gap-2">
          {!hub.archived && <button className={secondary} disabled={busy} onClick={() => void run(async () => setPreview({ id: source.id, data: (await api.get(path + '/sources/' + source.id + '/preview')).data }))}>Preview</button>}
          {writable && source.kind === 'mongo' && <button className={secondary} disabled={busy} onClick={() => void run(() => send('post', '/mongo/' + source.id + '/refresh'))}>Refresh schema</button>}
          {writable && source.kind === 'document' && <button className={secondary} disabled={busy} onClick={() => void run(() => send('post', '/files/' + source.id + '/reindex'))}>Reindex</button>}
          {hub.canManage && <button className={secondary} disabled={busy} onClick={() => { if (confirm('Remove ' + source.title + ' from this Hub?')) void run(() => send('delete', '/sources/' + source.id)); }}>Remove</button>}
        </div></div>
      {source.collections.map((collection) => <details key={collection.name} className="mt-3 text-sm"><summary className="cursor-pointer">{collection.name} schema</summary><ul className="mt-2 grid gap-1 sm:grid-cols-2">{collection.fields?.map((item) => <li key={item.name}>{item.name} · {item.type} · {item.role}</li>)}</ul></details>)}
      {preview?.id === source.id && <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify(preview.data, null, 2)}</pre>}
    </article>) : <p className={card + ' text-sm text-slate-600'}>No {tab.toLowerCase()} to display.</p>}</section>}
    {['Conversations', 'Dashboard'].includes(tab) && <section className={card + ' grid gap-3'}>
      <h3 className="font-semibold">{tab === 'Dashboard' ? 'Hub analytics results' : 'Your Hub analyses'}</h3>
      {analyses.length ? analyses.map((entry) => <button key={entry.id} className={secondary + ' justify-self-start'} disabled={busy}
        onClick={() => void run(async () => setSavedAnalysis(await openHubAnalysis(entry.id)))}>{entry.title}</button>) : <p className="text-sm text-slate-600">No saved analyses are available for this Hub.</p>}
      {savedAnalysis && <div className="grid gap-2">
        <h4 className="font-medium">{savedAnalysis.question}</h4>
        {savedAnalysis.results.filter((result) => result.citation.hubId === hub.id).map((result) => <div className="rounded-lg bg-slate-50 p-3 text-sm" key={result.citation.sourceId + result.citation.location}>
          <p className="font-semibold">{result.citation.title}</p><p>{result.insight?.summary ?? result.error}</p>
          {result.insight?.kpis?.map((kpi) => <p className="mt-1" key={kpi.label}>{kpi.label} · {kpi.value}</p>)}
        </div>)}
        {tab === 'Conversations' && <HubExcerpts hits={savedAnalysis.hits.filter((hit) => hit.hubId === hub.id)} />}
      </div>}
    </section>}
    {tab === 'Members' && <form className={card + ' grid gap-3'} onSubmit={submit((data) => send('put', '/members', { memberIds: String(data.get('members')).split(/[\s,]+/).filter(Boolean) }))}>
      <h3 className="font-semibold">Hub membership</h3><Field name="Team account IDs, one per line"><textarea name="members" className={field} defaultValue={(hub.members ?? []).join('\n')} /></Field>
      <button className={primary + ' justify-self-start'} disabled={busy}>Save members</button>
    </form>}
    {tab === 'Settings' && <form className={card + ' grid gap-3'} onSubmit={submit((data) => send('patch', '', Object.fromEntries(data)))}>
      <Field name="Hub name"><input className={field} name="name" required defaultValue={hub.name} maxLength={80} /></Field>
      <Field name="Description"><input className={field} name="description" defaultValue={hub.description} maxLength={400} /></Field>
      <Field name="Icon"><select name="icon" className={field} defaultValue={hub.icon}><option value="briefcase">Briefcase</option><option value="chart">Chart</option><option value="folder">Folder</option></select></Field>
      <Field name="Instructions"><textarea className={field} name="instructions" defaultValue={hub.instructions} maxLength={1000} /></Field>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy}>Save settings</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => void run(() => send('patch', '', { archived: !hub.archived }))}>{hub.archived ? 'Restore' : 'Archive'}</button>
        <button type="button" className={secondary} disabled={busy || !!hub.sources.length} onClick={() => {
          if (confirm('Permanently delete this Hub?')) void run(async () => { await api.delete(path); back(); });
        }}>Delete Hub</button></div>
    </form>}
  </section>;
}
