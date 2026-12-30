import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Layers3, Loader2 } from 'lucide-react';
import { api } from '../services/api';
import { askHubs, hubError, hubHistory, loadHubs, openHubAnalysis, type Hub, type HubAnswer, type SavedHubAnalysis, type ScopeMode } from '../services/hubs';
import { DynamicChart } from '../charts/DynamicChart';
import { HubExcerpts } from './InsightHubs';

const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const frame = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

export function HubAsk({ initialId, initialQuestion }: { initialId?: string; initialQuestion?: string }) {
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [mode, setMode] = useState<ScopeMode>(initialId ? 'selected' : 'automatic');
  const [ids, setIds] = useState<string[]>(initialId ? [initialId] : []);
  const [sources, setSources] = useState<string[]>([]);
  const [question, setQuestion] = useState(initialQuestion ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState<HubAnswer>();
  const [history, setHistory] = useState<SavedHubAnalysis[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const refresh = () => hubHistory().then(setHistory);
  useEffect(() => { void loadHubs().then(({ hubs: entries }) => setHubs(entries.filter((hub) => !hub.archived))).catch((failure) => setError(hubError(failure))); }, []);
  useEffect(() => { void refresh().catch((failure) => setError(hubError(failure))); }, []);
  const visible = useMemo(() => hubs.filter((hub) => mode !== 'selected' || ids.includes(hub.id)), [hubs, mode, ids]);
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

  return <section className="mx-auto grid max-w-6xl gap-4">
    <form className={frame + ' grid gap-4'} onSubmit={async (event) => {
      event.preventDefault();
      setError(''); setAnswer(undefined); setBusy(true);
      try { setAnswer(await askHubs(question, mode, ids, sources)); await refresh(); }
      catch (failure) { setError(hubError(failure)); }
      finally { setBusy(false); }
    }}>
      <div className="flex items-center gap-3"><span className="rounded-xl bg-blue-50 p-2 text-blue-700"><Layers3 size={20} /></span><div>
        <h2 className="text-xl font-semibold">Ask across Hubs</h2><p className="text-sm text-slate-600">Search documents and analyze connected datasets in the same question.</p></div></div>
      <label className="grid max-w-xs gap-1 text-sm">Analytical scope
        <select className={field} value={mode} disabled={busy} onChange={(event) => { setMode(event.target.value as ScopeMode); setSources([]); }}>
          <option value="automatic">Automatic source selection</option><option value="selected">Selected Hubs</option><option value="all">All accessible Hubs</option>
        </select>
      </label>
      {mode === 'selected' && <fieldset disabled={busy} className="flex flex-wrap gap-3"><legend className="mb-1 text-sm font-medium">Hubs</legend>
        {hubs.map((hub) => <label key={hub.id} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={ids.includes(hub.id)}
          disabled={!ids.includes(hub.id) && ids.length >= 12} onChange={() => { setIds(toggle(ids, hub.id)); setSources([]); }} />{hub.name}</label>)}
      </fieldset>}
      <details><summary className="cursor-pointer text-sm font-medium">Source filters{sources.length ? ' · ' + sources.length + ' selected' : ''}</summary>
        <fieldset disabled={busy} className="mt-2 grid max-h-52 gap-2 overflow-auto sm:grid-cols-2">
          {visible.flatMap((hub) => hub.sources.map((source) => <label key={source.id} className="flex items-start gap-2 break-all text-sm">
            <input type="checkbox" className="mt-1" checked={sources.includes(source.id)} disabled={!sources.includes(source.id) && sources.length >= 24}
              onChange={() => setSources(toggle(sources, source.id))} />{hub.name} · {source.title}</label>))}
        </fieldset>
      </details>
      <label className="grid gap-1 text-sm font-medium">Question<textarea required maxLength={500} rows={3} className={field + ' resize-y'} value={question} onChange={(event) => setQuestion(event.target.value)}
        placeholder="Compare sales revenue with operating expenses." /></label>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || !visible.length || !question.trim()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? <Loader2 size={16} className="motion-safe:animate-spin" /> : <ArrowUpRight size={16} />} Ask Agent</button>
        <span className="text-xs text-slate-500">{visible.length} accessible {visible.length === 1 ? 'Hub' : 'Hubs'}</span></div>
      {busy && <p className="text-sm text-slate-600" role="status">Retrieving evidence and running local analytics…</p>}
    </form>
    <details className={frame}>
      <summary className="cursor-pointer font-semibold">Analysis history</summary>
      <div className="mt-3 grid gap-2">
        <input className={field} aria-label="Search history" placeholder="Search history" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} />
        <button type="button" className="justify-self-start text-sm font-medium text-blue-700" onClick={() => { setAnswer(undefined); setQuestion(''); }}>New analysis</button>
        {history.filter((entry) => entry.title.toLowerCase().includes(historyQuery.toLowerCase())).map((entry) => <div key={entry.id} className="flex flex-wrap items-center gap-3 border-b border-slate-200 py-2 text-sm">
          <button className="min-w-0 flex-1 text-left font-medium text-blue-700" disabled={busy} onClick={() => {
            setAnswer(undefined); setError('');
            void openHubAnalysis(entry.id).then(setAnswer).catch((failure) => setError(hubError(failure)));
          }}>{entry.title}</button>
          <button disabled={busy} onClick={() => {
            const title = prompt('Rename analysis', entry.title)?.trim();
            if (title) void api.patch('/api/hubs/history/' + entry.id, { title }).then(refresh).catch((failure) => setError(hubError(failure)));
          }}>Rename</button>
          <button disabled={busy} onClick={() => {
            if (confirm('Delete this saved analysis?')) void api.delete('/api/hubs/history/' + entry.id).then(async () => {
              if (answer?.id === entry.id) setAnswer(undefined);
              await refresh();
            }).catch((failure) => setError(hubError(failure)));
          }}>Delete</button>
        </div>)}
      </div>
    </details>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {answer && <section className="grid gap-3">
      <div className={frame}><h3 className="font-semibold">{answer.partial ? 'Partial result' : 'Evidence and analytics'}</h3><p className="mt-2 font-medium">{answer.question}</p><p className="mt-2 text-sm">{answer.answer}</p>
      <p className="mt-2 text-xs text-slate-500">{answer.hubs.map((hub) => hub.name).join(' · ')} · {(answer.durationMs / 1000).toFixed(1)} s</p></div>
      {answer.results.map((result) => {
        const rows = result.rows ?? [];
        const columns = [...new Set(rows.slice(0, 12).flatMap(Object.keys))].slice(0, 15);
        return <article className={frame} key={result.citation.sourceId + result.citation.location}>
          <h3 className="font-semibold">{result.citation.title}</h3>
          <p className="text-xs text-slate-500">{result.citation.hub} · {result.citation.location} · {result.durationMs} ms</p>
          {result.execution?.some((step) => step.source === 'fallback') && <p className="mt-1 text-xs text-slate-600">Deterministic fallback used</p>}
          <p className="mt-2 text-sm">{result.success ? result.insight?.summary : result.error}</p>
          {result.insight?.kpis?.length ? <dl className="my-3 grid gap-2 sm:grid-cols-3">{result.insight.kpis.map((kpi) =>
            <div key={kpi.label} className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-slate-500">{kpi.label}</dt><dd className="font-semibold">{kpi.value}</dd></div>)}</dl> : null}
          {rows.length > 0 && result.visualization && !['kpi', 'table'].includes(result.visualization.type) &&
            <DynamicChart visualization={result.visualization} data={{ rows, columns }} hideBackground />}
          {rows.length > 0 && <div className="mt-3 overflow-auto"><table className="w-full text-left text-sm">
            <thead><tr>{columns.map((column) => <th key={column} className="whitespace-nowrap border-b px-2 py-1" scope="col">{column}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{columns.map((column) => <td className="border-b px-2 py-1" key={column}>{row[column] == null ? '—' : typeof row[column] === 'object' ? JSON.stringify(row[column]) : String(row[column])}</td>)}</tr>)}</tbody>
          </table></div>}
          {!!result.execution?.length && <details className="mt-3 text-sm"><summary className="cursor-pointer">Measured execution steps</summary><ul className="mt-2 space-y-1">
            {result.execution.map((step, index) => <li key={index}>{step.action}{step.source ? ' · ' + step.source : ''}{step.durationMs !== undefined ? ' · ' + step.durationMs + ' ms' : ''}</li>)}
          </ul></details>}
        </article>;
      })}
      <HubExcerpts hits={answer.hits} />
    </section>}
  </section>;
}
