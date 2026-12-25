import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, BarChart2, Database, Plus } from 'lucide-react';
import { QueryInput } from './QueryInput';
import { RunTraceState } from '../hooks/useRunTrace';
import { AnswerTurn, Turn } from './AnswerTurn';
import { DatasetSummary, EditedRun, ExecutionMode } from '../services/api';

interface AskAIViewProps {
  turns: Turn[];
  loading: boolean;
  onSearch: (question: string) => void;
  onRunEdited: (question: string, edited: EditedRun) => void;
  trace: RunTraceState;
  onNewConversation: () => void;
  onOpenDashboard: () => void;
  onOpenData: () => void;
  dataset: DatasetSummary | null;
  mode: ExecutionMode | undefined;
  onModeChange: (mode: ExecutionMode | undefined) => void;
}

export const AskAIView: React.FC<AskAIViewProps> = ({
  turns, loading, onSearch, onRunEdited, trace, onNewConversation, onOpenDashboard, onOpenData, dataset, mode, onModeChange,
}) => {
  const last = turns[turns.length - 1];
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (last) end.current?.scrollIntoView({ block: 'end', behavior: 'instant' });
  }, [last?.id]);
  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onOpenData} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium hover:border-blue-400">
          <Database size={16} className="text-blue-600" /> {dataset?.title ?? 'Choose dataset'}
          <ArrowUpRight size={14} className="text-slate-500" />
        </button>
        <select aria-label="Execution mode" value={mode ?? ''} disabled={loading}
          onChange={(event) => onModeChange((event.target.value || undefined) as ExecutionMode | undefined)}
          className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm">
          <option value="">Default mode</option>
          <option value="optimized">Optimized</option>
          <option value="multi-agent">Multi-agent</option>
        </select>
        {turns.length > 0 && <button onClick={onNewConversation} disabled={loading}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium hover:border-blue-400 disabled:opacity-50">
          <Plus size={16} /> New chat
        </button>}
      </div>

      {turns.length === 0 ? (
        <>
          <div className="analytics-hero relative isolate overflow-hidden rounded-[1.75rem] px-6 py-10 text-white sm:px-10 sm:py-14">
            <div aria-hidden="true" className="analytics-hero-chart" />
            <div className="relative max-w-xl">
              <BarChart2 size={28} className="mb-7 text-cyan-300" />
              <h1 className="max-w-lg text-4xl font-semibold leading-[1.04] tracking-tight sm:text-6xl">Ask your data a question.</h1>
              <p className="mt-5 max-w-sm text-sm leading-relaxed text-indigo-100">Explore trends, compare performance, and trace every figure back to your local database.</p>
            </div>
          </div>
          {dataset?.sampleQuestions.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {dataset.sampleQuestions.map((question) => (
                <button key={question} onClick={() => onSearch(question)} disabled={loading}
                  className="group flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left text-sm font-medium transition hover:-translate-y-0.5 hover:border-blue-400">
                  {question}<ArrowUpRight size={16} className="shrink-0 text-blue-600 transition group-hover:translate-x-0.5" />
                </button>
              ))}
            </div>
          ) : <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Open Data to choose a dataset or load four sample datasets.</p>}
        </>
      ) : (
        <div className="space-y-8" aria-label="Conversation">
          {turns.map((turn, index) => <AnswerTurn key={turn.id} turn={turn}
            live={turn.status === 'running' && trace.runId === turn.id ? trace : undefined}
            isLatest={index === turns.length - 1} busy={loading} onAsk={onSearch} onRunEdited={onRunEdited} onOpenDashboard={onOpenDashboard} />)}
        </div>
      )}
      <div ref={end} className="sticky bottom-0 z-20 bg-slate-50/95 py-3 backdrop-blur">
        <QueryInput onSearch={onSearch} isLoading={loading || !dataset} />
        {loading && <p role="status" className="px-2 pt-2 text-xs text-slate-600">Analysis in progress. Follow the live trace above.</p>}
      </div>
    </section>
  );
};
