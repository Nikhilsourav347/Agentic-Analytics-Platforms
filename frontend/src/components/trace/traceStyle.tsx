import React from 'react';
import { BarChart3, Bot, Brain, Calculator, Database, ShieldCheck, Workflow } from 'lucide-react';
import { StepSource, TraceStep } from '../../services/trace';

export function agentIcon(agent: string, className = 'h-4 w-4'): React.ReactNode {
  const name = agent.toLowerCase();
  if (name.includes('guardian')) return <ShieldCheck className={`${className} text-sky-500`} />;
  if (name.includes('mcp')) return <Database className={`${className} text-emerald-500`} />;
  if (name.includes('evidence')) return <Calculator className={`${className} text-violet-500`} />;
  if (name.includes('insight')) return <BarChart3 className={`${className} text-indigo-500`} />;
  if (name.includes('query')) return <Brain className={`${className} text-blue-500`} />;
  if (name.includes('orchestrator')) return <Workflow className={`${className} text-slate-600`} />;
  return <Bot className={`${className} text-slate-500`} />;
}

export const SOURCE_STYLE: Record<StepSource, { label: string; className: string; hint: string }> = {
  llm: { label: 'LLM', className: 'bg-blue-50 text-blue-700 border-blue-200', hint: 'Produced by the language model' },
  repaired: { label: 'LLM repaired', className: 'bg-violet-50 text-violet-700 border-violet-200', hint: 'Model output after a correction attempt' },
  fallback: { label: 'Fallback', className: 'bg-amber-50 text-amber-700 border-amber-300', hint: 'Keyword rules were used because the model was unavailable or its output was unusable' },
  session: { label: 'Session', className: 'bg-teal-50 text-teal-700 border-teal-200', hint: 'Derived from earlier questions in this conversation' },
  rules: { label: 'Rules', className: 'bg-cyan-50 text-cyan-700 border-cyan-200', hint: 'Clear question classified by rules, without a model call' },
  template: { label: 'Template', className: 'bg-cyan-50 text-cyan-700 border-cyan-200', hint: 'Standard query built from the intent, without a model call' },
  cache: { label: 'Cached', className: 'bg-lime-50 text-lime-700 border-lime-200', hint: 'Served from the result cache; the data has not changed' },
  user: { label: 'Edited', className: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200', hint: 'Query edited by the user and re-run' },
  engine: { label: 'Engine', className: 'bg-slate-100 text-slate-600 border-slate-200', hint: 'Deterministic computation' },
  tool: { label: 'Tool', className: 'bg-emerald-50 text-emerald-700 border-emerald-200', hint: 'Result of a tool call' },
};

export const SourceBadge: React.FC<{ source?: StepSource }> = ({ source }) => {
  if (!source) return null;
  const style = SOURCE_STYLE[source];
  return (
    <span
      title={style.hint}
      className={`px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wide border rounded ${style.className}`}
    >
      {style.label}
    </span>
  );
};

export function stepDuration(step: TraceStep, now: number): number {
  return step.status === 'running' ? Math.max(0, now - step.startedAt) : step.durationMs;
}

export function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}
