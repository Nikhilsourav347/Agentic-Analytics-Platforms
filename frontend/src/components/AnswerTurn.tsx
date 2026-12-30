import React, { useState } from 'react';
import { AlertCircle, Check, Copy, Download, LayoutDashboard, RefreshCw, ShieldAlert } from 'lucide-react';
import { DynamicChart } from '../charts/DynamicChart';
import { InsightCard } from './InsightCard';
import { AgentTracePanel } from './trace/AgentTracePanel';
import { RunSummary, TraceStep } from '../services/trace';
import { copyText, downloadText, fileNameFor, toCsv } from '../utils/export';
import { QueryExplainer } from './QueryExplainer';
import { EditedRun } from '../services/api';

/** One question and its outcome in the conversation thread. */
export interface Turn {
  id: string;
  question: string;
  at: number;
  status: 'running' | 'done' | 'error';
  /** Re-run of an earlier answer with a user-edited query. */
  edited?: boolean;
  response?: any;
  error?: string;
}

interface LiveTrace {
  steps: TraceStep[];
  run?: RunSummary;
  streamError?: string;
}

interface AnswerTurnProps {
  turn: Turn;
  /** Live stream for the running turn; finished turns use the trace in their response. */
  live?: LiveTrace;
  isLatest: boolean;
  busy: boolean;
  onAsk: (question: string) => void;
  onRunEdited: (question: string, edited: EditedRun) => void;
  onOpenDashboard: () => void;
}

const finishedRun = (turn: Turn): RunSummary | undefined =>
  turn.response
    ? {
        runId: turn.response.runId ?? turn.id,
        status: turn.status === 'error' ? 'failed' : 'completed',
        startedAt: turn.at,
        durationMs: turn.response.metrics?.totalDurationMs,
      }
    : undefined;

export const AnswerTurn: React.FC<AnswerTurnProps> = ({ turn, live, isLatest, busy, onAsk, onRunEdited, onOpenDashboard }) => {
  const [copied, setCopied] = useState(false);
  const response = turn.response;
  const steps: TraceStep[] = live?.steps ?? response?.trace ?? [];
  const run = live?.run ?? finishedRun(turn);

  const copySummary = async () => {
    const text = [turn.question, '', response?.insight?.summary ?? ''].join('\n');
    if (await copyText(text)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  const drill = response?.drillDown && !busy ? (label: string) => onAsk(response.drillDown.replace('{value}', label)) : undefined;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Question */}
      <div className="flex justify-end">
        <div className="bg-blue-600 text-white px-5 py-3.5 rounded-2xl rounded-tr-sm max-w-[85%] shadow-sm">
          <p className="text-[15px]">{turn.question}</p>
          {turn.edited && <p className="text-[11px] text-blue-100 mt-1">Re-run with an edited query</p>}
        </div>
      </div>

      {/* Running */}
      {turn.status === 'running' && (
        <div className="flex gap-4">
          <div className="h-8 w-8 rounded-full bg-blue-100 flex items-center justify-center shrink-0 border border-blue-200">
            <div className="h-4 w-4 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
          </div>
          <div className="flex-1 min-w-0 space-y-3">
            {(() => {
              // Verified draft from the evidence step, shown before the model's wording arrives.
              const draft = steps.find((s) => s.action === 'Compute evidence' && s.status === 'completed')?.details as
                | { draftSummary?: string; draftKpis?: Array<{ label: string; value: string; change?: string }> }
                | undefined;
              if (!draft?.draftSummary) return null;
              return (
                <div className="bg-white p-4 rounded-2xl rounded-tl-sm border border-dashed border-slate-300 shadow-sm">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Verified draft · final wording on the way</p>
                  <p className="text-sm text-slate-700 leading-relaxed">{draft.draftSummary}</p>
                  {!!draft.draftKpis?.length && (
                    <div className="flex flex-wrap gap-2 mt-3">
                      {draft.draftKpis.slice(0, 4).map((k) => (
                        <span key={k.label} className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-600">
                          {k.label}: <b className="text-slate-800">{k.value}</b>
                          {k.change ? ` ${k.change}` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
            <AgentTracePanel title="Agents working" steps={steps} run={run} streamError={live?.streamError} defaultOpen />
          </div>
        </div>
      )}

      {/* Error */}
      {turn.status === 'error' && (
        <div className="flex gap-4">
          <div className="h-8 w-8 rounded-full bg-rose-100 flex items-center justify-center shrink-0 border border-rose-200">
            <ShieldAlert className="h-4 w-4 text-rose-700" />
          </div>
          <div className="flex-1 min-w-0 max-w-[85%]">
            <div className="bg-rose-50 border border-rose-200 p-5 rounded-2xl rounded-tl-sm text-rose-700 shadow-sm">
              <div className="flex items-start justify-between mb-2 gap-3">
                <h3 className="font-bold flex items-center gap-2">
                  <AlertCircle className="h-4 w-4" /> {response?.requiresClarification ? 'Check the selected dataset' : 'Agent notice'}
                </h3>
                {!busy && !response?.requiresClarification && (
                  <button
                    onClick={() => onAsk(turn.question)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 font-medium text-xs transition flex items-center gap-1.5"
                  >
                    <RefreshCw className="h-3 w-3" /> Retry
                  </button>
                )}
              </div>
              <p className="text-sm">{turn.error}</p>
              {!!response?.followUps?.length && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {response.followUps.map((question: string) => (
                    <button key={question} disabled={busy} onClick={() => onAsk(question)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left text-xs text-slate-700 hover:border-blue-400 disabled:opacity-50">
                      {question}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {steps.length > 0 && (
              <div className="mt-3">
                <AgentTracePanel title="What happened" steps={steps} run={run} defaultOpen={isLatest} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Answer */}
      {turn.status === 'done' && response && (
        <div className="flex gap-4">
          <div className="h-8 w-8 rounded-full bg-blue-600 flex items-center justify-center shrink-0 shadow-sm shadow-blue-600/20">
            <span className="text-white text-xs font-bold font-mono">AI</span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4 bg-white p-4 rounded-2xl rounded-tl-sm border border-slate-200 shadow-sm">
              <p className="text-sm text-slate-700 leading-relaxed flex-1 min-w-[200px]">{response.insight?.summary}</p>
              <div className="flex items-center gap-1.5 shrink-0">
                {response.metrics?.fallbackSteps > 0 ? (
                  <span className="bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full text-[10px] font-bold text-amber-700 uppercase tracking-wide" title="Some steps used keyword rules instead of the language model">
                    Fallback rules
                  </span>
                ) : (
                  <span className="bg-emerald-50 border border-emerald-100 px-2.5 py-1 rounded-full text-[10px] font-bold text-emerald-700 uppercase tracking-wide" title={`${response.metrics?.llmCalls ?? 0} model call(s)`}>
                    {response.metrics?.llmCalls ?? 0} model call{response.metrics?.llmCalls === 1 ? '' : 's'} · {Math.round((response.metrics?.totalDurationMs ?? 0) / 100) / 10}s
                  </span>
                )}
                <button onClick={copySummary} title="Copy question and summary" aria-label="Copy summary" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                  {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                </button>
                {response.data?.rows?.length > 0 && (
                  <button
                    onClick={() => downloadText(fileNameFor(turn.question), toCsv(response.data.rows, response.data.columns))}
                    title="Download the result rows as CSV"
                    aria-label="Download CSV"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {response.data?.rows?.length > 0 && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                  <DynamicChart visualization={response.visualization} data={response.data} onSelect={drill} />
                </div>
                <InsightCard insight={response.insight} />
              </div>
            )}

            <div className="mt-4">
              <QueryExplainer
                description={response.query?.description}
                pipeline={response.query?.pipeline}
                busy={busy}
                onRun={(pipeline) => onRunEdited(turn.question, { pipeline, intent: response.intent })}
              />
            </div>

            <div className="mt-4">
              <AgentTracePanel
                title="View agent trace & queries"
                steps={steps}
                run={run}
                metrics={response.metrics}
                pipeline={response.query?.pipeline}
                defaultOpen={false}
              />
            </div>

            {isLatest && (
              <div className="mt-5 flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                {response.data?.rows?.length > 0 && (
                  <button onClick={onOpenDashboard} className="px-4 py-1.5 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-medium rounded-full hover:bg-blue-100 whitespace-nowrap transition inline-flex items-center gap-1.5">
                    <LayoutDashboard className="h-3 w-3" /> Added to dashboard
                  </button>
                )}
                {(response.followUps ?? []).map((q: string) => (
                  <button
                    key={q}
                    disabled={busy}
                    onClick={() => onAsk(q)}
                    className="px-4 py-1.5 bg-white border border-slate-200 text-slate-600 text-xs font-medium rounded-full hover:border-blue-300 hover:text-blue-600 whitespace-nowrap transition disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
