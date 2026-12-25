import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Clock, Cpu } from 'lucide-react';
import { RunSummary, TraceStep } from '../../services/trace';
import { AgentOrchestra } from './AgentOrchestra';
import { StepDetailModal } from './StepDetailModal';
import { formatMs } from './traceStyle';

export interface RunMetricsView {
  totalDurationMs: number;
  llmCalls: number;
  llmCachedCalls: number;
  promptTokens: number;
  completionTokens: number;
  llmProvider: string;
  llmModel?: string;
  llmEnabled: boolean;
  fallbackSteps: number;
}

interface AgentTracePanelProps {
  steps: TraceStep[];
  run?: RunSummary;
  metrics?: RunMetricsView;
  pipeline?: unknown[];
  title?: string;
  /** Start expanded. Live runs are expanded, finished ones collapsed. */
  defaultOpen?: boolean;
  streamError?: string;
}

export const AgentTracePanel: React.FC<AgentTracePanelProps> = ({
  steps,
  run,
  metrics,
  pipeline,
  title = 'Agent trace',
  defaultOpen = true,
  streamError,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [selected, setSelected] = useState<TraceStep | null>(null);

  const running = run?.status === 'running';
  const fallbackSteps = metrics?.fallbackSteps ?? steps.filter((s) => s.source === 'fallback').length;
  const failed = run?.status === 'failed' || steps.some((s) => s.status === 'failed');
  const total = metrics?.totalDurationMs ?? run?.durationMs;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between bg-slate-50 hover:bg-slate-100 transition"
        aria-expanded={open}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {running && <span className="absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75 animate-ping" />}
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                running ? 'bg-blue-500' : failed ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
          </span>
          <span className="text-xs font-bold tracking-wider text-slate-700 uppercase font-mono">{title}</span>
          {running && <span className="text-xs text-blue-600 font-medium">Running</span>}
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500 shrink-0">
          {metrics && metrics.llmEnabled && (
            <span className="hidden sm:inline-flex items-center gap-1" title="Model calls and tokens">
              <Cpu className="h-3.5 w-3.5" />
              {metrics.llmCalls} call(s) · {metrics.promptTokens + metrics.completionTokens} tok
            </span>
          )}
          {total !== undefined && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {formatMs(total)}
            </span>
          )}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </div>
      </button>

      {streamError && (
        <div className="px-4 py-2 bg-amber-50 border-t border-amber-200 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-px" />
          <span>{streamError}</span>
        </div>
      )}

      {fallbackSteps > 0 && !running && (
        <div className="px-4 py-2 bg-amber-50 border-t border-amber-200 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-px" />
          <span>
            {fallbackSteps} step(s) used keyword fallback rules instead of the language model
            {metrics && !metrics.llmEnabled ? ' because no model is configured.' : '. Open a step to see why.'}
          </span>
        </div>
      )}

      {open && (
        <div className="p-4 border-t border-slate-100">
          <AgentOrchestra steps={steps} run={run} onSelect={setSelected} />
          {metrics?.llmModel && (
            <p className="mt-3 text-[10px] font-mono text-slate-400">
              {metrics.llmProvider} / {metrics.llmModel}
              {run?.runId ? ` · ${run.runId}` : ''}
            </p>
          )}
        </div>
      )}

      <StepDetailModal step={selected} pipeline={pipeline} onClose={() => setSelected(null)} />
    </div>
  );
};
