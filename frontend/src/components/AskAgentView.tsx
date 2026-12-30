import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, CalendarClock, Check, Download, FileUp, GitBranch,
  ImagePlus, Layers3, Loader2, Pin, Plus, Search, Send, Sparkles, Trash2, X,
} from 'lucide-react';
import { DynamicChart } from '../charts/DynamicChart';
import { askHubs, hubError, hubHistory, loadHubs, openHubAnalysis, type Hub, type HubAnswer, type SavedHubAnalysis } from '../services/hubs';
import { pinWidgetApi, saveReportApi } from '../services/platform';
import { api } from '../services/api';
import { message, User } from '../services/workspace';
import { HubExcerpts } from './InsightHubs';

interface AskAgentViewProps {
  user: User;
  initialHubId?: string;
  initialQuestion?: string;
  onSaveAsFlow: (prompt: string) => void;
  onCreateSchedule: (prompt: string) => void;
  onNavigateHome: () => void;
}

export const AskAgentView: React.FC<AskAgentViewProps> = ({
  user, initialHubId, initialQuestion, onSaveAsFlow, onCreateSchedule,
}) => {
  const storageKey = `insightai.ask.hubs.${user._id}`;
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [selectedHubIds, setSelectedHubIds] = useState<string[]>(() => {
    if (initialHubId) return [initialHubId];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : [];
    } catch { return []; }
  });
  const [plusOpen, setPlusOpen] = useState(false);
  const [hubPanelOpen, setHubPanelOpen] = useState(false);
  const [question, setQuestion] = useState(initialQuestion ?? '');
  const [answers, setAnswers] = useState<HubAnswer[]>([]);
  const [history, setHistory] = useState<SavedHubAnalysis[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [attachedNote, setAttachedNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const refreshHistory = () => void hubHistory().then(setHistory).catch(() => undefined);

  useEffect(() => {
    void loadHubs()
      .then(({ hubs: entries }) => {
        const active = entries.filter((h) => !h.archived);
        setHubs(active);
        setSelectedHubIds((prev) => prev.filter((id) => active.some((h) => h.id === id)));
      })
      .catch((err) => setError(hubError(err)));
    refreshHistory();
  }, []);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(selectedHubIds)); } catch { /* ignore */ }
  }, [selectedHubIds, storageKey]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setPlusOpen(false);
        setHubPanelOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    if (answers.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [answers.length]);

  const toggleHub = (id: string) => {
    setSelectedHubIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };
  const selectAllHubs = () => setSelectedHubIds(hubs.slice(0, 12).map((h) => h.id));
  const clearAllHubs = () => setSelectedHubIds([]);

  const submit = async (event?: React.FormEvent, customQuestion?: string) => {
    event?.preventDefault();
    const q = (customQuestion ?? question).trim();
    if (!q || busy) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const mode = selectedHubIds.length > 0 ? 'selected' : 'automatic';
      const result = await askHubs(q, mode, selectedHubIds, []);
      setAnswers((prev) => [...prev, result]);
      setQuestion('');
      refreshHistory();
    } catch (err) {
      setError(hubError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setNotice(`${files.length} private attachment(s) selected locally. To persist and index files across sessions, upload them inside an Insight Hub.`);
    setAttachedNote(`${files.length} attachment(s) queued privately`);
    setPlusOpen(false);
  };

  const handlePhoto = (files: FileList | null) => {
    if (!files?.length) return;
    setNotice('Photo selected. Note: InsightAI uses text-only local 1.5B models without general image understanding; local OCR text extraction is required for scanned documents.');
    setAttachedNote('Photo selected (local OCR mode)');
    setPlusOpen(false);
  };

  const pinResult = async (ans: HubAnswer) => {
    setError(''); setNotice('');
    try {
      const first = ans.results.find((r) => r.success);
      await pinWidgetApi({
        title: ans.question.slice(0, 100),
        kind: first?.visualization && first.rows?.length ? 'chart' : first?.insight?.kpis?.length ? 'kpi' : 'answer',
        summary: first?.insight?.summary ?? ans.answer,
        datasetTitle: first?.citation.title,
        kpis: first?.insight?.kpis,
        visualization: first?.visualization,
        rows: first?.rows?.slice(0, 30),
      });
      setNotice('Pinned to Home dashboard.');
    } catch (err) { setError(message(err)); }
  };

  const exportAnswer = async (ans: HubAnswer) => {
    setError(''); setNotice('');
    try {
      await saveReportApi({
        title: ans.question.slice(0, 100),
        sourceType: 'ask',
        format: 'markdown',
        sections: ans.results.length
          ? ans.results.map((r) => ({
              title: r.citation.title,
              summary: r.insight?.summary ?? r.error ?? ans.answer,
              kpis: r.insight?.kpis,
              rows: r.rows?.slice(0, 25),
              sources: [r.citation.hub],
            }))
          : [{ title: 'Answer', summary: ans.answer }],
      });
      setNotice('Report exported and added to Home → Recent Reports.');
    } catch (err) { setError(message(err)); }
  };

  const filteredHistory = history.filter((h) => h.title.toLowerCase().includes(historyQuery.trim().toLowerCase()));

  return (
    <div className="mx-auto grid max-w-7xl gap-5 lg:grid-cols-[260px_1fr]">
      {/* History sidebar */}
      <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white p-3 lg:h-[calc(100vh-8rem)]">
        <button
          type="button"
          onClick={() => { setAnswers([]); setQuestion(''); setError(''); setNotice(''); }}
          className="mb-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus size={16} /> New chat
        </button>
        <label className="relative mb-2 block">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
          <input
            aria-label="Search conversations"
            placeholder="Search history…"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs"
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
          />
        </label>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {filteredHistory.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-slate-500">No conversations yet.</p>
          ) : filteredHistory.map((item) => (
            <div key={item.id} className="group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50">
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left font-medium text-slate-700 hover:text-blue-700"
                onClick={() => {
                  setError('');
                  void openHubAnalysis(item.id).then((ans) => setAnswers([ans])).catch((e) => setError(hubError(e)));
                }}
              >
                {item.title}
              </button>
              <button
                type="button"
                aria-label="Delete conversation"
                onClick={() => void api.delete('/api/hubs/history/' + item.id).then(refreshHistory).catch((e) => setError(hubError(e)))}
                className="hidden text-slate-400 hover:text-rose-600 group-hover:block"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Chat area */}
      <section className="flex min-h-[calc(100vh-8rem)] flex-col rounded-2xl border border-slate-200 bg-white">
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

          {answers.length === 0 ? (
            <div className="mx-auto max-w-xl py-12 text-center">
              <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-600"><Sparkles size={22} /></div>
              <h2 className="text-2xl font-semibold tracking-tight">Ask your enterprise intelligence agent</h2>
              <p className="mt-2 text-sm text-slate-500">Use the <strong>+</strong> button beside the message box to attach files or select authorized Insight Hubs.</p>
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                {[
                  'What is total revenue?',
                  'Compare sales revenue with operating expenses.',
                  'Show top regions by revenue.',
                  'Search uploaded documents for key findings.',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    disabled={busy}
                    onClick={() => void submit(undefined, sample)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-left text-xs font-medium hover:border-blue-400"
                  >
                    <span>{sample}</span><ArrowUpRight size={14} className="shrink-0 text-blue-600" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            answers.map((ans, idx) => (
              <div key={ans.id ?? idx} className="space-y-3">
                {/* User bubble: NO Hub chips/names displayed */}
                <div className="ml-auto max-w-2xl rounded-2xl bg-blue-600 px-4 py-2.5 text-sm text-white">
                  {ans.question}
                </div>

                {/* Assistant response */}
                <article className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">{ans.answer}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {ans.partial ? 'Partial result · ' : ''}{(ans.durationMs / 1000).toFixed(1)} s
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => void pinResult(ans)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs hover:border-blue-400"><Pin size={12} /> Pin to Home</button>
                      <button type="button" onClick={() => onSaveAsFlow(ans.question)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs hover:border-blue-400"><GitBranch size={12} /> Save as Flow</button>
                      <button type="button" onClick={() => onCreateSchedule(ans.question)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs hover:border-blue-400"><CalendarClock size={12} /> Schedule</button>
                      <button type="button" onClick={() => void exportAnswer(ans)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs hover:border-blue-400"><Download size={12} /> Export</button>
                    </div>
                  </div>

                  {ans.results.map((result) => {
                    const rows = result.rows ?? [];
                    const columns = [...new Set(rows.slice(0, 10).flatMap(Object.keys))].slice(0, 12);
                    return (
                      <div key={result.citation.sourceId + result.citation.location} className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-semibold text-sm">{result.citation.title}</h4>
                          <span className="text-[11px] text-slate-500">Citation: {result.citation.hub} · {result.citation.location}</span>
                        </div>
                        {result.execution?.some((s) => s.source === 'fallback') && (
                          <p className="mt-1 text-[11px] text-amber-700">Deterministic fallback used</p>
                        )}
                        <p className="mt-2 text-sm text-slate-700">{result.success ? result.insight?.summary : result.error}</p>
                        {result.insight?.kpis?.length ? (
                          <dl className="my-3 grid gap-2 sm:grid-cols-3">
                            {result.insight.kpis.map((k) => (
                              <div key={k.label} className="rounded-lg bg-slate-50 p-2.5"><dt className="text-xs text-slate-500">{k.label}</dt><dd className="font-semibold">{k.value}</dd></div>
                            ))}
                          </dl>
                        ) : null}
                        {rows.length > 0 && result.visualization && !['kpi', 'table'].includes(result.visualization.type) && (
                          <DynamicChart visualization={result.visualization} data={{ rows, columns }} hideBackground />
                        )}
                        {rows.length > 0 && (
                          <div className="mt-3 overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead><tr>{columns.map((c) => <th key={c} className="border-b px-2 py-1">{c}</th>)}</tr></thead>
                              <tbody>{rows.slice(0, 15).map((row, ri) => (
                                <tr key={ri}>{columns.map((c) => <td key={c} className="border-b px-2 py-1">{row[c] == null ? '—' : typeof row[c] === 'object' ? JSON.stringify(row[c]) : String(row[c])}</td>)}</tr>
                              ))}</tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {ans.hits.length > 0 && <HubExcerpts hits={ans.hits} />}
                </article>
              </div>
            ))
          )}
          {busy && (
            <div role="status" className="inline-flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-700">
              <Loader2 size={14} className="animate-spin" /> Running query planner, authorized retrieval, and local models…
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Clean chat input bar with + menu (NO Hub names/chips inside input!) */}
        <form onSubmit={(e) => void submit(e)} className="relative border-t border-slate-200 p-3">
          {attachedNote && (
            <div className="mb-2 flex items-center justify-between rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
              <span>{attachedNote}</span>
              <button type="button" onClick={() => setAttachedNote('')} aria-label="Clear attachment note"><X size={13} /></button>
            </div>
          )}

          <div className="flex items-end gap-2">
            {/* Hidden file pickers */}
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => handlePhoto(e.target.files)} />
            <input ref={fileInputRef} type="file" multiple accept=".csv,.xlsx,.json,.pdf,.docx,.txt" className="hidden" onChange={(e) => void handleFiles(e.target.files)} />

            {/* Plus menu trigger */}
            <div ref={menuRef} className="relative flex items-center gap-2">
              <button
                type="button"
                aria-label="Open attachments and Hubs menu"
                aria-expanded={plusOpen}
                onClick={() => { setPlusOpen((v) => !v); setHubPanelOpen(false); }}
                className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:border-blue-500 hover:text-blue-600"
              >
                <Plus size={19} />
              </button>

              {/* Compact count indicator ONLY — NO Hub names or chips */}
              {selectedHubIds.length > 0 && (
                <span aria-live="polite" className="whitespace-nowrap text-xs font-medium text-blue-700">
                  {selectedHubIds.length} {selectedHubIds.length === 1 ? 'Hub' : 'Hubs'} selected
                </span>
              )}

              {plusOpen && (
                <div className="absolute bottom-12 left-0 z-50 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                  {!hubPanelOpen ? (
                    <div className="space-y-1">
                      <button type="button" onClick={() => photoInputRef.current?.click()} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50">
                        <ImagePlus size={16} className="text-blue-600" />
                        <span>Add photos <span className="block text-[11px] text-slate-500">Local OCR text extraction</span></span>
                      </button>
                      <button type="button" onClick={() => fileInputRef.current?.click()} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50">
                        <FileUp size={16} className="text-blue-600" />
                        <span>Add files <span className="block text-[11px] text-slate-500">CSV, XLSX, JSON, PDF, DOCX, TXT</span></span>
                      </button>
                      <button type="button" onClick={() => setHubPanelOpen(true)} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50">
                        <span className="flex items-center gap-2.5">
                          <Layers3 size={16} className="text-blue-600" />
                          <span>Connect Hubs</span>
                        </span>
                        <span className="text-xs text-slate-500">{selectedHubIds.length}/{hubs.length}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2 p-1">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <button type="button" onClick={() => setHubPanelOpen(false)} className="text-xs font-semibold text-blue-600 hover:underline">← Back</button>
                        <div className="flex gap-2 text-[11px]">
                          <button type="button" onClick={selectAllHubs} className="text-blue-600 hover:underline">Select all</button>
                          <button type="button" onClick={clearAllHubs} className="text-slate-500 hover:underline">Clear</button>
                        </div>
                      </div>
                      <div className="max-h-56 space-y-1 overflow-y-auto">
                        {hubs.length === 0 ? (
                          <p className="px-2 py-3 text-xs text-slate-500">No authorized Hubs available.</p>
                        ) : hubs.map((h) => {
                          const checked = selectedHubIds.includes(h.id);
                          return (
                            <button
                              key={h.id}
                              type="button"
                              role="checkbox"
                              aria-checked={checked}
                              onClick={() => toggleHub(h.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${checked ? 'bg-blue-50 text-blue-800' : 'hover:bg-slate-50'}`}
                            >
                              <span className="truncate">{h.name}</span>
                              <span className={`grid size-4 shrink-0 place-items-center rounded border ${checked ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300'}`}>
                                {checked && <Check size={11} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <textarea
              rows={1}
              maxLength={500}
              value={question}
              disabled={busy}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder="Ask a question across your authorized data…"
              className="workspace-input min-h-10 flex-1 resize-none py-2.5"
            />
            <button
              type="submit"
              disabled={busy || !question.trim()}
              aria-label="Send message"
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
