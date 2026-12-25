import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { buildTree, RunSummary, TraceStep } from '../../services/trace';
import { agentIcon, formatMs, SourceBadge, stepDuration } from './traceStyle';

interface AgentOrchestraProps {
  steps: TraceStep[];
  run?: RunSummary;
  onSelect: (step: TraceStep) => void;
}

/** Re-renders about 10 times a second while something is running, so durations tick live. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const StatusDot: React.FC<{ status: TraceStep['status'] }> = ({ status }) => {
  if (status === 'completed') {
    return (
      <div className="h-4 w-4 rounded-full bg-emerald-100 border border-emerald-200 flex items-center justify-center">
        <Check className="h-2.5 w-2.5 text-emerald-600" />
      </div>
    );
  }
  if (status === 'failed') {
    return (
      <div className="h-4 w-4 rounded-full bg-rose-100 border border-rose-200 flex items-center justify-center">
        <AlertTriangle className="h-2.5 w-2.5 text-rose-600" />
      </div>
    );
  }
  return <div className="h-3.5 w-3.5 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />;
};

const StepCard: React.FC<{
  step: TraceStep;
  now: number;
  onSelect: (step: TraceStep) => void;
  children: TraceStep[];
  tree: Map<string | undefined, TraceStep[]>;
}> = ({ step, now, onSelect, children, tree }) => {
  const running = step.status === 'running';
  const failed = step.status === 'failed';
  const border = running
    ? 'border-blue-300 shadow-blue-100 shadow-md ring-1 ring-blue-200'
    : failed
      ? 'border-rose-300 bg-rose-50/40'
      : step.source === 'fallback'
        ? 'border-amber-300'
        : 'border-slate-200';

  return (
    <div className="animate-fade-in">
      <button
        type="button"
        onClick={() => onSelect(step)}
        className={`w-full text-left bg-white rounded-xl border px-3 py-2.5 transition hover:border-slate-400 hover:shadow-sm ${border}`}
        aria-label={`${step.agent}: ${step.action}. Click for details.`}
      >
        <div className="flex items-center gap-3">
          <div className="shrink-0 h-8 w-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center">
            {agentIcon(step.agent)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-800 truncate">{step.agent}</span>
              <SourceBadge source={step.source} />
              {step.tool && (
                <span className="px-1.5 py-0.5 text-[9px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-100 rounded">
                  {step.tool}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 truncate">{step.action}</p>
            {step.error && <p className="text-[11px] text-rose-600 truncate mt-0.5">{step.error}</p>}
          </div>
          <div className="shrink-0 flex flex-col items-end gap-1">
            <StatusDot status={step.status} />
            <span className="text-[10px] font-mono text-slate-500">{formatMs(stepDuration(step, now))}</span>
          </div>
        </div>
        {step.llm && step.llm.calls > 0 && (
          <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] font-mono text-slate-500 flex gap-3">
            <span>{step.llm.calls - step.llm.cachedCalls} model call(s)</span>
            {step.llm.cachedCalls > 0 && <span>{step.llm.cachedCalls} cached</span>}
            {step.llm.latencyMs > 0 && <span>{formatMs(step.llm.latencyMs)} inference</span>}
            <span>{step.llm.promptTokens + step.llm.completionTokens} tokens</span>
          </div>
        )}
      </button>

      {children.length > 0 && (
        <div className="ml-5 mt-2 pl-3 border-l-2 border-slate-200 space-y-2">
          {children.map((child) => (
            <StepCard key={child.id} step={child} now={now} onSelect={onSelect} tree={tree} children={tree.get(child.id) ?? []} />
          ))}
        </div>
      )}
    </div>
  );
};

export const AgentOrchestra: React.FC<AgentOrchestraProps> = ({ steps, run, onSelect }) => {
  const tree = useMemo(() => buildTree(steps), [steps]);
  const roots = tree.get(undefined) ?? [];
  const anyRunning = run?.status === 'running' || steps.some((s) => s.status === 'running');
  const now = useNow(anyRunning);

  if (steps.length === 0) {
    return (
      <div className="flex items-center gap-3 text-sm text-slate-500 py-4">
        <div className="h-4 w-4 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
        Waiting for the first agent to start...
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {roots.map((root) => (
        <StepCard key={root.id} step={root} now={now} onSelect={onSelect} tree={tree} children={tree.get(root.id) ?? []} />
      ))}
    </div>
  );
};
