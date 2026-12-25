import React, { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { TraceStep } from '../../services/trace';
import { agentIcon, formatMs, SOURCE_STYLE, SourceBadge } from './traceStyle';

interface StepDetailModalProps {
  step: TraceStep | null;
  pipeline?: unknown[];
  onClose: () => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100 text-sm">
    <span className="text-slate-500 shrink-0">{label}</span>
    <span className="text-slate-800 font-mono text-xs text-right break-all">{children}</span>
  </div>
);

export const StepDetailModal: React.FC<StepDetailModalProps> = ({ step, pipeline, onClose }) => {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard access can be blocked outside HTTPS; selection remains available in the code box.
    }
  };

  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, onClose]);

  if (!step) return null;

  const detailEntries = Object.entries(step.details ?? {});
  const showPipeline = !!pipeline && pipeline.length > 0 && step.agent.includes('Query');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${step.agent} step details`}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
              {agentIcon(step.agent, 'h-5 w-5')}
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-800 truncate">{step.agent}</h3>
              <p className="text-xs text-slate-500">{step.action}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div>
            <Row label="Status">{step.status}</Row>
            <Row label="Duration">{formatMs(step.durationMs)}</Row>
            {step.source && (
              <Row label="Source">
                <span className="inline-flex items-center gap-2">
                  <SourceBadge source={step.source} />
                </span>
              </Row>
            )}
            {step.tool && <Row label="Tool">{step.tool}</Row>}
            <Row label="Step">{step.id}</Row>
          </div>

          {step.source && (
            <p className="text-xs text-slate-500 leading-relaxed">{SOURCE_STYLE[step.source].hint}.</p>
          )}

          {step.error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 break-words">
              <div className="flex items-start justify-between gap-3">
                <span>{step.error}</span>
                <button
                  onClick={() => copy('error', step.error!)}
                  className="shrink-0 inline-flex items-center gap-1 text-[10px] font-medium hover:text-rose-900"
                  title="Copy error"
                >
                  {copied === 'error' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied === 'error' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {step.llm && step.llm.calls > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">Language model</h4>
              <Row label="Provider / model">
                {step.llm.provider ?? '-'} / {step.llm.model ?? '-'}
              </Row>
              <Row label="Calls (cached)">
                {step.llm.calls} ({step.llm.cachedCalls})
              </Row>
              <Row label="Tokens in / out">
                {step.llm.promptTokens} / {step.llm.completionTokens}
              </Row>
              <Row label="Model time">{formatMs(step.llm.latencyMs)}</Row>
            </div>
          )}

          {detailEntries.length > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">Details</h4>
              {detailEntries.map(([key, value]) => (
                <Row key={key} label={key}>
                  {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                </Row>
              ))}
            </div>
          )}

          {showPipeline && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Final pipeline</h4>
                <button
                  onClick={() => copy('pipeline', JSON.stringify(pipeline, null, 2))}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-slate-800"
                >
                  {copied === 'pipeline' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied === 'pipeline' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="bg-slate-900 text-slate-100 rounded-xl p-3 text-[11px] overflow-x-auto">
                {JSON.stringify(pipeline, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
